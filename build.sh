#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}
BT="$SDK/build-tools/36.0.0"
JAR="$SDK/platforms/android-36/android.jar"
mkdir -p build/classes signing
find build/classes -name '*.class' -delete
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml -A assets -o build/base.apk build/res.zip
javac -encoding UTF-8 --release 11 -cp "$JAR" -d build/classes src/ru/cf/companion/*.java
"$BT/d8" --lib "$JAR" --min-api 30 --output build $(find build/classes -name '*.class')
zip -jq build/base.apk build/classes.dex
"$BT/zipalign" -f 4 build/base.apk build/aligned.apk
umask 077
if [[ ! -f signing/local.p12 ]];then
 openssl rand -hex 24 > signing/pass
 keytool -genkeypair -keystore signing/local.p12 -storepass:file signing/pass -alias companion -keyalg RSA -keysize 3072 -validity 9500 -dname 'CN=CF Companion local'
fi
"$BT/apksigner" sign --ks signing/local.p12 --ks-pass file:signing/pass --out CF-Companion.apk build/aligned.apk
"$BT/apksigner" verify CF-Companion.apk
