// mDNS (Bonjour) advertising, so phones running "Find helpers" see this
// computer without typing its address. Uses each platform's own service:
// Bonjour on macOS, DNS-SD on Windows 10 (1809) and later, Avahi on Linux.
#include "net.h"

#include <string>
#include <vector>

static const char * kServiceType = "_privatelm._tcp";

#if defined(__APPLE__)
#include <arpa/inet.h>
#include <dns_sd.h>

static DNSServiceRef g_ref = nullptr;

bool advertise(const std::string & name, int port, const std::vector<std::pair<std::string, std::string>> & txt,
               std::string & error) {
    TXTRecordRef rec;
    TXTRecordCreate(&rec, 0, nullptr);
    for (const auto & kv : txt) {
        TXTRecordSetValue(&rec, kv.first.c_str(), (uint8_t) kv.second.size(), kv.second.data());
    }
    // No callback: the system keeps the registration for as long as we hold the ref.
    const DNSServiceErrorType e = DNSServiceRegister(&g_ref, 0, 0, name.c_str(), kServiceType, nullptr, nullptr,
                                                     htons((uint16_t) port), TXTRecordGetLength(&rec),
                                                     TXTRecordGetBytesPtr(&rec), nullptr, nullptr);
    TXTRecordDeallocate(&rec);
    if (e != kDNSServiceErr_NoError) {
        error = "Bonjour error " + std::to_string(e);
        return false;
    }
    return true;
}

#elif defined(_WIN32)
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <windns.h>

static DNS_SERVICE_REGISTER_REQUEST g_request = {};
static DNS_SERVICE_CANCEL g_cancel = {};

static std::wstring widen(const std::string & s) {
    if (s.empty()) return {};
    const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int) s.size(), nullptr, 0);
    std::wstring out(n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), (int) s.size(), out.data(), n);
    return out;
}

static void WINAPI on_registered(DWORD /*status*/, PVOID /*context*/, PDNS_SERVICE_INSTANCE instance) {
    if (instance) DnsServiceFreeInstance(instance);
}

bool advertise(const std::string & name, int port, const std::vector<std::pair<std::string, std::string>> & txt,
               std::string & error) {
    const std::wstring service = widen(name) + L"." + widen(kServiceType) + L".local";
    const std::wstring host = widen(host_name()) + L".local";
    IP4_ADDRESS ip = 0;
    const auto addrs = lan_addresses();
    if (!addrs.empty()) inet_pton(AF_INET, addrs[0].c_str(), &ip);

    // The instance keeps pointers to these, so they live as long as the program.
    static std::vector<std::wstring> keys, values;
    static std::vector<PCWSTR> key_ptrs, value_ptrs;
    for (const auto & kv : txt) {
        keys.push_back(widen(kv.first));
        values.push_back(widen(kv.second));
    }
    for (size_t i = 0; i < keys.size(); i++) {
        key_ptrs.push_back(keys[i].c_str());
        value_ptrs.push_back(values[i].c_str());
    }
    PDNS_SERVICE_INSTANCE instance =
        DnsServiceConstructInstance(service.c_str(), host.c_str(), ip ? &ip : nullptr, nullptr, (WORD) port, 0, 0,
                                    (DWORD) key_ptrs.size(), key_ptrs.data(), value_ptrs.data());
    if (!instance) {
        error = "couldn't build the mDNS record";
        return false;
    }
    g_request.Version = DNS_QUERY_REQUEST_VERSION1;
    g_request.InterfaceIndex = 0;
    g_request.pServiceInstance = instance;
    g_request.pRegisterCompletionCallback = on_registered;
    g_request.pQueryContext = nullptr;
    g_request.hCredentials = nullptr;
    g_request.unicastEnabled = FALSE;
    const DWORD status = DnsServiceRegister(&g_request, &g_cancel);
    if (status != DNS_REQUEST_PENDING) {
        error = "Windows mDNS error " + std::to_string(status);
        return false;
    }
    return true;
}

#else  // Linux and other Unix: hand it to Avahi's command-line tool, if installed.
#include <csignal>
#include <cstdlib>
#include <sys/types.h>
#include <unistd.h>
#if defined(__linux__)
#include <sys/prctl.h>
#endif

bool advertise(const std::string & name, int port, const std::vector<std::pair<std::string, std::string>> & txt,
               std::string & error) {
    if (std::system("command -v avahi-publish-service >/dev/null 2>&1") != 0) {
        error = "install avahi-utils (e.g. sudo apt install avahi-utils) to be found automatically";
        return false;
    }
    std::vector<std::string> args = {"avahi-publish-service", name, kServiceType, std::to_string(port)};
    for (const auto & kv : txt) args.push_back(kv.first + "=" + kv.second);
    const pid_t pid = fork();
    if (pid < 0) {
        error = "couldn't start avahi-publish-service";
        return false;
    }
    if (pid == 0) {
#if defined(__linux__)
        prctl(PR_SET_PDEATHSIG, SIGTERM);  // stop advertising when the helper exits
#endif
        std::vector<char *> argv;
        for (auto & a : args) argv.push_back(a.data());
        argv.push_back(nullptr);
        execvp(argv[0], argv.data());
        _exit(127);
    }
    return true;
}
#endif
