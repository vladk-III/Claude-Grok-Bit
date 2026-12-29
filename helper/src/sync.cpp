#include "httplib.h"
// (httplib first: on Windows it has to come before windows.h)
#include "sync.h"

#include <nlohmann/json.hpp>

#include <chrono>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <functional>
#include <memory>
#include <sstream>
#include <thread>

using json = nlohmann::json;
namespace fs = std::filesystem;

static const size_t kMaxPart = 25000000;
static const size_t kMaxBox = 1000000000;
static const size_t kMaxParts = 20000;

namespace {
struct Refused {
    int code;
    const char * message;
};
}  // namespace

/// Names are also file names, so they are checked before anything else.
static bool is_name(const std::string & s) {
    return s.size() == 32 && s.find_first_not_of("0123456789abcdef") == std::string::npos;
}

/// A piece's version: it changes with every write, as each one is locked anew.
static std::string rev_of(const std::string & body, uint64_t h = 1469598103934665603ull) {
    for (const unsigned char c : body) h = (h ^ c) * 1099511628211ull;
    char out[17];
    std::snprintf(out, sizeof(out), "%016llx", (unsigned long long) h);
    return out;
}

static std::string read_file(const fs::path & p) {
    std::ifstream f(p, std::ios::binary);
    std::ostringstream s;
    s << f.rdbuf();
    return s.str();
}

/// Whole or not at all, also when the computer is switched off meanwhile.
static bool write_file(const fs::path & p, const std::string & text) {
    fs::path tmp = p;
    tmp += ".new";
    {
        std::ofstream f(tmp, std::ios::binary | std::ios::trunc);
        f << text;
        f.flush();
        if (!f) return false;
    }
    std::error_code ec;
    fs::rename(tmp, p, ec);
    return !ec;
}

SyncBoxes::Box & SyncBoxes::at(const std::string & box, const std::string & door) {
    if (!is_name(box) || !is_name(door)) throw Refused{403, "This device isn't linked to this computer."};
    auto it = boxes_.find(box);
    if (it == boxes_.end()) {
        const fs::path dir = dir_ / box;
        Box b;
        b.door = read_file(dir / "door");
        if (!is_name(b.door)) throw Refused{403, "This device isn't linked to this computer."};
        std::error_code ec;
        for (const auto & e : fs::directory_iterator(dir, ec)) {
            const std::string name = e.path().filename().string();
            if (!is_name(name)) continue;
            const std::string body = read_file(e.path());
            b.parts[name] = {rev_of(body), body.size()};
        }
        it = boxes_.emplace(box, std::move(b)).first;
    }
    if (it->second.door != door) throw Refused{403, "This device isn't linked to this computer."};
    return it->second;
}

void SyncBoxes::open(const std::string & box, const std::string & door) {
    if (!is_name(box) || !is_name(door)) throw std::runtime_error("That isn't a box.");
    std::lock_guard<std::mutex> l(m_);
    std::error_code ec;
    if (!fs::exists(dir_ / box / "door", ec)) {
        fs::create_directories(dir_ / box, ec);
        if (!write_file(dir_ / box / "door", door)) throw std::runtime_error("This computer couldn't store it. Is its disk full?");
        boxes_.erase(box);
    }
    try {
        at(box, door);
    } catch (const Refused & r) {
        throw std::runtime_error(r.message);
    }
}

void SyncBoxes::forget(const std::string & box, const std::string & door) {
    std::lock_guard<std::mutex> l(m_);
    try {
        at(box, door);
    } catch (const Refused &) {
        return;  // not here, or not theirs
    }
    boxes_.erase(box);
    std::error_code ec;
    fs::remove_all(dir_ / box, ec);
}

std::string SyncBoxes::error() {
    std::lock_guard<std::mutex> l(m_);
    return error_;
}

