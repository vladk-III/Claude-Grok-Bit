#include "engine.h"

#include "ggml-backend.h"
#include "ggml-rpc.h"
#include "gguf.h"
#include "llama.h"
#include "mtmd-helper.h"
#include "mtmd.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <memory>
#include <stdexcept>

#ifdef _WIN32
#include <windows.h>
#elif defined(__APPLE__)
#include <mach/mach.h>
#include <sys/sysctl.h>
#else
#include <cstdio>
#include <unistd.h>
#endif

static const int kContext = 8192;

// ── Memory ─────────────────────────────────────────────────────────────

static void memory_mb(double & available, double & total) {
    available = total = 0;
#ifdef _WIN32
    MEMORYSTATUSEX m{};
    m.dwLength = sizeof(m);
    GlobalMemoryStatusEx(&m);
    available = m.ullAvailPhys / 1048576.0;
    total = m.ullTotalPhys / 1048576.0;
#elif defined(__APPLE__)
    uint64_t bytes = 0;
    size_t size = sizeof(bytes);
    sysctlbyname("hw.memsize", &bytes, &size, nullptr, 0);
    total = bytes / 1048576.0;
    vm_statistics64_data_t vm{};
    mach_msg_type_number_t count = HOST_VM_INFO64_COUNT;
    if (host_statistics64(mach_host_self(), HOST_VM_INFO64, (host_info64_t) &vm, &count) == KERN_SUCCESS) {
        available = ((double) vm.free_count + vm.inactive_count + vm.purgeable_count) * vm_kernel_page_size / 1048576.0;
    }
#else
    if (FILE * f = std::fopen("/proc/meminfo", "r")) {
        char line[128];
        double kb = 0;
        while (std::fgets(line, sizeof(line), f)) {
            if (std::sscanf(line, "MemTotal: %lf", &kb) == 1) total = kb / 1024;
            if (std::sscanf(line, "MemAvailable: %lf", &kb) == 1) available = kb / 1024;
        }
        std::fclose(f);
    }
#endif
}

double Engine::total_mb() const {
    double a, t;
    memory_mb(a, t);
    return t;
}

double Engine::local_mb() const {
    double a, t;
    if (most_mb > 0) return most_mb;
    memory_mb(a, t);
    // Leave room for the browser and everything else.
    return std::max(256.0, std::min(a * 0.85, t * 0.7));
}

// ── Splitting ──────────────────────────────────────────────────────────

bool read_needs(const std::string & path, ModelNeeds & out) {
    gguf_init_params params = {/* .no_alloc = */ true, /* .ctx = */ nullptr};
    std::unique_ptr<gguf_context, decltype(&gguf_free)> g(gguf_init_from_file(path.c_str(), params), gguf_free);
    if (!g) return false;
    const int64_t arch = gguf_find_key(g.get(), "general.architecture");
    if (arch < 0 || gguf_get_kv_type(g.get(), arch) != GGUF_TYPE_STRING) return false;
    const std::string prefix = gguf_get_val_str(g.get(), arch);
    auto number = [&](const char * key, double fallback) {
        const int64_t id = gguf_find_key(g.get(), (prefix + key).c_str());
        if (id < 0) return fallback;
        if (gguf_get_kv_type(g.get(), id) == GGUF_TYPE_UINT32) return (double) gguf_get_val_u32(g.get(), id);
        if (gguf_get_kv_type(g.get(), id) == GGUF_TYPE_INT32) return (double) gguf_get_val_i32(g.get(), id);
        return fallback;
    };
    out.layers = (int) number(".block_count", 0);
    if (out.layers <= 0) return false;
    double outside = 0, inside = 0;  // MB of weights outside and inside the layers
    for (int64_t i = 0; i < gguf_get_n_tensors(g.get()); i++) {
        const double size = gguf_get_tensor_size(g.get(), i) / 1048576.0;
        (std::strncmp(gguf_get_tensor_name(g.get(), i), "blk.", 4) == 0 ? inside : outside) += size;
    }
    const double heads = std::max(1.0, number(".attention.head_count", 1));
    const double head = number(".attention.key_length", number(".embedding_length", 0) / heads);
    const double context = std::min<double>(kContext, number(".context_length", kContext));
    const double chat = context * 2 * 2 * head * number(".attention.head_count_kv", heads) / 1048576.0;  // 16-bit keys and values
    out.layer_mb = inside / out.layers + chat;
    out.fixed_mb = outside + 400;
    return true;
}

