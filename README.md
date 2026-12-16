<img src="assets/card.svg" width="100%" alt="Nandloom: Composable on-chain digital logic arena on Gno.land">

# Nandloom

Composable on-chain digital logic simulator, circuit verifier, and schematic arena written in pure Gno for [Gno.land](https://gno.land).

Build combinational circuits out of universal `NAND` gates, import verified community chips on-chain by slug, beat active area (NAND count) and latency (gate depth) records, and inspect live schematics and oscilloscope waveforms directly inside `gnoweb` without installing a wallet or running JavaScript.

- **Interactive Web Companion (Live):** [https://nandloom.pages.dev](https://nandloom.pages.dev)
- **Demo Video (60fps Walkthrough):** [https://youtu.be/gBFnxSionHI](https://youtu.be/gBFnxSionHI)
- **Mainnet Studio Realm (`gnoland-1`, LIVE):** [`gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v6`](https://gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v6)
- **Mainnet State Realm (`gnoland-1`, LIVE):** [`gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v2`](https://gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v2)
- **Mainnet Pure Package (`gnoland-1`, LIVE):** [`gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0`](https://gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0)
- **Mainnet Deployment Manifest:** [`deployments/gnoland-1.json`](deployments/gnoland-1.json)
- **Onyx Studio Realm (`onyx-1`, LIVE):** [`gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v6`](https://onyx.testnets.gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v6)
- **Onyx State Realm (`onyx-1`, LIVE):** [`gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v2`](https://onyx.testnets.gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v2)
- **Onyx Pure Package (`onyx-1`, LIVE):** [`gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0`](https://onyx.testnets.gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0)
- **Deployment Manifest:** [`deployments/onyx-1.json`](deployments/onyx-1.json)

> **Live on Onyx (`onyx-1`):** Both `p/nandloom/v0` (block `1345088`) and zero-init `r/nandloom/v2` (block `1514638`) passed GPAS and are **live HTTP 200 on `onyx.testnets.gno.land`** with 11 verified on-chain chips (8 reference chips + 3 record-beating `player2` submissions: `half_adder_opt` 5 NANDs, `full_adder_opt` 9 NANDs, and `adder4_opt` 36 NANDs / depth 12). Click any chip or toggle pins directly inside `gnoweb` with zero wallet required, or open the companion bench at [nandloom.pages.dev](https://nandloom.pages.dev).

## Live On-Chain SVG Output (Rendered by GnoVM)

These SVGs were generated directly by `p/nandloom/v0` using `p/nt/svg/v0` inside GnoVM (`gnodev v1.8.0-rc.1`) with zero JavaScript:

<p>
  <img src="assets/schematic-adder4.svg" width="100%" alt="On-chain 4-bit ripple carry adder schematic rendered by GnoVM">
</p>
<p>
  <img src="assets/waveform-full-adder.svg" width="100%" alt="On-chain full adder oscilloscope waveform rendered by GnoVM">
</p>

## Why Build This on Gno.land

Most on-chain games fight the chain they live on. GnoVM is an actual Go interpreter with native string processing, persistent Go structs, cross-realm imports, and a built-in server-rendered UI (`gnoweb`). Nandloom leans into all four:

1. **Deterministic on-chain compilation & verification.** Submitting a chip parses your netlist, checks for combinational cycles with Kahn's algorithm, flattens nested `chip:<slug>` imports down to primitive NAND gates so area and propagation depth cannot be cheated, and tests up to 64 vectors on-chain before committing storage.
2. **Composable chip registry.** Verified chips are immutable. Build a 4-bit ripple carry adder in four lines by importing `chip:full_adder_ref` (or a leaner 9-NAND community full adder to drop the 4-bit adder from 60 NANDs / depth 19 down to 36 NANDs / depth 12). Every import automatically increments the upstream chip's on-chain reuse counter.
3. **Zero-wallet interactive `gnoweb` UI.** Every chip page renders clickable `<gno-button>` pin toggles (`?in=111100001`) that re-evaluate the circuit and re-draw live signal wires on every click without a wallet or transaction. The `:sandbox` route uses `<gno-form path="sandbox">` to parse, verify, and preview custom netlists for zero gas before calling `SubmitChip`.
4. **Cross-realm utility + pure-Gno export.** Other Gno realms can import `p/.../nandloom/v0` directly or call `r/.../nandloom/v0.EvalChip("adder4_ref", "111100001")`. Every verified chip also exports as a standalone pure-Gno boolean function (`ExportGno`).

## Onyx Testnet Deployment (`onyx-1`)

| Artifact | Path / Height | Transaction Hash (Base64) | Gas Used |
|---|---|---|---|
| Pure Package (LIVE) | `gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0` (Block `1345088`) | `eKrCGDqhw7m1F5++N1D9UC11rMztgbGqbUt9iu0czlA=` | `90,016,760` |
| Stateful Realm (LIVE) | `gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v2` (Block `1514638`) | `tP5zuX0pOyLlbV3ftfq4Sc3xP6jCy0uRuXp3m5JxOVU=` | `60,630,984` |
| `player2` Record: `half_adder_opt` | 5 NANDs, depth 3 (Block `1514697`) | `CMYTl/Hf9q4vfYaRja9OtK3CdZdsr9WJ3dNmhxCYOKM=` | `27,960,311` |
| `player2` Record: `full_adder_opt` | 9 NANDs, depth 6 (Block `1514698`) | `USfechPWBl4mA2DkJxbzP+hkZhnWb5W+346ESfb3ysY=` | `37,517,299` |
| `player2` Record: `adder4_opt` | 36 NANDs, depth 12 (Block `1514699`) | `KFBMcyMw/QArNAw0hjKoF1vCqxwpPWxogrs1cDiVezE=` | `115,532,381` |
| Companion Bench | [https://nandloom.pages.dev](https://nandloom.pages.dev) | Static Cloudflare Pages deploy | 0 (client + Onyx RPC) |

## Challenge Ladder & Optimization Gap

The realm ships seeded with eight working reference chips so every composition level works on day one, while leaving clear optimization headroom on Tiers 3 and 4:

| Level | Challenge | Inputs / Outputs | Vectors | Seeded Reference | Theoretical Par | Optimization Target |
|---|---|---|---|---|---|---|
| 1 | `not1` Inverter | 1 in / 1 out | 2 | `1` NAND, depth `1` | `1` NAND | At par |
| 2 | `and2` 2-Input AND | 2 in / 1 out | 4 | `2` NAND, depth `2` | `2` NAND | At par |
| 3 | `or2` 2-Input OR | 2 in / 1 out | 4 | `3` NAND, depth `2` | `3` NAND | At par |
| 4 | `xor2` 2-Input XOR | 2 in / 1 out | 4 | `4` NAND, depth `3` | `4` NAND | At par |
| 5 | `mux2` 2:1 Multiplexer | 3 in / 1 out | 8 | `4` NAND, depth `3` | `4` NAND | At par |
| 6 | `half_adder` Half Adder | 2 in / 2 out | 4 | `6` NAND, depth `3` | `5` NAND | Share `nand(a,b)` between sum and carry |
| 7 | `full_adder` Full Adder | 3 in / 2 out | 8 | `15` NAND, depth `7` | `9` NAND | Share intermediate NANDs (`-40%` area) |
| 8 | `adder4` 4-Bit Ripple Adder | 9 in / 5 out | 64 | `60` NAND, depth `19` | `36` NAND, depth `12` | Compose 4x 9-NAND full adders |

## Netlist DSL

```text
in a, b, cin
out sum, cout
w1 = nand(a, b)
w2 = nand(a, w1)
w3 = nand(b, w1)
w4 = nand(w2, w3)
w5 = nand(w4, cin)
w6 = nand(w4, w5)
w7 = nand(cin, w5)
sum = nand(w6, w7)
cout = nand(w5, w1)
```

Supported primitives: `nand(x, y)`, `buf(x)`, `const0()`, `const1()`, and `chip:<slug>(args...)` referencing any previously verified on-chain chip. Hard bounds (`MaxNetlistBytes=4096`, `MaxStatements=64`, `MaxFlatGates=128`, `MaxFlatOps=512`, `MaxChipInstances=64`, `MaxChipDepth=6`, `MaxTestVectors=64`) are enforced during parsing and flattening.

## Feature Map

| Feature | Implementation |
|---|---|
| Strict netlist parser & bounds | [`p/.../nandloom/v0/parser.gno:78`](p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/parser.gno) |
| Kahn cycle detector & recursive sub-chip flattener | [`p/.../nandloom/v0/compiler.gno:14`](p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/compiler.gno) |
| Single-pass simulator, verifier & pure-Gno exporter | [`p/.../nandloom/v0/sim.gno:42`](p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/sim.gno) |
| 8 challenges (64-vector `adder4`) & reference chips | [`p/.../nandloom/v0/challenges.gno:7`](p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/challenges.gno) |
| Pure-Gno schematic & waveform SVG renderers (`p/nt/svg/v0`) | [`p/.../nandloom/v0/svg.gno:27`](p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/svg.gno) |
| Crossing `SubmitChip`, reuse tracking & cross-realm `EvalChip` | [`r/.../nandloom/v0/realm.gno:184`](r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/realm.gno) |
| Zero-wallet `gnoweb` UI (`<gno-button>`, `<gno-form>`) | [`r/.../nandloom/v0/render.gno:27`](r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0/render.gno) |
| Companion circuit bench, Onyx ABCI RPC & Adena integration | [`web/engine.js:1`](web/engine.js) |

## Quickstart & Local Verification

Requires Gno `v1.8.0-rc.1` (`gno`, `gnokey`, `gnodev`) and a matching `GNOROOT`.

```bash
# Run all 8 unit and integration test suites (pure package + stateful realm)
gno test -v ./p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0 ./r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0

# Run Gno linter across workspace
gno lint ./p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0 ./r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0

# Launch local gnodev + gnoweb to click through all 9 routes interactively
gnodev -paths ./p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0,./r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0
# Open http://127.0.0.1:8888/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0
```

`scripts/seed-player2-onyx.sh` (run with a funded Onyx key) broadcasts the three record-beating submissions (`half_adder_opt` 5 NANDs, `full_adder_opt` 9 NANDs, `adder4_opt` 36 NANDs / depth 12). They are already live on `r/nandloom/v2`; see the transaction table above.

## Security & Trust Model

- **Zero admin keys & immutable chips:** Verified chips cannot be modified or deleted after insertion, protecting downstream circuits that import them.
- **Strict crossing guard:** `SubmitChip(cur realm, ...)` enforces `cur.IsCurrent()` and attributes authorship to `cur.Previous().Address()`.
- **Output sanitization:** User titles, notes, slugs, and netlists pass through `p/nt/markdown/sanitize/v0` in `gnoweb` markdown and `xmlEscape` inside generated SVGs.
- **No custody, no token, no off-chain verifier:** Every circuit proof executes deterministically inside GnoVM.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the complete system design.

## Credits

| Dependency / Resource | Use | License |
|---|---|---|
| [Gno.land](https://github.com/gnolang/gno) (`p/nt/svg/v0`, `p/nt/mux/v0`, `p/nt/markdown/sanitize/v0`, `p/nt/avl/v0`, `p/nt/uassert/v0`) | On-chain SVG builder, `gnoweb` routing, markdown sanitization, AVL state, test assertions | Gno Network / Apache-2.0 |
| [Chivo Mono](https://fonts.google.com/specimen/Chivo+Mono) (Omnibus-Type via Google Fonts) | Monospace typeface used in the static web companion (`web/`) | SIL Open Font License 1.1 |

## License

MIT. See [`LICENSE`](LICENSE).
