#!/bin/sh
# Download the DFINITY ICRC-1 ledger used by the jest tests and verify its hash
set -eu

RELEASE=ledger-suite-icrc-2026-03-09
SHA256=354dd6ecfdc72b5409805b31dea22c9db11df6e14095a5a68924eb63535e6d8a
OUT=test/wasm/ic-icrc1-ledger.wasm.gz

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

if [ -f "$OUT" ] && [ "$(sha256 "$OUT")" = "$SHA256" ]; then
  exit 0
fi

mkdir -p "$(dirname "$OUT")"
curl -fsSL -o "$OUT.tmp" "https://github.com/dfinity/ic/releases/download/$RELEASE/ic-icrc1-ledger.wasm.gz"
if [ "$(sha256 "$OUT.tmp")" != "$SHA256" ]; then
  rm -f "$OUT.tmp"
  echo "ic-icrc1-ledger.wasm.gz from $RELEASE has an unexpected hash" >&2
  exit 1
fi
mv "$OUT.tmp" "$OUT"
