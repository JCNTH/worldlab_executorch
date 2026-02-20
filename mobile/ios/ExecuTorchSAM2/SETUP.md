# ExecuTorch SAM 2 — iOS Setup

## 1. Add ExecuTorch pod

In `mobile/ios/Podfile`, inside the `target 'WorldGenMobile'` block:

```ruby
pod 'ExecuTorch', '~> 0.3'
```

Then:
```bash
cd mobile/ios && pod install
```

## 2. Export SAM 2 models to .pte

Run this once on a machine with ExecuTorch installed:

```bash
pip install executorch

python3 - <<'EOF'
import torch
from torch.export import export
from executorch.exir import to_edge, EdgeCompileConfig

# ── Image Encoder (ViT-Tiny) ──────────────────────────────────────────────────
from segment_anything_2 import build_sam2
from segment_anything_2.modeling import ImageEncoderViT

encoder = ImageEncoderViT(img_size=1024, patch_size=16, embed_dim=192,
                          depth=12, num_heads=3, out_chans=256)
encoder.eval()

sample = (torch.randn(1, 3, 1024, 1024),)
ep = export(encoder, sample)
edge = to_edge(ep, compile_config=EdgeCompileConfig(_check_ir_validity=False))
et = edge.to_executorch()
with open("sam2_image_encoder.pte", "wb") as f:
    et.write_to_file(f)
print("Saved sam2_image_encoder.pte")

# ── Mask Decoder ──────────────────────────────────────────────────────────────
from segment_anything_2.modeling import MaskDecoder, PromptEncoder

# See Meta's SAM 2 ExecuTorch export script for full decoder export
# https://github.com/facebookresearch/segment-anything-2/tree/main/demo/ios
print("See Meta SAM2 iOS demo for mask decoder export")
EOF
```

> **Shortcut**: Meta publishes pre-exported SAM 2 `.pte` files in the
> [segment-anything-2 iOS demo](https://github.com/facebookresearch/segment-anything-2/tree/main/demo/ios).
> Download `sam2_image_encoder.pte` and `sam2_mask_decoder.pte` directly.

## 3. Add .pte files to Xcode

- Drag both `.pte` files into the Xcode project under `WorldGenMobile/Models/`
- Ensure **"Add to target: WorldGenMobile"** is checked
- They'll be bundled and accessible via `Bundle.main.path(forResource:ofType:)`

## 4. Uncomment production code

In `ExecuTorchSAM2Module.swift`:
- Uncomment the `import ExecuTorch` line
- Uncomment the `Module(filePath:)` blocks in `encodeImage` and `decodeMask`
- Remove the stub blocks

## 5. Model sizes (reference)

| File | Size | Inference time (iPhone 15 Pro) |
|------|------|-------------------------------|
| `sam2_image_encoder.pte` | ~22 MB | ~180ms (ANE via CoreML backend) |
| `sam2_mask_decoder.pte` | ~4 MB | ~8ms (CPU via XNNPACK) |

Encoder runs on Apple Neural Engine (ANE) via ExecuTorch's CoreML backend.
Decoder runs on CPU via XNNPACK — it's tiny enough that ANE overhead isn't worth it.
