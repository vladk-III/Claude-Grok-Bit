#pragma once
// Runs a model on this computer, with part of its layers on helper phones.
#include <atomic>
#include <functional>
#include <mutex>
#include <string>
#include <vector>

#include "placement.h"

struct llama_model;
struct llama_context;
struct mtmd_context;

struct Helper {
    std::string name, host, id;
    int port = 50052;
    double ram_mb = 0;
    std::string endpoint() const { return host + ":" + std::to_string(port); }
};

/// What a model file needs, read from its header.
using ModelNeeds = placement::Needs;
bool read_needs(const std::string & path, ModelNeeds & out);

struct Plan {
    int local = 0;             // layers on this computer
    std::vector<int> helpers;  // layers per helper, in the given order
    std::string error;
    bool by_speed = false;     // placed for the least time per word, by measuring each device
    double word_ms = 0;        // that time, as expected
    struct Speed {
        double layer_ms, wait_ms;
    };
    std::vector<Speed> speeds;  // per helper, if by_speed
};
/// By memory alone: this computer first; phones take what doesn't fit, or with `share`
/// always a part that matches their memory. load() improves on the first by measuring.
Plan plan_layers(const ModelNeeds & m, double local_mb, const std::vector<Helper> & helpers, bool share);

struct ChatTurn {
    std::string role, content;
};
struct ChatRequest {
    std::vector<ChatTurn> messages;
    int max_tokens = 1024;
    float temperature = 0.7f;
    std::string grammar;
    /// Picture files (JPEG or PNG), in the order of the picture_marker()s in the messages.
    std::vector<std::string> pictures;
};
/// Stands for a picture in a message's text.
const char * picture_marker();
/// The file a model needs to see pictures sits next to it under this name.
std::string eyes_for(const std::string & model_path);
struct ChatResult {
    int prompt_tokens = 0, reply_tokens = 0;
    double tokens_per_second = 0;
    bool cut_off = false;
};

/// A helper left, or (`busy`) didn't take its part of the model.
struct HelperLost {
    std::string endpoint;
    bool busy = false;
};

class Engine {
public:
    Engine(int threads, bool cpu_only);
    /// Loads a model; throws std::runtime_error with a message for the user, or HelperLost.
    void load(const std::string & path, const std::vector<Helper> & helpers, bool share, std::function<void(float)> progress);
    void unload();
    bool loaded() const { return model_ != nullptr; }
    const std::string & path() const { return path_; }
    /// Endpoint of a helper holding part of the model that is gone, or "".
    std::string lost() const;
    /// Writes a reply. `text(piece, thinking)` returns false to stop. `said` collects its
    /// tokens; after HelperLost, the same call with them carries on where it stopped.
    ChatResult chat(const ChatRequest & r, std::vector<int> & said, const std::function<bool(const std::string &, bool)> & text);
    /// Memory a model may use here, in MB.
    double local_mb() const;
    double total_mb() const;
    double most_mb = 0;  // if set, local_mb() is this

    Plan plan;                    // of the loaded model
    std::vector<Helper> helpers;  // of the loaded model, in the plan's order

private:
    int read_pictures(const ChatRequest & r, const std::string & prompt);
    int threads_;
    bool cpu_only_;
    std::string path_;
    llama_model * model_ = nullptr;
    llama_context * ctx_ = nullptr;
    mtmd_context * eyes_ = nullptr;
    std::vector<int> cached_;  // tokens the context already holds
};
