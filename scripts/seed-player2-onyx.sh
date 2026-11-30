#!/usr/bin/env bash
set -euo pipefail

# Submits three real optimized chips from a second independent Onyx account (player2)
# to verify multi-user record beating, cross-chip reuse increments, and EvalChip live on-chain.

ENVF="${NANDLOOM_ENV:-.env.onyx}"
if [ -f "$ENVF" ]; then
  # shellcheck disable=SC1090
  source "$ENVF"
fi

GNOKEY="${GNOKEY:-$HOME/.local/bin/gnokey}"
REMOTE="${GNO_REMOTE:-https://rpc.onyx.testnets.gno.land:443}"
CHAINID="${GNO_CHAINID:-onyx-1}"
RLM_PATH="gno.land/r/${DEPLOYER_ADDR}/nandloom/v2"

call_submit() {
  local ch="$1" slug="$2" title="$3" notes="$4" netlist="$5"
  echo "=== player2 submitting ${slug} (${ch}) ==="
  printf '%s\n' "$GNO_PASS" | "$GNOKEY" maketx call \
    -home "$GNO_HOME" \
    -insecure-password-stdin \
    -pkgpath "$RLM_PATH" \
    -func "SubmitChip" \
    -args "$ch" \
    -args "$slug" \
    -args "$title" \
    -args "$notes" \
    -args "$netlist" \
    -max-deposit "10000000ugnot" \
    -gas-fee "2000000ugnot" \
    -gas-wanted "200000000" \
    -broadcast \
    -chainid "$CHAINID" \
    -remote "$REMOTE" \
    "$PLAYER2_NAME"
}

HA5=$'in a, b\nout sum, carry\nw1 = nand(a, b)\nw2 = nand(a, w1)\nw3 = nand(b, w1)\nsum = nand(w2, w3)\ncarry = nand(w1, w1)'
FA9=$'in a, b, cin\nout sum, cout\nw1 = nand(a, b)\nw2 = nand(a, w1)\nw3 = nand(b, w1)\nw4 = nand(w2, w3)\nw5 = nand(w4, cin)\nw6 = nand(w4, w5)\nw7 = nand(cin, w5)\nsum = nand(w6, w7)\ncout = nand(w5, w1)'
A4_36=$'in a0, a1, a2, a3, b0, b1, b2, b3, cin\nout s0, s1, s2, s3, cout\ns0, c1 = chip:full_adder_opt(a0, b0, cin)\ns1, c2 = chip:full_adder_opt(a1, b1, c1)\ns2, c3 = chip:full_adder_opt(a2, b2, c2)\ns3, cout = chip:full_adder_opt(a3, b3, c3)'

call_submit "half_adder" "half_adder_opt" "5-NAND Shared Half Adder" "Shares w1=nand(a,b) between sum and carry to cut area from 6 to 5 NANDs." "$HA5"
call_submit "full_adder" "full_adder_opt" "9-NAND Shared Full Adder" "Reuses intermediate carry NAND terms to reach par 9 NANDs and depth 6." "$FA9"
call_submit "adder4" "adder4_opt" "36-NAND Ripple Carry Adder" "Composes 4x chip:full_adder_opt on-chain, cutting area 40% (60 -> 36 NANDs) and latency 37% (19 -> 12 depth)." "$A4_36"

echo "=== Querying live EvalChip(adder4_opt, 111100001) on Onyx ==="
"$GNOKEY" query vm/qeval -remote "$REMOTE" -data "${RLM_PATH}.EvalChip(\"adder4_opt\",\"111100001\")"
