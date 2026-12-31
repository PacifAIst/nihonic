#!/bin/sh
# What build.sh needs besides the Android SDK, into $1: TinyASR's models, and its engine built for phones.
#
#   ANDROID_NDK   the NDK, 27 or newer
#   ABIS          default: "arm64-v8a armeabi-v7a x86_64". The last one is for emulators.
# Rust with these targets: rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
set -eu
mkdir -p "$1"; D=$(cd "$1" && pwd); cd "$(dirname "$0")"
node ../ears/fetch.mjs "$D/models"
NDK=${ANDROID_NDK:-${ANDROID_NDK_LATEST_HOME:-$ANDROID_NDK_HOME}}
BIN=$(echo "$NDK"/toolchains/llvm/prebuilt/*/bin)
# Android 15 has phones whose memory comes in pages of 16 KB.
LINK="-C link-arg=-Wl,-z,max-page-size=16384"
for a in ${ABIS-arm64-v8a armeabi-v7a x86_64}; do
    export RUSTFLAGS="$LINK"
    case $a in
        arm64-v8a) t=aarch64-linux-android; cc=aarch64-linux-android24-clang ;;
        armeabi-v7a) t=armv7-linux-androideabi; cc=armv7a-linux-androideabi24-clang
            # As Google's own tools do for every 32-bit phone since 2019.
            export RUSTFLAGS="$LINK -C target-feature=+neon" ;;
        x86_64) t=x86_64-linux-android; cc=x86_64-linux-android24-clang ;;
    esac
    export "CARGO_TARGET_$(echo $t | tr 'a-z-' 'A-Z_')_LINKER=$BIN/$cc"
    cargo build --release --locked --features java --target $t --manifest-path ../ears/Cargo.toml
    mkdir -p "$D/jniLibs/$a"; cp ../ears/target/$t/release/libears.so "$D/jniLibs/$a/"
done
echo "Ready: $D"
