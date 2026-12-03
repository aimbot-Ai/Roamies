#!/bin/bash
# Syncs the shared web files into dist/, then bundles with the Tauri CLI.
# ./build.sh        release bundle (Roamies.app on macOS, the installer on Windows, .AppImage/.deb/.rpm on Linux)
# ./build.sh dev    debug binary only, faster
# ./build.sh exe    optimised Griffin.exe only (no installer, no Tauri CLI needed)
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir -p dist
cp ../desktop.html dist/
cp -R ../roamies ../onboarding ../panel ../griffin dist/
cp sidecar/regions.mjs dist/griffin/
# The 3D brain's data (19 MB point cloud and what's derived from it): kept out of git, checked, then embedded with the
# pages. fetch-brain-assets.sh says where it comes from. Required for `exe` and release builds; a `dev` build (CI) without
# the source still builds, and its window says the neural map couldn't load.
brain=0; ./fetch-brain-assets.sh || brain=$?
if [ "$brain" = 0 ]; then mkdir -p dist/griffin/brain-data && cp brain-assets/* dist/griffin/brain-data/
elif [ "$brain" = 3 ] && [ "${1:-}" = dev ]; then echo "build: no brain data; this dev build's window can't show the brain" >&2
else exit "$brain"; fi
../tauri/sidecar/bundle.sh
# Ship a Node.js runtime with the app, for the target being built (--target <triple>, else this machine).
TARGET=""; prev=""; for a in "$@"; do [ "$prev" = "--target" ] && TARGET="$a"; prev="$a"; done
MODE="${1:-}"; [ $# -gt 0 ] && shift
../tauri/sidecar/fetch-node.sh ${TARGET:+"$TARGET"}
# Windows helpers: voice (Parakeet speech on the PC) and hands (windows, capture, UI Automation, OCR); macOS
# builds its Swift twins in build.rs. Linux has the voice helper only (the same Rust one as Windows).
# Always optimised: a debug voice build is far too slow at reading speech.
TRIPLE="${TARGET:-$(rustc -vV | sed -n 's/^host: //p')}"
# The voice helper loads Microsoft's ONNX Runtime, shipped beside it (fetch-onnxruntime.sh says why).
case "$TRIPLE" in *-windows-*|*-linux-*) ./fetch-onnxruntime.sh "$TRIPLE" ;; esac
case "$TRIPLE" in
  *-windows-*)
    mkdir -p src-tauri/binaries
    # ONNX Runtime in the voice helper needs the Visual C++ runtime, which a fresh Windows can lack (#121): it's
    # installed beside the helpers (app-local, as Microsoft allows), copied from this build machine.
    mkdir -p src-tauri/vcruntime
    sys32="$(cygpath -u "${SYSTEMROOT:-C:\\Windows}")/System32"
    for dll in msvcp140.dll msvcp140_1.dll vcruntime140.dll vcruntime140_1.dll; do cp "$sys32/$dll" src-tauri/vcruntime/; done
    for h in voice hands; do
      cargo build --release --locked --manifest-path "src-tauri/$h-win/Cargo.toml" --target "$TRIPLE"
      cp "src-tauri/$h-win/target/$TRIPLE/release/roamies-$h.exe" "src-tauri/binaries/roamies-$h-$TRIPLE.exe"
    done
    # The Neuron sandbox launcher (AppContainer + Job Object) the sidecar runs Neuron workers in.
    cargo build --release --locked --manifest-path src-tauri/neuron-sandbox-win/Cargo.toml --target "$TRIPLE"
    cp "src-tauri/neuron-sandbox-win/target/$TRIPLE/release/griffin-neuron-sandbox.exe" "src-tauri/binaries/griffin-neuron-sandbox-$TRIPLE.exe" ;;
  *-linux-*)
    mkdir -p src-tauri/binaries
    cargo build --release --locked --manifest-path src-tauri/voice-win/Cargo.toml --target "$TRIPLE"
    cp "src-tauri/voice-win/target/$TRIPLE/release/roamies-voice" "src-tauri/binaries/roamies-voice-$TRIPLE"
    # The hands helper is a Python script (hands-linux/README.md says what it needs). Tauri bundles it as an
    # external binary, and in dev it goes beside the debug app, which is where the app looks for it.
    install -m 755 src-tauri/hands-linux/roamies-hands "src-tauri/binaries/roamies-hands-$TRIPLE"
    if [ "$MODE" = dev ]; then
      DEV="src-tauri/target/debug"; [ -n "$TARGET" ] && DEV="src-tauri/target/$TARGET/debug"
      mkdir -p "$DEV"
      install -m 755 src-tauri/hands-linux/roamies-hands "$DEV/roamies-hands"
    fi ;;
esac
cd src-tauri
# macOS signing: APPLE_SIGNING_IDENTITY if set, else the first Developer ID Application certificate in
# the keychain, else ad-hoc. A stable identity keeps macOS permissions across rebuilds.
if [ "$(uname)" = "Darwin" ] && [ -z "${APPLE_SIGNING_IDENTITY:-}" ]; then
  APPLE_SIGNING_IDENTITY="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)"
  export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:--}"
fi
# Linux: build the GTK layer-shell overlay host. It's one of this package's binaries (src/bin), so Cargo leaves it
# beside the app binary, which is where the app looks for it, and Tauri bundles it with the app (not as an external
# binary too: rpm refuses the same file twice).
case "$TRIPLE" in
  *-linux-*)
    if [ "$MODE" = dev ]; then
      cargo build --locked ${TARGET:+--target "$TARGET"} --bin roamies-overlay
    else
      cargo build --release --locked ${TARGET:+--target "$TARGET"} --bin roamies-overlay
    fi ;;
esac
# ./build.sh release --target <triple> builds for one target (used by the release workflow).
# ./build.sh exe: the optimised app binary only (src-tauri/target/release/Griffin.exe with its helpers and sidecar
# beside it), without the Tauri CLI or an installer. It's what the Desktop shortcut starts (docs/griffin-windows-app.md).
if [ "$MODE" = "dev" ]; then cargo build
elif [ "$MODE" = "exe" ]; then cargo build --release --locked
else cargo tauri build ${TAURI_BUNDLES:+--bundles $TAURI_BUNDLES} "$@"; fi
