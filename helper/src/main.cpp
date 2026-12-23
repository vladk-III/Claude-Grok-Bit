// Crewbit Helper: lends this computer's memory, and a Mac's GPU, to a Crewbit
// phone cluster. The main phone keeps running the model and sends some of its
// layers here over Wi-Fi (llama.cpp's RPC protocol). Nothing is stored except an
// optional cache of model pieces, so the same model loads faster next time.
#include "ggml-backend.h"
#include "ggml-rpc.h"
#include "ggml.h"
#include "awake.h"
#include "net.h"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <random>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <winsock2.h>
#include <windows.h>
#endif

static const char * kVersion = "1.1";
static const int kDefaultPort = 50052;  // the same port Crewbit's phone helpers use

struct Options {
    std::string host = "0.0.0.0";
    int port = kDefaultPort;
    int threads = 0;
    bool cpu_only = false;
    bool cache = true;
    bool advertise = true;
    bool awake = true;
    std::string name;
};

static void usage() {
    std::printf(
        "Crewbit Helper %s: lend this computer to your Crewbit phone cluster.\n\n"
        "Usage: crewbit-helper [options]\n"
        "  --port N        port to listen on (default %d)\n"
        "  --name TEXT     name shown on the phones (default: this computer's name)\n"
        "  --threads N     CPU threads to use (default: all but one)\n"
        "  --cpu           use the CPU even if a GPU is available\n"
        "  --no-cache      don't keep a cache of model pieces on disk\n"
        "  --no-advertise  don't announce this computer on the network (add it by address instead)\n"
        "  --allow-sleep   let the computer go to sleep by itself (it can't help while asleep)\n"
        "  --host ADDR     address to listen on (default 0.0.0.0, every network)\n",
        kVersion, kDefaultPort);
}

static bool parse(int argc, char ** argv, Options & o) {
    for (int i = 1; i < argc; i++) {
        const std::string a = argv[i];
        auto next = [&](const char * what) -> const char * {
            if (i + 1 >= argc) {
                std::fprintf(stderr, "%s needs a value\n", what);
                std::exit(2);
            }
            return argv[++i];
        };
        if (a == "--port" || a == "-p") o.port = std::atoi(next("--port"));
        else if (a == "--host" || a == "-H") o.host = next("--host");
        else if (a == "--threads" || a == "-t") o.threads = std::atoi(next("--threads"));
        else if (a == "--name") o.name = next("--name");
        else if (a == "--cpu") o.cpu_only = true;
        else if (a == "--no-cache") o.cache = false;
        else if (a == "--no-advertise") o.advertise = false;
        else if (a == "--allow-sleep") o.awake = false;
        else if (a == "--version" || a == "-v") {
            std::printf("crewbit-helper %s (llama.cpp RPC protocol %d.%d.%d)\n", kVersion, RPC_PROTO_MAJOR_VERSION,
                        RPC_PROTO_MINOR_VERSION, RPC_PROTO_PATCH_VERSION);
            std::exit(0);
        } else if (a == "--help" || a == "-h") {
            usage();
            std::exit(0);
        } else {
            std::fprintf(stderr, "Unknown option %s\n\n", a.c_str());
            usage();
            return false;
        }
    }
    if (o.port <= 0 || o.port > 65535) {
        std::fprintf(stderr, "--port must be between 1 and 65535\n");
        return false;
    }
    return true;
}

static std::filesystem::path cache_dir() {
#ifdef _WIN32
    const char * base = std::getenv("LOCALAPPDATA");
    std::filesystem::path p = base ? base : ".";
    return p / "CrewbitHelper" / "cache";
#elif defined(__APPLE__)
    const char * home = std::getenv("HOME");
    return std::filesystem::path(home ? home : ".") / "Library" / "Caches" / "CrewbitHelper";
#else
    const char * xdg = std::getenv("XDG_CACHE_HOME");
    const char * home = std::getenv("HOME");
    std::filesystem::path p = xdg ? std::filesystem::path(xdg) : std::filesystem::path(home ? home : ".") / ".cache";
    return p / "crewbit-helper";
#endif
}

/// A stable id per computer, so phones don't list it twice.
static std::string helper_id(const std::filesystem::path & dir) {
    const auto file = dir.parent_path() / "helper-id";
    if (FILE * f = std::fopen(file.string().c_str(), "r")) {
        char buf[64] = {};
        const size_t n = std::fread(buf, 1, sizeof(buf) - 1, f);
        std::fclose(f);
        std::string id(buf, n);
        id.erase(std::remove_if(id.begin(), id.end(), [](char c) { return !std::isalnum((unsigned char) c); }), id.end());
        if (!id.empty()) return id;
    }
    std::random_device rd;
    char id[17];
    std::snprintf(id, sizeof(id), "%08x%08x", rd(), rd());
    std::error_code ec;
    std::filesystem::create_directories(file.parent_path(), ec);
    if (FILE * f = std::fopen(file.string().c_str(), "w")) {
        std::fputs(id, f);
        std::fclose(f);
    }
    return id;
}

