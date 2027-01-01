#include "awake.h"

#if defined(_WIN32)
#include <windows.h>

bool keep_awake(std::string & error) {
    // Holds until the calling thread ends: call it from the main thread.
    if (SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)) return true;
    error = "Windows refused";
    return false;
}

#elif defined(__APPLE__)
#include <IOKit/pwr_mgt/IOPMLib.h>

bool keep_awake(std::string & error) {
    IOPMAssertionID id;
    if (IOPMAssertionCreateWithName(kIOPMAssertPreventUserIdleSystemSleep, kIOPMAssertionLevelOn,
                                    CFSTR("Thingkin Helper is lending this Mac to your phone"), &id) == kIOReturnSuccess) {
        return true;
    }
    error = "macOS refused";
    return false;
}

#else  // Linux: systemd's inhibitor, held by a small process that ends with this one.
#include <csignal>
#include <cstdlib>
#include <chrono>
#include <sys/types.h>
#include <sys/wait.h>
#include <thread>
#include <unistd.h>
#if defined(__linux__)
#include <sys/prctl.h>
#endif

bool keep_awake(std::string & error) {
    if (std::system("command -v systemd-inhibit >/dev/null 2>&1") != 0) {
        error = "systemd-inhibit isn't installed";
        return false;
    }
    const std::string pid_text = std::to_string(getpid());
    const pid_t pid = fork();
    if (pid == 0) {
#if defined(__linux__)
        prctl(PR_SET_PDEATHSIG, SIGTERM);
#endif
        if (!std::freopen("/dev/null", "w", stderr)) _exit(127);
        execlp("systemd-inhibit", "systemd-inhibit", "--what=sleep:idle", "--who=Thingkin Helper",
               "--why=Lending this computer to a phone", "--mode=block", "tail", "-f", "/dev/null",
               ("--pid=" + pid_text).c_str(), (char *) nullptr);
        _exit(127);
    }
    // Refused (no permission, no systemd running): it ends straight away.
    std::this_thread::sleep_for(std::chrono::milliseconds(700));
    if (pid < 0 || waitpid(pid, nullptr, WNOHANG) != 0) {
        error = "the system refused";
        return false;
    }
    return true;
}
#endif
