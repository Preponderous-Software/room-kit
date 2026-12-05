#!/usr/bin/env bash
# Checks the vendored room-kit hasn't drifted: every vendored file matches tools/room-kit/SHA256SUMS
# (no local edits), nothing unlisted sits in the kit's folder, and, unless --offline, every file is
# byte-for-byte the kit's at the pinned commit (tools/room-kit/PIN).
#
#   tools/room-kit/check.sh [--offline]
#   ROOM_KIT_SRC=/path/to/room-kit tools/room-kit/check.sh    compare with a local checkout
#
# A difference means: fix it in room-kit, then run tools/room-kit/update.sh here.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
conf="$here/room-kit.conf"
parts="kit engine"; kit_dir="src/kit"; engine_dir="engine"
# shellcheck disable=SC1090
[ -f "$conf" ] && . "$conf"
# shellcheck disable=SC1091
. "$here/PIN"
cd "$root"
sha256sum -c --quiet tools/room-kit/SHA256SUMS || { echo "check.sh: vendored room-kit files were edited (fix them in room-kit, then update.sh)" >&2; exit 1; }
if [[ " $parts " == *" kit "* ]]; then
  for f in "$kit_dir"/*; do
    grep -q "  $f\$" tools/room-kit/SHA256SUMS || { echo "check.sh: $f is not part of room-kit (game code goes outside $kit_dir)" >&2; exit 1; }
  done
fi
[ "${1:-}" = "--offline" ] && { echo "room-kit $version: vendored files intact (offline)"; exit 0; }

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
if [ -n "${ROOM_KIT_SRC:-}" ]; then
  git -C "$ROOM_KIT_SRC" archive "$commit" | tar x -C "$tmp"
  src="$tmp"
else
  curl -fsSL "https://codeload.github.com/Preponderous-Software/room-kit/tar.gz/$commit" | tar xz -C "$tmp"
  src="$(echo "$tmp"/room-kit-*)"
fi
bad=0
while read -r _ f; do
  case "$f" in
    tools/room-kit/*) up="$src/vendor/${f#tools/room-kit/}" ;;
    "$kit_dir"/*) up="$src/kit/${f#"$kit_dir"/}" ;;
    "$engine_dir"/*) up="$src/engine/${f#"$engine_dir"/}" ;;
    *) echo "check.sh: unexpected path $f in SHA256SUMS" >&2; bad=1; continue ;;
  esac
  cmp -s "$f" "$up" || { echo "check.sh: $f differs from room-kit $commit" >&2; bad=1; }
done < tools/room-kit/SHA256SUMS
[ "$bad" = 0 ] || exit 1
echo "room-kit $version ($commit): vendored files match"