static std::string gb(double mb) {
    char s[32];
    std::snprintf(s, sizeof(s), "%.1f GB", mb / 1024);
    return s;
}

Plan plan_layers(const ModelNeeds & m, double local_mb, const std::vector<Helper> & helpers, bool share) {
    Plan p;
    p.helpers.assign(helpers.size(), 0);
    const int here = std::clamp((int) std::floor((local_mb - m.fixed_mb) / m.layer_mb), 0, m.layers);
    std::vector<int> room;
    int phones = 0;
    for (const auto & h : helpers) {
        // A phone that didn't say gets a small part. Some of its memory goes to the work itself.
        const double mb = h.ram_mb > 0 ? h.ram_mb : 1024;
        room.push_back(std::max(0, (int) std::floor((mb * 0.85 - 150) / m.layer_mb)));
        phones += room.back();
    }
    int away = m.layers - here;
    if (away > phones) {
        const double need = m.fixed_mb + m.layers * m.layer_mb;
        double have = local_mb;
        for (int r : room) have += r * m.layer_mb;
        p.error = "This model needs about " + gb(need) + " of free memory, and this computer" +
                  (helpers.empty() ? "" : " and the phones") + " have " + gb(have) +
                  ". Close other programs, add a phone, or pick a smaller model.";
        return p;
    }
    if (share && phones > 0) {
        const double here_room = std::max(0.0, (local_mb - m.fixed_mb) / m.layer_mb);
        away = std::max(away, std::min(phones, (int) std::lround(m.layers * phones / (phones + here_room))));
        away = std::max(away, (int) std::min<size_t>(helpers.size(), (size_t) std::min(phones, m.layers)));
        int left = away;
        for (size_t i = 0; i < room.size(); i++) {
            p.helpers[i] = std::min({room[i], left, (int) std::floor((double) away * room[i] / phones)});
            left -= p.helpers[i];
        }
        // Rounding leftovers: whoever has least first, so every phone gets some.
        while (left > 0) {
            int best = -1;
            for (size_t i = 0; i < room.size(); i++) {
                if (p.helpers[i] < room[i] && (best < 0 || p.helpers[i] < p.helpers[(size_t) best])) best = (int) i;
            }
            p.helpers[(size_t) best]++;
            left--;
        }
    } else {
        // Every phone adds waiting time, so use as few as possible: the roomiest first.
        std::vector<size_t> order(room.size());
        for (size_t i = 0; i < order.size(); i++) order[i] = i;
        std::stable_sort(order.begin(), order.end(), [&](size_t a, size_t b) { return room[a] > room[b]; });
        int left = away;
        for (size_t i : order) {
            p.helpers[i] = std::min(room[i], left);
            left -= p.helpers[i];
        }
    }
    p.local = m.layers - away;
    return p;
}

// ── Loading ────────────────────────────────────────────────────────────

Engine::Engine(int threads, bool cpu_only) : threads_(threads), cpu_only_(cpu_only) {
    llama_backend_init();
    llama_log_set([](ggml_log_level level, const char * text, void *) {
        if (level == GGML_LOG_LEVEL_ERROR) std::fputs(text, stderr);
    }, nullptr);
}

void Engine::unload() {
    if (eyes_) mtmd_free(eyes_);
    eyes_ = nullptr;
    if (ctx_) llama_free(ctx_);
    if (model_) llama_model_free(model_);
    ctx_ = nullptr;
    model_ = nullptr;
    cached_.clear();
    path_.clear();
    helpers.clear();
    plan = {};
}

std::string Engine::lost() const {
    for (size_t i = 0; i < helpers.size(); i++) {
        const auto e = helpers[i].endpoint();
        if (plan.helpers[i] > 0 && ggml_backend_rpc_connection_rtt_us(e.c_str()) < 0) return e;
    }
    return {};
}

