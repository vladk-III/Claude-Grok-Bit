#include "net.h"

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <windows.h>
#else
#include <arpa/inet.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <unistd.h>
#endif

#include <algorithm>

static bool usable(const std::string & ip) {
    return !ip.empty() && ip.rfind("127.", 0) != 0 && ip.rfind("169.254.", 0) != 0 && ip != "0.0.0.0";
}

// Home networks first, then the Thingkin private network, then anything else.
static int rank(const std::string & ip) {
    if (ip.rfind("192.168.49.", 0) == 0) return 1;
    if (ip.rfind("192.168.", 0) == 0 || ip.rfind("10.", 0) == 0) return 0;
    return 2;
}

std::vector<std::string> lan_addresses() {
    std::vector<std::string> out;
#ifdef _WIN32
    ULONG size = 16 * 1024;
    std::vector<unsigned char> buf(size);
    auto * list = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(buf.data());
    ULONG flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    if (GetAdaptersAddresses(AF_INET, flags, nullptr, list, &size) == ERROR_BUFFER_OVERFLOW) {
        buf.resize(size);
        list = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(buf.data());
    }
    if (GetAdaptersAddresses(AF_INET, flags, nullptr, list, &size) == NO_ERROR) {
        for (auto * a = list; a; a = a->Next) {
            if (a->OperStatus != IfOperStatusUp || a->IfType == IF_TYPE_SOFTWARE_LOOPBACK) continue;
            for (auto * u = a->FirstUnicastAddress; u; u = u->Next) {
                char text[INET_ADDRSTRLEN] = {};
                auto * sin = reinterpret_cast<sockaddr_in *>(u->Address.lpSockaddr);
                inet_ntop(AF_INET, &sin->sin_addr, text, sizeof(text));
                if (usable(text)) out.emplace_back(text);
            }
        }
    }
#else
    ifaddrs * ifs = nullptr;
    if (getifaddrs(&ifs) == 0) {
        for (auto * i = ifs; i; i = i->ifa_next) {
            if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue;
            if (!(i->ifa_flags & IFF_UP) || (i->ifa_flags & IFF_LOOPBACK)) continue;
            char text[INET_ADDRSTRLEN] = {};
            inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in *>(i->ifa_addr)->sin_addr, text, sizeof(text));
            if (usable(text)) out.emplace_back(text);
        }
        freeifaddrs(ifs);
    }
#endif
    // The address this computer uses for the internet is on the real network, not on
    // a virtual one (WSL, VirtualBox, …), so it goes first. Connecting UDP sends nothing.
    std::string route;
    auto s = socket(AF_INET, SOCK_DGRAM, 0);
    sockaddr_in to{}, me{};
    to.sin_family = AF_INET;
    to.sin_port = htons(53);
    inet_pton(AF_INET, "8.8.8.8", &to.sin_addr);
    socklen_t len = sizeof(me);
    if (connect(s, reinterpret_cast<sockaddr *>(&to), sizeof(to)) == 0 &&
        getsockname(s, reinterpret_cast<sockaddr *>(&me), &len) == 0) {
        char text[INET_ADDRSTRLEN] = {};
        inet_ntop(AF_INET, &me.sin_addr, text, sizeof(text));
        route = text;
    }
#ifdef _WIN32
    closesocket(s);
#else
    close(s);
#endif
    std::stable_sort(out.begin(), out.end(), [](const std::string & a, const std::string & b) { return rank(a) < rank(b); });
    std::stable_partition(out.begin(), out.end(), [&](const std::string & a) { return a == route; });
    out.erase(std::unique(out.begin(), out.end()), out.end());
    return out;
}

std::string host_name() {
#ifdef _WIN32
    char name[256] = {};
    DWORD size = sizeof(name);
    if (GetComputerNameA(name, &size)) return name;
    return "PC";
#else
    char name[256] = {};
    if (gethostname(name, sizeof(name) - 1) == 0) {
        std::string s(name);
        auto dot = s.find('.');
        return dot == std::string::npos ? s : s.substr(0, dot);
    }
    return "Computer";
#endif
}
