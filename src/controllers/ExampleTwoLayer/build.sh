#!/bin/sh
# Compiles controller.c to controller.wasm with Clang's WebAssembly target.
# The compiled controller.wasm is committed, as a vendor would deliver it, so
# building the site doesn't need a C compiler. Run this after changing
# controller.c (npm run build:controllers runs it).
set -e
cd "$(dirname "$0")"
clang --target=wasm32 -O2 -nostdlib -Wl,--no-entry -o controller.wasm controller.c
echo "built $(pwd)/controller.wasm"
