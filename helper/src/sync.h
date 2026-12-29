#pragma once
#include <filesystem>
#include <map>
#include <mutex>
#include <string>

namespace httplib {
class Server;
}

/// Passes what the user's own devices sync from one to the other. The pieces come
/// locked, under names that mean nothing here: this program can't read them, and
/// only hands them to who knows the box's door.
class SyncBoxes {
  public:
    explicit SyncBoxes(std::filesystem::path dir) : dir_(std::move(dir)) {}
    /// Makes a box, or checks that `door` fits the one there. Only for this computer's browser.
    void open(const std::string & box, const std::string & door);
    void forget(const std::string & box, const std::string & door);
    /// Adds /sync/list, /sync/get and /sync/put.
    void routes(httplib::Server & http);
    /// Listens for phones on every network, on `port`, in the background.
    void listen(int port);
    std::string error();

  private:
    struct Part {
        std::string rev;
        size_t size = 0;
    };
    struct Box {
        std::string door;
        std::map<std::string, Part> parts;
    };
    Box & at(const std::string & box, const std::string & door);  // with m_ held
    std::filesystem::path dir_;
    std::mutex m_;
    std::map<std::string, Box> boxes_;  // read from disk when first asked for
    std::string error_;
};
