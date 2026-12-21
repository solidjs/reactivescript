#!/bin/sh
# Build step for reactivescript.dev (Cloudflare Workers Builds, root directory `site`, build command `sh build.sh`).
# The landing page needs no build. This builds the playground (playground/, see its README) into play/,
# served at /play/: the crate as rxc.wasm, then the Vite app.
set -ex
HERE="$(cd "$(dirname "$0")" && pwd)"
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}" RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
export PATH="$CARGO_HOME/bin:$PATH"
# The build image may have no Rust, or a cargo without rustup; the wasm target needs rustup.
if ! command -v rustup >/dev/null 2>&1; then
  curl -sSf https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal --default-toolchain 1.99.1
fi
rustup toolchain install 1.99.1 --profile minimal --target wasm32-unknown-unknown
cd "$HERE/playground"
PNPM="npx -y pnpm@10"
$PNPM install --frozen-lockfile
RUSTUP_TOOLCHAIN=1.99.1 sh scripts/build-wasm.sh
$PNPM exec vite build --base /play/ --outDir "$HERE/play" --emptyOutDir
