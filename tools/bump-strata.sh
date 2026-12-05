#!/usr/bin/env bash
# Moves the engine to another Strata release, unattended (CI's bump-strata workflow runs it):
# pins the release's wasm tarball in engine/STRATA (version, SHA-256 from the release's SHA256SUMS,
# and the emsdk version its web kit pins), then rebuilds the engine.
#
#   tools/bump-strata.sh 0.12.1 [--install-emsdk]
#
# Afterwards: npm test, then try it in each game (tools/room-kit/update.sh <this commit>, the
# game's tests and smoke run) before merging.
set -euo pipefail
version="${1:?usage: bump-strata.sh <strata version, e.g. 0.12.1> [--install-emsdk]}"
here="$(cd "$(dirname "$0")/.." && pwd)"
base="https://github.com/Preponderous-Software/strata"
name="strata-$version-wasm32-emscripten.tar.gz"
sha="$(curl -fsSL "$base/releases/download/v$version/SHA256SUMS" | awk -v n="$name" '$2 == n || $2 == "*" n {print $1}')"
[ -n "$sha" ] || { echo "bump-strata.sh: no $name in v$version's SHA256SUMS" >&2; exit 1; }
emsdk="$(curl -fsSL "https://raw.githubusercontent.com/Preponderous-Software/strata/v$version/web/kit/ci-snippet.yml" \
  | sed -nE 's/.*EMSDK_VERSION: *"?([0-9.]+)"?.*/\1/p' | head -1)"
[ -n "$emsdk" ] || { echo "bump-strata.sh: can't read v$version's emsdk version (web/kit/ci-snippet.yml)" >&2; exit 1; }
sed -i -E "s/^STRATA_VERSION=.*/STRATA_VERSION=$version/; s/^STRATA_SHA256=.*/STRATA_SHA256=$sha/; s/^EMSDK_VERSION=.*/EMSDK_VERSION=$emsdk/" "$here/engine/STRATA"
echo "engine/STRATA: Strata $version ($sha), emsdk $emsdk"
"$here/engine/build.sh" "${@:2}"
