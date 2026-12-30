// The "main computer" side. It listens on 127.0.0.1 only, and only answers the
// Crewbit website and programs on this computer. Phones can't reach it; they
// report in on their own port, with the secret from the code they scanned.
#include "httplib.h"
// (httplib first: on Windows it has to come before windows.h)
#include "engine.h"
#include "finder.h"
#include "health.h"
#include "host.h"
#include "net.h"
#include "process.h"
#include "sock.h"
#include "sync.h"

#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <cstring>
#include <cstdio>
#include <fstream>
#include <map>
#include <memory>
#include <mutex>
#include <random>
#include <regex>
#include <set>
#include <thread>

using json = nlohmann::json;
using Clock = std::chrono::steady_clock;
namespace fs = std::filesystem;

static std::string from_base64(const std::string & s, size_t from) {
    std::string out;
    out.reserve((s.size() - from) * 3 / 4);
    unsigned bits = 0;
    int have = 0;
    for (size_t i = from; i < s.size(); i++) {
        const char c = s[i];
        const int v = c >= 'A' && c <= 'Z' ? c - 'A' : c >= 'a' && c <= 'z' ? c - 'a' + 26 : c >= '0' && c <= '9' ? c - '0' + 52 : c == '+' ? 62 : c == '/' ? 63 : -1;
        if (v < 0) continue;
        bits = (bits << 6 | (unsigned) v) & 0xFFFFFF;
        have += 6;
        if (have >= 8) out += (char) (bits >> (have -= 8) & 0xFF);
    }
    return out;
}

static std::string dump(const json & j) { return j.dump(-1, ' ', false, json::error_handler_t::replace); }

struct Seen {
    double ms = -1;
    bool checked = false;
};

/// A whole copy of a model on one helper, for replies while this computer is busy with another.
struct Copy {
    Engine engine;
    std::mutex work;  // one load or reply at a time
    std::string refused;  // a model it couldn't take
    // Guarded by the host's m:
    bool busy = false, ready = false, retry = false;  // retry: the user loads again, so forget `refused`
    double speed = 0;
    // Its layers are all away; the little that is left here must not hold up the model here.
    Copy(int threads, bool cpu_only) : engine(threads > 0 ? std::min(threads, 2) : 2, cpu_only) { engine.most_mb = 1; }
};

struct Host {
    HostOptions o;
    Engine engine;
    SyncBoxes sync;
    std::mutex work;  // one load or reply at a time on this computer

    std::mutex m;  // guards everything below
    std::string token;
    std::vector<Helper> helpers;
    std::set<std::string> removed;  // ids the user removed; they'd add themselves back
    /// Every reply uses the phones too. Otherwise they only hold part of a model that doesn't
    /// fit here, and those with room for a whole one answer at the same time as this computer.
    bool share = false;
    std::map<std::string, std::unique_ptr<Copy>> copies;  // by endpoint; never removed
    std::map<std::string, ModelNeeds> needs;  // by file
    bool spreading = false;  // the model here is being shared, so the phones' memory is needed for that
    std::string model;
    std::map<std::string, Seen> seen;  // by endpoint
    std::string state = "idle", error;
    float progress = 0;
    double speed = 0;
    bool busy = false;
    json split = json::array();
    std::set<std::string> holding;  // endpoints with part of the model
    std::string hello_error;
    std::string notice;  // what happened to a helper lately, for the user
    Health health;       // by key_of()
    std::map<std::string, Clock::time_point> answered;  // by key_of(), its last sign of life
    std::vector<Helper> left_out;  // of the loaded model
    Clock::time_point asked{};     // when those were last asked whether they're back
    Clock::time_point watched{};  // when the website last looked

    struct {
        std::string file, error;
        double total = 0;
        bool active = false, cancel = false;
    } download;

    explicit Host(const HostOptions & opts) : o(opts), engine(opts.threads, opts.cpu_only), sync(opts.dir / "sync") { engine.most_mb = opts.memory_mb; }

    // ── Settings ──────────────────────────────────────────────────────

    fs::path settings_file() const { return o.dir / "main-computer.json"; }

    void restore() {
        std::ifstream f(settings_file());
        const json j = json::parse(f, nullptr, false);
        if (j.is_object()) {
            token = j.value("token", "");
            share = j.value("spread", false);
            model = j.value("model", "");
            for (const auto & h : j.value("helpers", json::array())) {
                helpers.push_back({h.value("name", ""), h.value("host", ""), h.value("id", ""), h.value("port", 50052), h.value("ramMb", 0.0)});
            }
        }
        if (token.size() < 8) {
            std::random_device rd;
            token.clear();
            for (int i = 0; i < 10; i++) token += "abcdefghjkmnpqrstuvwxyz23456789"[rd() % 31];
        }
    }

    void save() {  // with m held
        json list = json::array();
        for (const auto & h : helpers) list.push_back({{"name", h.name}, {"host", h.host}, {"id", h.id}, {"port", h.port}, {"ramMb", h.ram_mb}});
        std::error_code ec;
        fs::create_directories(o.dir, ec);
        std::ofstream(settings_file()) << dump({{"token", token}, {"spread", share}, {"model", model}, {"helpers", list}});
    }

    // ── Helpers ───────────────────────────────────────────────────────

    /// Adds a helper, or updates the one with the same id or address. With m held.
    void put(Helper h) {
        for (auto & x : helpers) {
            if (!(h.id.empty() ? x.endpoint() == h.endpoint() : x.id == h.id || x.endpoint() == h.endpoint())) continue;
            // What it reports while holding part of the model is only what's left over.
            if (holding.count(x.endpoint()) || (copies.count(x.endpoint()) && copies[x.endpoint()]->ready) || h.ram_mb <= 0) h.ram_mb = x.ram_mb;
            const bool same = x.host == h.host && x.port == h.port && x.id == h.id && x.name == h.name;
            x = h;
            if (!same) save();
            return;
        }
        helpers.push_back(h);
        save();
    }

