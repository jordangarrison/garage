#!/usr/bin/env bash
set -euo pipefail

# Only needed on NixOS hosts where /lib64/ld-linux-x86-64.so.2 is stub-ld.
if [ ! -f /etc/NIXOS ]; then
  exit 0
fi

if ! command -v patchelf >/dev/null 2>&1; then
  exit 0
fi

LINKER="${NIX_DYNAMIC_LINKER:-}"
if [ -z "$LINKER" ]; then
  LINKER=$(find /nix/store -maxdepth 3 -path '*/lib/ld-linux-x86-64.so.2' 2>/dev/null | sort -V | tail -n 1 || true)
fi

if [ -z "$LINKER" ] || [ ! -x "$LINKER" ]; then
  exit 0
fi

RPATH="${NIX_RPATH:-}"
if [ -z "$RPATH" ]; then
  GCC_LIB=$(find /nix/store -maxdepth 2 -type d -name '*-gcc-*-lib' 2>/dev/null | sort -V | tail -n 1 || true)
  if [ -n "$GCC_LIB" ] && [ -d "$GCC_LIB/lib" ]; then
    RPATH="$GCC_LIB/lib"
  fi
fi

TARGETS=(
  node_modules/@effect/tsgo-linux-x64/artifacts/tsrs/*/tsrs
  node_modules/@tsrs/linux-x64-gnu/tsrs
  node_modules/@oxlint-tsgolint/linux-x64/tsgolint
  node_modules/@fallow-cli/linux-x64-gnu/fallow
  node_modules/@ast-grep/cli-linux-x64-gnu/ast-grep
  node_modules/@ast-grep/cli-linux-x64-gnu/sg
  node_modules/@ast-grep/cli/ast-grep
  node_modules/@ast-grep/cli/sg
)

shopt -s nullglob
for bin in "${TARGETS[@]}"; do
  if [ -f "$bin" ] && [ -x "$bin" ]; then
    patchelf --set-interpreter "$LINKER" "$bin" 2>/dev/null || true
    if [ -n "$RPATH" ]; then
      patchelf --set-rpath "$RPATH" "$bin" 2>/dev/null || true
    fi
  fi
done
