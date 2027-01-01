#pragma once
#include <filesystem>
#include <string>
#include <vector>

struct HostOptions {
    int port = 50054;
    int sync_port = 50055;   // where phones sync with this computer
    int hello_port = 50053;  // where phones report in after scanning the code
    int threads = 4;
    int wait_s = 60;  // for a helper that just left, when the model doesn't fit without it
    bool cpu_only = false;
    double memory_mb = 0;    // most memory a model may use here, 0 for what is free
    std::string version, name, id;
    std::filesystem::path dir;      // settings
    std::filesystem::path models;   // downloaded models
    std::vector<std::string> origins;  // websites that may use it
};

/// Lets this computer be the main device: the Thingkin website, open in this
/// computer's browser, picks a model and chats with it; phones hold part of it.
/// Runs in the background. False when the port is taken.
bool start_host(const HostOptions & o);