    std::vector<Helper> current() {
        std::lock_guard<std::mutex> l(m);
        return helpers;
    }

    static std::string key_of(const Helper & h) { return h.id.empty() ? h.endpoint() : h.id; }
    static double seconds() { return std::chrono::duration<double>(Clock::now().time_since_epoch()).count(); }
    static std::string names(const std::vector<Helper> & list) {
        std::string out;
        for (size_t i = 0; i < list.size(); i++) out += (i == 0 ? "" : i + 1 == list.size() ? " and " : ", ") + list[i].name;
        return out;
    }

    /// Notes that a helper left while it was needed.
    void left(const HelperLost & l_) {
        std::lock_guard<std::mutex> l(m);
        for (const auto & h : helpers) {
            if (h.endpoint() != l_.endpoint) continue;
            health.failed(key_of(h), seconds(), l_.busy);
            notice = h.name + (l_.busy ? " didn't take its part; it may be helping another device." : " left while it was needed.");
            if (health.resting(key_of(h), seconds())) notice += " It sits out for a while. Load the model again to use it now.";
        }
    }

    /// Asks every helper for a sign of life; returns those that answered.
    std::vector<Helper> answering() {
        const auto all = current();
        std::vector<double> ms(all.size(), -1);
        std::vector<std::thread> asks;
        for (size_t i = 0; i < all.size(); i++) asks.emplace_back([&, i] { ms[i] = probe_ms(all[i].host, all[i].port, 2000); });
        for (auto & t : asks) t.join();
        std::vector<Helper> ok;
        std::lock_guard<std::mutex> l(m);
        for (size_t i = 0; i < all.size(); i++) {
            seen[all[i].endpoint()] = {ms[i], true};
            if (ms[i] < 0) continue;
            ok.push_back(all[i]);
            answered[key_of(all[i])] = Clock::now();
        }
        return ok;
    }

    /// Like answering(), but looks for missing ones at a new address first.
    std::vector<Helper> reachable() {
        auto ok = answering();
        if (ok.size() == current().size()) return ok;
        bool moved = false;
        for (const auto & p : find_peers(3000)) {
            std::lock_guard<std::mutex> l(m);
            for (auto & h : helpers) {
                if (h.id.empty() || h.id != p.id || (h.host == p.host && h.port == p.port)) continue;
                h.host = p.host;
                h.port = p.port;
                moved = true;
            }
            if (moved) save();
        }
        return moved ? answering() : ok;
    }

    /// Phones that scanned the code say hello here every few seconds: one line of JSON.
    void listen_for_phones() {
        sock_t s;
        // Keep trying: the port may be free again once another program closes.
        while ((s = open_hello_port()) == kNoSock) std::this_thread::sleep_for(std::chrono::seconds(3));
        for (;;) {
            sockaddr_in from{};
            socklen_t len = sizeof(from);
            sock_t c = accept(s, (sockaddr *) &from, &len);
            if (c == kNoSock) {
                std::this_thread::sleep_for(std::chrono::milliseconds(200));
                continue;
            }
            hello(c, from);
            close_sock(c);
        }
    }

    sock_t open_hello_port() {
        sock_t s = socket(AF_INET, SOCK_STREAM, 0);
        int on = 1;
#ifndef _WIN32
        setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
#else
        setsockopt(s, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, (const char *) &on, sizeof(on));
#endif
        sockaddr_in a{};
        a.sin_family = AF_INET;
        a.sin_port = htons((uint16_t) o.hello_port);
        if (s != kNoSock && bind(s, (sockaddr *) &a, sizeof(a)) == 0 && listen(s, 16) == 0) {
            std::lock_guard<std::mutex> l(m);
            hello_error.clear();
            return s;
        }
        const int err = sock_error();
        if (s != kNoSock) close_sock(s);
        const std::string port = "port " + std::to_string(o.hello_port);
        std::lock_guard<std::mutex> l(m);
        hello_error = (port_reserved(err) ? "Windows keeps " + port + " for itself" : "Another program uses " + port) +
                      " (" + std::to_string(err) + "), so scanning the code won't work.";
        return kNoSock;
    }

    void hello(sock_t c, const sockaddr_in & from) {
        set_timeout(c, 1500);
        std::string line;
        const auto end = Clock::now() + std::chrono::seconds(3);
        while (line.size() < 4096 && line.find('\n') == std::string::npos && Clock::now() < end) {
            char buf[1024];
            const int n = (int) recv(c, buf, sizeof(buf), 0);
            if (n <= 0) break;
            line.append(buf, (size_t) n);
        }
        const json j = json::parse(line.substr(0, line.find('\n')), nullptr, false);
        if (!j.is_object()) return;
        try {
            char ip[INET_ADDRSTRLEN] = {};
            inet_ntop(AF_INET, &from.sin_addr, ip, sizeof(ip));
            Helper h{j.value("name", "Phone").substr(0, 60), ip, j.value("id", "").substr(0, 80), j.value("port", 50052), j.value("ramMb", 0.0)};
            if (h.name.rfind("Crewbit ", 0) == 0) h.name = h.name.substr(8);
            if (h.port <= 0 || h.port > 65535) return;
            std::lock_guard<std::mutex> l(m);
            if (j.value("token", "") != token) return;
            if (!removed.count(h.id)) put(h);
        } catch (const json::exception &) {
            return;  // not one of ours
        }
#ifdef MSG_NOSIGNAL
        send(c, "ok\n", 3, MSG_NOSIGNAL);
#else
        send(c, "ok\n", 3, 0);
#endif
    }

