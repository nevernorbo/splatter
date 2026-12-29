#!/usr/bin/env bash
# Builds the site into dist/ and the server that serves it. Start that with: .blood-web/serve
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .blood-web

# Downloads a file unless we already have it, and checks it.
fetch() {
  local file=.blood-web/${1##*/}
  echo "$2  $file" | sha256sum --check --status &>/dev/null && return
  curl -fsSL --max-time 60 "https://raw.githubusercontent.com/$1" -o "$file"
  echo "$2  $file" | sha256sum --check --quiet
}

# The framework's browser runtime, from the same commit as the packages in package.blood.
web=anomalyco/blood-web/$(grep -oE 'rev: "[0-9a-f]{40}"' app/package.blood | cut -d'"' -f2)/js
fetch "$web/blood-dom.min.js" 2850379acfa1680484da9504560597295fb59ccc5eba82e822b81c76b53ad0de
fetch "$web/blood-canvas2d.min.js" 993d9451b8a3471400fd4a694484e448355669c6b4439cc974ae8e50612add95
# Speech recognition. The models themselves are downloaded by the browser.
asr=dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web
fetch "$asr/tinyasr-mt-relaxed.wasm" a129bb4e1eb5beabd3bdf544fc0491c7d3231d2f01aad5d1273eeb960dc4923f
fetch "$asr/tinyasr-mt.wasm" 80207fee72bef4b7302531f47707c33529e33c2d49f2e6cb9b9f227e8c91676e
fetch "$asr/tinyasr-relaxed.wasm" 02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d
fetch "$asr/tinyasr.wasm" feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7

blood build captions --target wasm32-unknown-unknown --emit cdylib --opt z -o .blood-web/captions.wasm
blood build captions_site.main -o .blood-web/build-site
blood build captions_server.main --opt 2 -o .blood-web/serve
rm -rf dist
.blood-web/build-site
