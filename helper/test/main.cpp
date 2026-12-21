// Usage: cluster-check model.gguf host:port
// Puts every layer of the model on the helper at host:port, then generates.
#include "ggml-backend.h"
#include "ggml-rpc.h"
#include "llama.h"

#include <cstdio>
#include <string>
#include <vector>

int main(int argc, char ** argv) {
    if (argc != 3) {
        std::fprintf(stderr, "Usage: cluster-check model.gguf host:port\n");
        return 2;
    }
    llama_backend_init();
    ggml_backend_reg_t reg = ggml_backend_rpc_add_server(argv[2]);
    if (!reg) {
        std::printf("The helper reported no devices\n");
        return 1;
    }
    ggml_backend_register(reg);
    std::vector<ggml_backend_dev_t> devices;
    for (size_t i = 0; i < ggml_backend_reg_dev_count(reg); i++) devices.push_back(ggml_backend_reg_dev_get(reg, i));
    devices.push_back(nullptr);

    auto mp = llama_model_default_params();
    mp.devices = devices.data();
    mp.n_gpu_layers = 999;
    llama_model * model = llama_model_load_from_file(argv[1], mp);
    if (!model) {
        std::printf("The model didn't load\n");
        return 1;
    }
    auto cp = llama_context_default_params();
    cp.n_ctx = 512;
    llama_context * ctx = llama_init_from_model(model, cp);
    if (!ctx) return 1;
    const llama_vocab * vocab = llama_model_get_vocab(model);

    const std::string prompt = "<|im_start|>user\nWhat is the capital of France?<|im_end|>\n<|im_start|>assistant\n";
    std::vector<llama_token> tokens(256);
    tokens.resize(llama_tokenize(vocab, prompt.c_str(), (int) prompt.size(), tokens.data(), (int) tokens.size(), true, true));
    auto * sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(sampler, llama_sampler_init_greedy());

    llama_batch batch = llama_batch_get_one(tokens.data(), (int) tokens.size());
    std::string reply;
    llama_token token;
    for (int i = 0; i < 24; i++) {
        if (llama_decode(ctx, batch)) {
            std::printf("Decoding failed\n");
            return 1;
        }
        token = llama_sampler_sample(sampler, ctx, -1);
        if (llama_vocab_is_eog(vocab, token)) break;
        char piece[128];
        const int n = llama_token_to_piece(vocab, token, piece, sizeof(piece), 0, true);
        if (n > 0) reply.append(piece, n);
        batch = llama_batch_get_one(&token, 1);
    }
    std::printf("REPLY: %s\n", reply.c_str());
    llama_free(ctx);
    llama_model_free(model);
    return 0;
}
