#!/usr/bin/env bash
# Builds the room engine (engine/host.cpp) into engine/tangle-engine.{js,wasm}, and copies the
# Strata web kit's page scripts (strata-kit.js, strata-loader.js) beside them. All four are
# committed, so games vendor them and players need no build step.
#
# The Strata release is pinned in engine/STRATA (version, tarball SHA-256, emsdk version). The
# build is byte-reproducible for that pin: CI rebuilds and fails if the committed files differ.
#
#   engine/build.sh                  emcc on PATH (source emsdk_env.sh first), or
#   EMSDK=/path/to/emsdk engine/build.sh
#   engine/build.sh --install-emsdk  clones and activates the pinned emsdk under engine/.build
#                                    (what CI does; needs git and network)
#
# The engine keeps Tangle's names (tangle-engine, createTangleEngine, tangle_*): every game that
# uses it loads it under those names.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="${ROOM_ENGINE_WORK:-${TANGLE_ENGINE_WORK:-$here/.build}}"
mkdir -p "$work"
# shellcheck disable=SC1091
. "$here/STRATA"

if [ "${1:-}" = "--install-emsdk" ]; then
  EMSDK="$work/emsdk"
  if [ ! -d "$EMSDK" ]; then
    git clone -q --depth 1 --branch "$EMSDK_VERSION" https://github.com/emscripten-core/emsdk.git "$EMSDK"
  fi
  "$EMSDK/emsdk" install "$EMSDK_VERSION" >/dev/null
  "$EMSDK/emsdk" activate "$EMSDK_VERSION" >/dev/null
fi
if ! command -v emcc >/dev/null 2>&1 && [ -n "${EMSDK:-}" ]; then
  # shellcheck disable=SC1091
  . "$EMSDK/emsdk_env.sh" >/dev/null 2>&1
fi
command -v emcc >/dev/null 2>&1 || { echo "build.sh: emcc not found (source emsdk_env.sh, set EMSDK, or pass --install-emsdk)" >&2; exit 1; }
have="$(emcc --version | head -1 | sed -E 's/.* ([0-9]+\.[0-9]+\.[0-9]+) .*/\1/')"
[ "$have" = "$EMSDK_VERSION" ] || { echo "build.sh: emcc is $have; engine/STRATA pins emsdk $EMSDK_VERSION" >&2; exit 1; }

export STRATA_VERSION STRATA_SHA256
tarball="$work/strata-$STRATA_VERSION-wasm32-emscripten.tar.gz"
if [ ! -f "$tarball" ]; then
  curl -fsSL -o "$tarball.part" \
    "https://github.com/Preponderous-Software/strata/releases/download/v$STRATA_VERSION/strata-$STRATA_VERSION-wasm32-emscripten.tar.gz"
  mv "$tarball.part" "$tarball"
fi
echo "$STRATA_SHA256  $tarball" | sha256sum -c --quiet -
rm -rf "$work/strata" && mkdir -p "$work/strata"
tar xzf "$tarball" -C "$work/strata"

export STRATA_TARBALL="$tarball"
export KIT_DIR="$work/strata/kit"
export KIT_SOURCE="$here/host.cpp"
export KIT_OUT="$here"
export KIT_NAME=tangle-engine
export KIT_EXPORT_NAME=createTangleEngine
export KIT_EXPORTS=_tangle_configure,_tangle_view,_tangle_texture,_tangle_mesh,_tangle_items,_tangle_points,_tangle_lights
export KIT_WORK="$work"
export EMSDK_VERSION

bash "$KIT_DIR/build-kit.sh"
