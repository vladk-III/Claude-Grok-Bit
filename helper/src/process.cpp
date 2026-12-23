#include "process.h"

#ifdef _WIN32
#include <windows.h>

static std::wstring widen(const std::string & s) {
    const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int) s.size(), nullptr, 0);
    std::wstring out((size_t) n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), (int) s.size(), out.data(), n);
    return out;
}

bool Process::start(const std::vector<std::string> & args, const std::string & log) {
    stop();
    std::wstring line;
    for (const auto & a : args) {
        // Paths and web addresses: these never hold a quote or end in a backslash.
        if (a.find('"') != std::string::npos || (!a.empty() && a.back() == '\\')) return false;
        line += (line.empty() ? L"\"" : L" \"") + widen(a) + L"\"";
    }
    SECURITY_ATTRIBUTES share{sizeof(share), nullptr, TRUE};
    HANDLE file = CreateFileW(widen(log).c_str(), GENERIC_WRITE, FILE_SHARE_READ, &share, CREATE_ALWAYS, 0, nullptr);
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdOutput = si.hStdError = file;
    PROCESS_INFORMATION pi{};
    const BOOL ok = CreateProcessW(nullptr, line.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
    if (!ok) return false;
    CloseHandle(pi.hThread);
    handle_ = pi.hProcess;
    return true;
}

bool Process::running() {
    if (!handle_) return false;
    if (WaitForSingleObject(handle_, 0) == WAIT_TIMEOUT) return true;
    DWORD c = 1;
    GetExitCodeProcess(handle_, &c);
    code = (int) c;
    CloseHandle(handle_);
    handle_ = nullptr;
    return false;
}

void Process::stop() {
    if (!handle_) return;
    TerminateProcess(handle_, 1);
    WaitForSingleObject(handle_, 5000);
    CloseHandle(handle_);
    handle_ = nullptr;
}

#else
#include <csignal>
#include <fcntl.h>
#include <sys/wait.h>
#include <unistd.h>

bool Process::start(const std::vector<std::string> & args, const std::string & log) {
    stop();
    // Everything is prepared first: after fork only simple calls are safe.
    std::vector<char *> argv;
    for (const auto & a : args) argv.push_back(const_cast<char *>(a.c_str()));
    argv.push_back(nullptr);
    const pid_t pid = fork();
    if (pid < 0) return false;
    if (pid == 0) {
        const int out = open(log.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0600);
        if (out >= 0) {
            dup2(out, 1);
            dup2(out, 2);
        }
        for (int fd = 3; fd < 256; fd++) close(fd);
        execvp(argv[0], argv.data());
        _exit(127);
    }
    pid_ = pid;
    return true;
}

bool Process::running() {
    if (!pid_) return false;
    int status = 0;
    if (waitpid(pid_, &status, WNOHANG) == 0) return true;
    code = WIFEXITED(status) ? WEXITSTATUS(status) : 1;
    pid_ = 0;
    return false;
}

void Process::stop() {
    if (!pid_) return;
    kill(pid_, SIGTERM);
    waitpid(pid_, nullptr, 0);
    pid_ = 0;
}
#endif