    // ── Models ────────────────────────────────────────────────────────

    static bool good_name(const std::string & f) {
        static const std::regex ok("[A-Za-z0-9][A-Za-z0-9._+-]{0,180}\\.gguf");
        return std::regex_match(f, ok);
    }

    json models() const {
        json list = json::array();
        std::error_code ec;
        for (const auto & e : fs::directory_iterator(o.models, ec)) {
            const std::string name = e.path().filename().u8string();
            if (!e.is_regular_file(ec) || !good_name(name) || name.rfind("mmproj-", 0) == 0) continue;
            const fs::path eyes = fs::u8path(eyes_for(e.path().u8string()));
            const bool sees = fs::exists(eyes, ec);
            list.push_back({{"file", name}, {"sizeBytes", (double) e.file_size(ec) + (sees ? (double) fs::file_size(eyes, ec) : 0)}, {"vision", sees}});
        }
        std::sort(list.begin(), list.end(), [](const json & a, const json & b) { return a["file"] < b["file"]; });
        return list;
    }

    fs::path part(const std::string & file) const { return o.models / (file + ".part"); }

    /// Fetches a model with curl, which Windows, macOS and nearly every Linux have. Picks up where it stopped.
    void fetch(const std::string & url, const std::string & file, double total, bool more = false) {
        std::error_code ec;
        std::string problem;
        for (int attempt = 0; attempt < 5; attempt++) {
            Process curl;
            const fs::path log = o.dir / "download.log";
            if (!curl.start({"curl", "--fail", "--location", "--silent", "--show-error", "--proto", "=https", "--proto-redir", "=https",
                             "--connect-timeout", "20", "--speed-limit", "1000", "--speed-time", "60", "--continue-at", "-",
                             "--output", part(file).u8string(), url},
                            log.u8string())) {
                problem = "Downloading needs the program curl. Install it, then try again.";
                break;
            }
            bool stop = false;
            while (curl.running()) {
                {
                    std::lock_guard<std::mutex> l(m);
                    stop = download.cancel;
                }
                if (stop) curl.stop();
                std::this_thread::sleep_for(std::chrono::milliseconds(200));
            }
            if (stop) {
                fs::remove(part(file), ec);
                break;
            }
            const double have = (double) fs::file_size(part(file), ec);
            if (!ec && have == total) {  // also when nothing was left to fetch, which curl calls an error
                fs::rename(part(file), o.models / file, ec);
                problem = ec ? "The model couldn't be saved." : "";
                break;
            }
            if (!ec && have > total) fs::remove(part(file), ec);
            std::ifstream f(log);
            std::string why;
            std::getline(f, why);
            if (curl.code == 22) problem = "Hugging Face didn't give this model: " + why.substr(0, 200);
            else problem = curl.code == 127 ? "Downloading needs the program curl. Install it, then try again."
                                       : "The download stopped" + (why.empty() ? std::string() : " (" + why.substr(0, 200) + ")") + ". Try again to continue it.";
            if (curl.code == 127 || curl.code == 22 || curl.code == 23) break;  // no curl, not there, or disk full
            std::this_thread::sleep_for(std::chrono::seconds(2));
        }
        std::lock_guard<std::mutex> l(m);
        download.active = more && problem.empty() && !download.cancel;
        download.error = problem;
    }

    // ── Running ───────────────────────────────────────────────────────

    /// The helpers to load `file` with: the ones that answer and can be counted on. If the model
    /// doesn't fit on those, also the others, and one that was there a moment ago is waited for.
    std::vector<Helper> choose(const std::string & file, const std::function<bool()> & go_on) {
        ModelNeeds needs;
        const bool known = read_needs((o.models / file).u8string(), needs);
        auto fits = [&](const std::vector<Helper> & with) { return !known || plan_layers(needs, engine.local_mb(), with, true).error.empty(); };
        auto all = reachable();
        const auto end = Clock::now() + std::chrono::seconds(o.wait_s);
        for (;;) {
            std::vector<Helper> steady, missing;
            {
                std::lock_guard<std::mutex> l(m);
                for (const auto & h : all) {
                    if (!health.resting(key_of(h), seconds())) steady.push_back(h);
                }
                for (const auto & h : helpers) {
                    const auto was = answered.find(key_of(h));
                    const bool here = std::any_of(all.begin(), all.end(), [&](const Helper & x) { return key_of(x) == key_of(h); });
                    if (!here && was != answered.end() && Clock::now() - was->second < std::chrono::minutes(10)) missing.push_back(h);
                }
            }
            if (fits(steady)) return steady;
            if (fits(all) || missing.empty() || Clock::now() > end || !go_on()) return all;
            {
                std::lock_guard<std::mutex> l(m);
                notice = "Waiting for " + names(missing) + " to come back.";
            }
            std::this_thread::sleep_for(std::chrono::seconds(1));
            all = reachable();
        }
    }

