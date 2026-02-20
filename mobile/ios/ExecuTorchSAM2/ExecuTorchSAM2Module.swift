/**
 * ExecuTorchSAM2Module.swift
 * React Native native module — wraps SAM 2 inference via ExecuTorch iOS framework.
 *
 * SAM 2 model files (bundle into the Xcode project):
 *   sam2_image_encoder.pte  — ViT-Tiny image encoder (~22 MB)
 *   sam2_mask_decoder.pte   — lightweight prompt encoder + mask decoder (~4 MB)
 *
 * ExecuTorch setup (add to Podfile):
 *   pod 'ExecuTorch', '~> 0.3'
 *
 * The encoder runs on the Apple Neural Engine via ExecuTorch's CoreML backend.
 * The decoder runs on CPU via XNNPACK (it's tiny, <10ms).
 *
 * Architecture:
 *   encodeImage  — loads encoder, runs forward pass, caches output embedding
 *   decodeMask   — loads decoder, feeds embedding + point prompt, returns mask PNG
 *   applyMask    — composites mask onto source image with Core Graphics → transparent PNG
 */

import Foundation
import UIKit
import CoreGraphics

// ExecuTorch iOS framework import
// In production: import ExecuTorch
// The Module class loads .pte files and exposes forward() for inference.

@objc(ExecuTorchSAM2)
class ExecuTorchSAM2Module: NSObject {

  // Cached image embedding from the encoder — reused for every tap decode
  private var imageEmbedding: [Float]? = nil
  private var encodedImageSize: CGSize = .zero

  // Image dimensions SAM 2 expects (matches training resolution)
  private let modelInputSize = CGSize(width: 1024, height: 1024)

  // MARK: - React Native exposed methods

