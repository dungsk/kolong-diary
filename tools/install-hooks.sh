#!/bin/sh
# Copy the shared guard and rules into every sibling Korong repo (same parent folder) and install the git hook.
# usage (from any Korong repo): sh tools/install-hooks.sh
src=$(cd "$(dirname "$0")/.." && pwd)
for r in "$src"/../kolong-*/ "$src"/../korong-game/; do
  r=$(cd "$r" && pwd); [ -d "$r/.git" ] || continue
  mkdir -p "$r/tools"
  for f in tools/pre-commit tools/lint.mjs tools/install-hooks.sh tools/korong-art.sha256 CLAUDE.md; do [ "$r" = "$src" ] || cp "$src/$f" "$r/$f"; done
  cp "$src/tools/pre-commit" "$r/.git/hooks/pre-commit"; chmod +x "$r/.git/hooks/pre-commit"
  echo "installed: $r"
done