    /// Gets `file` ready, with the helpers that answer. With `work` held.
    void load(const std::string & file, const std::function<bool()> & go_on = [] { return true; }) {
        {
            std::lock_guard<std::mutex> l(m);
            state = "loading";
            progress = 0;
            error.clear();
            split = json::array();
            holding.clear();
            ModelNeeds it;
            spreading = share || (needs_of(file, it) && !plan_layers(it, engine.local_mb() + freed(), {}, false).error.empty());
        }
        try {
            engine.unload();
            if (spreading) drop_copies();
            std::vector<Helper> with = choose(file, go_on);
            bool spread;
            {
                std::lock_guard<std::mutex> l(m);
                spread = share;
            }
            // One that doesn't take its part is left out, rather than failing the load.
            for (size_t tries = with.size();; tries--) {
                try {
                    engine.load((o.models / file).u8string(), with, spread, [this](float f) {
                        std::lock_guard<std::mutex> l(m);
                        progress = f;
                    });
                    break;
                } catch (const HelperLost & gone) {
                    engine.unload();
                    left(gone);
                    with.erase(std::remove_if(with.begin(), with.end(), [&](const Helper & h) { return h.endpoint() == gone.endpoint; }), with.end());
                    if (tries == 0) throw std::runtime_error("The helpers keep leaving. Check their Wi-Fi, then try again.");
                }
            }
            std::lock_guard<std::mutex> l(m);
            left_out.clear();
            for (const auto & h : helpers) {
                if (std::none_of(with.begin(), with.end(), [&](const Helper & x) { return key_of(x) == key_of(h); })) left_out.push_back(h);
            }
            asked = Clock::now();
            if (left_out.empty() || notice.rfind("Waiting", 0) == 0) notice.clear();
            split.push_back({{"name", o.name}, {"layers", engine.plan.local}});
            for (size_t i = 0; i < with.size(); i++) {
                json part = {{"name", with[i].name}, {"endpoint", with[i].endpoint()}, {"layers", engine.plan.helpers[i]}};
                if (engine.plan.by_speed) part.update({{"layerMs", engine.plan.speeds[i].layer_ms}, {"waitMs", engine.plan.speeds[i].wait_ms}});
                split.push_back(part);
                if (engine.plan.helpers[i] > 0) holding.insert(with[i].endpoint());
            }
            state = "ready";
            model = file;
            spreading = false;
            save();
        } catch (const std::exception & e) {
            engine.unload();
            std::lock_guard<std::mutex> l(m);
            spreading = false;
            state = "error";
            error = e.what();
            throw;
        }
    }

    /// Whether a helper the loaded model does without can take a part again. Asks at most every 20 s.
    bool somebody_back() {
        std::vector<Helper> away;
        {
            std::lock_guard<std::mutex> l(m);
            if (!share || Clock::now() - asked < std::chrono::seconds(20)) return false;
            asked = Clock::now();
            for (const auto & h : left_out) {
                // It may have been removed, or have another address by now.
                for (const auto & x : helpers) {
                    if (key_of(x) == key_of(h) && !health.resting(key_of(x), seconds())) away.push_back(x);
                }
            }
        }
        std::atomic<bool> back{false};
        std::vector<std::thread> asks;
        for (const auto & h : away) asks.emplace_back([&back, h] { if (probe_ms(h.host, h.port, 700) >= 0) back = true; });
        for (auto & t : asks) t.join();
        return back;
    }

    /// The loaded model, or this one if it's another, a helper left or one is back. With `work` held.
    void ready(const std::string & file, const std::function<bool()> & go_on, bool started) {
        if (!engine.loaded() || engine.path() != (o.models / file).u8string() || !engine.lost().empty() || (!started && somebody_back())) load(file, go_on);
    }

    /// What a model needs; its file is only read once. With m held.
    bool needs_of(const std::string & file, ModelNeeds & out) {
        const auto known = needs.find(file);
        if (known != needs.end()) {
            out = known->second;
            return true;
        }
        if (!read_needs((o.models / file).u8string(), out)) return false;
        needs[file] = out;
        return true;
    }

    /// Memory the model here gives back when it's unloaded, in MB.
    double freed() const {
        ModelNeeds had;
        return engine.loaded() && read_needs(engine.path(), had) ? had.fixed_mb + engine.plan.local * had.layer_mb : 0;
    }

    /// Unloads the copies on phones, once their replies are finished. Never with a copy's `work` held.
    void drop_copies(const std::string & only = "") {
        std::vector<Copy *> all;
        {
            std::lock_guard<std::mutex> l(m);
            for (auto & c : copies) all.push_back(c.second.get());
        }
        for (Copy * c : all) {
            std::lock_guard<std::mutex> one(c->work);
            if (!only.empty() && c->engine.path() != only) continue;
            c->engine.unload();
            std::lock_guard<std::mutex> l(m);
            c->ready = false;
        }
    }

    /// The helpers with room for a whole copy of `file` that aren't needed for the model here. With m held.
    std::vector<Helper> able(const std::string & file) {
        std::vector<Helper> out;
        ModelNeeds it;
        if (share || spreading || !needs_of(file, it)) return out;
        for (const auto & h : helpers) {
            if (holding.count(h.endpoint()) || health.resting(key_of(h), seconds())) continue;
            if (h.ram_mb * 0.85 - 150 >= it.layers * it.layer_mb) out.push_back(h);
        }
        return out;
    }

    /// Where a reply is made: on this computer, or on the copy a helper has.
    struct Seat {
        std::unique_lock<std::mutex> hold;
        Copy * copy = nullptr;
        Helper helper;
    };

