#import <React/RCTBridgeModule.h>

/**
 * SAM2Module — Obj-C bridge for the SAM2Module Swift class.
 *
 * Exposes three methods to JS via NativeModules.SAM2Module:
 *   loadModels()              → Promise<boolean>
 *   encodeImage(uri)          → Promise<boolean>
 *   decodeMask(pointsJson)    → Promise<string>  (base64 PNG)
 */
@interface RCT_EXTERN_MODULE(SAM2Module, NSObject)

RCT_EXTERN_METHOD(
  loadModels:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

RCT_EXTERN_METHOD(
  encodeImage:(NSString *)imageUri
  resolve:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

RCT_EXTERN_METHOD(
  decodeMask:(NSString *)pointsJson
  resolve:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

@end
