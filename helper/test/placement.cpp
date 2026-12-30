// Checks the split of a shared model against trying every possibility, and the speed test on this processor.
#include "placement.h"

#include <cstdio>
#include <random>

using namespace placement;

static double by_trying(int left, const std::vector<Device> & d, size_t i) {
    if (i == d.size()) return left == 0 ? 0 : 1e18;
    double best = 1e18;
    for (int k = 0; k <= std::min(left, d[i].room); k++) {
        best = std::min(best, (k ? d[i].wait_ms + k * d[i].layer_ms : 0) + by_trying(left - k, d, i + 1));
    }
    return best;
}

static int failed = 0;
static void check(bool ok, const char * what) {
    std::printf("%s: %s\n", ok ? "PASS" : "FAIL", what);
    failed += !ok;
}

int main() {
    std::mt19937 r(7);
    auto pick = [&](int a, int b) { return a + (int) (r() % (unsigned) (b - a + 1)); };
    int wrong = 0, fit = 0;
    for (int q = 0; q < 4000; q++) {
        const int layers = pick(1, 14);
        std::vector<Device> d = {{pick(0, 10), pick(1, 90) / 10.0, 0}};
        for (int i = pick(1, 3); i > 0; i--) d.push_back({pick(0, 9), pick(1, 90) / 10.0, pick(0, 300) / 10.0});
        const auto split = fastest(layers, d);
        const double best = by_trying(layers, d, 0);
        if (split.empty()) {
            wrong += best < 1e17;
            continue;
        }
        fit++;
        int sum = 0;
        for (size_t i = 0; i < d.size(); i++) {
            sum += split[i];
            wrong += split[i] < 0 || split[i] > d[i].room;
        }
        wrong += sum != layers || std::abs(word_ms(d, split) - best) > 1e-6;
    }
    std::printf("%d random cases that fit\n", fit);
    check(wrong == 0 && fit > 1000, "the split is always the fastest that fits");
    check(fastest(20, {{12, 2, 0}, {20, 2, 8}, {20, 2, 40}}) == std::vector<int>({12, 8, 0}), "a helper that's far away is left out");
    check(fastest(20, {{12, 5, 0}, {20, 0.5, 8}}) == std::vector<int>({0, 20}), "a much faster helper gets everything");
    check(fastest(20, {{5, 1, 0}, {6, 1, 1}}).empty(), "too little room is noticed");

    ggml_backend_dev_t cpu = ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_CPU);
    const auto start = std::chrono::steady_clock::now();
    const Speed one = measure("", cpu, 1);
    const double took = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
    std::printf("this processor, one thread: %.1f GB/s, measured in %.1f s\n", one.mb_per_ms * 1000 / 1024, took);
    check(one.ok() && one.mb_per_ms > 0.1 && one.wait_ms < 20 && took < 20, "a processor's speed can be measured");
    return failed != 0;
}
