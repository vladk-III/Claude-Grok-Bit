// Finds sharing phones and computers: asks "who offers _privatelm._tcp?" over
// multicast DNS and reads the answers. Written directly on sockets, so it works
// the same on Windows, macOS and Linux without Bonjour or Avahi.
#include "sock.h"
// (sock.h first: it has to come before windows.h)
#include "finder.h"
#include "net.h"

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <map>
#include <set>

using Clock = std::chrono::steady_clock;
static const char * kService = "_privatelm._tcp.local";
enum { TYPE_A = 1, TYPE_PTR = 12, TYPE_TXT = 16, TYPE_SRV = 33 };

double probe_ms(const std::string & host, int port, int timeout_ms) {
    sock_t s = socket(AF_INET, SOCK_STREAM, 0);
    if (s == kNoSock) return -1;
    sockaddr_in a{};
    a.sin_family = AF_INET;
    a.sin_port = htons((uint16_t) port);
    if (inet_pton(AF_INET, host.c_str(), &a.sin_addr) != 1) {
        close_sock(s);
        return -1;
    }
    set_blocking(s, false);
    const auto t0 = Clock::now();
    double ms = -1;
    if (connect(s, (sockaddr *) &a, sizeof(a)) == 0) {
        ms = 0;
    } else {
        fd_set w, e;
        FD_ZERO(&w);
        FD_ZERO(&e);
        FD_SET(s, &w);
        FD_SET(s, &e);
        timeval tv{timeout_ms / 1000, (timeout_ms % 1000) * 1000};
        if (select((int) s + 1, nullptr, &w, &e, &tv) > 0) {
            int err = 0;
            socklen_t len = sizeof(err);
            getsockopt(s, SOL_SOCKET, SO_ERROR, (char *) &err, &len);
            if (err == 0 && FD_ISSET(s, &w)) ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
        }
    }
    close_sock(s);
    return ms;
}

static void put16(std::string & out, int v) {
    out += (char) (v >> 8);
    out += (char) (v & 255);
}

/// `labels` as they go on the wire: each with its length, then a zero.
static std::string wire_name(const std::string & first, const std::string & rest) {
    std::string out;
    auto add = [&](const std::string & label) {
        out += (char) std::min<size_t>(label.size(), 63);
        out += label.substr(0, 63);
    };
    if (!first.empty()) add(first);
    for (size_t i = 0; i < rest.size();) {
        const size_t dot = std::min(rest.find('.', i), rest.size());
        add(rest.substr(i, dot - i));
        i = dot + 1;
    }
    return out + '\0';
}

static std::string question(const std::vector<std::pair<std::string, int>> & asks) {
    std::string q(4, '\0');  // id and flags
    put16(q, (int) asks.size());
    q.append(6, '\0');
    for (const auto & a : asks) {
        q += a.first;
        put16(q, a.second);
        put16(q, 0x8001);  // class IN, answer me directly
    }
    return q;
}

/// Reads one packet's records. Every read is checked: anyone on the network can send these.
struct Reader {
    const uint8_t * d;
    size_t n, at = 0;
    bool ok = true;

    int u8() { return at < n ? d[at++] : (ok = false, 0); }
    int u16() { const int a = u8(); return a << 8 | u8(); }
    void skip(size_t k) { if (k > n - at) ok = false; else at += k; }
    /// A name's labels, following compression pointers.
    std::vector<std::string> name() {
        std::vector<std::string> out;
        size_t back = 0;
        for (int hops = 0; ok && hops < 64; hops++) {
            const int len = u8();
            if (len == 0) break;
            if ((len & 0xC0) == 0xC0) {
                const size_t to = (size_t) (len & 0x3F) << 8 | (size_t) u8();
                if (!back) back = at;
                if (to >= n) ok = false;
                at = to;
            } else {
                if ((size_t) len > n - std::min(at, n)) { ok = false; break; }
                out.emplace_back((const char *) d + at, (size_t) len);
                at += (size_t) len;
            }
        }
        if (back) at = back;
        return out;
    }
};

static std::string joined(const std::vector<std::string> & labels, size_t from = 0) {
    std::string s;
    for (size_t i = from; i < labels.size(); i++) s += (i > from ? "." : "") + labels[i];
    return s;
}

struct Found {
    Peer peer;
    std::string target, source;
    bool srv = false, asked = false;
};

static void read_answers(const uint8_t * data, size_t size, const std::string & from, std::map<std::string, Found> & found,
                         std::map<std::string, std::string> & addresses) {
    Reader r{data, size};
    r.skip(2);
    if (!(r.u16() & 0x8000)) return;  // someone else's question
    const int questions = r.u16();
    const int records = r.u16() + r.u16() + r.u16();
    for (int i = 0; r.ok && i < questions; i++) {
        r.name();
        r.skip(4);
    }
    for (int i = 0; r.ok && i < records && found.size() < 64; i++) {
        const auto owner = r.name();
        const int type = r.u16();
        r.skip(6);  // class and lifetime
        const size_t len = (size_t) r.u16();
        const size_t end = r.at + len;
        if (!r.ok || end > size) return;
        const bool ours = owner.size() > 1 && joined(owner, 1) == kService;
        if (type == TYPE_PTR && joined(owner) == kService) {
            const auto inst = r.name();
            if (r.ok && inst.size() > 1 && joined(inst, 1) == kService) found[inst[0]].source = from;
        } else if (type == TYPE_SRV && ours) {
            r.skip(4);
            Found & f = found[owner[0]];
            f.peer.port = r.u16();
            f.target = joined(r.name());
            f.source = from;
            f.srv = true;
        } else if (type == TYPE_TXT && ours) {
            Found & f = found[owner[0]];
            while (r.ok && r.at < end) {
                const size_t k = (size_t) r.u8();
                if (k > end - r.at) break;
                const std::string kv((const char *) data + r.at, k);
                r.at += k;
                if (kv.rfind("ram=", 0) == 0) f.peer.ram_mb = std::atof(kv.c_str() + 4);
                else if (kv.rfind("id=", 0) == 0) f.peer.id = kv.substr(3);
                else if (kv.rfind("model=", 0) == 0) f.peer.name = kv.substr(6);
            }
        } else if (type == TYPE_A && len == 4) {
            char ip[INET_ADDRSTRLEN] = {};
            inet_ntop(AF_INET, data + r.at, ip, sizeof(ip));
            addresses[joined(owner)] = ip;
        }
        r.at = end;
    }
}

