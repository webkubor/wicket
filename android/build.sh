#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-$HOME/Library/Android/sdk}
export PATH="$sdk/build-tools/36.0.0:$PATH"
platform="$sdk/platforms/android-36/android.jar"
mkdir -p build
cd build
for lib in mail activation; do
  test -s "$lib.jar" || curl -fsSL --retry 2 "https://repo.maven.apache.org/maven2/com/sun/mail/android-$lib/1.6.7/android-$lib-1.6.7.jar" -o "$lib.jar"
done
test -s zxing.jar || curl -fsSL --retry 2 https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar -o zxing.jar
shasum -a 256 -c <<'HASH'
8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82  zxing.jar
285713b2b549f382f26a57919ecddc4c83d9755737969fb7c006c905322bb253  activation.jar
12c4240aa3a4ccda37c49b4e6b880a797a21e03a4f8c7421a1b51e0db552b79c  mail.jar
HASH
rm -rf classes gen META-INF
mkdir classes gen
aapt2 compile --dir ../res -o res.zip
aapt2 link -I "$platform" --manifest ../AndroidManifest.xml --java gen -o app.apk res.zip
javac -encoding UTF-8 --release 8 -classpath "$platform:mail.jar:activation.jar:zxing.jar" -d classes $(find gen ../src -name '*.java')
jar cf code.jar -C classes .
d8 --min-api 26 --lib "$platform" --output . code.jar mail.jar activation.jar zxing.jar
for lib in activation mail; do
  unzip -oq "$lib.jar" 'META-INF/*'
  mv META-INF/LICENSE.md "META-INF/$lib-LICENSE.md"
  mv META-INF/NOTICE.md "META-INF/$lib-NOTICE.md"
done
cp ../ZXing-LICENSE.txt META-INF/
zip -q -r app.apk classes.dex META-INF -x 'META-INF/maven/*' 'META-INF/MANIFEST.MF'
zipalign -f 4 app.apk aligned.apk
key="$HOME/.android/debug.keystore"
if ! test -f "$key"; then
  key=debug.keystore
  test -f "$key" || keytool -genkeypair -keystore "$key" -alias androiddebugkey -storepass android -keypass android -keyalg RSA -validity 3650 -dname CN=AndroidDebug
fi
apksigner sign --ks "$key" --ks-pass pass:android --out Wicket.apk aligned.apk
apksigner verify Wicket.apk
