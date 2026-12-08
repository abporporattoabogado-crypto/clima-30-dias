#!/usr/bin/env bash
# Compila y firma el APK de los widgets sin Gradle: solo las herramientas de compilación de Android y un JDK.
# Uso: ANDROID_BT=<carpeta build-tools> ANDROID_JAR=<android.jar> KS=<almacén de claves> KS_PASS=<clave> ./compilar.sh
set -euo pipefail
cd "$(dirname "$0")"
VERSION_COD=1; VERSION_NOM=1.0
BT=${ANDROID_BT:?falta ANDROID_BT}; JAR=${ANDROID_JAR:?falta ANDROID_JAR}
rm -rf build; mkdir -p build/gen build/cls build/dex
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$JAR" --manifest AndroidManifest.xml --java build/gen \
  --min-sdk-version 26 --target-sdk-version 34 --version-code $VERSION_COD --version-name $VERSION_NOM build/res.zip
javac -nowarn -encoding UTF-8 -source 8 -target 8 -cp "$JAR" -d build/cls $(find src build/gen -name '*.java')
"$BT/d8" --release --min-api 26 --lib "$JAR" --output build/dex $(find build/cls -name '*.class')
cp build/base.apk build/sin-firmar.apk
(cd build/dex && zip -q ../sin-firmar.apk classes.dex)
"$BT/zipalign" -f 4 build/sin-firmar.apk build/alineado.apk
"$BT/apksigner" sign --ks "${KS:?falta KS}" --ks-pass "pass:${KS_PASS:?falta KS_PASS}" --out clima30-widgets.apk build/alineado.apk
"$BT/apksigner" verify --print-certs clima30-widgets.apk | head -3
ls -la clima30-widgets.apk
