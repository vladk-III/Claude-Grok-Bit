#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// This device as a cluster helper: llama.cpp's RPC server on the GPU (Metal).
@interface CrewbitWorker : NSObject

@property(class, readonly) CrewbitWorker *shared;

/// "stopped", "starting", "running" or "error".
@property(readonly, copy) NSString *state;
@property(readonly, copy, nullable) NSString *error;
/// Address of the main phone while it's connected.
@property(readonly, copy, nullable) NSString *peer;
/// Memory this device can lend right now, in MB.
@property(readonly) double availableMb;
/// Memory the helper holds for the model, in MB.
@property(readonly) double heldMb;

/// Only accept this IPv4 address (the main phone from a scanned code); nil accepts any.
- (void)allowOnly:(nullable NSString *)ip;
- (void)startOnPort:(int)port cacheDir:(NSString *)cacheDir;
- (void)stop;

@end

NS_ASSUME_NONNULL_END
