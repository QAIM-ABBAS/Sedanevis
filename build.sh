#!/bin/bash
# Standard build of the صدانویس APK: Rust JNI libs via the official NDK clang (build-native.sh), then Gradle + AGP.
# Needs: JDK 17, Android SDK (platforms;android-35, build-tools;35.0.0), NDK r27+, Rust stable with the 4 android targets.
#   ANDROID_HOME=/path/to/sdk ANDROID_NDK_HOME=/path/to/ndk ./build.sh
# Output: app/build/outputs/apk/release/app-release.apk (signed v1+v2+v3 with ../sadanevis.jks).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd); cd "$ROOT"
export ANDROID_HOME=${ANDROID_HOME:-/tmp/sdk}
./build-native.sh
./gradlew assembleRelease --no-daemon
APK=app/build/outputs/apk/release/app-release.apk
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify -v --min-sdk-version 24 "$APK" | head -4 || true
ls -la "$APK"
