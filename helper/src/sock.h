#pragma once
// The few socket calls that differ between Windows and everything else.
#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
using sock_t = SOCKET;
static const sock_t kNoSock = INVALID_SOCKET;
inline void close_sock(sock_t s) { closesocket(s); }
inline int sock_error() { return WSAGetLastError(); }
/// Windows (often Hyper-V or Docker) keeps some port ranges to itself; no program can be using them.
inline bool port_reserved(int err) { return err == WSAEACCES; }
inline void set_blocking(sock_t s, bool on) { u_long v = on ? 0 : 1; ioctlsocket(s, FIONBIO, &v); }
inline void set_timeout(sock_t s, int ms) {
    DWORD v = (DWORD) ms;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (const char *) &v, sizeof(v));
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, (const char *) &v, sizeof(v));
}
#else
#include <arpa/inet.h>
#include <cerrno>
#include <fcntl.h>
#include <netinet/in.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>
using sock_t = int;
static const sock_t kNoSock = -1;
inline void close_sock(sock_t s) { close(s); }
inline int sock_error() { return errno; }
inline bool port_reserved(int) { return false; }
inline void set_blocking(sock_t s, bool on) {
    const int f = fcntl(s, F_GETFL, 0);
    fcntl(s, F_SETFL, on ? (f & ~O_NONBLOCK) : (f | O_NONBLOCK));
}
inline void set_timeout(sock_t s, int ms) {
    timeval v{ms / 1000, (ms % 1000) * 1000};
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &v, sizeof(v));
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &v, sizeof(v));
}
#endif
