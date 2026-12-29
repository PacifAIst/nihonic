#!/bin/sh
# Builds the Nihonic installer: ANDROID_JAR, RES_JAR and R8_JAR as in ../voicetest/build.sh. Same key, same tools.
set -eu
cd "$(dirname "$0")"
V=../voicetest; OUT=${OUT:-out/nihonic-installer.apk}; W=out/work; MIN=24
rm -rf $W; mkdir -p $W/gen $W/classes $W/dex $W/stub/java/lang/invoke $W/stubs "$(dirname "$OUT")"
aapt2 compile --dir $V/res -o $W/res.zip
aapt2 link -I "${RES_JAR:-$ANDROID_JAR}" --manifest AndroidManifest.xml --min-sdk-version $MIN --target-sdk-version 36 \
    --version-code 8 --version-name 0.8 --java $W/gen -o $W/base.apk $W/res.zip
sed -n '/^package java.lang.invoke;/,/^EOF/p' $V/build.sh | sed '$d' > $W/stub/java/lang/invoke/LambdaMetafactory.java
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d $W/stubs $W/stub/java/lang/invoke/LambdaMetafactory.java
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$W/stubs:$ANDROID_JAR" -d $W/classes \
    $(find app $W/gen -name '*.java')
java -cp "$R8_JAR" com.android.tools.r8.D8 --release --min-api $MIN --lib "$ANDROID_JAR" --output $W/dex $(find $W/classes -name '*.class')
cp $W/base.apk $W/unaligned.apk
(cd $W/dex && zip -q -X -9 ../unaligned.apk classes.dex)
zipalign -f 4 $W/unaligned.apk $W/aligned.apk
apksigner sign --ks "${KEYSTORE:-$V/test.jks}" --ks-key-alias "${KEY_ALIAS:-test}" --ks-pass "pass:${STORE_PASS:-nihonic}" \
    --min-sdk-version $MIN --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false \
    --out "$OUT" $W/aligned.apk
rm -f "$OUT.idsig"; ls -l "$OUT"