void Engine::load(const std::string & path, const std::vector<Helper> & with, bool share, std::function<void(float)> progress) {
    unload();
    ModelNeeds needs;
    if (!read_needs(path, needs)) throw std::runtime_error("This model file can't be read. Delete it and download it again.");
    const Plan p = plan_layers(needs, local_mb(), with, share);
    if (!p.error.empty()) throw std::runtime_error(p.error);

    // The first layers stay here (on a Mac: on its GPU), the phones follow.
    ggml_backend_dev_t gpu = nullptr;
    if (!cpu_only_) {
        for (size_t i = 0; i < ggml_backend_dev_count() && !gpu; i++) {
            ggml_backend_dev_t d = ggml_backend_dev_get(i);
            const auto type = ggml_backend_dev_type(d);
            const bool phone = std::strncmp(ggml_backend_dev_name(d), "RPC", 3) == 0;
            if (!phone && (type == GGML_BACKEND_DEVICE_TYPE_GPU || type == GGML_BACKEND_DEVICE_TYPE_IGPU)) gpu = d;
        }
    }
    std::vector<ggml_backend_dev_t> devices;
    std::vector<float> split(llama_max_devices(), 0.0f);
    auto give = [&](ggml_backend_dev_t d, float layers) {
        if (devices.size() >= split.size()) throw std::runtime_error("Too many helpers.");
        split[devices.size()] = layers;
        devices.push_back(d);
    };
    if (gpu && p.local > 0) give(gpu, (float) p.local);
    int away = 0;
    for (size_t i = 0; i < with.size(); i++) {
        if (p.helpers[i] == 0) continue;
        const std::string e = with[i].endpoint();
        ggml_backend_reg_t reg = ggml_backend_rpc_add_server(e.c_str());
        if (!reg || ggml_backend_reg_dev_count(reg) == 0) {
            throw HelperLost{e, true};
        }
        {
            // One list for all engines: they may load at the same time.
            static std::mutex one;
            static std::vector<std::string> registered;
            std::lock_guard<std::mutex> l(one);
            if (std::find(registered.begin(), registered.end(), e) == registered.end()) {
                ggml_backend_register(reg);
                registered.push_back(e);
            }
        }
        give(ggml_backend_reg_dev_get(reg, 0), (float) p.helpers[i]);
        away += p.helpers[i];
    }
    if (!devices.empty()) split[devices.size() - 1] += 1;  // the output step counts as a layer

    // The words' tables stay here: their results are large and would cross Wi-Fi for every word.
    ggml_backend_dev_t cpu = ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_CPU);
    llama_model_tensor_buft_override keep[3] = {};
    if (gpu && p.local > 0) {
        keep[0] = {"^token_embd\\.weight$", ggml_backend_dev_buffer_type(cpu)};
        keep[1] = {"^output\\.weight$", ggml_backend_dev_buffer_type(gpu)};
    } else {
        keep[0] = {"^(output|token_embd)\\.weight$", ggml_backend_dev_buffer_type(cpu)};
    }

    auto mp = llama_model_default_params();
    devices.push_back(nullptr);
    mp.devices = devices.data();
    mp.tensor_split = split.data();
    mp.n_gpu_layers = devices.size() == 1 ? 0 : (gpu && p.local > 0) ? needs.layers + 1 : away + 1;
    if (away > 0) mp.tensor_buft_overrides = keep;
    mp.progress_callback = [](float f, void * u) {
        (*static_cast<std::function<void(float)> *>(u))(f);
        return true;
    };
    mp.progress_callback_user_data = &progress;
    model_ = llama_model_load_from_file(path.c_str(), mp);
    plan = p;
    helpers = with;
    const std::string gone = lost();
    if (!gone.empty()) {
        unload();
        throw HelperLost{gone};
    }
    if (!model_) {
        unload();
        throw std::runtime_error("The model couldn't be loaded. There may not be enough free memory.");
    }
    path_ = path;

    auto cp = llama_context_default_params();
    cp.n_ctx = (uint32_t) std::min(kContext, llama_model_n_ctx_train(model_));
    cp.n_threads = cp.n_threads_batch = threads_;
    ctx_ = llama_init_from_model(model_, cp);
    if (!ctx_) {
        const std::string left = lost();
        unload();
        if (!left.empty()) throw HelperLost{left};
        throw std::runtime_error("There isn't enough free memory for this model.");
    }
}

// ── Replying ───────────────────────────────────────────────────────────

