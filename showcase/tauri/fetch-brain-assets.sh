#!/bin/bash
# The 3D brain's data for the Griffin window (griffin/index.html loads it from griffin/brain-data/):
#   Brain_pc_coldhot_ed.ply  the raw point cloud, all 1,192,673 points (19 MB)
#   point-attrs.bin          region + detail per point, derived from the PLY (tools/build-data.mjs in the preview)
#   point-normals.bin        surface normals per point, derived from the PLY
#   regions.json             region and label metadata
# The raw scan is never committed (test/griffin-regression.test.mjs checks), so neither is what's derived from it. This
# copies them from the approved design preview (GRIFFIN_BRAIN_SOURCE, default ~/griffin-brain-preview, read only) into
# brain-assets/ (git-ignored), checks each file's SHA-256 against the pinned value below, and build.sh then copies them
# into dist/griffin/brain-data/, which the app embeds. A missing or different file stops the build: no broken brain.
#
# Usage: ./fetch-brain-assets.sh            (build.sh runs it)
#        GRIFFIN_BRAIN_SOURCE=/path/to/griffin-brain-preview ./fetch-brain-assets.sh
set -euo pipefail
cd "$(dirname "$0")"
SRC="${GRIFFIN_BRAIN_SOURCE:-$HOME/griffin-brain-preview}"
OUT=brain-assets
mkdir -p "$OUT"
# name|path inside the source|sha256. The PLY's hash is the sourceSha256 sidecar/assets/brain-region-samples-v2.json pins.
FILES=(
  "Brain_pc_coldhot_ed.ply|assets/Brain_pc_coldhot_ed.ply|81a9351e9de045357a3e24bf52989ab08d724ad4ab5090ebc7e2c83b18567854"
  "point-attrs.bin|data/point-attrs.bin|d3d436e35a5d9186400fd59f8990ef9d573b5866a222388d9bda50e8a92ce65a"
  "point-normals.bin|data/point-normals.bin|4f48e5f6dfe65544298cd0f490d218e539bd61c974586e551d07822beeafa3be"
  "regions.json|data/regions.json|2f1ac88382bafa133c3abacee6e5d35a925cfb2df348963b7f43f545719b47f2"
)
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
for entry in "${FILES[@]}"; do
  IFS='|' read -r name rel want <<<"$entry"
  if [ -f "$OUT/$name" ] && [ "$(sha "$OUT/$name")" = "$want" ]; then continue; fi
  if [ ! -f "$SRC/$rel" ]; then
    echo "fetch-brain-assets: $SRC/$rel is missing. Set GRIFFIN_BRAIN_SOURCE to the folder with the approved brain design." >&2
    exit 3 # missing (build.sh dev may go on without it); a wrong file is exit 1, always fatal
  fi
  cp "$SRC/$rel" "$OUT/$name.tmp"
  got="$(sha "$OUT/$name.tmp")"
  if [ "$got" != "$want" ]; then
    rm -f "$OUT/$name.tmp"
    echo "fetch-brain-assets: $SRC/$rel has SHA-256 $got, expected $want; not using it." >&2
    exit 1
  fi
  mv "$OUT/$name.tmp" "$OUT/$name"
done
cat > "$OUT/ATTRIBUTION.txt" <<'EOF'
Brain point cloud: "Brain Point Cloud" by Terrie Simmons-Ehrhardt (Sketchfab,
https://sketchfab.com/3d-models/brain-point-cloud-c427ea0aee214141a78eba37bf9b76bb), licensed under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). Changes: per-point region labels and surface normals computed for
G.R.I.F.F.I.N.
EOF
echo "fetch-brain-assets: brain data ready in $OUT/"
