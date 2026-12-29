#!/bin/bash
# Builds the on-device LLM libs (llama.cpp + JNI bridge) for arm64-v8a into app/jniLibs/arm64-v8a/.
#   ANDROID_NDK_HOME=/path/to/android-ndk-r27d ./build-llm.sh
# LLAMA_SRC defaults to ./llama.cpp (cloned at the pinned tag if missing).
# On a non-x86_64 host, point ANDROID_NDK_HOME at an NDK whose toolchains/llvm/prebuilt/linux-x86_64/bin/clang{,++}
# are wrappers around the host's clang-19 (see README "Building on ARM64 Linux").
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
NDK=${ANDROID_NDK_HOME:-${ANDROID_NDK:-/tmp/android-ndk-r27d}}
LLAMA_TAG=${LLAMA_TAG:-b13795}
LLAMA_SRC=${LLAMA_SRC:-$ROOT/llama.cpp}
BUILD=${BUILD_DIR:-$ROOT/native-llm/build-arm64}
if [ ! -d "$LLAMA_SRC" ]; then git clone --depth 1 --branch "$LLAMA_TAG" https://github.com/ggml-org/llama.cpp "$LLAMA_SRC"; fi
cmake -S "$ROOT/native-llm" -B "$BUILD" -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" -DANDROID_USE_LEGACY_TOOLCHAIN_FILE=ON \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-24 -DANDROID_STL=c++_shared \
  -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON -DCMAKE_BUILD_TYPE=Release -DLLAMA_SRC="$LLAMA_SRC"
ninja -C "$BUILD" -j"${JOBS:-2}" sadanevis_llm ggml-cpu-all 2>/dev/null || ninja -C "$BUILD" -j"${JOBS:-2}"
OUT="$ROOT/app/jniLibs/arm64-v8a"; mkdir -p "$OUT"
rm -f "$OUT"/libllama.so "$OUT"/libggml*.so "$OUT"/libsadanevis_llm.so "$OUT"/libc++_shared.so
STRIP="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip"
for f in $(find "$BUILD" -name 'lib*.so'); do cp "$f" "$OUT/"; "$STRIP" --strip-unneeded "$OUT/$(basename "$f")"; done
cp "$NDK/toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so" "$OUT/"
ls -la "$OUT"
