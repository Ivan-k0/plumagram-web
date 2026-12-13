#!/usr/bin/env bash
# PlumaGram web → GitHub Pages (https://ivan-k0.github.io/plumagram-web/): builds the app and pushes it,
# with the static files of public/ (fonts, icons, pictures, sounds) that the build leaves out, to the gh-pages branch.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/tmp/plumagram-pages"
REPO="https://github.com/Ivan-k0/plumagram-web.git"

cd "$ROOT"
rm -rf "$OUT"
node_modules/.bin/vite build --outDir "$OUT"

# * the release build lays dist over public/; here only public's own files are taken, not its old bundles
git ls-files public \
  | grep -v -E -- '-[A-Za-z0-9_-]{8}\.(js|css|map)$' \
  | grep -v '^public/index.html$' \
  | sed 's|^public/||' \
  | (cd public && rsync -a --ignore-existing --files-from=- . "$OUT/")
touch "$OUT/.nojekyll"

cd "$OUT"
git init -q -b gh-pages
git add -A
git commit -q -m "PlumaGram web $(git -C "$ROOT" rev-parse --short HEAD)"
git push -f "$REPO" gh-pages
echo "Pushed; GitHub Pages publishes it in a minute or two."
