#!/bin/sh
# Build step for reactivescript.dev (Cloudflare Workers Builds, root directory `site`, build command `sh build.sh`).
# The landing page needs no build. This builds the playground (playground/, see its README) into play/,
# served at /play/: the crate as rxc.wasm, then the Vite app.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
if ! command -v cargo >/dev/null 2>&1; then
  curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.99.1
  . "$HOME/.cargo/env"
fi
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}" RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
rustup target add wasm32-unknown-unknown
cd "$HERE/playground"
corepack enable >/dev/null 2>&1 || npm i -g pnpm
pnpm install --frozen-lockfile
sh scripts/build-wasm.sh
pnpm exec vite build --base /play/ --outDir "$HERE/play" --emptyOutDir
