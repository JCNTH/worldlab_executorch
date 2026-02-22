import Foundation
import CoreML
import UIKit
import CoreVideo

/// SAM2Module — React Native native module for SAM2.1 Tiny segmentation.
///
/// Uses three Apple CoreML models (float16, ANE-accelerated):
///   SAM2_1TinyImageEncoderFLOAT16.mlpackage  — image encoder (~180ms, run once)
///   SAM2_1TinyPromptEncoderFLOAT16.mlpackage — prompt encoder (~5ms)
///   SAM2_1TinyMaskDecoderFLOAT16.mlpackage   — mask decoder  (~5ms)
///
/// JS API:
///   loadModels()                       — load models from bundle (called once at startup)
///   encodeImage(imageUri)              — encode photo, cache embedding
///   decodeMask(pointsJson)             — decode mask from cached embedding + tap points
///
/// All heavy work runs on a background queue. JS receives a Promise.
@objc(SAM2Module)
class SAM2Module: NSObject {

  // ── CoreML model instances ─────────────────────────────────────────────────
  private var encoder: MLModel?
  private var promptEncoder: MLModel?
  private var decoder: MLModel?

  // ── Cached encoder output ──────────────────────────────────────────────────
  // Persisted between decodeMask calls so the user can refine taps without
  // re-encoding the image.
  private var cachedImageEmbedding: MLMultiArray?
  private var cachedFeatsS0:  MLMultiArray?
  private var cachedFeatsS1:  MLMultiArray?
  private var encodedImageSize: CGSize = .zero

  private let queue = DispatchQueue(label: "com.worldgen.sam2", qos: .userInitiated)

  // ── loadModels ─────────────────────────────────────────────────────────────

  @objc
  func loadModels(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    queue.async { [weak self] in
      guard let self = self else { return }
      do {
        // Encoder + prompt encoder: allow ANE for fast inference (~180ms encode).
        // Mask decoder: CPU+GPU only — conv_transpose2d with dynamic output_shape
        // fails ANE compilation (ANECF CompilationFailure). This matches the
        // approach used by HuggingFace's sam2-studio reference implementation.
        let aneConfig = MLModelConfiguration()
        aneConfig.computeUnits = .all

        let gpuConfig = MLModelConfiguration()
        gpuConfig.computeUnits = .cpuAndGPU  // skip ANE for mask decoder

        func loadModel(_ name: String, config: MLModelConfiguration) throws -> MLModel {
          let url = Bundle.main.url(forResource: name, withExtension: "mlmodelc")
                 ?? Bundle.main.url(forResource: name, withExtension: "mlmodelc", subdirectory: "Models")
                 ?? Bundle.main.url(forResource: name, withExtension: "mlpackage")
                 ?? Bundle.main.url(forResource: name, withExtension: "mlpackage", subdirectory: "Models")
          guard let modelUrl = url else {
            let bundlePath = Bundle.main.bundlePath
            let contents = (try? FileManager.default.contentsOfDirectory(atPath: bundlePath)) ?? []
            let modelFiles = contents.filter {
              $0.hasSuffix(".mlmodelc") || $0.hasSuffix(".mlpackage") || $0 == "Models"
            }
            throw NSError(domain: "SAM2", code: 1,
              userInfo: [NSLocalizedDescriptionKey: "Model not found in bundle: \(name). Bundle has \(modelFiles.count) model files: \(modelFiles). Bundle path: \(bundlePath)"])
          }
          return try MLModel(contentsOf: modelUrl, configuration: config)
        }

        self.encoder       = try loadModel("SAM2_1TinyImageEncoderFLOAT16", config: aneConfig)
        self.promptEncoder = try loadModel("SAM2_1TinyPromptEncoderFLOAT16", config: aneConfig)
        self.decoder       = try loadModel("SAM2_1TinyMaskDecoderFLOAT16", config: gpuConfig)
        resolve(true)
      } catch {
        reject("SAM2_LOAD", "Failed to load SAM2 models: \(error.localizedDescription)", error)
      }
    }
  }

  // ── encodeImage ────────────────────────────────────────────────────────────

