# FRAME recommendation engine

This Rust crate compiles to a small WebAssembly module. It scores catalogue
items locally using shared genres, saved titles, catalogue ratings, and a stable
discovery seed. It does not send viewing history to a server and it is not a
machine-learning model.

The browser calls the exported C ABI function:

```text
score_match(genre_overlap: i32, is_favorite: i32, rating_tenths: i32, seed: i32) -> i32
```

The score is `min(99, 30 + clamp(overlap, 0, 3) × 12 + favorite × 10 +
floor(clamp(rating_tenths, 0, 100) / 5) + seed.rem_euclid(7))`.
Any nonzero favorite value counts as saved. All inputs are bounded before the
arithmetic, including negative seeds.

`src/engine.ts` exposes a typed, asynchronous loader. It verifies the module with
a known score before reporting `wasm`. If fetching or instantiating fails, the
same calculation runs in JavaScript, with `engineStatus()` reporting `fallback`.

The built `public/engine.wasm` is included. A normal frontend build does not need
Rust, a server, or a WASM plugin. To rebuild it with a standard Rust toolchain:

```sh
rustup target add wasm32-unknown-unknown
bash scripts/build-wasm.sh
```

Run native and browser-module checks from the project directory:

```sh
cargo test --manifest-path rust-engine/Cargo.toml
node --test tests/engine.test.mjs
```

The JavaScript tests instantiate the shipped binary, verify the export and
known scores, compare Rust and JavaScript results across 432 combinations, and
check loading, request deduplication, and graceful fallback.
