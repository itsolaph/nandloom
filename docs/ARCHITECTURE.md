# Nandloom Architecture

Nandloom separates pure circuit verification logic from persistent on-chain state so other Gno realms and packages can reuse the compiler, simulator, and SVG renderer directly without touching stateful storage.

## 1. Pure Package (`p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0`)

| File | Responsibility |
|---|---|
| `types.gno` | Hard execution limits (`MaxNetlistBytes=4096`, `MaxLines=128`, `MaxStatements=64`, `MaxInputs=12`, `MaxOutputs=8`, `MaxFlatGates=128`, `MaxFlatOps=512`, `MaxChipInstances=64`, `MaxChipDepth=6`, `MaxTestVectors=64`), AST structs, compiled circuit, trace, challenge specs. |
| `parser.gno` | Deterministic line-oriented ASCII parser. Enforces identifier regex (`[a-z][a-z0-9_]{0,23}`), slug regex (`[a-z][a-z0-9_-]{0,31}`), single static assignment per wire, reserved-word protection, and arity validation for `nand`, `buf`, `const0`, `const1`, and `chip:<slug>`. |
| `compiler.gno` | Kahn topological sort for cycle detection and column layout, followed by recursive sub-chip flattening via a `ChipResolver` callback. Computes uncheatable flattened NAND gate count (`NANDCount`) and exact worst-case propagation depth (`MaxDepth`) across arbitrary nested chip imports. |
| `sim.gno` | Single-pass boolean evaluator over the flattened gate stream (`Eval`, `EvalBits`), exhaustive/deterministic challenge verifier (`Verify`) returning the first failing vector with expected vs actual bits, and pure-Gno function generator (`ExportGno`). |
| `challenges.gno` | Eight progressive levels from `not1` (1 NAND) up to `adder4` (4-bit ripple carry adder tested across 64 deterministic corner and carry-propagation vectors), plus eight reference chips that compose up the ladder (`not1_ref` -> `and2_ref`/`or2_ref` -> `half_adder_ref` -> `full_adder_ref` -> `adder4_ref`). |
| `svg.gno` | Pure-Gno `p/nt/svg/v0` blueprint schematic renderer (ANSI-style NAND D-shapes with inversion bubbles, golden IC blocks for imported sub-chips, live green/slate signal traces) and digital oscilloscope timing waveform renderer. Encodes into `data:image/svg+xml;base64,...` markdown images accepted by `gnoweb` CSP (`img-src 'self' data:`) with strict XML attribute/text escaping. |

## 2. Stateful Realm (`r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0`)

| File | Responsibility |
|---|---|
| `types.gno` | On-chain `ChipEntry` (immutable once verified), `ChallengeState` (record holder + verified submission slugs), and `BuilderProfile` (submission count, active records, community reuse score). |
| `realm.gno` | Seeds all 8 challenges and 8 reference chips at deployment in `init(cur realm)`. Exposes crossing `SubmitChip(cur realm, challengeID, slug, title, notes, netlist)` gated by `cur.IsCurrent()` and attributing authorship to `cur.Previous().Address()`. Exposes non-crossing cross-realm read APIs: `EvalChip`, `VerifyExternal`, `GetChipInfo`, and `SnapshotJSON`. |
| `render.gno` | Zero-wallet `gnoweb` router (`p/nt/mux/v0`) serving `/`, `:chip/{slug}?in=...` (interactive pin toggle links via `<gno-button>`), `:challenge/{id}`, `:sandbox` (`<gno-form path="sandbox">` zero-gas circuit simulator), `:chips`, `:leaderboard`, and `:submit` (`<gno-form exec="SubmitChip">`). All user-supplied strings pass through `p/nt/markdown/sanitize/v0`. |

## 3. Static Web Companion (`web/`)

Zero-framework static HTML, CSS, and vanilla JS hosted on Cloudflare Pages (`https://nandloom.pages.dev`).
- Mirrors the GnoVM parser, Kahn cycle check, sub-chip flattener, 64-vector verifier, schematic/waveform SVG renderers, and pure-Gno exporter bit-for-bit in the browser so builders test circuits before spending gas.
- Queries live Onyx RPC (`https://rpc.onyx.testnets.gno.land/status` and `/abci_query?path="vm/qeval"`) to load `SnapshotJSON()` from `r/nandloom/v0` when enabled, falling back cleanly to the identical seeded chip graph.
- Supports direct transaction signing through Adena Wallet (`window.adena.DoContract` -> `/vm.m_call` `SubmitChip`) or copyable `gnokey maketx call` commands.

## 4. Trust Model & Invariants

- **No admin keys, no custody, no upgrade switches.** Once `init(cur realm)` seeds the 8 reference chips, there is no privileged owner function to delete, overwrite, or censor verified submissions.
- **Immutable chip dependencies.** Because chip slugs cannot be overwritten after insertion, any higher-level circuit importing `chip:<slug>` inherits frozen behavior forever.
- **Uncheatable metrics.** Importing a sub-chip flattens recursively all the way down to primitive NAND gates before counting `NANDCount` and `MaxDepth`. Wrapping 15 NANDs inside a helper chip still bills all 15 NANDs and its true critical path.
- **Bounded gas & memory.** Strict byte, line, statement, flattened NAND (`128`), total primitive op (`512`), recursive chip instance (`64`), nesting depth (`6`), and vector (`64`) caps keep compilation deterministic against zero-NAND buffer-fanout bombs. Realm reads use deterministic `O(n log n)` merge sort with row/snapshot caps (`MaxDisplayRows=100`, `MaxSnapshotChips=200`) and per-builder/challenge submission ceilings (`64` / `512`).
- **Crossing & rendering safety.** `SubmitChip` checks `cur.IsCurrent()` and reads `cur.Previous().Address()`. Every user string rendered into markdown goes through `sanitize.Inline` / `sanitize.Plain`, HTML attribute values escape `"`, `<`, `>`, `&`, and SVG text runs through `xmlEscape`.
