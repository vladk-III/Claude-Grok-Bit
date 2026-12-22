// Usage: connection-check model.gguf host:port helper-command...
// A main phone's connection to a helper, from start to finish: knocking while
// the helper is busy, losing the helper mid-chat without crashing, and using it
// again once it is back. Starts and stops the helper itself (Linux).
#include "ggml-backend.h"
#include "ggml-rpc.h"
#include "llama.h"

#include <arpa/inet.h>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>

static int failures = 0;
static void check(bool ok, const char * what) {
    std::printf("%s: %s\n", ok ? "PASS" : "FAIL", what);
    std::fflush(stdout);
    if (!ok) failures++;
}

static bool knock(const std::string & endpoint) {
    const size_t colon = endpoint.rfind(':');
    sockaddr_in addr = {};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(std::atoi(endpoint.c_str() + colon + 1));
    inet_pton(AF_INET, endpoint.substr(0, colon).c_str(), &addr.sin_addr);
    const int fd = socket(AF_INET, SOCK_STREAM, 0);
    timeval t = { 1, 0 };
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof(t));
    const bool ok = connect(fd, (sockaddr *) &addr, sizeof(addr)) == 0;
    close(fd);
    return ok;
}

static pid_t start_helper(char ** command, const std::string & endpoint) {
    const pid_t pid = fork();
    if (pid == 0) {
        execv(command[0], command);
        _exit(127);
    }
    for (int i = 0; i < 100 && !knock(endpoint); i++) usleep(100000);
    return pid;
}

static void stop_helper(pid_t pid) {
    kill(pid, SIGKILL);
    waitpid(pid, nullptr, 0);
}

struct Model {
    llama_model * model = nullptr;
    llama_context * ctx = nullptr;

    bool load(const char * path, const char * endpoint) {
        ggml_backend_reg_t reg = ggml_backend_rpc_add_server(endpoint);
        if (!reg) return false;
        ggml_backend_dev_t devices[] = { ggml_backend_reg_dev_get(reg, 0), nullptr };
        auto mp = llama_model_default_params();
        mp.devices = devices;
        mp.n_gpu_layers = 999;
        model = llama_model_load_from_file(path, mp);
        if (!model) return false;
        auto cp = llama_context_default_params();
        cp.n_ctx = 256;
        ctx = llama_init_from_model(model, cp);
        return ctx != nullptr;
    }
    /// True if the reply step ran and the helper was still there afterwards.
    bool step(const char * endpoint) {
        llama_token token = 1;
        if (llama_decode(ctx, llama_batch_get_one(&token, 1))) return false;
        llama_synchronize(ctx);
        return ggml_backend_rpc_connection_rtt_us(endpoint) >= 0;
    }
    void free() {
        if (ctx) llama_free(ctx);
        if (model) llama_model_free(model);
        ctx = nullptr;
        model = nullptr;
    }
};

int main(int argc, char ** argv) {
    if (argc < 4) return 2;
    if (std::string(argv[1]) == "--second") return ggml_backend_rpc_add_server(argv[2]) ? 1 : 0;
    const char * path = argv[1];
    const char * endpoint = argv[2];
    llama_backend_init();
    llama_log_set([](ggml_log_level, const char *, void *) {}, nullptr);

    check(ggml_backend_rpc_connection_rtt_us(endpoint) < 0, "no connection before loading");
    pid_t helper = start_helper(argv + 3, endpoint);
    Model m;
    check(m.load(path, endpoint), "model loads on the helper");
    check(m.step(endpoint), "a reply step works");
    std::printf("round trip on the open connection: %.3f ms\n", ggml_backend_rpc_connection_rtt_us(endpoint) / 1000.0);

    int answered = 0;
    for (int i = 0; i < 8; i++) answered += knock(endpoint);
    std::printf("knocks answered while busy: %d of 8\n", answered);
    check(answered == 8, "a busy helper still answers knocks");
    check(m.step(endpoint), "a reply step works after the knocks");

    stop_helper(helper);
    usleep(200000);
    check(ggml_backend_rpc_connection_rtt_us(endpoint) < 0, "a stopped helper is noticed");
    check(!m.step(endpoint), "a reply step reports the lost helper");
    m.free();
    check(true, "the model can be freed without a crash");

    helper = start_helper(argv + 3, endpoint);
    check(m.load(path, endpoint) && m.step(endpoint), "the helper is used again once it's back");

    // Another phone while this one holds the helper: a clear "no", not a hang.
    if (const pid_t other = fork()) {
        int status = 0;
        waitpid(other, &status, 0);
        check(WIFEXITED(status) && WEXITSTATUS(status) == 0, "a second phone is turned away");
    } else {
        execl("/proc/self/exe", argv[0], "--second", endpoint, "x", (char *) nullptr);
        _exit(1);
    }
    m.free();
    stop_helper(helper);
    return failures ? 1 : 0;
}
