#!/bin/sh
# Builds service/vendor/dts.wasm (WebAssembly) and service/vendor/dts.asm.js (the same code as
# plain JavaScript, for a TV whose Node has no WebAssembly) from the C sources here.
# Needs clang (with the wasm32 target), wasm-ld and binaryen's wasm2js / wasm-opt
# (BINARYEN=/path/to/binaryen/bin). Freestanding: no libc, no imports, its memory exported.
set -e
cd "$(dirname "$0")"
B=${BINARYEN:+$BINARYEN/}
OUT=..
clang --target=wasm32 -mcpu=mvp -O2 -ffreestanding -nostdlib -fno-builtin -Wall -Wno-unused-function \
  -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=131072 -Wl,--initial-memory=4194304 \
  -o "$OUT/dts.wasm" dts_core.c dts_tables.c dts_huff.c ac3_enc.c
# (newer clang, Apple's too, emits sign-extension ops even for -mcpu=mvp: lowered first)
"${B}wasm-opt" --enable-sign-ext --signext-lowering "$OUT/dts.wasm" -o "$OUT/dts.wasm"
"${B}wasm-opt" --mvp-features -O3 "$OUT/dts.wasm" -o "$OUT/dts.wasm"
"${B}wasm2js" --mvp-features -O3 "$OUT/dts.wasm" -o "$OUT/dts.wasm2js.mjs"
node wrap-asmjs.js "$OUT/dts.wasm2js.mjs" "$OUT/dts.asm.js"
rm -f "$OUT/dts.wasm2js.mjs"
ls -l "$OUT/dts.wasm" "$OUT/dts.asm.js"