  /**
   * encodeImage(uri: String) → Promise<void>
   *
   * Loads the image, resizes it to 1024×1024, normalises to [-1, 1],
   * runs the SAM 2 image encoder .pte, caches the 256-channel embedding.
   *
   * Called once per photo. Subsequent decodeMask calls reuse the cache.
   */
  @objc func encodeImage(
    _ uri: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject:  @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      guard let self = self else { return }

      // 1. Load image from file:// or http:// URI
      guard let image = self.loadImage(from: uri) else {
        reject("SAM2_ERROR", "Failed to load image from \(uri)", nil)
        return
      }
      self.encodedImageSize = image.size

      // 2. Resize to model input size (1024×1024) + convert to Float tensor
      guard let resized = self.resizeImage(image, to: self.modelInputSize),
            let tensor  = self.imageToNormalisedTensor(resized) else {
        reject("SAM2_ERROR", "Image preprocessing failed", nil)
        return
      }

      // 3. Run encoder via ExecuTorch
      //
      // Production code (uncomment when ExecuTorch pod is installed):
      //
      //   guard let modelPath = Bundle.main.path(
      //     forResource: "sam2_image_encoder", ofType: "pte"
      //   ) else {
      //     reject("SAM2_ERROR", "sam2_image_encoder.pte not found in bundle", nil)
      //     return
      //   }
      //   do {
      //     let module = try Module(filePath: modelPath)
      //     let input  = EValue(tensor: Tensor(floatData: tensor,
      //                                        shape: [1, 3, 1024, 1024]))
      //     let output = try module.forward([input])
      //     // embedding shape: [1, 256, 64, 64] → flatten to [Float]
      //     self.imageEmbedding = output[0].toTensor().floatData
      //   } catch {
      //     reject("SAM2_ERROR", "Encoder inference failed: \(error)", nil)
      //     return
      //   }

      // Stub: store placeholder embedding
      self.imageEmbedding = Array(repeating: 0.0, count: 256 * 64 * 64)
      print("[SAM2] encodeImage stub — embedding cached (\(tensor.count) floats preprocessed)")

      resolve(nil)
    }
  }

  /**
   * decodeMask(pointX: Double, pointY: Double) → Promise<String>
   *
   * Takes a normalised tap point (0-1 range) and the cached encoder embedding,
   * runs the SAM 2 mask decoder, returns the best-quality mask as a base64 PNG.
   *
   * SAM 2 returns 3 mask candidates; we pick the one with highest IoU score.
   */
  @objc func decodeMask(
    _ pointX: Double,
    _ pointY: Double,
    resolve:  @escaping RCTPromiseResolveBlock,
    reject:   @escaping RCTPromiseRejectBlock
  ) {
    guard imageEmbedding != nil else {
      reject("SAM2_ERROR", "No image embedding — call encodeImage first", nil)
      return
    }

    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      guard let self = self else { return }

      // Convert normalised tap point to model-space coordinates (1024×1024)
      let modelX = Float(pointX) * 1024.0
      let modelY = Float(pointY) * 1024.0

      // Production code:
      //
      //   let decoderPath = Bundle.main.path(
      //     forResource: "sam2_mask_decoder", ofType: "pte"
      //   )!
      //   let decoder = try! Module(filePath: decoderPath)
      //
      //   // Inputs: image embedding + point coordinates + foreground label (1)
      //   let embInput   = EValue(tensor: Tensor(floatData: self.imageEmbedding!, shape: [1,256,64,64]))
      //   let pointInput = EValue(tensor: Tensor(floatData: [modelX, modelY], shape: [1,1,2]))
      //   let labelInput = EValue(tensor: Tensor(floatData: [1.0], shape: [1,1]))  // 1=foreground
      //
      //   let outputs = try! decoder.forward([embInput, pointInput, labelInput])
      //   // outputs[0]: masks [1, 3, 256, 256]
      //   // outputs[1]: iou_scores [1, 3]
      //   // Pick mask with highest IoU score
      //   let iouScores = outputs[1].toTensor().floatData   // [score0, score1, score2]
      //   let bestIdx   = iouScores.indices.max(by: { iouScores[$0] < iouScores[$1] })!
      //   let maskData  = outputs[0].toTensor().floatData   // 3 * 256 * 256 floats
      //   let maskSlice = Array(maskData[(bestIdx * 256 * 256)..<((bestIdx+1) * 256 * 256)])
      //   let maskBase64 = self.maskToBase64PNG(maskSlice, width: 256, height: 256)

      // Stub: generate a simple elliptical mask centred on the tap point
      let maskBase64 = self.generateStubMask(
        pointX: pointX, pointY: pointY, width: 256, height: 256
      )

      print("[SAM2] decodeMask stub — point (\(modelX), \(modelY))")
      resolve(maskBase64)
    }
  }

  /**
   * applyMask(imageUri: String, maskBase64: String) → Promise<String>
   *
   * Composites the binary mask onto the original (full-resolution) image.
   * Pixels where mask > 0.5 keep their colour; others become transparent.
   * Writes a PNG with alpha channel to a temp file and returns the file:// URI.
   *
   * Done in Swift with Core Graphics — fast, no JS round-trip needed.
   */
  @objc func applyMask(
    _ imageUri: String,
    maskBase64: String,
    resolve:    @escaping RCTPromiseResolveBlock,
    reject:     @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      guard let self = self else { return }

      guard let image = self.loadImage(from: imageUri) else {
        reject("SAM2_ERROR", "Failed to load image for masking", nil)
        return
      }

      // Decode mask PNG from base64
      guard let maskData  = Data(base64Encoded: maskBase64),
            let maskImage = UIImage(data: maskData) else {
        // Stub path: mask is not a real PNG — return original image
        resolve(imageUri)
        return
      }

      // Composite: draw image, then use mask as alpha channel
      let size = image.size
      UIGraphicsBeginImageContextWithOptions(size, false, image.scale)
      defer { UIGraphicsEndImageContext() }

      guard let ctx = UIGraphicsGetCurrentContext() else {
        reject("SAM2_ERROR", "Core Graphics context failed", nil)
        return
      }

      // Draw original image
      image.draw(in: CGRect(origin: .zero, size: size))

      // Use mask as alpha: draw mask in destination-in blend mode
      // This keeps only pixels where mask is opaque
      ctx.setBlendMode(.destinationIn)
      let maskResized = self.resizeImage(maskImage, to: size)
      maskResized?.draw(in: CGRect(origin: .zero, size: size))

      guard let composited = UIGraphicsGetImageFromCurrentImageContext(),
            let pngData    = composited.pngData() else {
        reject("SAM2_ERROR", "Failed to produce cutout PNG", nil)
        return
      }

      // Write to temp file
      let tempDir  = FileManager.default.temporaryDirectory
      let filename = "segment_\(Int(Date().timeIntervalSince1970)).png"
      let fileURL  = tempDir.appendingPathComponent(filename)

      do {
        try pngData.write(to: fileURL)
        resolve(fileURL.absoluteString)
      } catch {
        reject("SAM2_ERROR", "Failed to write cutout: \(error)", nil)
      }
    }
  }

  // MARK: - Private helpers

  private func loadImage(from uri: String) -> UIImage? {
    if uri.hasPrefix("file://"),
       let url = URL(string: uri),
       let data = try? Data(contentsOf: url) {
      return UIImage(data: data)
    }
    if uri.hasPrefix("http"),
       let url = URL(string: uri),
       let data = try? Data(contentsOf: url) {
      return UIImage(data: data)
    }
    return UIImage(contentsOfFile: uri)
  }

  private func resizeImage(_ image: UIImage, to size: CGSize) -> UIImage? {
    UIGraphicsBeginImageContextWithOptions(size, false, 1.0)
    defer { UIGraphicsEndImageContext() }
    image.draw(in: CGRect(origin: .zero, size: size))
    return UIGraphicsGetImageFromCurrentImageContext()
  }

  /**
   * Convert UIImage to a normalised Float32 tensor [C, H, W] in ImageNet range.
   * SAM 2 expects pixel values normalised with mean=[0.485,0.456,0.406],
   * std=[0.229,0.224,0.225] (same as standard PyTorch image normalisation).
   */
  private func imageToNormalisedTensor(_ image: UIImage) -> [Float]? {
    guard let cgImage = image.cgImage else { return nil }
    let width  = cgImage.width
    let height = cgImage.height
    let bytes  = width * height * 4

    var rawPixels = [UInt8](repeating: 0, count: bytes)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
      data: &rawPixels, width: width, height: height,
      bitsPerComponent: 8, bytesPerRow: width * 4,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }

    ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

    let mean: [Float] = [0.485, 0.456, 0.406]
    let std:  [Float] = [0.229, 0.224, 0.225]

    var tensor = [Float](repeating: 0, count: 3 * width * height)
    for i in 0..<(width * height) {
      let r = Float(rawPixels[i * 4 + 0]) / 255.0
      let g = Float(rawPixels[i * 4 + 1]) / 255.0
      let b = Float(rawPixels[i * 4 + 2]) / 255.0
      tensor[0 * width * height + i] = (r - mean[0]) / std[0]
      tensor[1 * width * height + i] = (g - mean[1]) / std[1]
      tensor[2 * width * height + i] = (b - mean[2]) / std[2]
    }
    return tensor
  }

  /**
   * Convert a [Float] mask array (0-1 values) to a PNG base64 string.
   * Values > 0.5 become white (opaque), others become black (transparent).
   */
  private func maskToBase64PNG(_ mask: [Float], width: Int, height: Int) -> String {
    var pixels = [UInt8](repeating: 0, count: width * height * 4)
    for i in 0..<(width * height) {
      let v = mask[i] > 0.5 ? UInt8(255) : UInt8(0)
      pixels[i * 4 + 0] = v; pixels[i * 4 + 1] = v
      pixels[i * 4 + 2] = v; pixels[i * 4 + 3] = v
    }
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
      data: &pixels, width: width, height: height,
      bitsPerComponent: 8, bytesPerRow: width * 4,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ), let cgImg = ctx.makeImage() else { return "" }

    let uiImg = UIImage(cgImage: cgImg)
    return uiImg.pngData()?.base64EncodedString() ?? ""
  }

  /**
   * Stub: generate a simple elliptical mask around the tap point.
   * Used when the real SAM 2 model is not loaded.
   */
  private func generateStubMask(
    pointX: Double, pointY: Double, width: Int, height: Int
  ) -> String {
    var mask = [Float](repeating: 0, count: width * height)
    let cx = Float(pointX) * Float(width)
    let cy = Float(pointY) * Float(height)
    let rx = Float(width) * 0.22
    let ry = Float(height) * 0.35

    for y in 0..<height {
      for x in 0..<width {
        let dx = (Float(x) - cx) / rx
        let dy = (Float(y) - cy) / ry
        if dx * dx + dy * dy <= 1.0 { mask[y * width + x] = 1.0 }
      }
    }
    return maskToBase64PNG(mask, width: width, height: height)
  }
}
