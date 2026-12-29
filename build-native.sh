#!/bin/bash
# Builds libsadanevis_jni.so for every ABI with the official Android NDK (r27+) clang as the linker, at API 24
# (the same thing cargo-ndk does), and copies them into app/jniLibs/<abi>/ for Gradle.
#   ANDROID_NDK_HOME=/path/to/ndk ./build-native.sh
# On a non-x86_64 Linux host the NDK's x86_64 clang is run through qemu-user (qemu-x86_64-static) and links with the
# host's native ld.lld (apt install qemu-user-static lld libc6:amd64).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
NDK=${ANDROID_NDK_HOME:-${ANDROID_NDK:-/tmp/android-ndk-r27d}}
TC="$NDK/toolchains/llvm/prebuilt/linux-x86_64"
API=24
WRAP="$ROOT/native/target/ndk-wrap"; mkdir -p "$WRAP"
declare -A ABI=( [aarch64-linux-android]=arm64-v8a [armv7-linux-androideabi]=armeabi-v7a
                 [x86_64-linux-android]=x86_64 [i686-linux-android]=x86 )
declare -A CLANG=( [aarch64-linux-android]=aarch64-linux-android [armv7-linux-androideabi]=armv7a-linux-androideabi
                   [x86_64-linux-android]=x86_64-linux-android [i686-linux-android]=i686-linux-android )
TARGETS=${TARGETS:-"aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android"}
for t in $TARGETS; do
  w="$WRAP/$t-clang"
  if [ "$(uname -m)" = x86_64 ]; then
    printf '#!/bin/sh\nexec "%s/bin/clang" --target=%s%s "$@"\n' "$TC" "${CLANG[$t]}" "$API" > "$w"
  else
    printf '#!/bin/sh\nexec qemu-x86_64-static "%s/bin/clang" --target=%s%s --ld-path=%s "$@"\n' \
      "$TC" "${CLANG[$t]}" "$API" "${LLD:-$(command -v ld.lld)}" > "$w"
  fi
  chmod +x "$w"
  T=$(echo "$t" | tr 'a-z-' 'A-Z_')
  (cd "$ROOT/native" && env "CARGO_TARGET_${T}_LINKER=$w" cargo build --release --target "$t")
  mkdir -p "$ROOT/app/jniLibs/${ABI[$t]}"
  cp "$ROOT/native/target/$t/release/libsadanevis_jni.so" "$ROOT/app/jniLibs/${ABI[$t]}/"
  echo "built ${ABI[$t]}"
done
