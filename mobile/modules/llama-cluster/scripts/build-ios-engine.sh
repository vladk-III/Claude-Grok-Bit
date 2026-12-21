#!/usr/bin/env bash
# Builds ggml for iPhone/iPad (device + simulator) into ios/engine/ggml.xcframework.
# Needs a Mac with Xcode and CMake, and fetch-engine.sh to have run first.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$HERE/ios/engine"
BUILD="$HERE/ios-engine/build"
MIN_IOS=16.4

if [ -d "$OUT/ggml.xcframework" ]; then
  echo "$OUT/ggml.xcframework is already built. To rebuild it, delete that folder first."
  exit 0
fi

slice() { # name sdk
  cmake -S "$HERE/ios-engine" -B "$BUILD/$1" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT="$2" -DCMAKE_OSX_ARCHITECTURES=arm64 \
    -DCMAKE_OSX_DEPLOYMENT_TARGET="$MIN_IOS"
  cmake --build "$BUILD/$1" --parallel "$(sysctl -n hw.ncpu)"
  find "$BUILD/$1/ggml" -name 'lib*.a' -print0 | xargs -0 libtool -static -o "$BUILD/$1/libcrewbitggml.a"
}
slice device iphoneos
slice simulator iphonesimulator

mkdir -p "$OUT/include"
cp "$HERE/android/src/main/cpp/llama.cpp/ggml/include/"*.h "$OUT/include/"
xcodebuild -create-xcframework \
  -library "$BUILD/device/libcrewbitggml.a" \
  -library "$BUILD/simulator/libcrewbitggml.a" \
  -output "$OUT/ggml.xcframework"
echo "Built $OUT/ggml.xcframework"