static std::string mb(size_t bytes) {
    char out[32];
    if (bytes >= (size_t) 1 << 30) std::snprintf(out, sizeof(out), "%.1f GB", bytes / 1073741824.0);
    else std::snprintf(out, sizeof(out), "%zu MB", bytes >> 20);
    return out;
}

int main(int argc, char ** argv) {
#ifdef _WIN32
    SetConsoleOutputCP(CP_UTF8);
    WSADATA wsa;
    WSAStartup(MAKEWORD(2, 2), &wsa);
#endif
    Options o;
    if (!parse(argc, argv, o)) return 2;
    if (o.threads <= 0) o.threads = (int) std::max(1u, std::thread::hardware_concurrency() - 1);
    if (o.name.empty()) o.name = "Crewbit " + host_name();

    // Pick what holds the layers: every GPU (a Mac's GPU shares its memory),
    // otherwise the CPU.
    std::vector<ggml_backend_dev_t> devices;
    ggml_backend_dev_t cpu = nullptr;
    for (size_t i = 0; i < ggml_backend_dev_count(); i++) {
        ggml_backend_dev_t dev = ggml_backend_dev_get(i);
        const auto type = ggml_backend_dev_type(dev);
        if (type == GGML_BACKEND_DEVICE_TYPE_CPU) cpu = dev;
        else if (!o.cpu_only && (type == GGML_BACKEND_DEVICE_TYPE_GPU || type == GGML_BACKEND_DEVICE_TYPE_IGPU)) devices.push_back(dev);
    }
    if (devices.empty() && cpu) devices.push_back(cpu);
    if (devices.empty()) {
        std::fprintf(stderr, "No device found to run on.\n");
        return 1;
    }

    size_t free_total = 0;
    std::printf("\n  Crewbit Helper %s\n\n  Lending:\n", kVersion);
    for (auto * dev : devices) {
        size_t free = 0, total = 0;
        ggml_backend_dev_memory(dev, &free, &total);
        free_total += free;
        std::printf("    %s (%s): %s free of %s\n", ggml_backend_dev_description(dev), ggml_backend_dev_name(dev),
                    mb(free).c_str(), mb(total).c_str());
    }

    const auto addrs = lan_addresses();
    std::printf("\n  On your main phone: Local AI > Phone cluster > Find helpers.\n");
    if (!addrs.empty()) {
        std::printf("  Or add it by address:\n");
        for (const auto & a : addrs) std::printf("    %s:%d%s\n", a.c_str(), o.port, a.rfind("192.168.49.", 0) == 0 ? "   (Crewbit private network)" : "");
    } else {
        std::printf("  This computer has no network address yet: connect it to the same Wi-Fi as the phones.\n");
    }

    const auto cache = cache_dir();
    if (o.cache) {
        std::error_code ec;
        std::filesystem::create_directories(cache, ec);
    }

    if (o.advertise) {
        std::string error;
        const std::vector<std::pair<std::string, std::string>> txt = {
            {"ram", std::to_string(free_total >> 20)},
            {"model", o.name.rfind("Crewbit ", 0) == 0 ? o.name.substr(8) : o.name},
            {"v", "rpc" + std::to_string(RPC_PROTO_MAJOR_VERSION)},
            {"id", helper_id(cache)},
            {"kind", "computer"},
        };
        if (advertise(o.name, o.port, txt, error)) std::printf("\n  Announced on the network as \"%s\".\n", o.name.c_str());
        else std::printf("\n  Not announced automatically (%s); add it by address.\n", error.c_str());
    }

    std::string error;
    if (!o.awake) {
        std::printf("\n  This computer may go to sleep; it can't help then.\n");
    } else if (keep_awake(error)) {
        std::printf(
            "\n  Overnight: this computer stays awake while this window is open. You can lock it\n"
            "  and turn the screen off. Laptop: keep it plugged in and the lid open.\n");
    } else {
        std::printf("\n  Couldn't keep this computer awake (%s): turn off automatic sleep in its power\n"
                    "  settings if it should help overnight.\n", error.c_str());
    }

    std::printf(
        "\n  Keep this window open while the phones use it; close it to stop.\n"
        "  Only run it on networks you trust (home Wi-Fi or the Crewbit private network):\n"
        "  anyone on the network could send it work.\n\n");
    std::fflush(stdout);

    const std::string endpoint = o.host + ":" + std::to_string(o.port);
    const std::string cache_str = cache.string();
    // Blocks while serving; only returns if it couldn't start.
    ggml_backend_rpc_start_server(endpoint.c_str(), o.cache ? cache_str.c_str() : nullptr, (size_t) o.threads,
                                  devices.size(), devices.data());
    std::fprintf(stderr, "Couldn't listen on %s. Is another helper already running? Try --port %d.\n", endpoint.c_str(),
                 o.port + 1);
    return 1;
}