std::vector<Peer> find_peers(int ms) {
    sockaddr_in group{};
    group.sin_family = AF_INET;
    group.sin_port = htons(5353);
    inet_pton(AF_INET, "224.0.0.251", &group.sin_addr);

    // One socket per network this computer is on, so the question goes out on each.
    std::vector<sock_t> socks;
    auto mine = lan_addresses();
    if (mine.empty()) mine.push_back("0.0.0.0");
    for (const auto & ip : mine) {
        sock_t s = socket(AF_INET, SOCK_DGRAM, 0);
        if (s == kNoSock) continue;
        sockaddr_in me{};
        me.sin_family = AF_INET;
        inet_pton(AF_INET, ip.c_str(), &me.sin_addr);
        if (bind(s, (sockaddr *) &me, sizeof(me)) != 0) {
            close_sock(s);
            continue;
        }
        setsockopt(s, IPPROTO_IP, IP_MULTICAST_IF, (const char *) &me.sin_addr, sizeof(me.sin_addr));
        socks.push_back(s);
    }
    // Some devices answer to everyone instead; listen for that too, if allowed.
    sock_t all = socket(AF_INET, SOCK_DGRAM, 0);
    if (all != kNoSock) {
        int on = 1;
        setsockopt(all, SOL_SOCKET, SO_REUSEADDR, (const char *) &on, sizeof(on));
#ifdef SO_REUSEPORT
        setsockopt(all, SOL_SOCKET, SO_REUSEPORT, (const char *) &on, sizeof(on));
#endif
        sockaddr_in any{};
        any.sin_family = AF_INET;
        any.sin_port = htons(5353);
        if (bind(all, (sockaddr *) &any, sizeof(any)) == 0) {
            for (const auto & ip : mine) {
                ip_mreq m{};
                m.imr_multiaddr = group.sin_addr;
                inet_pton(AF_INET, ip.c_str(), &m.imr_interface);
                setsockopt(all, IPPROTO_IP, IP_ADD_MEMBERSHIP, (const char *) &m, sizeof(m));
            }
        } else {
            close_sock(all);
            all = kNoSock;
        }
    }
    const size_t senders = socks.size();
    if (all != kNoSock) socks.push_back(all);
    auto ask = [&](const std::string & q) {
        for (size_t i = 0; i < senders; i++) sendto(socks[i], q.data(), (int) q.size(), 0, (sockaddr *) &group, sizeof(group));
    };

    std::map<std::string, Found> found;
    std::map<std::string, std::string> addresses;
    const auto end = Clock::now() + std::chrono::milliseconds(ms);
    auto again = Clock::now();
    while (!socks.empty() && Clock::now() < end) {
        if (Clock::now() >= again) {  // packets get lost, and phones may be dozing
            ask(question({{wire_name("", kService), TYPE_PTR}}));
            again = Clock::now() + std::chrono::milliseconds(900);
        }
        fd_set in;
        FD_ZERO(&in);
        sock_t top = 0;
        for (sock_t s : socks) {
            FD_SET(s, &in);
            top = std::max(top, s);
        }
        timeval tv{0, 200 * 1000};
        if (select((int) top + 1, &in, nullptr, nullptr, &tv) <= 0) continue;
        for (sock_t s : socks) {
            if (!FD_ISSET(s, &in)) continue;
            uint8_t buf[9000];
            sockaddr_in src{};
            socklen_t len = sizeof(src);
            const int got = (int) recvfrom(s, (char *) buf, sizeof(buf), 0, (sockaddr *) &src, &len);
            char ip[INET_ADDRSTRLEN] = {};
            inet_ntop(AF_INET, &src.sin_addr, ip, sizeof(ip));
            if (got > 0) read_answers(buf, (size_t) got, ip, found, addresses);
        }
        for (auto & [name, f] : found) {
            if (f.srv || f.asked) continue;
            f.asked = true;
            const auto inst = wire_name(name, kService);
            ask(question({{inst, TYPE_SRV}, {inst, TYPE_TXT}}));
        }
    }
    for (sock_t s : socks) close_sock(s);

    std::vector<Peer> out;
    std::set<std::string> seen;
    for (auto & [name, f] : found) {
        const auto a = addresses.find(f.target);
        f.peer.host = a != addresses.end() ? a->second : f.source;
        if (f.peer.name.empty()) f.peer.name = name;
        if (f.peer.host.empty() || !seen.insert(f.peer.host + ":" + std::to_string(f.peer.port)).second) continue;
        out.push_back(f.peer);
    }
    return out;
}