    /// Waits for a free place, best one that has the model already. Without a hold when stopped.
    Seat sit(const std::string & file, bool only_here, const std::function<bool()> & go_on) {
        const std::string path = (o.models / file).u8string();
        std::map<std::string, Clock::time_point> silent;
        for (;;) {
            Seat here{std::unique_lock<std::mutex>(work, std::try_to_lock)};
            if (here.hold && (only_here || engine.path() == path || !engine.loaded())) return here;
            if (!only_here) {
                std::vector<std::pair<Helper, Copy *>> free;
                {
                    std::lock_guard<std::mutex> l(m);
                    for (const auto & h : able(file)) {
                        auto & c = copies[h.endpoint()];
                        if (!c) c = std::make_unique<Copy>(o.threads, o.cpu_only);
                        free.emplace_back(h, c.get());
                    }
                }
                for (const bool has : {true, false}) {
                    if (!has && here.hold) break;  // loading it here is quicker than over Wi-Fi
                    for (const auto & f : free) {
                        Seat s{std::unique_lock<std::mutex>(f.second->work, std::try_to_lock), f.second, f.first};
                        if (!s.hold) continue;
                        {
                            std::lock_guard<std::mutex> l(m);
                            if (s.copy->retry) s.copy->refused.clear();
                            s.copy->retry = false;
                        }
                        if (s.copy->refused == path || (s.copy->engine.path() == path && s.copy->engine.lost().empty()) != has) continue;
                        auto & quiet = silent[f.first.endpoint()];
                        if (!has && Clock::now() < quiet) continue;
                        if (!has && probe_ms(f.first.host, f.first.port, 700) < 0) {
                            quiet = Clock::now() + std::chrono::seconds(10);
                            continue;
                        }
                        // The model here may have begun to need the phones meanwhile.
                        std::lock_guard<std::mutex> l(m);
                        if (!spreading && !holding.count(f.first.endpoint())) return s;
                    }
                }
            }
            if (here.hold) return here;
            if (!go_on()) return {};
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        }
    }

    ChatResult reply(const std::string & file, const ChatRequest & r, const std::function<bool(const std::string &, bool)> & text) {
        struct Busy {
            Host & h;
            bool & flag;
            Busy(Host & host, bool & f) : h(host), flag(f) { set(true); }
            ~Busy() { set(false); }
            void set(bool on) {
                std::lock_guard<std::mutex> l(h.m);
                flag = on;
            }
        };
        std::vector<int> said;  // so a reply carries on at the same word when a helper leaves
        const auto go_on = [&] { return text("", false); };
        for (int attempt = 0;; attempt++) {
            const Seat seat = sit(file, !r.pictures.empty(), go_on);
            if (!seat.hold) return {};
            Busy mark(*this, seat.copy ? seat.copy->busy : busy);
            if (seat.copy) {
                Copy & c = *seat.copy;
                const std::string path = (o.models / file).u8string();
                try {
                    if (c.engine.path() != path || !c.engine.lost().empty()) {
                        c.engine.load(path, {seat.helper}, true, [](float) {});
                        std::lock_guard<std::mutex> l(m);
                        c.ready = true;
                    }
                    const auto out = c.engine.chat(r, said, text);
                    std::lock_guard<std::mutex> l(m);
                    if (out.reply_tokens > 4) c.speed = out.tokens_per_second;
                    return out;
                } catch (const HelperLost & gone) {
                    left(gone);  // another place carries on
                } catch (const std::exception &) {
                    if (c.engine.loaded()) throw;
                    c.refused = path;
                }
                c.engine.unload();
                std::lock_guard<std::mutex> l(m);
                c.ready = false;
                continue;
            }
            try {
                ready(file, go_on, attempt > 0);
            } catch (const std::exception & e) {
                if (said.empty()) throw;
                throw std::runtime_error("A helper left in the middle of the reply, and it couldn't go on. " + std::string(e.what()));
            }
            try {
                const auto out = engine.chat(r, said, text);
                std::lock_guard<std::mutex> l(m);
                if (out.reply_tokens > 4) speed = out.tokens_per_second;
                return out;
            } catch (const HelperLost & gone) {
                left(gone);
                if (attempt >= 5) {
                    drop();
                    throw std::runtime_error("The helpers keep leaving. Check their Wi-Fi, then send your message again.");
                }
            }
        }
    }

    void drop() {  // with `work` held
        engine.unload();
        std::lock_guard<std::mutex> l(m);
        state = "idle";
        split = json::array();
        holding.clear();
    }

    // ── What the website sees ─────────────────────────────────────────

    json status() {
        std::error_code ec;
        const double free = (double) fs::space(o.models, ec).available;
        json list = models();
        std::lock_guard<std::mutex> l(m);
        watched = Clock::now();
        json phones = json::array();
        for (const auto & h : helpers) {
            const auto s = seen.find(h.endpoint());
            const bool known = s != seen.end() && s->second.checked;
            phones.push_back({{"name", h.name}, {"endpoint", h.endpoint()}, {"ramMb", h.ram_mb},
                              {"online", !known ? json(nullptr) : json(s->second.ms >= 0)},
                              {"latencyMs", known && s->second.ms >= 0 ? json(s->second.ms) : json(nullptr)}});
        }
        json whole = json::array();
        for (const auto & h : helpers) {
            const auto c = copies.find(h.endpoint());
            if (c != copies.end() && (c->second->ready || c->second->busy)) whole.push_back({{"name", h.name}, {"endpoint", h.endpoint()}, {"ready", c->second->ready}, {"busy", c->second->busy}, {"tokensPerSecond", c->second->speed}});
        }
        int places = 1;
        if (!model.empty()) {
            for (const auto & h : able(model)) {
                const auto s = seen.find(h.endpoint());
                places += s != seen.end() && s->second.ms >= 0;
            }
        }
        json down = nullptr;
        if (!download.file.empty()) {
            const double done = download.active ? (double) fs::file_size(part(download.file), ec) : 0;
            down = {{"file", download.file}, {"active", download.active}, {"doneBytes", ec ? 0 : done}, {"totalBytes", download.total}, {"error", download.error}};
        }
        return {{"app", "crewbit-main-computer"}, {"version", o.version}, {"name", o.name}, {"addresses", lan_addresses()}, {"id", o.id},
                {"sync", {{"port", o.sync_port}, {"error", sync.error()}}},
                {"token", token}, {"helloError", hello_error}, {"memoryMb", engine.local_mb()}, {"totalMemoryMb", engine.total_mb()},
                {"freeDiskBytes", free}, {"modelsDir", o.models.u8string()}, {"share", share}, {"helpers", phones}, {"models", list}, {"download", down},
                {"engine", {{"state", state}, {"model", model}, {"progress", progress}, {"error", error}, {"split", split}, {"busy", busy}, {"tokensPerSecond", speed}, {"notice", notice}, {"copies", whole}, {"atOnce", places}}}};
    }

