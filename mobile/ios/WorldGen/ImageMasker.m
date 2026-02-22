//
//  ImageMasker.m — ObjC bridge for ImageMasker.swift
//
//  Registers ImageMasker as a React Native native module so it is accessible
//  via NativeModules.ImageMasker in JavaScript.
//
//  After adding this file and ImageMasker.swift to the Xcode project target
//  (WorldGen target), run `npx expo run:ios` to rebuild.
//

#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(ImageMasker, NSObject)

RCT_EXTERN_METHOD(
  applyMask:(NSString *)photoUri
  maskBase64:(NSString *)maskBase64
  invertMask:(BOOL)invertMask
  resolve:(RCTPromiseResolveBlock)resolve
  reject:(RCTPromiseRejectBlock)reject
)

@end
