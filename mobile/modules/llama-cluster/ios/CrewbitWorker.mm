#import "CrewbitWorker.h"

#import <TargetConditionals.h>
#import <mach/mach.h>
#import <os/proc.h>
#import <signal.h>
#import <sys/sysctl.h>

#include <algorithm>
#include <atomic>
#include <cstring>
#include <mutex>
#include <string>

#include "ggml-backend.h"
#include "ggml-rpc.h"
#include "ggml.h"

// Kept free for the app itself, so iOS doesn't close it for using too much memory.
static const double kReserveMb = 500;

static std::mutex g_mu;
static std::string g_peer;  // guarded by g_mu
static std::atomic<bool> g_listening{false};

/// The server reports that it's ready and who is connected only through ggml's log.
static void onLog(enum ggml_log_level, const char *text, void *) {
  static const char kConnected[] = "RPC client connected: ";
  if (std::strncmp(text, "RPC server listening", 20) == 0) g_listening = true;
  {
    std::lock_guard<std::mutex> lock(g_mu);
    if (std::strncmp(text, kConnected, sizeof(kConnected) - 1) == 0) {
      g_peer.assign(text + sizeof(kConnected) - 1);
      while (!g_peer.empty() && isspace((unsigned char)g_peer.back())) g_peer.pop_back();
    } else if (std::strncmp(text, "RPC client disconnected", 23) == 0) {
      g_peer.clear();
    }
  }
  fputs(text, stderr);
}

static double footprintMb() {
  task_vm_info_data_t info;
  mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
  if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&info, &count) != KERN_SUCCESS) return 0;
  return info.phys_footprint / 1048576.0;
}

static size_t fastCores() {
  int n = 0;
  size_t size = sizeof(n);
  if (sysctlbyname("hw.perflevel0.logicalcpu", &n, &size, nullptr, 0) != 0 || n < 1) n = 2;
  return (size_t)std::clamp(n, 2, 6);
}

/// The GPU, or the CPU in the simulator (its Metal can't run ggml).
static ggml_backend_dev_t pickDevice() {
#if !TARGET_OS_SIMULATOR
  for (size_t i = 0; i < ggml_backend_dev_count(); i++) {
    ggml_backend_dev_t dev = ggml_backend_dev_get(i);
    const auto type = ggml_backend_dev_type(dev);
    if (type == GGML_BACKEND_DEVICE_TYPE_GPU || type == GGML_BACKEND_DEVICE_TYPE_IGPU) return dev;
  }
#endif
  return ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_CPU);
}

@implementation CrewbitWorker {
  NSString *_state;
  NSString *_error;
  double _baselineMb;
  BOOL _threadAlive;
  BOOL _wanted;
}

+ (CrewbitWorker *)shared {
  static CrewbitWorker *worker;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    worker = [CrewbitWorker new];
    signal(SIGPIPE, SIG_IGN);
    ggml_log_set(onLog, nullptr);
  });
  return worker;
}

- (instancetype)init {
  if ((self = [super init])) _state = @"stopped";
  return self;
}

- (NSString *)state {
  // Setting up the GPU takes a few seconds; it's running once it accepts connections.
  @synchronized(self) { return [_state isEqual:@"running"] && !g_listening ? @"starting" : _state; }
}

- (NSString *)error {
  @synchronized(self) { return _error; }
}

- (NSString *)peer {
  std::lock_guard<std::mutex> lock(g_mu);
  return g_peer.empty() ? nil : @(g_peer.c_str());
}

- (double)availableMb {
#if TARGET_OS_SIMULATOR
  return 2048;  // the simulator has no per-app limit to report
#else
  return std::max(0.0, os_proc_available_memory() / 1048576.0 - kReserveMb);
#endif
}

- (double)heldMb {
  @synchronized(self) { return _threadAlive ? std::max(0.0, footprintMb() - _baselineMb) : 0; }
}

- (void)allowOnly:(NSString *)ip {
  ggml_backend_rpc_server_allow(ip.UTF8String);
}

- (void)startOnPort:(int)port cacheDir:(NSString *)cacheDir {
  @synchronized(self) {
    if (_wanted) return;
    _wanted = YES;
    _error = nil;
    _state = @"starting";
    if (_threadAlive) return;  // still stopping: it starts over when it's done
    _threadAlive = YES;
    _baselineMb = footprintMb();
  }
  [NSFileManager.defaultManager createDirectoryAtPath:cacheDir withIntermediateDirectories:YES attributes:nil error:nil];
  NSThread *thread = [[NSThread alloc] initWithBlock:^{ [self serveOnPort:port cacheDir:cacheDir]; }];
  thread.name = @"cluster-worker";
  thread.stackSize = 16 << 20;  // the server walks big model graphs recursively
  thread.qualityOfService = NSQualityOfServiceUserInitiated;
  [thread start];
}

- (void)stop {
  @synchronized(self) {
    _wanted = NO;
    if (_threadAlive) ggml_backend_rpc_server_stop(true);
    _state = @"stopped";
    _error = nil;
  }
}

- (void)serveOnPort:(int)port cacheDir:(NSString *)cacheDir {
  const std::string endpoint = "0.0.0.0:" + std::to_string(port);
  while (true) {
    ggml_backend_dev_t dev = pickDevice();
    @synchronized(self) {
      if (!_wanted) {
        _threadAlive = NO;
        return;
      }
      ggml_backend_rpc_server_stop(false);
      g_listening = false;
      _state = @"running";
    }
    // Blocks until stopped, or returns at once if it couldn't start.
    if (dev) ggml_backend_rpc_start_server(endpoint.c_str(), cacheDir.UTF8String, fastCores(), 1, &dev);
    {
      std::lock_guard<std::mutex> lock(g_mu);
      g_peer.clear();
    }
    @synchronized(self) {
      // Stopped and started again meanwhile: go round once more.
      if (_wanted && [_state isEqual:@"starting"]) continue;
      if (_wanted) {
        _state = @"error";
        _error = @"The helper stopped unexpectedly. Close Thingkin fully, open it and try again.";
      }
      _wanted = NO;
      _threadAlive = NO;
      return;
    }
  }
}

@end