    /// Keeps the phones' status fresh while someone is looking, and lets them sleep otherwise.
    void watch() {
        for (;;) {
            bool look;
            {
                std::lock_guard<std::mutex> l(m);
                look = !helpers.empty() && Clock::now() - watched < std::chrono::seconds(10) && watched != Clock::time_point{};
            }
            if (look) answering();
            std::this_thread::sleep_for(std::chrono::seconds(look ? 4 : 1));
        }
    }
};

// ── HTTP ───────────────────────────────────────────────────────────────

struct Bad {
    int code;
    std::string message;
};

static void answer(httplib::Response & res, const json & j, int code = 200) {
    res.status = code;
    res.set_content(dump(j), "application/json");
}

static void routes(httplib::Server & http, Host & host) {
    const std::set<std::string> origins(host.o.origins.begin(), host.o.origins.end());
    const std::string port = std::to_string(host.o.port);

    http.set_pre_routing_handler([&host, origins, port](const httplib::Request & req, httplib::Response & res) {
        using Handled = httplib::Server::HandlerResponse;
        // A website can point its own name at this computer; then the name gives it away.
        const std::string to = req.get_header_value("Host");
        const std::string from = req.get_header_value("Origin");
        static const std::regex local("https?://(localhost|127\\.0\\.0\\.1)(:[0-9]+)?");
        if ((to != "127.0.0.1:" + port && to != "localhost:" + port) ||
            (!from.empty() && !origins.count(from) && !std::regex_match(from, local))) {
            answer(res, {{"error", {{"message", "Only Crewbit may use this."}}}}, 403);
            return Handled::Handled;
        }
        if (!from.empty()) {
            res.set_header("Access-Control-Allow-Origin", from);
            res.set_header("Vary", "Origin");
        }
        if (req.method == "OPTIONS") {
            res.set_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            res.set_header("Access-Control-Allow-Headers", "Content-Type, Authorization");
            res.set_header("Access-Control-Allow-Private-Network", "true");
            res.set_header("Access-Control-Max-Age", "600");
            res.status = 204;
            return Handled::Handled;
        }
        // Browsers let any page send plain text without asking first, but not JSON.
        if (req.method == "POST" && req.get_header_value("Content-Type").rfind("application/json", 0) != 0) {
            answer(res, {{"error", {{"message", "Send JSON."}}}}, 415);
            return Handled::Handled;
        }
        return Handled::Unhandled;
    });

    auto post = [&](const char * path, std::function<json(const json &)> fn) {
        http.Post(path, [fn](const httplib::Request & req, httplib::Response & res) {
            try {
                const json body = json::parse(req.body.empty() ? "{}" : req.body, nullptr, false);
                if (!body.is_object()) throw Bad{400, "That isn't valid JSON."};
                answer(res, fn(body));
            } catch (const Bad & b) {
                answer(res, {{"error", {{"message", b.message}}}}, b.code);
            } catch (const std::exception & e) {
                answer(res, {{"error", {{"message", e.what()}}}}, 400);
            }
        });
    };

    http.Get("/api/status", [&](const httplib::Request &, httplib::Response & res) { answer(res, host.status()); });

    // Syncing the user's devices: the browser here makes the box, phones use it on their own port.
    host.sync.routes(http);
    post("/api/sync/open", [&](const json & j) {
        host.sync.open(j.value("box", ""), j.value("door", ""));
        return json{{"ok", true}};
    });
    post("/api/sync/forget", [&](const json & j) {
        host.sync.forget(j.value("box", ""), j.value("door", ""));
        return json{{"ok", true}};
    });

    // Showing the code again lets phones back in that were removed.
    post("/api/pair", [&](const json &) {
        std::lock_guard<std::mutex> l(host.m);
        host.removed.clear();
        return json{{"ok", true}};
    });
    post("/api/find", [&](const json &) {
        json out = json::array();
        for (const auto & p : find_peers(4000)) {
            if (p.id == host.o.id) continue;  // this computer itself
            out.push_back({{"name", p.name}, {"host", p.host}, {"port", p.port}, {"id", p.id}, {"ramMb", p.ram_mb}});
        }
        return json{{"found", out}};
    });
    post("/api/helpers/add", [&](const json & j) {
        Helper h{j.value("name", ""), j.value("host", ""), j.value("id", ""), j.value("port", 50052), j.value("ramMb", 0.0)};
        static const std::regex ip("[0-9]{1,3}(\\.[0-9]{1,3}){3}");
        if (!std::regex_match(h.host, ip) || h.port <= 0 || h.port > 65535) throw Bad{400, "That doesn't look like an address, such as 192.168.1.20."};
        if (h.name.empty()) h.name = h.host;
        if (probe_ms(h.host, h.port, 2500) < 0) throw Bad{400, "Can't reach " + h.name + ". Is it sharing, and on the same Wi-Fi?"};
        std::lock_guard<std::mutex> l(host.m);
        host.removed.erase(h.id);
        host.put(h);
        return json{{"ok", true}};
    });
    post("/api/helpers/remove", [&](const json & j) {
        const std::string e = j.value("endpoint", "");
        std::lock_guard<std::mutex> l(host.m);
        for (const auto & h : host.helpers) {
            if (h.endpoint() == e && !h.id.empty()) host.removed.insert(h.id);
        }
        host.helpers.erase(std::remove_if(host.helpers.begin(), host.helpers.end(), [&](const Helper & h) { return h.endpoint() == e; }), host.helpers.end());
        host.save();
        return json{{"ok", true}};
    });
    post("/api/share", [&](const json & j) {
        std::lock_guard<std::mutex> l(host.m);
        host.share = j.value("share", false);
        host.save();
        return json{{"ok", true}};
    });

    post("/api/download", [&](const json & j) {
        const std::string repo = j.value("repo", ""), file = j.value("file", "");
        const double size = j.value("sizeBytes", 0.0);
        // A model that sees pictures comes in two files.
        const std::string eyes = j.value("eyes", "");
        const double eyes_size = j.value("eyesBytes", 0.0);
        static const std::regex name("[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*");
        if (!std::regex_match(repo, name) || !Host::good_name(file) || size <= 0 || (!eyes.empty() && (!Host::good_name(eyes) || eyes_size <= 0))) throw Bad{400, "That isn't a model file on Hugging Face."};
        std::error_code ec;
        fs::create_directories(host.o.models, ec);
        const double have = (double) fs::file_size(host.part(file), ec);
        const double left = size + eyes_size - (ec ? 0 : have);
        if ((double) fs::space(host.o.models, ec).available < left + 1e9 && !ec) throw Bad{400, "There isn't enough free disk space for this model."};
        std::lock_guard<std::mutex> l(host.m);
        if (host.download.active) throw Bad{409, "Another model is still downloading."};
        host.download = {file, "", size, true, false};
        if (!eyes.empty()) host.download.file = "mmproj-" + file;
        if (!eyes.empty()) host.download.total = eyes_size;
        std::thread([&host, repo, file, size, eyes, eyes_size] {
            const std::string from = "https://huggingface.co/" + repo + "/resolve/main/";
            if (!eyes.empty()) {
                // The small file first, so the model never shows up without its sight.
                host.fetch(from + eyes, "mmproj-" + file, eyes_size, true);
                std::lock_guard<std::mutex> l(host.m);
                if (!host.download.active) return;
                host.download.file = file;
                host.download.total = size;
            }
            host.fetch(from + file, file, size);
        }).detach();
        return json{{"ok", true}};
    });
    post("/api/download/cancel", [&](const json &) {
        std::lock_guard<std::mutex> l(host.m);
        host.download.cancel = true;
        return json{{"ok", true}};
    });
    post("/api/models/delete", [&](const json & j) {
        const std::string file = j.value("file", "");
        if (!Host::good_name(file)) throw Bad{400, "There's no such model."};
        std::unique_lock<std::mutex> one(host.work, std::try_to_lock);
        if (!one) throw Bad{409, "The model is in use right now. Try again in a moment."};
        const std::string path = (host.o.models / file).u8string();
        {
            std::lock_guard<std::mutex> l(host.m);
            for (const auto & c : host.copies) if (c.second->busy) throw Bad{409, "The model is in use right now. Try again in a moment."};
        }
        host.drop_copies(path);
        if (host.engine.path() == path) host.drop();
        std::error_code ec;
        fs::remove(fs::u8path(eyes_for((host.o.models / file).u8string())), ec);
        if (!fs::remove(host.o.models / file, ec)) throw Bad{400, "There's no such model."};
        std::lock_guard<std::mutex> l(host.m);
        host.needs.erase(file);
        return json{{"ok", true}};
    });

    // Loading takes a while; the website follows it through /api/status.
    post("/api/load", [&](const json & j) {
        const std::string file = j.value("model", "");
        std::error_code ec;
        if (!Host::good_name(file) || !fs::exists(host.o.models / file, ec)) throw Bad{404, "That model isn't on this computer."};
        {
            std::lock_guard<std::mutex> l(host.m);
            if (host.state == "loading" || host.busy) throw Bad{409, "It's still busy. Try again in a moment."};
            host.state = "loading";
            host.progress = 0;
            // The user asked, so every helper gets another chance.
            host.health.forget();
            for (auto & c : host.copies) c.second->retry = true;
            host.notice.clear();
        }
        std::thread([&host, file] {
            std::lock_guard<std::mutex> one(host.work);
            try {
                host.load(file);
            } catch (const std::exception &) {
                // Shown through /api/status.
            }
        }).detach();
        return json{{"ok", true}};
    });
    post("/api/unload", [&](const json &) {
        std::unique_lock<std::mutex> one(host.work, std::try_to_lock);
        if (!one) throw Bad{409, "It's still busy. Try again in a moment."};
        {
            std::lock_guard<std::mutex> l(host.m);
            for (const auto & c : host.copies) if (c.second->busy) throw Bad{409, "It's still busy. Try again in a moment."};
        }
        host.drop_copies();
        host.drop();
        return json{{"ok", true}};
    });

    // The same API as OpenAI's, which is what Crewbit's agents speak.
    http.Get("/v1/models", [&](const httplib::Request &, httplib::Response & res) {
        json list = json::array();
        for (const auto & x : host.models()) list.push_back({{"id", x["file"]}, {"object", "model"}, {"owned_by", "this-computer"}, {"vision", x["vision"]}});
        answer(res, {{"object", "list"}, {"data", list}});
    });
    http.Post("/v1/chat/completions", [&](const httplib::Request & req, httplib::Response & res) {
        std::string file;
        ChatRequest r;
        bool stream = false;
        try {
            const json j = json::parse(req.body);
            file = j.value("model", "");
            stream = j.value("stream", false);
            r.max_tokens = std::clamp(j.value("max_tokens", j.value("max_completion_tokens", 2048)), 1, 8192);
            r.temperature = j.value("temperature", 0.7f);
            r.grammar = j.value("grammar", "");
            for (const auto & x : j.at("messages")) {
                std::string text, pictures;
                const auto & c = x.at("content");
                if (c.is_string()) text = c.get<std::string>();
                else if (c.is_array()) {
                    for (const auto & p : c) {
                        if (p.value("type", "") == "image_url") {
                            const std::string url = p.at("image_url").at("url").get<std::string>();
                            const size_t at = url.find(";base64,");
                            if (url.rfind("data:image/", 0) != 0 || at == std::string::npos) throw std::runtime_error("Pictures have to come with the message, not as a link.");
                            r.pictures.push_back(from_base64(url, at + 8));
                            pictures += picture_marker();
                            pictures += "\n";
                        } else {
                            text += p.value("text", "");
                        }
                    }
                }
                // The text itself must not pretend to hold a picture.
                for (size_t at; (at = text.find(picture_marker())) != std::string::npos;) text.erase(at, std::strlen(picture_marker()));
                r.messages.push_back({x.value("role", "user"), pictures + text});
            }
            if (r.messages.empty()) throw std::runtime_error("There are no messages.");
        } catch (const std::exception & e) {
            return answer(res, {{"error", {{"message", e.what()}}}}, 400);
        }
        std::error_code ec;
        if (!Host::good_name(file) || !fs::exists(host.o.models / file, ec)) {
            return answer(res, {{"error", {{"message", "The model " + file + " isn't on this computer. Download it under This computer."}}}}, 404);
        }

        const json base = {{"id", "chatcmpl-crewbit"}, {"model", file}};
        auto usage = [](const ChatResult & c) {
            return json{{"prompt_tokens", c.prompt_tokens}, {"completion_tokens", c.reply_tokens}, {"total_tokens", c.prompt_tokens + c.reply_tokens}};
        };
        if (!stream) {
            std::string text, thinking;
            try {
                const auto c = host.reply(file, r, [&](const std::string & t, bool think) {
                    (think ? thinking : text) += t;
                    return !req.is_connection_closed();
                });
                json msg = {{"role", "assistant"}, {"content", text}};
                if (!thinking.empty()) msg["reasoning_content"] = thinking;
                json out = base;
                out["object"] = "chat.completion";
                out["choices"] = json::array({{{"index", 0}, {"message", msg}, {"finish_reason", c.cut_off ? "length" : "stop"}}});
                out["usage"] = usage(c);
                answer(res, out);
            } catch (const std::exception & e) {
                answer(res, {{"error", {{"message", e.what()}}}}, 500);
            }
            return;
        }
        res.set_header("Cache-Control", "no-cache");
        res.set_chunked_content_provider("text/event-stream", [&host, file, r, base, usage](size_t, httplib::DataSink & sink) {
            // Loading and reading can take minutes without a word; say something so nobody hangs up.
            std::mutex w;
            bool done = false;
            auto put = [&](const std::string & s) {
                std::lock_guard<std::mutex> l(w);
                return sink.is_writable() && sink.write(s.data(), s.size());
            };
            std::thread beat([&] {
                for (int i = 1;; i++) {
                    std::this_thread::sleep_for(std::chrono::milliseconds(100));
                    {
                        std::lock_guard<std::mutex> l(w);
                        if (done) return;
                    }
                    if (i % 100 == 0) put(": working\n\n");
                }
            });
            auto send = [&](const json & delta, const json & finish) {
                json c = base;
                c["object"] = "chat.completion.chunk";
                c["choices"] = json::array({{{"index", 0}, {"delta", delta}, {"finish_reason", finish}}});
                return put("data: " + dump(c) + "\n\n");
            };
            try {
                const auto c = host.reply(file, r, [&](const std::string & t, bool think) {
                    if (!t.empty()) return send({{think ? "reasoning_content" : "content", t}}, nullptr);
                    std::lock_guard<std::mutex> l(w);
                    return sink.is_writable();
                });
                send(json::object(), c.cut_off ? "length" : "stop");
                json u = base;
                u["object"] = "chat.completion.chunk";
                u["choices"] = json::array();
                u["usage"] = usage(c);
                put("data: " + dump(u) + "\n\n");
            } catch (const std::exception & e) {
                put("data: " + dump({{"error", {{"message", e.what()}}}}) + "\n\n");
            }
            put("data: [DONE]\n\n");
            {
                std::lock_guard<std::mutex> l(w);
                done = true;
            }
            beat.join();
            sink.done();
            return true;
        });
    });
}

