#!/bin/sh
# Builds the voice test APK with javac, aapt2, d8 and apksigner. No Gradle.
#
#   ANDROID_JAR   platforms/android-36/android.jar
#   RES_JAR       the same for an older API, if aapt2 is too old to read that one (default: ANDROID_JAR)
#   R8_JAR        any jar with com.android.tools.r8.D8 (build-tools/*/lib/d8.jar)
#   SHERPA        source tree of sherpa-onnx v2.0.4, for its Java classes
#   JNILIBS       folder with <abi>/libsherpa-onnx-jni.so (its static-link-onnxruntime release)
#   MODELS        folder with vad.onnx, accurate/ and small/
#   ABIS          default: "arm64-v8a armeabi-v7a", because some phones run 32-bit Android on a 64-bit chip
#   PACK          default: accurate. "accurate small" adds the second recognizer.
#   ID            the app's identity on the phone. Builds with different ones live side by side.
#   OUT           default: out/kaiwa.apk. "Kaiwa" (conversation) is what the test builds are called on the phone.
set -eu
cd "$(dirname "$0")"
ABIS=${ABIS-arm64-v8a armeabi-v7a}
PACK=${PACK-accurate}
ID=${ID:-io.github.pacifaist.kaiwa}
OUT=${OUT:-out/kaiwa.apk}
W=out/work
MIN=24  # Android 7, the oldest that Capacitor 8 supports
rm -rf $W; mkdir -p $W/gen $W/classes $W/dex $W/apk/assets/models "$(dirname "$OUT")"

aapt2 compile --dir res -o $W/res.zip
aapt2 link -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version $MIN --target-sdk-version 36 \
    --version-code 8 --version-name 0.8 --rename-manifest-package $ID --java $W/gen -o $W/base.apk $W/res.zip

# javac wants to see this method before it compiles a lambda, but android.jar hides it. d8 removes every trace of it.
mkdir -p $W/stub/java/lang/invoke $W/stubs
cat > $W/stub/java/lang/invoke/LambdaMetafactory.java <<'EOF'
package java.lang.invoke;
public final class LambdaMetafactory {
    public static CallSite metafactory(MethodHandles.Lookup l, String n, MethodType a, MethodType b, MethodHandle h, MethodType c) { return null; }
    public static CallSite altMetafactory(MethodHandles.Lookup l, String n, MethodType a, Object... o) { return null; }
}
EOF
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d $W/stubs $W/stub/java/lang/invoke/LambdaMetafactory.java
BOOT=$W/stubs:$ANDROID_JAR

SH=$SHERPA/sherpa-onnx/java-api/src/main/java
find core app $W/gen -name '*.java' > $W/sources
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$BOOT" -sourcepath "$SH" \
    -d $W/classes @$W/sources
# The native code looks these classes up by name, so all of them have to be there.
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$BOOT" -d $W/classes \
    $(find "$SH" -name '*.java')
find $W/classes -name '*.class' > $W/compiled
java -Xmx2g -cp "$R8_JAR" com.android.tools.r8.D8 --release --min-api $MIN --lib "$ANDROID_JAR" --output $W/dex @$W/compiled

cp $W/base.apk $W/unaligned.apk
cp $W/dex/*.dex $W/apk/
for a in $ABIS; do mkdir -p $W/apk/lib/$a; cp "$JNILIBS/$a"/*.so $W/apk/lib/$a/; done
# ABIS="" PACK="" makes a tiny APK that only checks whether a phone installs our builds at all.
[ -z "$PACK" ] || cp "$MODELS/vad.onnx" sample.wav $W/apk/assets/models/
for m in $PACK; do cp -r "$MODELS/$m" $W/apk/assets/models/; done
# 155 MB. The app downloads it on the first start, so that the APK stays small.
rm -f $W/apk/assets/models/accurate/encoder.onnx
(cd $W/apk && zip -q -X -D -r -9 ../unaligned.apk .)
zipalign -f 4 $W/unaligned.apk $W/aligned.apk

# The key for tests is public on purpose, so that every test build can replace the one before. Releases need their own.
KS=${KEYSTORE:-test.jks}
[ -f "$KS" ] || { echo "No key at $KS. A new one would make phones refuse the update." >&2; exit 1; }
apksigner sign --ks "$KS" --ks-key-alias "${KEY_ALIAS:-test}" --ks-pass "pass:${STORE_PASS:-nihonic}" \
    --min-sdk-version $MIN --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out "$OUT" $W/aligned.apk
rm -f "$OUT.idsig"
ls -l "$OUT"