/// The formats of Gemma 4 and Apertus, which llama.cpp's built-in list doesn't have; "" for other models.
static std::string newer_format(const char * tmpl, const std::vector<ChatTurn> & turns) {
    const std::string own = tmpl ? tmpl : "";
    std::string out;
    if (own.find("<|turn>") != std::string::npos) {
        for (const auto & t : turns) out += "<|turn>" + (t.role == "assistant" ? "model" : t.role) + "\n" + t.content + "<turn|>\n";
        return out + "<|turn>model\n";
    }
    if (own.find("<|developer_start|>") != std::string::npos) {
        std::string rules;
        for (const auto & t : turns) {
            if (t.role == "system") rules += (rules.empty() ? "" : "\n\n") + t.content;
            else out += "<|" + t.role + "_start|>" + t.content + "<|" + t.role + "_end|>";
        }
        return "<|system_start|>" + (rules.empty() ? "You are a helpful assistant." : rules) +
               "<|system_end|><|developer_start|>Deliberation: disabled\nTool Capabilities: disabled<|developer_end|>" + out + "<|assistant_start|>";
    }
    return "";
}

static std::string prompt_for(const llama_model * model, const std::vector<ChatTurn> & turns) {
    std::vector<llama_chat_message> chat;
    size_t size = 512;
    for (const auto & t : turns) {
        chat.push_back({t.role.c_str(), t.content.c_str()});
        size += t.content.size() * 2 + 64;
    }
    const char * own = llama_model_chat_template(model, nullptr);
    const std::string newer = newer_format(own, turns);
    if (!newer.empty()) return newer;
    // Qwen3.5 would think out loud for minutes on small devices; an empty thought makes it answer.
    char arch[32] = "";
    llama_model_meta_val_str(model, "general.architecture", arch, sizeof(arch));
    const std::string begun = std::string(arch) == "qwen35" ? "<think>\n\n</think>\n\n" : "";
    std::string out(size, '\0');
    for (const char * tmpl : {own ? own : "chatml", "chatml"}) {  // chatml: what most models understand
        int n = llama_chat_apply_template(tmpl, chat.data(), chat.size(), true, out.data(), (int) out.size());
        if (n > (int) out.size()) {
            out.resize((size_t) n);
            n = llama_chat_apply_template(tmpl, chat.data(), chat.size(), true, out.data(), (int) out.size());
        }
        if (n >= 0) return out.substr(0, (size_t) n) + begun;
    }
    throw std::runtime_error("This model's chat format isn't supported.");
}

/// Bytes at the end that are the start of an unfinished character.
static size_t unfinished(const std::string & s) {
    for (size_t back = 1; back <= 3 && back <= s.size(); back++) {
        const unsigned char c = (unsigned char) s[s.size() - back];
        if ((c & 0xC0) == 0x80) continue;
        const size_t need = c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1;
        return need > back ? back : 0;
    }
    return 0;
}

/// Splits "<think>…</think>answer" as it comes in.
class ThinkSplitter {
public:
    explicit ThinkSplitter(const std::function<bool(const std::string &, bool)> & out) : out_(out) {}
    bool add(const std::string & piece, bool last = false) {
        held_ += piece;
        if (mode_ == START) {
            const size_t from = held_.find_first_not_of(" \n\r\t");
            // Some models start with the end of thoughts they didn't have.
            const std::string end = from == std::string::npos ? "" : held_.substr(from, 8);
            if (end == "</think>") {
                held_.erase(0, from + 8);
                mode_ = AFTER;
                return add("", last);
            }
            if (!last && end.size() > 1 && std::string("</think>").rfind(end, 0) == 0) return true;
            const std::string head = from == std::string::npos ? "" : held_.substr(from, 7);
            if (head == "<think>") {
                held_.erase(0, from + 7);
                mode_ = THINKING;
            } else if (last || (!head.empty() && std::string("<think>").rfind(head, 0) != 0)) {
                mode_ = ANSWER;
            } else {
                return true;
            }
        }
        if (mode_ == THINKING) {
            const size_t end = held_.find("</think>");
            if (end != std::string::npos) {
                const std::string t = held_.substr(0, end);
                held_.erase(0, end + 8);
                mode_ = AFTER;
                if (!t.empty() && !out_(t, true)) return false;
            } else {
                const size_t keep = last ? 0 : std::max<size_t>(7, 0);
                return held_.size() <= keep || send(held_.size() - keep, true);
            }
        }
        if (mode_ == AFTER) {
            const size_t from = held_.find_first_not_of(" \n\r\t");
            if (from == std::string::npos) return true;
            held_.erase(0, from);
            mode_ = ANSWER;
        }
        return held_.empty() || send(held_.size() - (last ? 0 : unfinished(held_)), false);
    }

private:
    bool send(size_t n, bool thinking) {
        std::string t = held_.substr(0, n);
        if (thinking) t.resize(t.size() - unfinished(t));
        held_.erase(0, t.size());
        return t.empty() || out_(t, thinking);
    }
    enum { START, THINKING, AFTER, ANSWER } mode_ = START;
    std::string held_;
    const std::function<bool(const std::string &, bool)> & out_;
};

