#pragma once
// Where the layers of a shared model go. Used by the Android app (jni_wrapper.cpp)
// and Thingkin Helper (engine.cpp), so both decide the same way.
//
// Writing one word takes the sum of each device's work on its layers, plus a wait
// for every helper that has any. So: measure how fast each device reads weights and
// how long an exchange with it takes, then pick the split with the smallest sum that
// fits in memory. The wait is per helper, however few layers it has, so a helper can
// cost more than it brings.
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <limits>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#include "ggml-alloc.h"
#include "ggml-backend.h"
#include "ggml.h"
#include "gguf.h"

namespace placement {

// ── What a model needs ─────────────────────────────────────────────────

struct Needs {
    int layers = 0;
    double layer_mb = 0;  // weights and chat memory per layer
    double fixed_mb = 0;  // what always stays on the main device
    double read_mb = 0;   // weights read per layer for one word
};

/// Reads a model file's header. `context`: words the chat may have.
inline bool read_needs(const std::string & path, int context, Needs & out) {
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
    double outside = 0, inside = 0, experts = 0;  // MB of weights
    for (int64_t i = 0; i < gguf_get_n_tensors(g.get()); i++) {
        const char * name = gguf_get_tensor_name(g.get(), i);
        const double size = gguf_get_tensor_size(g.get(), i) / 1048576.0;
        (std::strncmp(name, "blk.", 4) == 0 ? inside : outside) += size;
        if (std::strstr(name, "_exps")) experts += size;
    }
    const double heads = std::max(1.0, number(".attention.head_count", 1));
    const double head = number(".attention.key_length", number(".embedding_length", 0) / heads);
    const double words = std::min<double>(context, number(".context_length", context));
    const double chat = words * 2 * 2 * head * number(".attention.head_count_kv", heads) / 1048576.0;  // 16-bit keys and values
    out.layer_mb = inside / out.layers + chat;
    out.fixed_mb = outside + 400;
    // A mixture of experts only reads the few it picks.
    const double count = number(".expert_count", 0);
    const double used = count > 0 ? std::min(1.0, number(".expert_used_count", count) / count) : 1.0;
    out.read_mb = (inside - experts * (1 - used)) / out.layers;
    return true;
}

/// Layers that fit on the main device, and on a helper that says it has `ram_mb` free.
inline int room_here(const Needs & m, double local_mb) {
    return std::clamp((int) std::floor((local_mb - m.fixed_mb) / m.layer_mb), 0, m.layers);
}
inline int room_on(const Needs & m, double ram_mb) {
    // One that didn't say gets a small part. Some of its memory goes to the work itself.
    return std::clamp((int) std::floor(((ram_mb > 0 ? ram_mb : 1024) * 0.85 - 150) / m.layer_mb), 0, m.layers);
}

// ── The split ──────────────────────────────────────────────────────────

struct Device {
    int room = 0;         // layers it can hold
    double layer_ms = 0;  // its work on one layer, per word
    double wait_ms = 0;   // added to every word if it has any layers; 0 for the main device
};

/// Layers per device with the least time per word, or empty if they don't fit.
/// Exact: best[n] is the least time for n layers on the devices looked at so far.
inline std::vector<int> fastest(int layers, const std::vector<Device> & devices) {
    const double never = std::numeric_limits<double>::infinity();
    std::vector<double> best((size_t) layers + 1, never);
    best[0] = 0;
    std::vector<std::vector<int>> took;
    for (const auto & d : devices) {
        std::vector<double> next = best;
        std::vector<int> n_here((size_t) layers + 1, 0);
        for (int n = 1; n <= layers; n++) {
            for (int k = 1; k <= std::min(n, d.room); k++) {
                const double t = best[(size_t) (n - k)] + d.wait_ms + k * d.layer_ms;
                if (t < next[(size_t) n] - 1e-9) {
                    next[(size_t) n] = t;
                    n_here[(size_t) n] = k;
                }
            }
        }
        best = std::move(next);
        took.push_back(std::move(n_here));
    }
    if (best[(size_t) layers] == never) return {};
    std::vector<int> out(devices.size(), 0);
    int left = layers;
    for (size_t i = devices.size(); i-- > 0;) {
        out[i] = took[i][(size_t) left];
        left -= out[i];
    }
    return out;
}

inline double word_ms(const std::vector<Device> & devices, const std::vector<int> & layers) {
    double t = 0;
    for (size_t i = 0; i < devices.size(); i++) {
        if (layers[i] > 0) t += devices[i].wait_ms + layers[i] * devices[i].layer_ms;
    }
    return t;
}

// ── Measuring ──────────────────────────────────────────────────────────

struct Speed {
    double mb_per_ms = 0;  // weights worked through while writing
    double wait_ms = 0;    // sending one word's numbers there and back, without the work
    bool ok() const { return mb_per_ms > 0 && std::isfinite(mb_per_ms) && std::isfinite(wait_ms); }
};

/// Times a device on what writing a word asks of it: multiplying 4-bit weights with
/// one word's numbers. The weights are made up on the device itself, so only a few KB
/// cross the network. Takes about half a second; an empty Speed if it can't be done.
/// `endpoint`: the helper's address, or "" for the main device.
inline Speed measure(const std::string & endpoint, ggml_backend_dev_t dev, int threads) {
    using Clock = std::chrono::steady_clock;
    Speed out;
    const int64_t width = 2048, rows = 40960;  // 45 MB: more than processors keep close by
    const int many = 16;  // enough that the work outweighs a few ms more or less on the way
    std::unique_ptr<ggml_backend, decltype(&ggml_backend_free)> backend(ggml_backend_dev_init(dev, nullptr), ggml_backend_free);
    if (!backend) return out;
    if (threads > 0) {
        using set_threads = void (*)(ggml_backend_t, int);
        auto set = reinterpret_cast<set_threads>(
            ggml_backend_reg_get_proc_address(ggml_backend_dev_backend_reg(dev), "ggml_backend_set_n_threads"));
        if (set) set(backend.get(), threads);
    }
    ggml_init_params params = {ggml_tensor_overhead() * 32 + 2 * ggml_graph_overhead_custom(64, false), nullptr, true};
    std::unique_ptr<ggml_context, decltype(&ggml_free)> ctx(ggml_init(params), ggml_free);
    if (!ctx) return out;
    ggml_tensor * weights = ggml_new_tensor_2d(ctx.get(), GGML_TYPE_Q4_K, width, rows);
    ggml_tensor * word = ggml_new_tensor_1d(ctx.get(), GGML_TYPE_F32, width);
    ggml_cgraph * once = ggml_new_graph_custom(ctx.get(), 64, false);
    ggml_cgraph * often = ggml_new_graph_custom(ctx.get(), 64, false);
    ggml_tensor * first = ggml_mul_mat(ctx.get(), weights, word);
    ggml_tensor * last = first;
    ggml_build_forward_expand(once, first);
    for (int i = 0; i < many; i++) ggml_build_forward_expand(often, last = ggml_mul_mat(ctx.get(), weights, word));
    std::unique_ptr<ggml_backend_buffer, decltype(&ggml_backend_buffer_free)> buffer(
        ggml_backend_alloc_ctx_tensors(ctx.get(), backend.get()), ggml_backend_buffer_free);
    if (!buffer) return out;
    ggml_backend_buffer_clear(buffer.get(), 0x11);  // small ordinary numbers

    std::vector<float> in((size_t) width, 0.5f), back((size_t) width);
    auto time = [&](ggml_cgraph * graph, ggml_tensor * result) {
        const auto start = Clock::now();
        ggml_backend_tensor_set(word, in.data(), 0, in.size() * sizeof(float));
        if (ggml_backend_graph_compute(backend.get(), graph) != GGML_STATUS_SUCCESS) return -1.0;
        ggml_backend_tensor_get(result, back.data(), 0, back.size() * sizeof(float));
        return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
    };
    // Processors and radios need a moment to wake up.
    if (time(often, last) < 0) return out;
    std::vector<double> one, more;
    for (int i = 0; i < 5; i++) {
        one.push_back(time(once, first));
        more.push_back(time(often, last));
        if (one.back() < 0 || more.back() < 0) return out;
    }
    // A helper that left answers at once, with zeros.
    if (!endpoint.empty()) {
        using rtt_fn = int64_t (*)(const char *);
        auto rtt = reinterpret_cast<rtt_fn>(
            ggml_backend_reg_get_proc_address(ggml_backend_dev_backend_reg(dev), "ggml_backend_rpc_connection_rtt_us"));
        if (!rtt || rtt(endpoint.c_str()) < 0) return out;
    }
    std::sort(one.begin(), one.end());
    std::sort(more.begin(), more.end());
    // The difference has the same trip in both, which leaves the work.
    // Too fast to tell from the noise still means fast: at most 1000 MB per ms.
    const double mb = ggml_nbytes(weights) / 1048576.0;
    const double work = std::max(mb / 1000, (more[1] - one[1]) / (many - 1));
    out.mb_per_ms = mb / work;
    out.wait_ms = std::max(0.0, one[one.size() / 2] - work);
    return out;
}

/// The same, remembered for ten minutes so that loading again is quick.
inline Speed measured(const std::string & endpoint, ggml_backend_dev_t dev, int threads) {
    using Clock = std::chrono::steady_clock;
    struct Known {
        Speed speed;
        Clock::time_point at;
    };
    static std::mutex one;
    static std::map<std::string, Known> known;
    const std::string id = endpoint + "/" + std::to_string(threads);
    {
        std::lock_guard<std::mutex> l(one);
        const auto it = known.find(id);
        if (it != known.end() && Clock::now() - it->second.at < std::chrono::minutes(10)) return it->second.speed;
    }
    const Speed s = measure(endpoint, dev, threads);
    std::lock_guard<std::mutex> l(one);
    if (s.ok()) known[id] = {s, Clock::now()};
    return s;
}

}  // namespace placement
