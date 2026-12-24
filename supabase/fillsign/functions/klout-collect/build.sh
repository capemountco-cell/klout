#!/bin/sh
# Bundles klout-collect into one deployable file: build.sh <output.js>
cd "$(dirname "$0")" && npx esbuild index.ts --bundle --format=esm --platform=neutral --loader:.js=text --outfile="$1"