bool start_host(const HostOptions & o) {
    // These live as long as the program.
    static Host * host = new Host(o);
    std::error_code ec;
    fs::create_directories(o.models, ec);
    host->restore();
    // A server that couldn't get its port can't be used again, so each try makes a new one.
    static std::unique_ptr<httplib::Server> http;
    static const auto open = [](int port) {
        http = std::make_unique<httplib::Server>();
        routes(*http, *host);
        // Two programs on one port would answer in turns, so don't share it.
        http->set_socket_options([](socket_t s) {
            int on = 1;
#ifdef _WIN32
            setsockopt(s, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, (const char *) &on, sizeof(on));
#else
            setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
#endif
        });
        return http->bind_to_port("127.0.0.1", port);
    };
    // Windows hands ports in this range to outgoing connections too, so one may
    // be taken for a moment. Keep trying.
    const bool ready = open(o.port);
    std::thread([ready, port = o.port] {
        if (!ready) {
            do std::this_thread::sleep_for(std::chrono::seconds(2));
            while (!open(port));
            std::printf("  The Crewbit website can find this computer now.\n");
            std::fflush(stdout);
        }
        http->listen_after_bind();
    }).detach();
    host->sync.listen(o.sync_port);
    std::thread([] { host->listen_for_phones(); }).detach();
    std::thread([] { host->watch(); }).detach();
    return ready;
}
