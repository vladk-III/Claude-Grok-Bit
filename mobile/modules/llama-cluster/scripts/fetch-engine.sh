#!/usr/bin/env bash
# Fetches PrivateLM's llama.cpp engine (jni_wrapper.cpp + its llama.cpp copy,
# MIT licensed) into android/src/main/cpp, pinned to a reviewed commit.
set -euo pipefail
REPO=https://github.com/orailnoor/cross-platform-llm-client
REV=8a5f3b0c0ca8c2108b76ac9619fe5faf6a6a098e
SUBDIR=local_plugins/llama_flutter_android/android/src/main/cpp

HERE="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$HERE/android/src/main/cpp"
PATCHES="$HERE/scripts/patches"
# Thingkin's own changes (grammar-constrained replies) are applied on top; the
# marker includes them so editing a patch triggers a fresh fetch.
STAMP="$REV+$(cat "$PATCHES"/*.patch | cksum | cut -d' ' -f1)"
if [ -f "$DEST/.rev" ] && [ "$(cat "$DEST/.rev")" = "$STAMP" ] && [ -f "$DEST/jni_wrapper.cpp" ]; then
  echo "Engine already at $STAMP"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
git -C "$TMP" init -q
git -C "$TMP" remote add origin "$REPO"
git -C "$TMP" config core.sparseCheckout true
echo "$SUBDIR/" > "$TMP/.git/info/sparse-checkout"
git -C "$TMP" fetch -q --depth 1 --filter=blob:none origin "$REV"
GIT_LFS_SKIP_SMUDGE=1 git -C "$TMP" checkout -q FETCH_HEAD

rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
cp -R "$TMP/$SUBDIR" "$DEST"
for p in "$PATCHES"/*.patch; do
  patch -d "$DEST" -p1 --forward --quiet < "$p"
done
echo "$STAMP" > "$DEST/.rev"
echo "Fetched engine $REV into $DEST ($(du -sh "$DEST" | cut -f1))"