  @objc
  func encodeImage(
    _ imageUri: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    queue.async { [weak self] in
      guard let self = self else { return }
      guard let encoder = self.encoder else {
        reject("SAM2_NOT_LOADED", "loadModels() must be called first", nil)
        return
      }

      do {
        let path = imageUri.hasPrefix("file://") ? String(imageUri.dropFirst(7)) : imageUri
        guard let uiImage = UIImage(contentsOfFile: path) else {
          reject("SAM2_IMG", "Cannot load image at \(path)", nil)
          return
        }
        self.encodedImageSize = CGSize(
          width: uiImage.size.width * uiImage.scale,
          height: uiImage.size.height * uiImage.scale
        )

        // Apple's CoreML SAM2 encoder expects an Image input (CVPixelBuffer),
        // NOT an MLMultiArray. CoreML handles resize + normalization internally.
        let resized = self.resizeImage(uiImage, to: CGSize(width: 1024, height: 1024))
        guard let cgImage = resized.cgImage else {
          reject("SAM2_IMG", "CGImage conversion failed", nil)
          return
        }
        let pixelBuffer = try self.cgImageToPixelBuffer(cgImage, width: 1024, height: 1024)

        // Run encoder with CVPixelBuffer input
        let encoderInput = try MLDictionaryFeatureProvider(
          dictionary: ["image": MLFeatureValue(pixelBuffer: pixelBuffer)]
        )
        let encoderOutput = try encoder.prediction(from: encoderInput)

        // Cache all encoder outputs needed by the decoder
        self.cachedImageEmbedding = encoderOutput.featureValue(for: "image_embedding")?.multiArrayValue
        self.cachedFeatsS0  = encoderOutput.featureValue(for: "feats_s0")?.multiArrayValue
        self.cachedFeatsS1  = encoderOutput.featureValue(for: "feats_s1")?.multiArrayValue

        resolve(true)
      } catch {
        reject("SAM2_ENCODE", "Encoder failed: \(error.localizedDescription)", error)
      }
    }
  }

  // ── decodeMask ─────────────────────────────────────────────────────────────

