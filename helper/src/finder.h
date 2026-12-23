#pragma once
#include <string>
#include <vector>

/// A phone or computer that lends itself to a cluster.
struct Peer {
    std::string name, host, id;
    int port = 50052;
    double ram_mb = 0;
};

/// Looks for sharing phones and computers on the network (mDNS), for `ms`.
std::vector<Peer> find_peers(int ms);

/// How long a connection to host:port takes to set up in ms (one round trip), or -1.
double probe_ms(const std::string & host, int port, int timeout_ms);