const char * picture_marker() { return mtmd_default_marker(); }

std::string eyes_for(const std::string & model_path) {
    const auto p = std::filesystem::u8path(model_path);
    return (p.parent_path() / std::filesystem::u8path("mmproj-" + p.filename().u8string())).u8string();
}

/// Reads a prompt with pictures into the empty context; returns its length in tokens.
int Engine::read_pictures(const ChatRequest & r, const std::string & prompt) {
    if (!eyes_) {
        const std::string file = eyes_for(path_);
        std::error_code ec;
        if (!std::filesystem::exists(std::filesystem::u8path(file), ec)) {
            throw std::runtime_error("This model can't see pictures. Download the picture reader under This computer.");
        }
        auto params = mtmd_context_params_default();
        params.use_gpu = !cpu_only_;
        params.n_threads = threads_;
        params.print_timings = false;
        params.warmup = false;
        mtmd_helper_log_set([](ggml_log_level level, const char * text, void *) {
            if (level == GGML_LOG_LEVEL_ERROR) std::fputs(text, stderr);
        }, nullptr);
        eyes_ = mtmd_init_from_file(file.c_str(), model_, params);
        if (!eyes_ || !mtmd_support_vision(eyes_)) throw std::runtime_error("The picture reader can't be opened. Delete it and download it again.");
    }
    std::vector<mtmd_bitmap *> pictures;
    std::unique_ptr<mtmd_input_chunks, decltype(&mtmd_input_chunks_free)> chunks(mtmd_input_chunks_init(), mtmd_input_chunks_free);
    struct Free {
        std::vector<mtmd_bitmap *> & list;
        ~Free() { for (auto * b : list) mtmd_bitmap_free(b); }
    } free_pictures{pictures};
    for (const auto & p : r.pictures) {
        const auto made = mtmd_helper_bitmap_init_from_buf(eyes_, (const unsigned char *) p.data(), p.size(), false, mtmd_helper_init_opt_default());
        if (!made.bitmap) throw std::runtime_error("The picture couldn't be opened.");
        pictures.push_back(made.bitmap);
    }
    mtmd_input_text text{};
    text.text = prompt.c_str();
    text.text_len = prompt.size();
    text.add_special = true;
    text.parse_special = true;
    std::vector<const mtmd_bitmap *> list(pictures.begin(), pictures.end());
    if (mtmd_tokenize(eyes_, chunks.get(), &text, list.data(), list.size()) != 0) throw std::runtime_error("The picture couldn't be read.");
    const int size = (int) mtmd_helper_get_n_tokens(chunks.get());
    if (size > (int) llama_n_ctx(ctx_) - 64) throw std::runtime_error("The picture and the chat are too long for the model together. Start a new chat.");
    llama_pos end = 0;
    if (mtmd_helper_eval_chunks(eyes_, ctx_, chunks.get(), 0, 0, (int) llama_n_batch(ctx_), true, &end) != 0) {
        llama_memory_clear(llama_get_memory(ctx_), true);
        throw std::runtime_error("The model stopped working on this picture. Try again.");
    }
    return size;
}