  @objc
  func decodeMask(
    _ pointsJson: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    queue.async { [weak self] in
      guard let self = self else { return }
      guard let promptEncoder = self.promptEncoder,
            let decoder = self.decoder else {
        reject("SAM2_NOT_LOADED", "loadModels() must be called first", nil)
        return
      }
      guard let imageEmb = self.cachedImageEmbedding else {
        reject("SAM2_NO_EMBED", "encodeImage() must be called before decodeMask()", nil)
        return
      }

      do {
        // Parse points JSON: [{x, y, label}] with x,y in 0-1 range
        guard let jsonData = pointsJson.data(using: .utf8),
              let rawPoints = try? JSONSerialization.jsonObject(with: jsonData) as? [[String: Any]] else {
          reject("SAM2_POINTS", "Invalid points JSON: \(pointsJson)", nil)
          return
        }

        let n = rawPoints.count
        // SAM2 prompt: points tensor [1, n, 2], labels tensor [1, n]
        // Scale 0-1 normalised coords → 1024 pixel space
        let coordsArray = try MLMultiArray(shape: [1, NSNumber(value: n), 2], dataType: .float32)
        let labelsArray = try MLMultiArray(shape: [1, NSNumber(value: n)], dataType: .int32)

        for (i, pt) in rawPoints.enumerated() {
          let x = (pt["x"] as? Double ?? 0.5) * 1024.0
          let y = (pt["y"] as? Double ?? 0.5) * 1024.0
          let label = (pt["label"] as? Int ?? 1)
          coordsArray[[0, i, 0] as [NSNumber]] = NSNumber(value: Float(x))
          coordsArray[[0, i, 1] as [NSNumber]] = NSNumber(value: Float(y))
          labelsArray[[0, i] as [NSNumber]] = NSNumber(value: Int32(label))
        }

        // Run prompt encoder — Apple's CoreML SAM2 uses "points" not "coords"
        let promptInput = try MLDictionaryFeatureProvider(dictionary: [
          "points": MLFeatureValue(multiArray: coordsArray),
          "labels": MLFeatureValue(multiArray: labelsArray),
        ])
        let promptOutput = try promptEncoder.prediction(from: promptInput)

        // Apple's CoreML SAM2 prompt encoder outputs singular names
        guard let sparseEmb  = (promptOutput.featureValue(for: "sparse_embedding")?.multiArrayValue
                             ?? promptOutput.featureValue(for: "sparse_embeddings")?.multiArrayValue),
              let denseEmb   = (promptOutput.featureValue(for: "dense_embedding")?.multiArrayValue
                             ?? promptOutput.featureValue(for: "dense_embeddings")?.multiArrayValue) else {
          // Log available features for debugging
          var featureNames: [String] = []
          for name in promptOutput.featureNames { featureNames.append(name) }
          reject("SAM2_PROMPT", "Prompt encoder produced no embeddings. Available: \(featureNames)", nil)
          return
        }

        // Run mask decoder — all 5 inputs are required by Apple's CoreML SAM2
        guard let featsS0 = self.cachedFeatsS0,
              let featsS1 = self.cachedFeatsS1 else {
          reject("SAM2_NO_FEATS", "Encoder did not produce feats_s0/feats_s1 — re-run encodeImage()", nil)
          return
        }
        let decoderDict: [String: MLFeatureValue] = [
          "image_embedding":   MLFeatureValue(multiArray: imageEmb),
          "sparse_embedding":  MLFeatureValue(multiArray: sparseEmb),
          "dense_embedding":   MLFeatureValue(multiArray: denseEmb),
          "feats_s0":          MLFeatureValue(multiArray: featsS0),
          "feats_s1":          MLFeatureValue(multiArray: featsS1),
        ]

        let decoderInput = try MLDictionaryFeatureProvider(dictionary: decoderDict)
        let decoderOutput = try decoder.prediction(from: decoderInput)

        // Decoder returns multiple mask candidates + IoU scores for each
        guard let masksOut = decoderOutput.featureValue(for: "low_res_masks")?.multiArrayValue else {
          reject("SAM2_DECODE", "Decoder produced no masks", nil)
          return
        }

        // Determine how many masks are in the output tensor
        // Shape is typically [1, N, 256, 256] (4D) or [N, 256, 256] (3D)
        let masksShape = masksOut.shape
        let numMasks: Int
        if masksShape.count == 4 {
          numMasks = masksShape[1].intValue  // [batch, N, h, w]
        } else if masksShape.count == 3 {
          numMasks = masksShape[0].intValue  // [N, h, w]
        } else {
          numMasks = 1
        }

        // Pick the mask with the highest predicted IoU score
        var bestMaskIdx = 0
        if let scores = decoderOutput.featureValue(for: "scores")?.multiArrayValue {
          var bestScore: Float = -Float.greatestFiniteMagnitude
          // Only iterate up to numMasks to stay in bounds
          let numScores = min(scores.count, numMasks)
          for i in 0..<numScores {
            let s = scores[i].floatValue
            if s > bestScore {
              bestScore = s
              bestMaskIdx = i
            }
          }
        }

        // Clamp to valid range
        bestMaskIdx = min(bestMaskIdx, max(numMasks - 1, 0))

        let maskPng = try self.maskArrayToPNG(masksOut, maskIndex: bestMaskIdx)
        resolve(maskPng)  // base64 PNG, no data: prefix
      } catch {
        reject("SAM2_DECODE", "Decoder failed: \(error.localizedDescription)", error)
      }
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private func resizeImage(_ image: UIImage, to size: CGSize) -> UIImage {
    let fmt = UIGraphicsImageRendererFormat()
    fmt.scale = 1.0
    return UIGraphicsImageRenderer(size: size, format: fmt).image { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
  }

  /// Convert CGImage → CVPixelBuffer (BGRA 32-bit) for CoreML Image input.
  /// CoreML handles normalization internally for models with Image-type inputs.
  private func cgImageToPixelBuffer(_ cgImage: CGImage, width: Int, height: Int) throws -> CVPixelBuffer {
    var pixelBuffer: CVPixelBuffer?
    let attrs: [String: Any] = [
      kCVPixelBufferCGImageCompatibilityKey as String: true,
      kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
    ]
    let status = CVPixelBufferCreate(
      kCFAllocatorDefault, width, height,
      kCVPixelFormatType_32BGRA, attrs as CFDictionary,
      &pixelBuffer
    )
    guard status == kCVReturnSuccess, let buffer = pixelBuffer else {
      throw NSError(domain: "SAM2", code: 3,
        userInfo: [NSLocalizedDescriptionKey: "Failed to create CVPixelBuffer (status: \(status))"])
    }

    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }

    guard let context = CGContext(
      data: CVPixelBufferGetBaseAddress(buffer),
      width: width,
      height: height,
      bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
      space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    ) else {
      throw NSError(domain: "SAM2", code: 3,
        userInfo: [NSLocalizedDescriptionKey: "Failed to create CGContext for pixel buffer"])
    }
    context.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))

    return buffer
  }

