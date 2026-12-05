#!/usr/bin/env bash
# Vendors Preponderous-Software/room-kit into this game at one commit, pinned. Unattended: CI can
# run it (no prompts), then run the tests, the smoke run and check.sh, and open a pull request.
#
#   tools/room-kit/update.sh [ref]      ref: a branch, tag or full commit sha (default: main)
#   ROOM_KIT_SRC=/path/to/room-kit tools/room-kit/update.sh    vendor a local checkout's HEAD instead
#
# What it copies is set in tools/room-kit/room-kit.conf (parts, kit_dir, engine_dir):
#   kit     kit/*.js        -> $kit_dir      (the shell modules, geom.js, walk.js, audio.js, ...)
#   engine  engine/{tangle-engine.js,tangle-engine.wasm,strata-kit.js,strata-loader.js} -> $engine_dir
# and always vendor/{update.sh,check.sh,smoke.cjs} -> tools/room-kit/. It writes tools/room-kit/PIN
# (the commit and the kit's version) and tools/room-kit/SHA256SUMS (every vendored file).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
conf="$here/room-kit.conf"
parts="kit engine"; kit_dir="src/kit"; engine_dir="engine"
# shellcheck disable=SC1090
[ -f "$conf" ] && . "$conf"
ref="${1:-main}"
repo="https://github.com/Preponderous-Software/room-kit"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
if [ -n "${ROOM_KIT_SRC:-}" ]; then
  src="$(cd "$ROOM_KIT_SRC" && pwd)"
  [ -z "$(git -C "$src" status --porcelain)" ] || { echo "update.sh: $src has uncommitted changes" >&2; exit 1; }
  commit="$(git -C "$src" rev-parse HEAD)"
else
  if [[ "$ref" =~ ^[0-9a-f]{40}$ ]]; then commit="$ref"
  else
    commit="$(git ls-remote "$repo" "$ref" "refs/tags/$ref^{}" | awk 'END {print $1}')"
    [ -n "$commit" ] || { echo "update.sh: no ref '$ref' in $repo" >&2; exit 1; }
  fi
  curl -fsSL "https://codeload.github.com/Preponderous-Software/room-kit/tar.gz/$commit" | tar xz -C "$tmp"
  src="$(echo "$tmp"/room-kit-*)"
fi
version="$(sed -nE 's/^  "version": "([^"]+)".*/\1/p' "$src/package.json" | head -1)"

files=()
for part in $parts; do
  case "$part" in
    kit)
      mkdir -p "$root/$kit_dir"
      rm -f "$root/$kit_dir"/*.js
      for f in "$src"/kit/*.js; do cp "$f" "$root/$kit_dir/"; files+=("$kit_dir/$(basename "$f")"); done ;;
    engine)
      mkdir -p "$root/$engine_dir"
      for f in tangle-engine.js tangle-engine.wasm strata-kit.js strata-loader.js; do
        cp "$src/engine/$f" "$root/$engine_dir/$f"; files+=("$engine_dir/$f")
      done ;;
    *) echo "update.sh: unknown part '$part' in room-kit.conf" >&2; exit 1 ;;
  esac
done
for f in update.sh check.sh smoke.cjs; do
  [ "$src/vendor/$f" -ef "$here/$f" ] || cp "$src/vendor/$f" "$here/$f"
  files+=("tools/room-kit/$f")
done
chmod +x "$here/update.sh" "$here/check.sh"
printf 'commit=%s\nversion=%s\n' "$commit" "$version" > "$here/PIN"
(cd "$root" && sha256sum "${files[@]}" > "$here/SHA256SUMS")
echo "vendored room-kit $version at $commit ($parts)"
