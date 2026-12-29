#pragma once
// Which helpers can be counted on. One that leaves once may be used again right
// away; one that keeps leaving, or doesn't answer while loading, sits out for a
// while, longer each time. The phone app has the same rules (shared/src/pairing.ts).
#include <algorithm>
#include <map>
#include <string>
#include <vector>

class Health {
public:
    /// `busy`: it accepted the connection but didn't take part, so trying again soon is pointless.
    void failed(const std::string & helper, double now_s, bool busy) {
        auto & f = failures_[helper];
        f.erase(std::remove_if(f.begin(), f.end(), [&](double t) { return now_s - t > kForget; }), f.end());
        f.push_back(now_s);
        const int n = (int) f.size() - (busy ? 0 : 1);
        until_[helper] = n <= 0 ? 0 : now_s + std::min(30.0, (double) (1 << std::min(n, 5))) * 60;
    }
    bool resting(const std::string & helper, double now_s) const {
        const auto it = until_.find(helper);
        return it != until_.end() && now_s < it->second;
    }
    void forget() {
        failures_.clear();
        until_.clear();
    }

private:
    static constexpr double kForget = 3600;
    std::map<std::string, std::vector<double>> failures_;
    std::map<std::string, double> until_;
};
