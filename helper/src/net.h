#pragma once
#include <string>
#include <vector>

// IPv4 addresses phones on the same network (or the Crewbit private network)
// can reach this computer on; loopback and link-local addresses are left out.
std::vector<std::string> lan_addresses();

// This computer's name, e.g. "Alexs-MacBook-Pro".
std::string host_name();

// Lends this computer to phones that find it over mDNS (the same service the
// Android helper advertises). Returns false, with a reason, when it can't.
bool advertise(const std::string & name, int port, const std::vector<std::pair<std::string, std::string>> & txt,
               std::string & error);
