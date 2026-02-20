/**
 * ExecuTorchSAM2Module.m
 * Objective-C bridge — exposes the Swift ExecuTorchSAM2 class to React Native's
 * NativeModules system.
 *
 * All methods are async (Promise-based) because ExecuTorch inference is blocking;
 * they dispatch to a background queue inside the Swift implementation.
 */

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(ExecuTorchSAM2, NSObject)

RCT_EXTERN_METHOD(
  encodeImage:(NSString *)uri
  resolve:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

RCT_EXTERN_METHOD(
  decodeMask:(double)pointX
  :(double)pointY
  resolve:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

RCT_EXTERN_METHOD(
  applyMask:(NSString *)imageUri
  maskBase64:(NSString *)maskBase64
  resolve:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

+ (BOOL)requiresMainQueueSetup { return NO; }

@end
