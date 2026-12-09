#!/usr/bin/env python3
"""Offline operator-only NSFW screening. Does NOT establish CSAM safety.
Use only with original, operator-created graphics (no photographs of people,
no third-party/user-uploaded content). No network requests or automatic release.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--model-dir", required=True)
    p.add_argument("--self-created-no-people", action="store_true", required=True)
    p.add_argument("source", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    import warnings
    from PIL import Image, ImageSequence
    import torch
    from transformers import AutoImageProcessor, AutoModelForImageClassification
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    Image.MAX_IMAGE_PIXELS = 4_000_000
    torch.set_num_threads(2)
    if args.source.stat().st_size > 5_000_000:
        raise SystemExit("Input too large")
    raw = args.source.read_bytes()
    with Image.open(io.BytesIO(raw)) as image:
        if image.format == "GIF":
            if len(raw)>196608 or image.width>480 or image.height>270 or image.n_frames>12:
                raise SystemExit("GIF exceeds supported limits")
            frames = []
            duration = 0
            for frame in ImageSequence.Iterator(image):
                delay = frame.info.get("duration", 0)
                if image.n_frames>1 and delay<100:
                    raise SystemExit("GIF frame too fast")
                duration += delay
                rgba = frame.convert("RGBA")
                # Stricter local route: no transparency in any animation frame.
                if rgba.getchannel("A").getextrema() != (255, 255):
                    raise SystemExit("Transparent GIF not supported")
                frames.append(rgba.convert("RGB"))
            if duration>15000:
                raise SystemExit("GIF duration exceeds limit")
            result = raw
            suffix = ".gif"
        elif image.format in ("PNG", "JPEG", "WEBP") and getattr(image, "n_frames", 1)==1:
            rgb = image.convert("RGBA")
            canvas = Image.new("RGBA", rgb.size, (255,255,255,255))
            canvas.alpha_composite(rgb)
            rgb = canvas.convert("RGB")
            rgb.thumbnail((480,270))
            buf = io.BytesIO()
            rgb.save(buf, format="PNG", optimize=True)
            result = buf.getvalue()
            if len(result)>49152:
                raise SystemExit("PNG exceeds 48 KiB; simplify source graphic")
            frames = [rgb]
            suffix = ".png"
        else:
            raise SystemExit("Unsupported media")
    if args.output.suffix.lower()!=suffix or args.output.exists():
        raise SystemExit("Output must be a new file with correct extension")
    proc = AutoImageProcessor.from_pretrained(args.model_dir, local_files_only=True, trust_remote_code=False)
    model = AutoModelForImageClassification.from_pretrained(args.model_dir, local_files_only=True, trust_remote_code=False, use_safetensors=True).eval()
    labels = {int(k):str(v).lower() for k,v in model.config.id2label.items()}
    if set(labels.values())!={"normal","nsfw"}:
        raise SystemExit("Unexpected model labels")
    nsfw = next(k for k,v in labels.items() if v=="nsfw")
    scores=[]
    with torch.inference_mode():
        for frame in frames:
            score=float(model(**proc(images=frame,return_tensors="pt")).logits.softmax(-1)[0,nsfw])
            if not 0<=score<0.10:
                raise SystemExit("Local NSFW screening did not clear; do not publish")
            scores.append(score)
    with args.output.open("xb") as f:
        f.write(result)
    print(json.dumps({"sha256":hashlib.sha256(result).hexdigest(),"frames":len(frames),"max_nsfw":max(scores),"csam_verified":False,"publication_authorized":False}))
if __name__=="__main__":
    main()
