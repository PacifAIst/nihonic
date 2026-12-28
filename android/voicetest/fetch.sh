#!/bin/sh
# Downloads what build.sh needs besides the Android SDK into $1: the speech engine and its Japanese model. 750 MB once.
set -eu
D=$1; V=2.0.4; HUB=https://github.com/k2-fsa/sherpa-onnx/releases/download
mkdir -p "$D/models/accurate"; cd "$D"
sum() { echo "$1  $2" | sha256sum -c - >/dev/null || { echo "Wrong checksum: $2" >&2; exit 1; }; }
[ -d sherpa ] || git -c advice.detachedHead=false clone -q --depth 1 -b v$V --filter=blob:none --sparse https://github.com/k2-fsa/sherpa-onnx.git sherpa
git -C sherpa sparse-checkout set sherpa-onnx/java-api
if [ ! -d jniLibs ]; then
    curl -fsSL -o libs.tar.bz2 $HUB/v$V/sherpa-onnx-v$V-android-static-link-onnxruntime.tar.bz2
    sum f2959b88ede92654116c19da10b0acc25022bbe399c289c257e080be3b15d77b libs.tar.bz2; tar xjf libs.tar.bz2; rm libs.tar.bz2
fi
if [ ! -f models/accurate/encoder.onnx ]; then
    M=sherpa-onnx-zipformer-ja-reazonspeech-2024-08-01
    curl -fsSL $HUB/asr-models/$M.tar.bz2 | tar xjf - $M/encoder-epoch-99-avg-1.int8.onnx $M/decoder-epoch-99-avg-1.int8.onnx $M/joiner-epoch-99-avg-1.int8.onnx $M/tokens.txt
    for p in encoder decoder joiner; do mv $M/$p-epoch-99-avg-1.int8.onnx models/accurate/$p.onnx; done
    mv $M/tokens.txt models/accurate/; rm -r $M
    curl -fsSL -o models/vad.onnx $HUB/asr-models/silero_vad.int8.onnx
fi
(cd models && sha256sum -c - >/dev/null <<'SUMS'
c36d490aff5ab924ca6c7aeec4d8f6bd3d22db6fa17611b9c5b17eae58ac3a20  vad.onnx
2c7bd08a8a99f9ddd0d9e458456577b1f6279214e51426f114f9eced44c54e1d  accurate/encoder.onnx
8f0bff94d38797b03b762634ed03211a8e303d06cc4603cdd0cf4199d6eb1485  accurate/decoder.onnx
49cc7ea1d3d35a40a27442db5e89996da64bf0e683a903dce76e99e57a12e4de  accurate/joiner.onnx
2c3ac659818a48a0c04010e0593bbc4d7c8a24a054340b01131499c05fd52def  accurate/tokens.txt
SUMS
)
echo "Ready: $D"
