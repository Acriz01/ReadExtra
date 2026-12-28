#!/usr/bin/env bash
# Builds the Android app without Gradle. Needs: JDK, aapt2, dalvik-exchange (dx),
# zipalign and apksigner, plus an android.jar of API 34 in $ANDROID_JAR.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_JAR:?set ANDROID_JAR to the android.jar of API 34}"
VERSION=$(node -p "require('./package.json').version")
IFS=. read -r a b c <<<"$VERSION"
CODE=$((a * 10000 + b * 100 + c))
OUT=release; TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT" "$TMP/gen" "$TMP/classes" "$TMP/assets"

node scripts/build-app.mjs --release
cp -r app/dist "$TMP/assets/app"
aapt2 compile --dir android/res -o "$TMP/res.zip"
aapt2 link -o "$TMP/app.apk" -I "$ANDROID_JAR" --manifest android/AndroidManifest.xml --java "$TMP/gen" \
    -A "$TMP/assets" --version-name "$VERSION" --version-code "$CODE" --auto-add-overlay "$TMP/res.zip"
javac -nowarn --release 8 -encoding UTF-8 -Xlint:-options -cp "$ANDROID_JAR" -d "$TMP/classes" $(find android/java "$TMP/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$TMP/classes.dex" "$TMP/classes"
(cd "$TMP" && zip -q -j app.apk classes.dex)
zipalign -f -p 4 "$TMP/app.apk" "$TMP/aligned.apk"

# The same key must sign every version, or phones refuse the update.
if [ ! -f signing/readextra.p12 ]; then
    if [ "${NEW_KEY:-}" != 1 ]; then
        echo "signing/readextra.p12 is missing. Put the backup back, or set NEW_KEY=1 to make a new key (installed apps can then not be updated)." >&2
        exit 1
    fi
    mkdir -p signing
    head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' > signing/password.txt
    keytool -genkeypair -keystore signing/readextra.p12 -storetype PKCS12 -storepass:file signing/password.txt \
        -alias readextra -keyalg RSA -keysize 4096 -validity 20000 -dname "CN=ReadExtra"
fi
apksigner sign --ks signing/readextra.p12 --ks-pass file:signing/password.txt --ks-key-alias readextra \
    --min-sdk-version 26 --v4-signing-enabled false --out "$OUT/ReadExtra-$VERSION-android.apk" "$TMP/aligned.apk"
apksigner verify --min-sdk-version 26 "$OUT/ReadExtra-$VERSION-android.apk"
echo "$OUT/ReadExtra-$VERSION-android.apk"
