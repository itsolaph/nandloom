#!/usr/bin/env bash
set -euo pipefail

# Reproducible deployment script for Nandloom on Gno.land Onyx Testnet (onyx-1).
# Expects NANDLOOM_ENV (default: .env.onyx) or explicit env vars:
# GNO_HOME, GNO_PASS, DEPLOYER_NAME, DEPLOYER_ADDR, PLAYER2_NAME, PLAYER2_ADDR.

ENVF="${NANDLOOM_ENV:-.env.onyx}"
if [ -f "$ENVF" ]; then
  # shellcheck disable=SC1090
  source "$ENVF"
fi

GNOKEY="${GNOKEY:-$HOME/.local/bin/gnokey}"
REMOTE="${GNO_REMOTE:-https://rpc.onyx.testnets.gno.land:443}"
CHAINID="${GNO_CHAINID:-onyx-1}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

PKG_PATH="gno.land/p/${DEPLOYER_ADDR}/nandloom/v0"
RLM_PATH="gno.land/r/${DEPLOYER_ADDR}/nandloom/v0"
PKG_DIR="${REPO_ROOT}/p/${DEPLOYER_ADDR}/nandloom/v0"
RLM_DIR="${REPO_ROOT}/r/${DEPLOYER_ADDR}/nandloom/v0"

echo "=== Deploying Pure Package: ${PKG_PATH} ==="
printf '%s\n' "$GNO_PASS" | "$GNOKEY" maketx addpkg \
  -home "$GNO_HOME" \
  -insecure-password-stdin \
  -pkgpath "$PKG_PATH" \
  -pkgdir "$PKG_DIR" \
  -max-deposit "15000000ugnot" \
  -gas-fee "1000000ugnot" \
  -gas-wanted "100000000" \
  -broadcast \
  -chainid "$CHAINID" \
  -remote "$REMOTE" \
  "$DEPLOYER_NAME"

echo "=== Deploying Interactive Realm: ${RLM_PATH} ==="
printf '%s\n' "$GNO_PASS" | "$GNOKEY" maketx addpkg \
  -home "$GNO_HOME" \
  -insecure-password-stdin \
  -pkgpath "$RLM_PATH" \
  -pkgdir "$RLM_DIR" \
  -max-deposit "30000000ugnot" \
  -gas-fee "3000000ugnot" \
  -gas-wanted "300000000" \
  -broadcast \
  -chainid "$CHAINID" \
  -remote "$REMOTE" \
  "$DEPLOYER_NAME"

echo "=== Live Onyx Deployment Complete ==="
echo "Package: https://onyx.testnets.gno.land/p/${DEPLOYER_ADDR}/nandloom/v0"
echo "Realm:   https://onyx.testnets.gno.land/r/${DEPLOYER_ADDR}/nandloom/v0"