ChatResult Engine::chat(const ChatRequest & r, std::vector<int> & said, const std::function<bool(const std::string &, bool)> & text) {
    const llama_vocab * vocab = llama_model_get_vocab(model_);
    const std::string prompt = prompt_for(model_, r.messages);
    std::vector<llama_token> tokens(prompt.size() + 16);
    const bool seeing = !r.pictures.empty();
    int n = llama_tokenize(vocab, prompt.c_str(), (int) prompt.size(), tokens.data(), (int) tokens.size(), true, true);
    if (n <= 0) throw std::runtime_error("The message couldn't be read by this model.");
    tokens.resize((size_t) n);
    const int size = (int) llama_n_ctx(ctx_);
    if (n > size - 32) throw std::runtime_error("This chat is too long for the model. Start a new chat.");

    std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)> sampler(
        llama_sampler_chain_init(llama_sampler_chain_default_params()), llama_sampler_free);
    if (!r.grammar.empty()) {
        llama_sampler * g = llama_sampler_init_grammar(vocab, r.grammar.c_str(), "root");
        if (!g) throw std::runtime_error("The grammar isn't valid.");
        llama_sampler_chain_add(sampler.get(), g);
    }
    if (r.temperature <= 0) {
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_greedy());
    } else {
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_top_k(40));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), 64, 1.05f, 0, 0));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_top_p(0.95f, 1));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_min_p(0.05f, 1));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_temp(r.temperature));
        llama_sampler_chain_add(sampler.get(), llama_sampler_init_dist(LLAMA_DEFAULT_SEED));
    }

    // Carrying on: what was said is part of what the model reads, and of what the grammar has seen.
    const int before = (int) said.size();
    for (const int t : said) llama_sampler_accept(sampler.get(), t);

    ChatResult out;
    out.prompt_tokens = n;
    out.reply_tokens = before;
    auto decode = [&](llama_token * t, int count) {
        const int failed = llama_decode(ctx_, llama_batch_get_one(t, count));
        if (!failed) llama_synchronize(ctx_);
        // Without a helper the results are zeros, so check before using them.
        const std::string gone = lost();
        if (!gone.empty()) throw HelperLost{gone};
        if (failed) {
            cached_.clear();
            llama_memory_clear(llama_get_memory(ctx_), true);
            throw std::runtime_error("The model stopped working on this message. Try again.");
        }
    };

    // Earlier messages were read last time; only read what's new.
    size_t same = 0;
    if (seeing) {
        // What a picture leaves behind can't be compared, so nothing is kept before or after it.
        if (!text("", false)) return out;
        cached_.clear();
        llama_memory_clear(llama_get_memory(ctx_), true);
        n = out.prompt_tokens = read_pictures(r, prompt);
        const std::string gone = lost();
        if (!gone.empty()) throw HelperLost{gone};
        tokens.clear();
    }
    tokens.insert(tokens.end(), said.begin(), said.end());
    while (same < cached_.size() && same + 1 < tokens.size() && cached_[same] == tokens[same]) same++;
    if (!seeing && !llama_memory_seq_rm(llama_get_memory(ctx_), 0, (llama_pos) same, -1)) {
        llama_memory_clear(llama_get_memory(ctx_), true);
        same = 0;
    }
    cached_.resize(same);
    // Goes through the earlier words once more without showing them, to know whether it was thinking.
    bool quiet = true;
    const std::function<bool(const std::string &, bool)> show = [&](const std::string & t, bool thinking) { return quiet || text(t, thinking); };
    ThinkSplitter words(show);
    const auto piece_of = [&](llama_token t) {
        char piece[256];
        return std::string(piece, (size_t) std::max(0, llama_token_to_piece(vocab, t, piece, sizeof(piece), 0, false)));
    };
    for (const int t : said) words.add(piece_of(t));
    quiet = false;
    const int batch = (int) llama_n_batch(ctx_);
    for (size_t at = same; at < tokens.size();) {
        const int count = std::min(std::min(batch, 256), (int) (tokens.size() - at));
        if (!text("", false)) return out;  // stopped while still reading
        decode(tokens.data() + at, count);
        cached_.insert(cached_.end(), tokens.begin() + (long) at, tokens.begin() + (long) at + count);
        at += (size_t) count;
    }
    if (seeing) cached_.clear();

    const int limit = std::min(r.max_tokens, size - n - 1);
    const auto t0 = std::chrono::steady_clock::now();
    for (;;) {
        llama_token token = llama_sampler_sample(sampler.get(), ctx_, -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        if (out.reply_tokens >= limit) {
            out.cut_off = true;
            break;
        }
        out.reply_tokens++;
        said.push_back(token);
        if (!words.add(piece_of(token))) return out;
        decode(&token, 1);
        if (!seeing) cached_.push_back(token);
        const double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        if (s > 0) out.tokens_per_second = (out.reply_tokens - before) / s;
    }
    words.add("", true);
    return out;
}
