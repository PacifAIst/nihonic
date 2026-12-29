#!/bin/sh
# Builds the Android app with javac, aapt2, d8 and apksigner. No Gradle. First: node web/build.mjs --app
#
#   ANDROID_JAR   platforms/android-36/android.jar
#   RES_JAR       the same for an older API, if aapt2 is too old to read that one (default: ANDROID_JAR)
#   R8_JAR        any jar with com.android.tools.r8.D8 (build-tools/*/lib/d8.jar)
#   SHERPA        source tree of sherpa-onnx v2.0.4, for its Java classes
#   JNILIBS       folder with <abi>/libsherpa-onnx-jni.so (its static-link-onnxruntime release)
#   MODELS        folder with vad.onnx and accurate/
#   ABIS          default: "arm64-v8a armeabi-v7a", because some phones run 32-bit Android on a 64-bit chip
#   DEBUG         1: for emulators. Lets a test look inside, and speak without a microphone.
#   ID            the app's identity on the phone. Builds with different ones live side by side.
#   OUT           default: out/nihonic.apk. Ending in .aab: the bundle for Google Play (first: node web/build.mjs --app --play).
#   BUNDLETOOL    bundletool-all.jar, only for the bundle
set -eu
cd "$(dirname "$0")"
ABIS=${ABIS-arm64-v8a armeabi-v7a}
ID=${ID:-io.github.pacifaist.kaiwa}
OUT=${OUT:-out/nihonic.apk}
W=out/work
MIN=24  # Android 7, the oldest that Capacitor 8 supports
[ -f out/www/app.js ] || { echo "First: node web/build.mjs --app" >&2; exit 1; }
rm -rf $W; mkdir -p $W/gen $W/classes $W/dex $W/apk/assets/models "$(dirname "$OUT")"

aapt2 compile --dir res -o $W/res.zip
aapt2 link -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version $MIN --target-sdk-version 36 \
    --version-code 10 --version-name 1.0 --rename-manifest-package $ID --java $W/gen -o $W/base.apk $W/res.zip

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

case "$OUT" in *.aab)
    aapt2 link --proto-format -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version $MIN --target-sdk-version 36 \
        --version-code 10 --version-name 1.0 --rename-manifest-package $ID -o $W/proto.apk $W/res.zip
    mkdir -p $W/aab/manifest $W/aab/dex $W/aab/assets/models
    (cd $W/aab && unzip -q ../proto.apk && mv AndroidManifest.xml manifest/)
    cp $W/dex/*.dex $W/aab/dex/
    for a in $ABIS; do mkdir -p $W/aab/lib/$a; cp "$JNILIBS/$a"/*.so $W/aab/lib/$a/; done
    cp -r out/www $W/aab/assets/www
    cp "$MODELS/vad.onnx" $W/aab/assets/models/
    cp -r "$MODELS/accurate" $W/aab/assets/models/
    (cd $W/aab && zip -q -X -D -r -9 ../base.zip .)
    rm -f "$OUT"
    java -jar "$BUNDLETOOL" build-bundle --modules=$W/base.zip --output="$OUT"
    # Signed with the upload key; Google Play signs what people download with a key that it keeps.
    jarsigner -keystore "$KEYSTORE" -storepass "$STORE_PASS" -sigalg SHA256withRSA -digestalg SHA-256 "$OUT" "${KEY_ALIAS:-upload}"
    ls -l "$OUT"; exit 0 ;;
esac

cp $W/base.apk $W/unaligned.apk
cp $W/dex/*.dex $W/apk/
for a in $ABIS; do mkdir -p $W/apk/lib/$a; cp "$JNILIBS/$a"/*.so $W/apk/lib/$a/; done
cp -r out/www $W/apk/assets/www
cp "$MODELS/vad.onnx" $W/apk/assets/models/
cp -r "$MODELS/accurate" $W/apk/assets/models/
[ -z "${DEBUG:-}" ] || touch $W/apk/assets/debug
(cd $W/apk && zip -q -X -D -r -9 ../unaligned.apk .)
zipalign -f 4 $W/unaligned.apk $W/aligned.apk

# The key for tests is public on purpose, so that every test build can replace the one before. Releases need their own.
KS=${KEYSTORE:-test.jks}
[ -f "$KS" ] || { echo "No key at $KS. A new one would make phones refuse the update." >&2; exit 1; }
apksigner sign --ks "$KS" --ks-key-alias "${KEY_ALIAS:-test}" --ks-pass "pass:${STORE_PASS:-nihonic}" \
    --min-sdk-version $MIN --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out "$OUT" $W/aligned.apk
rm -f "$OUT.idsig"
ls -l "$OUT"
