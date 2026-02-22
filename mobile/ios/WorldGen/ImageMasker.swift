import Foundation
import UIKit
import CoreImage

/// ImageMasker — React Native native module.
///
/// Composites a binary grayscale mask PNG onto a source photo using
/// Core Image (CIBlendWithMask), producing a transparent-background PNG.
///
/// Usage from JS (via NativeModules.ImageMasker):
///   applyMask(photoUri, maskBase64, invertMask) → Promise<string (file:// URI)>
///
/// photoUri   — file:// URI of the source photo
/// maskBase64 — raw base64 (no data: prefix) of a grayscale PNG mask
///              white = keep pixel, black = make transparent
/// invertMask — if true, invert the mask before compositing (scene mode)
@objc(ImageMasker)
class ImageMasker: NSObject {

  @objc
  func applyMask(
    _ photoUri: String,
    maskBase64: String,
    invertMask: Bool,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.global(qos: .userInitiated).async {
      // 1. Load source photo
      let photoPath = photoUri.hasPrefix("file://")
        ? String(photoUri.dropFirst(7))
        : photoUri
      guard let sourceUI = UIImage(contentsOfFile: photoPath),
            let sourceCG = sourceUI.cgImage else {
        reject("ERR_PHOTO", "Cannot load photo at \(photoPath)", nil)
        return
      }

      // 2. Decode mask base64 → UIImage
      // Accept both raw base64 and data URI format
      let b64 = maskBase64.contains(",")
        ? String(maskBase64.drop(while: { $0 != "," }).dropFirst())
        : maskBase64
      guard let maskData = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
            let maskUI = UIImage(data: maskData) else {
        reject("ERR_MASK", "Cannot decode mask PNG", nil)
        return
      }

      // 3. Scale mask to match source photo pixel dimensions
      let pw = CGFloat(sourceCG.width)
      let ph = CGFloat(sourceCG.height)
      let fmt = UIGraphicsImageRendererFormat()
      fmt.scale = 1.0 // pixel-exact — no UIScreen scaling
      let scaledMaskUI = UIGraphicsImageRenderer(
        size: CGSize(width: pw, height: ph), format: fmt
      ).image { _ in
        maskUI.draw(in: CGRect(x: 0, y: 0, width: pw, height: ph))
      }
      guard let scaledMaskCG = scaledMaskUI.cgImage else {
        reject("ERR_SCALE", "Cannot scale mask image", nil)
        return
      }

      // 4. Composite with CIBlendWithMask
      //    white mask → foreground (source photo)
      //    black mask → background (transparent)
      let srcCI  = CIImage(cgImage: sourceCG)
      var maskCI = CIImage(cgImage: scaledMaskCG)

      if invertMask {
        maskCI = maskCI.applyingFilter("CIColorInvert")
      }

      let transparent = CIImage(
        color: CIColor(red: 0, green: 0, blue: 0, alpha: 0)
      ).cropped(to: srcCI.extent)

      guard let blendFilter = CIFilter(name: "CIBlendWithMask") else {
        reject("ERR_FILTER", "CIBlendWithMask unavailable", nil)
        return
      }
      blendFilter.setValue(srcCI,        forKey: kCIInputImageKey)
      blendFilter.setValue(transparent,  forKey: kCIInputBackgroundImageKey)
      blendFilter.setValue(maskCI,       forKey: kCIInputMaskImageKey)

      guard let outCI = blendFilter.outputImage else {
        reject("ERR_BLEND", "CIBlendWithMask produced no output", nil)
        return
      }

      // 5. Render to CGImage preserving alpha
      let ciCtx = CIContext(options: [.workingColorSpace: CGColorSpaceCreateDeviceRGB()])
      guard let outCG = ciCtx.createCGImage(
        outCI, from: outCI.extent,
        format: .RGBA8,
        colorSpace: CGColorSpaceCreateDeviceRGB()
      ) else {
        reject("ERR_RENDER", "Failed to render output CGImage", nil)
        return
      }

      // 6. Encode as PNG and write to temp directory
      let outUI = UIImage(cgImage: outCG)
      guard let pngData = outUI.pngData() else {
        reject("ERR_PNG", "pngData() returned nil", nil)
        return
      }

      let filename = "cutout_\(UInt64(Date().timeIntervalSince1970 * 1000)).png"
      let outURL = FileManager.default.temporaryDirectory
        .appendingPathComponent(filename)
      do {
        try pngData.write(to: outURL)
        resolve("file://" + outURL.path)
      } catch {
        reject("ERR_WRITE", error.localizedDescription, error)
      }
    }
  }

  @objc static func requiresMainQueueSetup() -> Bool { return false }
}
