#!/usr/bin/env python3
# Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only
"""The offline package for PCs. Runs the same on Windows, macOS and Linux.
  pack.py parts FOLDER                     downloads the engine for this system and the models, 330 MB once
  pack.py zip windows|macos|linux PROGRAM FOLDER    makes pc/out/nihonic-offline-....zip"""
import hashlib, os, platform, shutil, subprocess, sys, tarfile, zipfile
from pathlib import Path

HERE, V = Path(__file__).resolve().parent, "2.0.4"
HUB = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
EARS, VOICE = "sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01", "sherpa-onnx-supertonic-3-tts-int8-2026-05-11"
ENGINE = {
    "Windows": {"win-x64-static-MT-Release-lib": "e20324f24f74efd6977b7b17bd21f0304e019c49f57f03fc81b40302c29a2be3"},
    "Linux": {"linux-x64-static-lib": "26b2dcc7d07885bf3d0662c656bd6f8bdd24f83dad024fead68b1571aba052ed"},
    "Darwin": {"osx-arm64-static-lib": "9ad41dac6b0dec78a6750a494eb596c9eadce91e0f232bfe1b361b1ced7cd25e", "osx-x64-static-lib": "70a47de34c8a1708d80720940b3f197fefef690fd6837e1cbb1772527041a9a2"},
}
MODELS = {
    "vad.onnx": "c36d490aff5ab924ca6c7aeec4d8f6bd3d22db6fa17611b9c5b17eae58ac3a20",
    "ears/encoder.onnx": "2c7bd08a8a99f9ddd0d9e458456577b1f6279214e51426f114f9eced44c54e1d",
    "ears/decoder.onnx": "8f0bff94d38797b03b762634ed03211a8e303d06cc4603cdd0cf4199d6eb1485",
    "ears/joiner.onnx": "49cc7ea1d3d35a40a27442db5e89996da64bf0e683a903dce76e99e57a12e4de",
    "ears/tokens.txt": "2c3ac659818a48a0c04010e0593bbc4d7c8a24a054340b01131499c05fd52def",
    "voice/duration_predictor.int8.onnx": "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
    "voice/text_encoder.int8.onnx": "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
    "voice/vector_estimator.int8.onnx": "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
    "voice/vocoder.int8.onnx": "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152",
    "voice/tts.json": "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09",
    "voice/unicode_indexer.bin": "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30",
    "voice/voice.bin": "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8",
}

def right(f, want): return f.is_file() and hashlib.sha256(f.read_bytes()).hexdigest() == want
def get(url, to): subprocess.run(["curl", "-fsSL", "--retry", "3", "-o", str(to), url], check=True)

def parts(to):
    models, engine = to / "models", to / "engine"
    engine.mkdir(parents=True, exist_ok=True)
    for name, want in ENGINE[platform.system()].items():
        f = engine / f"sherpa-onnx-v{V}-{name}.tar.bz2"
        if not right(f, want): get(f"{HUB}/v{V}/{f.name}", f)
        if not right(f, want): sys.exit(f"Wrong checksum: {f.name}")
    if not all(right(models / f, want) for f, want in MODELS.items()):
        (models / "ears").mkdir(parents=True, exist_ok=True); (models / "voice").mkdir(exist_ok=True)
        get(f"{HUB}/asr-models/silero_vad.int8.onnx", models / "vad.onnx")
        for where, name in (("asr-models", EARS), ("tts-models", VOICE)):
            f = to / "archive"
            get(f"{HUB}/{where}/{name}.tar.bz2", f)
            with tarfile.open(f) as t:
                for m in t:
                    base = m.name.split("/")[-1]
                    if name == EARS: base = base.replace("-epoch-99-avg-1.int8", "") if ".int8." in base or base == "tokens.txt" else ""
                    into = ("ears/" if name == EARS else "voice/") + base
                    if m.isfile() and into in MODELS:
                        with t.extractfile(m) as src, open(models / into, "wb") as out: shutil.copyfileobj(src, out)
            f.unlink()
        for f, want in MODELS.items():
            if not right(models / f, want): sys.exit(f"Wrong checksum: {f}")
    print("Ready:", to)

def pack(system, program, folder):
    out = HERE / "out" / f"nihonic-offline-{system}.zip"
    top, root = "Nihonic", HERE.parent
    files = {("Nihonic.exe" if system == "windows" else "Nihonic"): Path(program), "START-HERE.txt": HERE / "START-HERE.txt", "LICENSE.txt": root / "LICENSE", "NOTICE.txt": root / "NOTICE"}
    for f in sorted((HERE / "licences").iterdir()): files[f"licences/{f.name}"] = f
    for f in sorted((HERE / "out/www").rglob("*")):
        if f.is_file(): files[f"data/www/{f.relative_to(HERE / 'out/www').as_posix()}"] = f
    for f in MODELS: files[f"data/models/{f}"] = folder / "models" / f
    out.unlink(missing_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for name, f in files.items():
            i = zipfile.ZipInfo(f"{top}/{name}", (2026, 1, 1, 0, 0, 0))
            i.create_system, i.compress_type = 3, zipfile.ZIP_DEFLATED
            i.external_attr = (0o100755 if name == "Nihonic" else 0o100644) << 16
            z.writestr(i, f.read_bytes())
    print(out, f"{out.stat().st_size / 1e6:.0f} MB, {len(files)} files")

if len(sys.argv) == 3 and sys.argv[1] == "parts": parts(Path(sys.argv[2]))
elif len(sys.argv) == 5 and sys.argv[1] == "zip": pack(sys.argv[2], sys.argv[3], Path(sys.argv[4]))
else: sys.exit(__doc__)
