#pragma once
#include <string>
#include <vector>

/// A program running in the background, stopped with this object.
class Process {
public:
    ~Process() { stop(); }
    /// Starts `args[0]` from the PATH, without a shell. Its messages go to `log`.
    bool start(const std::vector<std::string> & args, const std::string & log);
    /// True while running; afterwards `code` holds how it ended.
    bool running();
    void stop();
    int code = -1;

private:
#ifdef _WIN32
    void * handle_ = nullptr;
#else
    int pid_ = 0;
#endif
};