  /// Convert SAM2 low-res mask output → binary PNG (white=keep, black=discard).
  /// SAM2 outputs are logits at 256×256; threshold at 0 to binarize.
  /// Uses MLMultiArray subscript accessor for safety — the ANE fallback to CPU
  /// can produce non-contiguous memory layouts that raw pointer math can't handle.
  private func maskArrayToPNG(_ masks: MLMultiArray, maskIndex: Int) throws -> String {
    let shape = masks.shape
    let maskH: Int
    let maskW: Int
    let numMasks: Int

    switch shape.count {
    case 4:  // [batch, N, h, w]
      numMasks = shape[1].intValue
      maskH = shape[2].intValue
      maskW = shape[3].intValue
    case 3:  // [N, h, w]
      numMasks = shape[0].intValue
      maskH = shape[1].intValue
      maskW = shape[2].intValue
    default: // [h, w] or unexpected
      numMasks = 1
      maskH = shape[shape.count - 2].intValue
      maskW = shape[shape.count - 1].intValue
    }

    let idx = min(maskIndex, max(numMasks - 1, 0))
    let n = maskH * maskW
    var grayscale = [UInt8](repeating: 0, count: n)

    // Use safe subscript access — avoids EXC_BAD_ACCESS from non-contiguous
    // memory layouts produced by ANE→CPU fallback paths.
    for y in 0..<maskH {
      for x in 0..<maskW {
        let key: [NSNumber]
        switch shape.count {
        case 4:  key = [0, NSNumber(value: idx), NSNumber(value: y), NSNumber(value: x)]
        case 3:  key = [NSNumber(value: idx), NSNumber(value: y), NSNumber(value: x)]
        default: key = [NSNumber(value: y), NSNumber(value: x)]
        }
        let logit = masks[key].floatValue
        grayscale[y * maskW + x] = logit > 0 ? 255 : 0
      }
    }

    // Build grayscale CGImage directly from pixel data (much faster than UIRectFill per pixel)
    let colorSpace = CGColorSpaceCreateDeviceGray()
    guard let provider = CGDataProvider(data: Data(grayscale) as CFData),
          let cgImage = CGImage(
            width: maskW, height: maskH,
            bitsPerComponent: 8, bitsPerPixel: 8,
            bytesPerRow: maskW,
            space: colorSpace,
            bitmapInfo: CGBitmapInfo(rawValue: 0),
            provider: provider,
            decode: nil, shouldInterpolate: false,
            intent: .defaultIntent
          ) else {
      throw NSError(domain: "SAM2", code: 2,
        userInfo: [NSLocalizedDescriptionKey: "Failed to create mask CGImage"])
    }

    let uiImage = UIImage(cgImage: cgImage)
    guard let png = uiImage.pngData() else {
      throw NSError(domain: "SAM2", code: 2,
        userInfo: [NSLocalizedDescriptionKey: "Failed to encode mask as PNG"])
    }
    return png.base64EncodedString()
  }

  @objc static func requiresMainQueueSetup() -> Bool { return false }
}