void SyncBoxes::routes(httplib::Server & http) {
    const auto post = [this, &http](const char * path, std::function<json(Box &, const fs::path &, const json &)> fn) {
        http.Post(path, [this, fn](const httplib::Request & req, httplib::Response & res) {
            json out;
            try {
                // Browsers let any page send plain text without asking first, but not JSON.
                if (req.get_header_value("Content-Type").rfind("application/json", 0) != 0) throw Refused{415, "Send JSON."};
                const json j = json::parse(req.body, nullptr, false);
                if (!j.is_object()) throw Refused{400, "That isn't valid JSON."};
                std::lock_guard<std::mutex> l(m_);
                const std::string box = j.value("box", "");
                Box & b = at(box, j.value("door", ""));
                out = fn(b, dir_ / box, j);
            } catch (const Refused & r) {
                res.status = r.code;
                out = {{"error", {{"message", r.message}}}};
            } catch (const std::exception &) {
                res.status = 400;
                out = {{"error", {{"message", "That request makes no sense."}}}};
            }
            res.set_content(out.dump(-1, ' ', false, json::error_handler_t::replace), "application/json");
        });
    };

    post("/sync/list", [](Box & b, const fs::path &, const json & j) {
        uint64_t all = 1469598103934665603ull;
        for (const auto & p : b.parts) all = std::stoull(rev_of(p.first + p.second.rev, all), nullptr, 16);
        const std::string rev = rev_of("", all);
        if (j.value("since", "") == rev) return json{{"same", true}, {"rev", rev}};
        json parts = json::object();
        for (const auto & p : b.parts) parts[p.first] = p.second.rev;
        return json{{"rev", rev}, {"parts", parts}};
    });
    post("/sync/get", [](Box & b, const fs::path & dir, const json & j) {
        const auto p = b.parts.find(j.value("name", ""));
        if (p == b.parts.end()) throw Refused{404, "That isn't here."};
        // The version of what is really there, should the file have been damaged.
        const std::string body = read_file(dir / p->first);
        p->second = {rev_of(body), body.size()};
        return json{{"rev", p->second.rev}, {"body", body}};
    });
    post("/sync/put", [](Box & b, const fs::path & dir, const json & j) {
        const std::string name = j.value("name", ""), base = j.value("base", ""), body = j.value("body", "");
        if (!is_name(name) || body.empty()) throw Refused{400, "That isn't a piece."};
        if (body.size() > kMaxPart) throw Refused{413, "That is too large to sync."};
        const auto p = b.parts.find(name);
        if ((p == b.parts.end() ? "" : p->second.rev) != base) throw Refused{409, "It was changed meanwhile."};
        size_t total = body.size();
        for (const auto & x : b.parts) total += x.first == name ? 0 : x.second.size;
        if (total > kMaxBox || (p == b.parts.end() && b.parts.size() >= kMaxParts)) throw Refused{413, "The computer keeps no more than this."};
        if (!write_file(dir / name, body)) throw Refused{507, "The computer couldn't store it. Is its disk full?"};
        b.parts[name] = {rev_of(body), body.size()};
        return json{{"rev", b.parts[name].rev}};
    });
}

void SyncBoxes::listen(int port) {
    std::thread([this, port] {
        for (;;) {
            // One that couldn't get its port can't be used again.
            httplib::Server http;
            http.set_payload_max_length(kMaxPart + 4096);
            http.set_read_timeout(20);
            http.set_socket_options([](socket_t s) {
                int on = 1;
#ifdef _WIN32
                setsockopt(s, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, (const char *) &on, sizeof(on));
#else
                setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof(on));
#endif
            });
            routes(http);
            const bool ready = http.bind_to_port("0.0.0.0", port);
            {
                std::lock_guard<std::mutex> l(m_);
                error_ = ready ? "" : "Another program uses port " + std::to_string(port) + ", so phones can't sync.";
            }
            if (ready) http.listen_after_bind();
            std::this_thread::sleep_for(std::chrono::seconds(3));
        }
    }).detach();
}
