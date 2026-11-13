#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
manifest="$project_dir/rust-engine/Cargo.toml"
output="$project_dir/public/engine.wasm"

# Use RUSTC/CARGO or PATH to select a toolchain. No installer or network access
# occurs here. Once compiled, public/engine.wasm ships with the static frontend.
if command -v rustup >/dev/null 2>&1; then
  installed_targets="$(rustup target list --installed)"
  if [[ "$installed_targets" != *wasm32-unknown-unknown* ]]; then
    printf '%s\n' 'Install the compiler target first: rustup target add wasm32-unknown-unknown' >&2
    exit 1
  fi
fi

"${CARGO:-cargo}" build --manifest-path "$manifest" --target-dir "$project_dir/rust-engine/target" --target wasm32-unknown-unknown --release
mkdir -p -- "$(dirname -- "$output")"
cp -- "$project_dir/rust-engine/target/wasm32-unknown-unknown/release/frame_recommendations.wasm" "$output"
printf 'Built %s (%s bytes)\n' "$output" "$(wc -c < "$output" | tr -d ' ')"
