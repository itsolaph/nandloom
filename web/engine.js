// Nandloom deterministic browser engine + live Gno.land Onyx ABCI RPC client.
// Mirrors gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0 bit-for-bit.

const ONYX_RPC = "https://rpc.onyx.testnets.gno.land";
const REALM_PATH = "gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v2";
const PKG_PATH = "gno.land/p/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v0";
const GNOWEB_REALM = "https://onyx.testnets.gno.land/r/g1jxrrf695x7r3h0wqvmkq2vyyqy39wjraxyph3j/nandloom/v6";

const CAPS = {
  maxBytes: 4096,
  maxLines: 128,
  maxStatements: 64,
  maxInputs: 12,
  maxOutputs: 8,
  maxFlatGates: 128,
  maxFlatOps: 512,
  maxChipInstances: 64,
  maxChipDepth: 6,
  maxTestVectors: 64,
};

const RESERVED = new Set(["in", "out", "nand", "buf", "const0", "const1", "chip"]);

function isValidIdent(s) {
  return /^[a-z][a-z0-9_]{0,23}$/.test(s) && !RESERVED.has(s);
}

function isValidSlug(s) {
  return /^[a-z][a-z0-9_-]{0,31}$/.test(s);
}

function parseNetlist(src) {
  if (!src || !src.trim()) throw new Error("netlist is empty");
  if (src.length > CAPS.maxBytes) throw new Error(`netlist exceeds ${CAPS.maxBytes} bytes`);
  const norm = src.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = norm.split("\n");
  if (lines.length > CAPS.maxLines) throw new Error(`netlist exceeds ${CAPS.maxLines} lines`);

  const c = { inputs: [], outputs: [], statements: [], raw: norm.trim() };
  let hasIn = false;
  let hasOut = false;
  const inputSet = new Set();
  const outputSet = new Set();
  const assigned = new Map();

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    let line = lines[idx];
    const hash = line.indexOf("#");
    if (hash >= 0) line = line.slice(0, hash);
    line = line.trim();
    if (!line) continue;

    if (line.startsWith("in ") || line.startsWith("in\t")) {
      if (hasIn) throw new Error(`line ${lineNum}: duplicate 'in' declaration`);
      if (c.statements.length > 0) throw new Error(`line ${lineNum}: 'in' must appear before statements`);
      const names = line.slice(2).split(",").map((t) => t.trim()).filter(Boolean);
      if (names.length === 0 || names.length > CAPS.maxInputs) throw new Error(`line ${lineNum}: invalid input count`);
      for (const n of names) {
        if (!isValidIdent(n)) throw new Error(`line ${lineNum}: invalid input identifier "${n}"`);
        if (inputSet.has(n)) throw new Error(`line ${lineNum}: duplicate input "${n}"`);
        inputSet.add(n);
      }
      c.inputs = names;
      hasIn = true;
      continue;
    }

    if (line.startsWith("out ") || line.startsWith("out\t")) {
      if (hasOut) throw new Error(`line ${lineNum}: duplicate 'out' declaration`);
      if (c.statements.length > 0) throw new Error(`line ${lineNum}: 'out' must appear before statements`);
      const names = line.slice(3).split(",").map((t) => t.trim()).filter(Boolean);
      if (names.length === 0 || names.length > CAPS.maxOutputs) throw new Error(`line ${lineNum}: invalid output count`);
      for (const n of names) {
        if (!isValidIdent(n)) throw new Error(`line ${lineNum}: invalid output identifier "${n}"`);
        if (outputSet.has(n)) throw new Error(`line ${lineNum}: duplicate output "${n}"`);
        if (inputSet.has(n)) throw new Error(`line ${lineNum}: output "${n}" cannot share name with input`);
        outputSet.add(n);
      }
      c.outputs = names;
      hasOut = true;
      continue;
    }

    if (!hasIn || !hasOut) throw new Error(`line ${lineNum}: declare 'in' and 'out' before statements`);
    if (c.statements.length >= CAPS.maxStatements) throw new Error(`line ${lineNum}: exceeds ${CAPS.maxStatements} statements`);

    const eq = line.indexOf("=");
    if (eq <= 0 || eq === line.length - 1) throw new Error(`line ${lineNum}: expected 'wire = op(args)'`);
    const lhs = line.slice(0, eq).split(",").map((t) => t.trim());
    for (const w of lhs) {
      if (!isValidIdent(w)) throw new Error(`line ${lineNum}: invalid wire "${w}"`);
      if (inputSet.has(w)) throw new Error(`line ${lineNum}: cannot assign to input wire "${w}"`);
      if (assigned.has(w)) throw new Error(`line ${lineNum}: wire "${w}" already assigned on line ${assigned.get(w)}`);
      assigned.set(w, lineNum);
    }

    const rhs = line.slice(eq + 1).trim();
    const lp = rhs.indexOf("(");
    const rp = rhs.lastIndexOf(")");
    if (lp <= 0 || rp !== rhs.length - 1 || rp < lp + 1) throw new Error(`line ${lineNum}: malformed call "${rhs}"`);
    const opName = rhs.slice(0, lp).trim();
    const argsRaw = rhs.slice(lp + 1, rp).trim();
    const args = argsRaw ? argsRaw.split(",").map((t) => t.trim()) : [];
    for (const a of args) {
      if (!isValidIdent(a)) throw new Error(`line ${lineNum}: invalid argument "${a}"`);
    }

    const st = { line: lineNum, outputs: lhs, op: opName, chipSlug: "", args };
    if (opName === "nand") {
      if (lhs.length !== 1 || args.length !== 2) throw new Error(`line ${lineNum}: nand requires 2 inputs and 1 output`);
    } else if (opName === "buf") {
      if (lhs.length !== 1 || args.length !== 1) throw new Error(`line ${lineNum}: buf requires 1 input and 1 output`);
    } else if (opName === "const0" || opName === "const1") {
      if (lhs.length !== 1 || args.length !== 0) throw new Error(`line ${lineNum}: ${opName} takes 0 arguments`);
    } else if (opName.startsWith("chip:")) {
      const slug = opName.slice(5).trim();
      if (!isValidSlug(slug)) throw new Error(`line ${lineNum}: invalid chip slug "${slug}"`);
      if (args.length === 0) throw new Error(`line ${lineNum}: chip:${slug} needs at least 1 argument`);
      st.op = "chip";
      st.chipSlug = slug;
    } else {
      throw new Error(`line ${lineNum}: unsupported operation "${opName}"`);
    }
    c.statements.push(st);
  }

  if (!hasIn) throw new Error("missing 'in' declaration");
  if (!hasOut) throw new Error("missing 'out' declaration");
  if (c.statements.length === 0) throw new Error("netlist has no statements");
  for (const outW of c.outputs) {
    if (!assigned.has(outW)) throw new Error(`declared output "${outW}" is never assigned`);
  }
  return c;
}

function topoSort(c) {
  const n = c.statements.length;
  const inputSet = new Set(c.inputs);
  const producer = new Map();
  for (let i = 0; i < n; i++) {
    for (const o of c.statements[i].outputs) producer.set(o, i);
  }
  const inDeg = new Array(n).fill(0);
  const adj = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const st = c.statements[i];
    const seen = new Set();
    for (const arg of st.args) {
      if (inputSet.has(arg)) continue;
      if (!producer.has(arg)) throw new Error(`line ${st.line}: undefined wire "${arg}"`);
      const pIdx = producer.get(arg);
      if (pIdx === i) throw new Error(`line ${st.line}: self-cycle on wire "${arg}"`);
      if (!seen.has(pIdx)) {
        seen.add(pIdx);
        adj[pIdx].push(i);
        inDeg[i]++;
      }
    }
  }
  const queue = [];
  const colDepth = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (inDeg[i] === 0) {
      queue.push(i);
      colDepth[i] = 1;
    }
  }
  const order = [];
  let maxCol = 1;
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head];
    order.push(u);
    if (colDepth[u] > maxCol) maxCol = colDepth[u];
    for (const v of adj[u]) {
      if (colDepth[u] + 1 > colDepth[v]) colDepth[v] = colDepth[u] + 1;
      inDeg[v]--;
      if (inDeg[v] === 0) queue.push(v);
    }
  }
  if (order.length !== n) {
    for (let i = 0; i < n; i++) {
      if (inDeg[i] > 0) {
        throw new Error(`line ${c.statements[i].line}: combinational cycle detected involving wire "${c.statements[i].outputs[0]}"`);
      }
    }
    throw new Error("combinational cycle detected");
  }
  return { order, colDepth, maxCol };
}

function compileCircuit(c, resolver) {
  const { order, colDepth, maxCol } = topoSort(c);
  const flatGates = [];
  const stmtNANDs = new Array(c.statements.length).fill(0);
  const directChips = new Set();
  const visiting = new Set();
  const wireDepth = new Map();
  for (const inp of c.inputs) wireDepth.set(inp, 0);

  let instanceCounter = 0;
  let totalNANDs = 0;

  function pushFlat(g) {
    if (flatGates.length + 1 > CAPS.maxFlatOps) {
      throw new Error(`flattened circuit exceeds max ${CAPS.maxFlatOps} total primitive ops`);
    }
    flatGates.push(g);
  }

  function flatten(cur, prefix, inputMap, depth) {
    if (depth > CAPS.maxChipDepth) throw new Error(`chip composition exceeds max depth ${CAPS.maxChipDepth}`);
    const t = topoSort(cur);
    const mapW = (w) => (inputMap.has(w) ? inputMap.get(w) : prefix ? prefix + w : w);

    for (const si of t.order) {
      const st = cur.statements[si];
      const before = totalNANDs;
      if (st.op === "const0" || st.op === "const1") {
        const out = mapW(st.outputs[0]);
        wireDepth.set(out, 0);
        pushFlat({ out, op: st.op, a: "", b: "", depth: 0 });
      } else if (st.op === "buf") {
        const a = mapW(st.args[0]);
        const out = mapW(st.outputs[0]);
        const d = wireDepth.get(a) || 0;
        wireDepth.set(out, d);
        pushFlat({ out, op: "buf", a, b: "", depth: d });
      } else if (st.op === "nand") {
        if (totalNANDs + 1 > CAPS.maxFlatGates) throw new Error(`flattened circuit exceeds max ${CAPS.maxFlatGates} NAND gates`);
        const a = mapW(st.args[0]);
        const b = mapW(st.args[1]);
        const out = mapW(st.outputs[0]);
        const d = Math.max(wireDepth.get(a) || 0, wireDepth.get(b) || 0) + 1;
        wireDepth.set(out, d);
        totalNANDs++;
        pushFlat({ out, op: "nand", a, b, depth: d });
      } else if (st.op === "chip") {
        if (visiting.has(st.chipSlug)) throw new Error(`line ${st.line}: recursive chip cycle involving chip:${st.chipSlug}`);
        if (instanceCounter + 1 > CAPS.maxChipInstances) {
          throw new Error(`flattened circuit exceeds max ${CAPS.maxChipInstances} chip instances`);
        }
        const sub = resolver(st.chipSlug);
        if (!sub) throw new Error(`line ${st.line}: unknown verified chip "${st.chipSlug}"`);
        if (st.args.length !== sub.inputs.length) {
          throw new Error(`line ${st.line}: chip:${st.chipSlug} expects ${sub.inputs.length} input(s), got ${st.args.length}`);
        }
        if (st.outputs.length !== sub.outputs.length) {
          throw new Error(`line ${st.line}: chip:${st.chipSlug} produces ${sub.outputs.length} output(s), got ${st.outputs.length}`);
        }
        if (depth === 0) directChips.add(st.chipSlug);
        instanceCounter++;
        const subPrefix = `__c${instanceCounter}_`;
        const subIn = new Map();
        for (let k = 0; k < sub.inputs.length; k++) subIn.set(sub.inputs[k], mapW(st.args[k]));
        visiting.add(st.chipSlug);
        flatten(sub, subPrefix, subIn, depth + 1);
        visiting.delete(st.chipSlug);
        for (let k = 0; k < sub.outputs.length; k++) {
          const srcOut = subIn.has(sub.outputs[k]) ? subIn.get(sub.outputs[k]) : subPrefix + sub.outputs[k];
          const dstOut = mapW(st.outputs[k]);
          const d = wireDepth.get(srcOut) || 0;
          wireDepth.set(dstOut, d);
          pushFlat({ out: dstOut, op: "buf", a: srcOut, b: "", depth: d });
        }
      }
      if (depth === 0) stmtNANDs[si] = totalNANDs - before;
    }
  }

  flatten(c, "", new Map(), 0);
  let maxDepth = 0;
  for (const outW of c.outputs) {
    maxDepth = Math.max(maxDepth, wireDepth.get(outW) || 0);
  }
  return {
    ast: c,
    topOrder: order,
    stmtDepth: colDepth,
    stmtNANDs,
    maxCol,
    flatGates,
    nandCount: totalNANDs,
    maxDepth,
    importedChips: Array.from(directChips).sort(),
    moduleCount: c.statements.length,
  };
}

function evalCircuit(cc, inputVals) {
  const wires = new Map();
  for (let i = 0; i < cc.ast.inputs.length; i++) wires.set(cc.ast.inputs[i], !!inputVals[i]);
  for (const g of cc.flatGates) {
    if (g.op === "const0") wires.set(g.out, false);
    else if (g.op === "const1") wires.set(g.out, true);
    else if (g.op === "buf") wires.set(g.out, !!wires.get(g.a));
    else if (g.op === "nand") wires.set(g.out, !(wires.get(g.a) && wires.get(g.b)));
  }
  const outputVals = cc.ast.outputs.map((w) => !!wires.get(w));
  return {
    inputVals: inputVals.map(Boolean),
    outputVals,
    inputBits: inputVals.map((v) => (v ? "1" : "0")).join(""),
    outputBits: outputVals.map((v) => (v ? "1" : "0")).join(""),
    wires,
  };
}

function formatBits(vals) {
  return vals.map((v) => (v ? "1" : "0")).join("");
}

function parseBits(str, n) {
  if (str.length !== n || !/^[01]+$/.test(str)) return null;
  return str.split("").map((c) => c === "1");
}

function buildAdder4Vectors() {
  const makeVec = (a, b, cin) => {
    const s = a + b + cin;
    return {
      in: [
        !!(a & 1), !!(a & 2), !!(a & 4), !!(a & 8),
        !!(b & 1), !!(b & 2), !!(b & 4), !!(b & 8),
        !!cin,
      ],
      out: [!!(s & 1), !!(s & 2), !!(s & 4), !!(s & 8), !!(s & 16)],
      label: `${a}+${b}+${cin}`,
    };
  };
  const corners = [
    [0, 0, 0], [0, 0, 1], [15, 0, 1], [0, 15, 1],
    [15, 15, 0], [15, 15, 1], [5, 10, 0], [5, 10, 1],
    [10, 5, 1], [8, 8, 0], [7, 1, 0], [7, 8, 1],
    [1, 14, 1], [3, 12, 1], [9, 6, 1], [12, 7, 0],
  ];
  const vecs = [];
  const seen = new Set();
  for (const [a, b, c] of corners) {
    seen.add((a << 5) | (b << 1) | c);
    vecs.push(makeVec(a, b, c));
  }
  let state = 137;
  while (vecs.length < 64) {
    state = (state * 73 + 29) & 511;
    if (seen.has(state)) continue;
    seen.add(state);
    vecs.push(makeVec((state >> 5) & 15, (state >> 1) & 15, state & 1));
  }
  return vecs;
}

const DEFAULT_CHALLENGES = [
  {
    id: "not1", tier: 1, difficulty: "Foundations", title: "Inverter (NOT)",
    summary: "Invert a single bit using universal NAND logic.",
    inputs: ["a"], outputs: ["y"], parNands: 1, parDepth: 1, demoBits: "1",
    vectors: [{ in: [false], out: [true], label: "0->1" }, { in: [true], out: [false], label: "1->0" }],
    starterNetlist: "in a\nout y\ny = nand(a, a)",
  },
  {
    id: "and2", tier: 1, difficulty: "Foundations", title: "2-Input AND",
    summary: "Output 1 only when both a and b are 1.",
    inputs: ["a", "b"], outputs: ["y"], parNands: 2, parDepth: 2, demoBits: "11",
    vectors: [
      { in: [false, false], out: [false], label: "00" },
      { in: [false, true], out: [false], label: "01" },
      { in: [true, false], out: [false], label: "10" },
      { in: [true, true], out: [true], label: "11" },
    ],
    starterNetlist: "in a, b\nout y\nw = nand(a, b)\ny = chip:not1_ref(w)",
  },
  {
    id: "or2", tier: 1, difficulty: "Foundations", title: "2-Input OR",
    summary: "Output 1 when either a or b is 1 via De Morgan.",
    inputs: ["a", "b"], outputs: ["y"], parNands: 3, parDepth: 2, demoBits: "10",
    vectors: [
      { in: [false, false], out: [false], label: "00" },
      { in: [false, true], out: [true], label: "01" },
      { in: [true, false], out: [true], label: "10" },
      { in: [true, true], out: [true], label: "11" },
    ],
    starterNetlist: "in a, b\nout y\nna = chip:not1_ref(a)\nnb = chip:not1_ref(b)\ny = nand(na, nb)",
  },
  {
    id: "xor2", tier: 2, difficulty: "Gates", title: "2-Input XOR",
    summary: "Output 1 when inputs differ. Optimal in 4 NANDs.",
    inputs: ["a", "b"], outputs: ["y"], parNands: 4, parDepth: 3, demoBits: "10",
    vectors: [
      { in: [false, false], out: [false], label: "00" },
      { in: [false, true], out: [true], label: "01" },
      { in: [true, false], out: [true], label: "10" },
      { in: [true, true], out: [false], label: "11" },
    ],
    starterNetlist: "in a, b\nout y\nw1 = nand(a, b)\nw2 = nand(a, w1)\nw3 = nand(b, w1)\ny = nand(w2, w3)",
  },
  {
    id: "mux2", tier: 2, difficulty: "Routing", title: "2-to-1 Multiplexer",
    summary: "Route a when sel=0 and b when sel=1.",
    inputs: ["sel", "a", "b"], outputs: ["y"], parNands: 4, parDepth: 3, demoBits: "101",
    vectors: [
      { in: [false, false, false], out: [false], label: "s0:00" },
      { in: [false, false, true], out: [false], label: "s0:01" },
      { in: [false, true, false], out: [true], label: "s0:10" },
      { in: [false, true, true], out: [true], label: "s0:11" },
      { in: [true, false, false], out: [false], label: "s1:00" },
      { in: [true, false, true], out: [true], label: "s1:01" },
      { in: [true, true, false], out: [false], label: "s1:10" },
      { in: [true, true, true], out: [true], label: "s1:11" },
    ],
    starterNetlist: "in sel, a, b\nout y\nnsel = chip:not1_ref(sel)\nw1 = nand(a, nsel)\nw2 = nand(b, sel)\ny = nand(w1, w2)",
  },
  {
    id: "half_adder", tier: 3, difficulty: "Arithmetic", title: "Half Adder",
    summary: "Add two 1-bit values into (sum, carry). Share nand(a,b) to hit 5 NANDs.",
    inputs: ["a", "b"], outputs: ["sum", "carry"], parNands: 5, parDepth: 3, demoBits: "11",
    vectors: [
      { in: [false, false], out: [false, false], label: "0+0" },
      { in: [false, true], out: [true, false], label: "0+1" },
      { in: [true, false], out: [true, false], label: "1+0" },
      { in: [true, true], out: [false, true], label: "1+1" },
    ],
    starterNetlist: "in a, b\nout sum, carry\nsum = chip:xor2_ref(a, b)\ncarry = chip:and2_ref(a, b)",
  },
  {
    id: "full_adder", tier: 3, difficulty: "Arithmetic", title: "Full Adder",
    summary: "Add a + b + cin into (sum, cout). Beat the 15-NAND reference down to 9 NANDs.",
    inputs: ["a", "b", "cin"], outputs: ["sum", "cout"], parNands: 9, parDepth: 6, demoBits: "111",
    vectors: [
      { in: [false, false, false], out: [false, false], label: "0+0+0" },
      { in: [false, false, true], out: [true, false], label: "0+0+1" },
      { in: [false, true, false], out: [true, false], label: "0+1+0" },
      { in: [false, true, true], out: [false, true], label: "0+1+1" },
      { in: [true, false, false], out: [true, false], label: "1+0+0" },
      { in: [true, false, true], out: [false, true], label: "1+0+1" },
      { in: [true, true, false], out: [false, true], label: "1+1+0" },
      { in: [true, true, true], out: [true, true], label: "1+1+1" },
    ],
    starterNetlist: "in a, b, cin\nout sum, cout\ns1, c1 = chip:half_adder_ref(a, b)\nsum, c2 = chip:half_adder_ref(s1, cin)\ncout = chip:or2_ref(c1, c2)",
  },
  {
    id: "adder4", tier: 4, difficulty: "Composite Silicon", title: "4-Bit Ripple Carry Adder",
    summary: "Compose four verified full adders across 64 carry-ripple test vectors.",
    inputs: ["a0", "a1", "a2", "a3", "b0", "b1", "b2", "b3", "cin"],
    outputs: ["s0", "s1", "s2", "s3", "cout"],
    parNands: 36, parDepth: 12, demoBits: "111100001",
    vectors: buildAdder4Vectors(),
    starterNetlist:
      "in a0, a1, a2, a3, b0, b1, b2, b3, cin\nout s0, s1, s2, s3, cout\n" +
      "s0, c1 = chip:full_adder_ref(a0, b0, cin)\n" +
      "s1, c2 = chip:full_adder_ref(a1, b1, c1)\n" +
      "s2, c3 = chip:full_adder_ref(a2, b2, c2)\n" +
      "s3, cout = chip:full_adder_ref(a3, b3, c3)",
  },
];

const SEEDED_CHIPS = [
  { slug: "not1_ref", challenge_id: "not1", title: "Reference Inverter", author: "g1jxrrf6...yph3j", netlist: "in a\nout y\ny = nand(a, a)" },
  { slug: "and2_ref", challenge_id: "and2", title: "Reference AND2", author: "g1jxrrf6...yph3j", netlist: "in a, b\nout y\nw = nand(a, b)\ny = chip:not1_ref(w)" },
  { slug: "or2_ref", challenge_id: "or2", title: "Reference OR2", author: "g1jxrrf6...yph3j", netlist: "in a, b\nout y\nna = chip:not1_ref(a)\nnb = chip:not1_ref(b)\ny = nand(na, nb)" },
  { slug: "xor2_ref", challenge_id: "xor2", title: "Reference 4-NAND XOR", author: "g1jxrrf6...yph3j", netlist: "in a, b\nout y\nw1 = nand(a, b)\nw2 = nand(a, w1)\nw3 = nand(b, w1)\ny = nand(w2, w3)" },
  { slug: "mux2_ref", challenge_id: "mux2", title: "Reference 2:1 MUX", author: "g1jxrrf6...yph3j", netlist: "in sel, a, b\nout y\nnsel = chip:not1_ref(sel)\nw1 = nand(a, nsel)\nw2 = nand(b, sel)\ny = nand(w1, w2)" },
  { slug: "half_adder_ref", challenge_id: "half_adder", title: "Composed Half Adder (6 NAND)", author: "g1jxrrf6...yph3j", netlist: "in a, b\nout sum, carry\nsum = chip:xor2_ref(a, b)\ncarry = chip:and2_ref(a, b)" },
  { slug: "full_adder_ref", challenge_id: "full_adder", title: "Composed Full Adder (15 NAND)", author: "g1jxrrf6...yph3j", netlist: "in a, b, cin\nout sum, cout\ns1, c1 = chip:half_adder_ref(a, b)\nsum, c2 = chip:half_adder_ref(s1, cin)\ncout = chip:or2_ref(c1, c2)" },
  {
    slug: "adder4_ref", challenge_id: "adder4", title: "4-Bit Ripple Adder (60 NAND)", author: "g1jxrrf6...yph3j",
    netlist: "in a0, a1, a2, a3, b0, b1, b2, b3, cin\nout s0, s1, s2, s3, cout\ns0, c1 = chip:full_adder_ref(a0, b0, cin)\ns1, c2 = chip:full_adder_ref(a1, b1, c1)\ns2, c3 = chip:full_adder_ref(a2, b2, c2)\ns3, cout = chip:full_adder_ref(a3, b3, c3)",
  },
];

const PRESETS = {
  ha5: {
    challenge: "half_adder",
    slug: "half_adder_opt",
    title: "5-NAND Shared Half Adder",
    bits: "11",
    netlist: "in a, b\nout sum, carry\nw1 = nand(a, b)\nw2 = nand(a, w1)\nw3 = nand(b, w1)\nsum = nand(w2, w3)\ncarry = nand(w1, w1)",
  },
  fa9: {
    challenge: "full_adder",
    slug: "full_adder_opt",
    title: "9-NAND Shared Full Adder",
    bits: "111",
    netlist: "in a, b, cin\nout sum, cout\nw1 = nand(a, b)\nw2 = nand(a, w1)\nw3 = nand(b, w1)\nw4 = nand(w2, w3)\nw5 = nand(w4, cin)\nw6 = nand(w4, w5)\nw7 = nand(cin, w5)\nsum = nand(w6, w7)\ncout = nand(w5, w1)",
  },
  a4ref: {
    challenge: "adder4",
    slug: "adder4_ref",
    title: "4-Bit Ripple Adder (60 NAND)",
    bits: "111100001",
    netlist: "in a0, a1, a2, a3, b0, b1, b2, b3, cin\nout s0, s1, s2, s3, cout\ns0, c1 = chip:full_adder_ref(a0, b0, cin)\ns1, c2 = chip:full_adder_ref(a1, b1, c1)\ns2, c3 = chip:full_adder_ref(a2, b2, c2)\ns3, cout = chip:full_adder_ref(a3, b3, c3)",
  },
  cycle: {
    challenge: "not1",
    slug: "cycle_test",
    title: "Cycle Rejection Test",
    bits: "1",
    netlist: "in a\nout y\nx = nand(a, y)\ny = nand(x, a)",
  },
};

function verifyCircuit(cc, spec) {
  if (cc.ast.inputs.join(",") !== spec.inputs.join(",")) {
    return { passed: false, error: `input pin mismatch: expected [${spec.inputs.join(", ")}]` };
  }
  if (cc.ast.outputs.join(",") !== spec.outputs.join(",")) {
    return { passed: false, error: `output pin mismatch: expected [${spec.outputs.join(", ")}]` };
  }
  let passedVectors = 0;
  for (let i = 0; i < spec.vectors.length; i++) {
    const v = spec.vectors[i];
    const tr = evalCircuit(cc, v.in);
    const exp = formatBits(v.out);
    if (tr.outputBits !== exp) {
      return {
        passed: false,
        passedVectors,
        totalVectors: spec.vectors.length,
        error: `vector #${i + 1} (${v.label}) failed: in=${formatBits(v.in)} expected=${exp} actual=${tr.outputBits}`,
      };
    }
    passedVectors++;
  }
  return { passed: true, passedVectors, totalVectors: spec.vectors.length, error: "" };
}

function xmlEsc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderSchematicSVG(title, cc, trace) {
  const c = cc.ast;
  const numCols = cc.maxCol + 2;
  const cols = Array.from({ length: cc.maxCol + 1 }, () => []);
  let maxRows = Math.max(c.inputs.length, c.outputs.length);
  for (const si of cc.topOrder) {
    cols[cc.stmtDepth[si]].push(si);
    maxRows = Math.max(maxRows, cols[cc.stmtDepth[si]].length);
  }
  const colWidth = numCols > 6 ? 124 : numCols > 4 ? 142 : 158;
  const leftPad = 14;
  const topHeader = 44;
  const rowPitch = maxRows > 6 ? 48 : 60;
  const width = Math.max(600, leftPad * 2 + numCols * colWidth);
  const height = Math.max(210, topHeader + maxRows * rowPitch + 24);
  const usable = width - leftPad * 2 - 102;
  const colX = (col) => (numCols <= 1 ? width / 2 : Math.round(leftPad + 51 + (col * usable) / (numCols - 1)));
  const rowY = (idx, count) => Math.round(topHeader + ((height - topHeader - 18) * (idx + 1)) / (count + 1));

  const wireSrc = new Map();
  const inPos = c.inputs.map((name, i) => {
    const p = { x: colX(0), y: rowY(i, c.inputs.length) };
    wireSrc.set(name, { x: p.x + 42, y: p.y });
    return p;
  });

  const stmtPos = [];
  const stmtBox = [];
  for (let col = 1; col <= cc.maxCol; col++) {
    const list = cols[col];
    const cx = colX(col);
    list.forEach((si, idx) => {
      const st = c.statements[si];
      const cy = rowY(idx, list.length);
      const bw = st.op === "chip" ? 112 : 76;
      const bh = st.op === "chip" ? (st.outputs.length > 2 || st.args.length > 3 ? 48 : 42) : 36;
      stmtPos[si] = { x: cx, y: cy };
      stmtBox[si] = { w: bw, h: bh };
      st.outputs.forEach((ow, oi) => {
        const oy = st.outputs.length > 1 ? Math.round(cy - bh / 2 + ((oi + 1) * bh) / (st.outputs.length + 1)) : cy;
        wireSrc.set(ow, { x: cx + bw / 2 + (st.op === "nand" ? 8 : 0), y: oy });
      });
    });
  }
  const outPos = c.outputs.map((_, i) => ({ x: colX(numCols - 1), y: rowY(i, c.outputs.length) }));

  const wireCol = (w) => (trace && trace.wires.get(w) ? "var(--color-signal-high)" : "var(--color-signal-low)");
  const wireW = (w) => (trace && trace.wires.get(w) ? "2.6" : "1.75");

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="'Chivo Mono', ui-monospace, monospace" role="img" aria-label="${xmlEsc("Digital logic schematic diagram for " + title)}">`);
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="var(--color-ink)"/>`);
  for (let gx = 40; gx < width; gx += 40) {
    parts.push(`<line x1="${gx}" y1="36" x2="${gx}" y2="${height}" stroke="var(--color-ink-plate)" stroke-width="1"/>`);
  }
  parts.push(`<rect x="0" y="0" width="${width}" height="34" fill="var(--color-ink-plate)"/>`);
  parts.push(`<text x="14" y="22" fill="var(--color-paper)" font-size="13" font-weight="800">${xmlEsc(title)}</text>`);
  parts.push(`<text x="${width - 14}" y="22" fill="var(--color-accent-2)" font-size="12" font-weight="800" text-anchor="end">${cc.nandCount} NANDs / depth ${cc.maxDepth}${trace ? " / " + trace.inputBits + " to " + trace.outputBits : ""}</text>`);

  const drawCurve = (w, p1, p2) => {
    const mid = Math.round((p1.x + p2.x) / 2);
    parts.push(`<path d="M ${p1.x} ${p1.y} C ${mid} ${p1.y}, ${mid} ${p2.y}, ${p2.x} ${p2.y}" fill="none" stroke="${wireCol(w)}" stroke-width="${wireW(w)}"/>`);
  };

  for (const si of cc.topOrder) {
    const st = c.statements[si];
    const { x: cx, y: cy } = stmtPos[si];
    const { w: bw, h: bh } = stmtBox[si];
    st.args.forEach((arg, ai) => {
      const src = wireSrc.get(arg);
      if (!src) return;
      const iy = st.args.length > 1 ? Math.round(cy - bh / 2 + ((ai + 1) * bh) / (st.args.length + 1)) : cy;
      drawCurve(arg, src, { x: cx - bw / 2, y: iy });
    });
  }
  c.outputs.forEach((ow, i) => {
    const src = wireSrc.get(ow);
    if (src) drawCurve(ow, src, { x: outPos[i].x - 42, y: outPos[i].y });
  });

  // Inputs
  c.inputs.forEach((name, i) => {
    const p = inPos[i];
    const hi = trace && trace.wires.get(name);
    parts.push(`<rect x="${p.x - 42}" y="${p.y - 14}" width="84" height="28" fill="${hi ? "var(--color-accent)" : "var(--color-ink-plate)"}" stroke="${hi ? "var(--color-accent)" : "var(--color-ink-rule)"}" stroke-width="2"/>`);
    parts.push(`<text x="${p.x - 32}" y="${p.y + 4}" fill="var(--color-paper)" font-size="11" font-weight="800">${xmlEsc(name)}</text>`);
    parts.push(`<text x="${p.x + 32}" y="${p.y + 4}" fill="${hi ? "var(--color-accent-ink)" : "var(--color-muted-on-ink)"}" font-size="12" font-weight="800" text-anchor="end">${hi ? "1" : "0"}</text>`);
  });

  // Gates & Composite IC chips
  for (const si of cc.topOrder) {
    const st = c.statements[si];
    const { x: cx, y: cy } = stmtPos[si];
    const { w: bw, h: bh } = stmtBox[si];
    if (st.op === "nand") {
      const hi = trace && trace.wires.get(st.outputs[0]);
      const x0 = cx - bw / 2;
      const y0 = cy - bh / 2;
      const r = Math.round(bh / 2);
      const xMid = cx + bw / 2 - r;
      const fill = hi ? "var(--color-signal-high-bg)" : "var(--color-ink-plate)";
      const stroke = hi ? "var(--color-signal-high)" : "var(--color-accent)";
      parts.push(`<path d="M ${x0} ${y0} L ${xMid} ${y0} A ${r} ${r} 0 0 1 ${xMid} ${y0 + bh} L ${x0} ${y0 + bh} Z" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
      parts.push(`<circle cx="${cx + bw / 2 + 4}" cy="${cy}" r="4" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`);
      parts.push(`<text x="${cx - 4}" y="${cy - 1}" fill="var(--color-paper)" font-size="11" font-weight="800" text-anchor="middle">NAND</text>`);
      parts.push(`<text x="${cx - 4}" y="${cy + 11}" fill="var(--color-paper)" font-size="10" text-anchor="middle">${xmlEsc(st.outputs[0])}</text>`);
    } else if (st.op === "chip") {
      const lbl = st.chipSlug.length > 14 ? st.chipSlug.slice(0, 13) + "." : st.chipSlug;
      parts.push(`<rect x="${cx - bw / 2}" y="${cy - bh / 2}" width="${bw}" height="${bh}" fill="var(--color-ink-plate)" stroke="var(--color-accent-2)" stroke-width="2"/>`);
      parts.push(`<circle cx="${cx}" cy="${cy - bh / 2}" r="3" fill="var(--color-ink)" stroke="var(--color-accent-2)" stroke-width="1.5"/>`);
      parts.push(`<text x="${cx}" y="${cy - 2}" fill="var(--color-paper)" font-size="11" font-weight="800" text-anchor="middle">${xmlEsc(lbl)}</text>`);
      parts.push(`<text x="${cx}" y="${cy + 12}" fill="var(--color-accent-2)" font-size="10" font-weight="800" text-anchor="middle">IC ${cc.stmtNANDs[si]} NAND</text>`);
    } else {
      parts.push(`<rect x="${cx - bw / 2}" y="${cy - bh / 2}" width="${bw}" height="${bh}" fill="var(--color-ink-plate)" stroke="var(--color-ink-rule)" stroke-width="2"/>`);
      parts.push(`<text x="${cx}" y="${cy + 4}" fill="var(--color-paper)" font-size="10" text-anchor="middle">${xmlEsc(st.op)}</text>`);
    }
  }

  // Outputs
  c.outputs.forEach((name, i) => {
    const p = outPos[i];
    const hi = trace && trace.wires.get(name);
    parts.push(`<rect x="${p.x - 42}" y="${p.y - 14}" width="84" height="28" fill="${hi ? "var(--color-signal-high-bg)" : "var(--color-ink-plate)"}" stroke="${hi ? "var(--color-signal-high)" : "var(--color-ink-rule)"}" stroke-width="2"/>`);
    parts.push(`<text x="${p.x - 32}" y="${p.y + 4}" fill="var(--color-paper)" font-size="11" font-weight="800">${xmlEsc(name)}</text>`);
    parts.push(`<text x="${p.x + 32}" y="${p.y + 4}" fill="${hi ? "var(--color-signal-high)" : "var(--color-muted-on-ink)"}" font-size="12" font-weight="800" text-anchor="end">${hi ? "1" : "0"}</text>`);
  });

  parts.push("</svg>");
  return parts.join("");
}

function renderWaveformSVG(title, cc, spec) {
  const samples = Math.min(8, spec.vectors.length);
  const nIn = cc.ast.inputs.length;
  const nOut = cc.ast.outputs.length;
  const totalCh = nIn + nOut;
  const labelW = 92;
  const slotW = 64;
  const headerH = 36;
  const chH = 28;
  const width = Math.max(540, labelW + samples * slotW + 16);
  const height = headerH + totalCh * chH + 24;

  const evals = [];
  for (let s = 0; s < samples; s++) {
    const v = spec.vectors[s];
    const tr = evalCircuit(cc, v.in);
    evals.push({ tr, pass: tr.outputBits === formatBits(v.out), vec: v });
  }

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="'Chivo Mono', ui-monospace, monospace" role="img" aria-label="${xmlEsc("Oscilloscope timing waveform chart for " + title)}">`);
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="var(--color-ink)"/>`);
  parts.push(`<rect x="0" y="0" width="${width}" height="30" fill="var(--color-ink-plate)"/>`);
  parts.push(`<text x="12" y="19" fill="var(--color-paper)" font-size="11" font-weight="800">Waveform chart for ${xmlEsc(title)}</text>`);

  for (let s = 0; s < samples; s++) {
    const x0 = labelW + s * slotW;
    parts.push(`<line x1="${x0}" y1="30" x2="${x0}" y2="${height - 16}" stroke="var(--color-ink-plate)" stroke-width="1"/>`);
    const col = evals[s].pass ? "var(--color-signal-high)" : "var(--color-signal-err)";
    parts.push(`<text x="${x0 + slotW / 2}" y="${height - 5}" fill="${col}" font-size="9" text-anchor="middle">${xmlEsc(evals[s].vec.label)}</text>`);
  }

  for (let ch = 0; ch < totalCh; ch++) {
    const yTop = headerH + ch * chH;
    const yHi = yTop + 5;
    const yLo = yTop + chH - 5;
    const isOut = ch >= nIn;
    const label = isOut ? "OUT " + cc.ast.outputs[ch - nIn] : "IN " + cc.ast.inputs[ch];
    let stroke = isOut ? "var(--color-signal-high)" : "var(--color-wire-chan)";
    const pts = [];
    for (let s = 0; s < samples; s++) {
      const bit = isOut ? evals[s].tr.outputVals[ch - nIn] : evals[s].vec.in[ch];
      if (isOut && bit !== evals[s].vec.out[ch - nIn]) stroke = "var(--color-signal-err)";
      const y = bit ? yHi : yLo;
      const x0 = labelW + s * slotW;
      pts.push(`${x0},${y} ${x0 + slotW},${y}`);
    }
    parts.push(`<text x="12" y="${yTop + 17}" fill="${stroke}" font-size="10" font-weight="800">${xmlEsc(label)}</text>`);
    parts.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="${stroke}" stroke-width="2.2"/>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

const GO_KEYWORDS = new Set([
  "break", "default", "func", "interface", "select",
  "case", "defer", "go", "map", "struct",
  "chan", "else", "goto", "package", "switch",
  "const", "fallthrough", "if", "range", "type",
  "continue", "for", "import", "return", "var",
  "bool", "true", "false", "nil", "iota",
]);

function exportGnoCode(slug, cc) {
  const fnName = "Chip" + slug.split(/[_-]/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join("");
  const safeMap = new Map();
  const usedSafe = new Set();
  const mapId = (raw) => {
    if (safeMap.has(raw)) return safeMap.get(raw);
    let cand = GO_KEYWORDS.has(raw) ? `w_${raw}` : raw;
    while (usedSafe.has(cand)) cand += "_";
    safeMap.set(raw, cand);
    usedSafe.add(cand);
    return cand;
  };
  const sIn = cc.ast.inputs.map(mapId);
  const sOut = cc.ast.outputs.map(mapId);
  const lines = [
    `// Generated by Nandloom (${cc.nandCount} NANDs, depth ${cc.maxDepth})`,
    `func ${fnName}(${sIn.join(", ")} bool) (${sOut.join(", ")} bool) {`,
  ];
  const declared = new Set([...sIn, ...sOut]);
  for (const g of cc.flatGates) {
    const outId = mapId(g.out);
    const op = declared.has(outId) ? "=" : ":=";
    declared.add(outId);
    if (g.op === "const0") lines.push(`\t${outId} ${op} false`);
    else if (g.op === "const1") lines.push(`\t${outId} ${op} true`);
    else if (g.op === "buf") lines.push(`\t${outId} ${op} ${mapId(g.a)}`);
    else lines.push(`\t${outId} ${op} !(${mapId(g.a)} && ${mapId(g.b)})`);
  }
  lines.push("\treturn", "}");
  return lines.join("\n");
}

// Live Onyx RPC probe: reads latest block height AND tries SnapshotJSON() via vm/qeval
async function probeOnyxLive() {
  const statusEl = document.getElementById("chain-status-text");
  try {
    const stRes = await fetch(`${ONYX_RPC}/status`);
    const stJson = await stRes.json();
    const height = stJson?.result?.sync_info?.latest_block_height || "?";

    const expr = `${REALM_PATH}.SnapshotJSON()`;
    const hexData = Array.from(new TextEncoder().encode(expr))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const abciRes = await fetch(`${ONYX_RPC}/abci_query?path=%22vm/qeval%22&data=0x${hexData}`);
    const abciJson = await abciRes.json();
    const rawVal = abciJson?.result?.response?.ResponseBase?.Data;
    if (rawVal) {
      const bytes = Uint8Array.from(atob(rawVal), (c) => c.charCodeAt(0));
      const decoded = new TextDecoder().decode(bytes);
      const match = decoded.match(/^\("(.+)" string\)$/s);
      if (match) {
        const unescaped = JSON.parse(`"${match[1]}"`);
        const snap = JSON.parse(unescaped);
        statusEl.textContent = `Onyx testnet live at block ${height} with ${snap.total_chips} verified chips`;
        return snap;
      }
    }
    statusEl.textContent = `Onyx block ${height} live; local bit-exact Gno engine active`;
  } catch {
    statusEl.textContent = "Onyx RPC unreachable from browser; local bit-exact Gno engine active";
  }
  return null;
}

// Application state
const chipRegistry = new Map();
const challengeRecords = new Map();

function bootstrapLocalState(liveSnap) {
  chipRegistry.clear();
  challengeRecords.clear();
  const list = liveSnap?.chips?.length ? liveSnap.chips : SEEDED_CHIPS;
  const resolve = (slug) => chipRegistry.get(slug)?.ast || null;

  // Multi-pass topological resolution so alphabetically-ordered AVL snapshots
  // (e.g. adder4_opt before full_adder_opt, and2_ref before not1_ref) resolve cleanly.
  let pending = [...list];
  for (let pass = 0; pass < 8 && pending.length > 0; pass++) {
    const nextPending = [];
    let progressed = false;
    for (const item of pending) {
      try {
        const ast = parseNetlist(item.netlist);
        const cc = compileCircuit(ast, resolve);
        chipRegistry.set(item.slug, {
          ...item,
          ast,
          compiled: cc,
          nands: cc.nandCount,
          depth: cc.maxDepth,
          imports: cc.importedChips,
          reuses: 0,
        });
        progressed = true;
      } catch {
        nextPending.push(item);
      }
    }
    pending = nextPending;
    if (!progressed) break;
  }
  // Recompute reuse counts & challenge records deterministically
  for (const entry of chipRegistry.values()) {
    for (const dep of entry.imports) {
      const d = chipRegistry.get(dep);
      if (d) d.reuses++;
    }
    const prev = challengeRecords.get(entry.challenge_id);
    if (!prev || entry.nands < prev.nands || (entry.nands === prev.nands && entry.depth < prev.depth)) {
      challengeRecords.set(entry.challenge_id, entry);
    }
  }
}

// Hero live 4-bit adder interactive controls
let heroBits = "111100001";

function renderHeroBench() {
  const entry = challengeRecords.get("adder4") || chipRegistry.get("adder4_ref");
  if (!entry) return;
  const vals = parseBits(heroBits, entry.ast.inputs.length) || [true, true, true, true, false, false, false, false, true];
  const tr = evalCircuit(entry.compiled, vals);

  const aVal = (vals[0] ? 1 : 0) + (vals[1] ? 2 : 0) + (vals[2] ? 4 : 0) + (vals[3] ? 8 : 0);
  const bVal = (vals[4] ? 1 : 0) + (vals[5] ? 2 : 0) + (vals[6] ? 4 : 0) + (vals[7] ? 8 : 0);
  const cinVal = vals[8] ? 1 : 0;
  const total = aVal + bVal + cinVal;

  const sumMsb = `${tr.outputVals[3] ? "1" : "0"}${tr.outputVals[2] ? "1" : "0"}${tr.outputVals[1] ? "1" : "0"}${tr.outputVals[0] ? "1" : "0"}`;
  const coutBit = tr.outputVals[4] ? "1" : "0";
  document.getElementById("hero-chip-name").textContent = `${entry.slug} live 4-bit carry ripple`;
  document.getElementById("hero-nands").textContent = `${entry.nands}`;
  document.getElementById("hero-depth").textContent = `${entry.depth}`;
  document.getElementById("hero-svg-stage").innerHTML = renderSchematicSVG(entry.slug, entry.compiled, tr);
  document.getElementById("hero-readout").textContent = `${aVal} + ${bVal} + ${cinVal} = ${total} (sum=${sumMsb}, cout=${coutBit})`;

  const btnContainer = document.getElementById("hero-pin-buttons");
  btnContainer.innerHTML = "";
  entry.ast.inputs.forEach((pin, idx) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pin-key";
    b.setAttribute("aria-pressed", vals[idx] ? "true" : "false");
    b.textContent = `${pin}:${vals[idx] ? "1" : "0"}`;
    b.addEventListener("click", () => {
      const arr = heroBits.split("");
      arr[idx] = arr[idx] === "1" ? "0" : "1";
      heroBits = arr.join("");
      renderHeroBench();
    });
    btnContainer.appendChild(b);
  });
}

// Challenge board (Band 2)
let activeTierFilter = "all";

function renderChallengeBoard() {
  const tbody = document.getElementById("challenge-board-body");
  tbody.innerHTML = "";
  for (const ch of DEFAULT_CHALLENGES) {
    if (activeTierFilter !== "all" && String(ch.tier) !== activeTierFilter) continue;
    const rec = challengeRecords.get(ch.id);
    const tr = document.createElement("tr");
    const beatsPar = rec && rec.nands <= ch.parNands;
    const gap = rec ? rec.nands - ch.parNands : 0;
    tr.innerHTML = `
      <td><span class="tier-swatch tier-${ch.tier}" aria-hidden="true"></span>${ch.difficulty}</td>
      <td><strong>${xmlEsc(ch.title)}</strong><br><small class="board-meta">${ch.inputs.length} in, ${ch.outputs.length} out, ${ch.vectors.length} vectors</small></td>
      <td><span class="board-figure">${rec ? rec.nands : "-"}</span><span class="board-unit">NAND</span></td>
      <td><span class="board-figure">${rec ? rec.depth : "-"}</span><span class="board-unit">depth</span></td>
      <td>${beatsPar ? `<span class="par-badge">At par (${ch.parNands})</span>` : `<span class="par-badge par-badge--open">Par ${ch.parNands} (+${gap})</span>`}</td>
      <td><button type="button" class="btn btn--compact btn--on-ink" data-load-ch="${ch.id}">Load bench</button></td>
    `;
    tbody.appendChild(tr);
  }
  tbody.querySelectorAll("[data-load-ch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      loadChallengeIntoLab(btn.getAttribute("data-load-ch"));
      document.getElementById("workbench").scrollIntoView({ behavior: "smooth" });
    });
  });
}

// Netlist Lab (Band 3)
let activeLabTab = "schematic";

function loadChallengeIntoLab(chId) {
  const ch = DEFAULT_CHALLENGES.find((x) => x.id === chId) || DEFAULT_CHALLENGES[5];
  document.getElementById("lab-challenge").value = ch.id;
  document.getElementById("lab-bits").value = ch.demoBits;
  document.getElementById("lab-netlist").value = ch.starterNetlist;
  document.getElementById("lab-slug").value = `${ch.id}_v1`;
  document.getElementById("lab-title").value = `${ch.title} design`;
  runLabEvaluation();
}

function runLabEvaluation() {
  const chId = document.getElementById("lab-challenge").value;
  const ch = DEFAULT_CHALLENGES.find((x) => x.id === chId) || DEFAULT_CHALLENGES[5];
  const netlist = document.getElementById("lab-netlist").value;
  const bitsInput = document.getElementById("lab-bits").value.trim();
  const slug = document.getElementById("lab-slug").value.trim() || `${ch.id}_v1`;
  const title = document.getElementById("lab-title").value.trim() || `${ch.title} custom`;

  const verdictEl = document.getElementById("lab-verdict");
  const svgOut = document.getElementById("lab-svg-out");
  const waveOut = document.getElementById("lab-wave-out");
  const gnoOut = document.getElementById("lab-gno-out");
  const cliOut = document.getElementById("lab-cli-out");

  const resolve = (s) => chipRegistry.get(s)?.ast || null;

  try {
    const ast = parseNetlist(netlist);
    const cc = compileCircuit(ast, resolve);
    const vr = verifyCircuit(cc, ch);
    const bitsVals = parseBits(bitsInput, ast.inputs.length) || parseBits(ch.demoBits, ast.inputs.length) || ast.inputs.map(() => false);
    const tr = evalCircuit(cc, bitsVals);

    const rec = challengeRecords.get(ch.id);
    const beats = vr.passed && (!rec || cc.nandCount < rec.nands || (cc.nandCount === rec.nands && cc.maxDepth < rec.depth));

    if (vr.passed) {
      verdictEl.className = "verdict-box verdict-box--pass";
      verdictEl.textContent = `Verified ${vr.passedVectors}/${vr.totalVectors} vectors. Area: ${cc.nandCount} NANDs, depth ${cc.maxDepth}${beats ? " (beats active record)" : ""}.`;
    } else {
      verdictEl.className = "verdict-box verdict-box--fail";
      verdictEl.textContent = `Verification failed: ${vr.error}`;
    }

    svgOut.innerHTML = renderSchematicSVG(`${slug} (${ch.id})`, cc, tr);
    waveOut.innerHTML = renderWaveformSVG(`${slug} (${ch.id})`, cc, ch);
    gnoOut.textContent = exportGnoCode(slug, cc);

    // Interactive workbench pin toggles + live truth-table vector probe
    const pinWrap = document.getElementById("lab-pin-buttons");
    const outReadout = document.getElementById("lab-out-readout");
    const vecBody = document.getElementById("lab-vector-body");
    if (pinWrap && outReadout) {
      pinWrap.innerHTML = "";
      ast.inputs.forEach((pin, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pin-key";
        b.setAttribute("aria-pressed", bitsVals[idx] ? "true" : "false");
        b.textContent = `${pin}:${bitsVals[idx] ? "1" : "0"}`;
        b.addEventListener("click", () => {
          const next = bitsVals.map((v, i) => (i === idx ? !v : v));
          document.getElementById("lab-bits").value = formatBits(next);
          runLabEvaluation();
        });
        pinWrap.appendChild(b);
      });
      const outPairs = ast.outputs.map((o, i) => `${o}=${tr.outputVals[i] ? "1" : "0"}`).join(" ");
      outReadout.textContent = `OUT: ${outPairs}`;
    }
    if (vecBody) {
      const thIn = document.getElementById("vec-th-in");
      const thExp = document.getElementById("vec-th-exp");
      if (thIn) thIn.textContent = `In (${ch.inputs.length <= 4 ? ch.inputs.join(",") : ch.inputs.length + "b"})`;
      if (thExp) thExp.textContent = `Expected (${ch.outputs.length <= 3 ? ch.outputs.join(",") : ch.outputs.length + "b"})`;
      vecBody.innerHTML = "";
      const sampleN = Math.min(8, ch.vectors.length);
      for (let i = 0; i < sampleN; i++) {
        const v = ch.vectors[i];
        const vTr = evalCircuit(cc, v.in);
        const expBits = formatBits(v.out);
        const ok = vTr.outputBits === expBits;
        const row = document.createElement("tr");
        row.innerHTML = `
          <td>${xmlEsc(v.label)}</td>
          <td>${formatBits(v.in)}</td>
          <td>${expBits}</td>
          <td>${vTr.outputBits}</td>
          <td class="${ok ? "vec-pass" : "vec-fail"}"><span>${ok ? "PASS" : "FAIL"}</span></td>
        `;
        vecBody.appendChild(row);
      }
      if (ch.vectors.length > sampleN) {
        const more = document.createElement("tr");
        more.innerHTML = `<td colspan="5">Showing first ${sampleN} of ${ch.vectors.length} deterministic vectors (${vr.passed ? "all passed" : "see verdict above"}).</td>`;
        vecBody.appendChild(more);
      }
    }

    const escapedNl = netlist.replace(/'/g, "'\\''");
    cliOut.textContent =
      `gnokey maketx call -pkgpath "${REALM_PATH}" -func SubmitChip ` +
      `-args "${ch.id}" -args "${slug}" -args "${title}" -args "Built in Nandloom" ` +
      `-args $'${escapedNl.replace(/\n/g, "\\n")}' ` +
      `-gas-fee 2000000ugnot -gas-wanted 200000000 -max-deposit 10000000ugnot ` +
      `-broadcast -chainid onyx-1 -remote ${ONYX_RPC}:443 <your-key>`;
  } catch (err) {
    verdictEl.className = "verdict-box verdict-box--fail";
    verdictEl.textContent = `Compile rejected: ${err.message}`;
    svgOut.innerHTML = "";
    waveOut.innerHTML = "";
    gnoOut.textContent = "// Fix compile error above to generate pure-Gno export.";
    const pinWrap = document.getElementById("lab-pin-buttons");
    const outReadout = document.getElementById("lab-out-readout");
    const vecBody = document.getElementById("lab-vector-body");
    if (pinWrap) pinWrap.innerHTML = "";
    if (outReadout) outReadout.textContent = "OUT: compile error";
    if (vecBody) vecBody.innerHTML = `<tr><td colspan="5">Vector probe paused until compile passes.</td></tr>`;
  }
}

function renderRegistryTable() {
  const tbody = document.getElementById("registry-body");
  tbody.innerHTML = "";
  const sorted = Array.from(chipRegistry.values()).sort((a, b) => b.reuses - a.reuses || a.nands - b.nands);
  for (const e of sorted) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${xmlEsc(e.slug)}</strong></td>
      <td data-label="Challenge">${xmlEsc(e.challenge_id)}</td>
      <td data-label="NANDs">${e.nands}</td>
      <td data-label="Depth">${e.depth}</td>
      <td data-label="Imports">${e.imports.length ? e.imports.map(xmlEsc).join(", ") : "Primitive NAND"}</td>
      <td data-label="Reused by"><strong>${e.reuses}</strong></td>
      <td><button type="button" class="btn btn--compact" data-inspect-slug="${xmlEsc(e.slug)}">Open</button></td>
    `;
    tbody.appendChild(tr);
  }
  tbody.querySelectorAll("[data-inspect-slug]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = chipRegistry.get(btn.getAttribute("data-inspect-slug"));
      if (!item) return;
      document.getElementById("lab-challenge").value = item.challenge_id;
      document.getElementById("lab-slug").value = item.slug;
      document.getElementById("lab-title").value = item.title;
      document.getElementById("lab-netlist").value = item.netlist;
      const ch = DEFAULT_CHALLENGES.find((x) => x.id === item.challenge_id);
      if (ch) document.getElementById("lab-bits").value = ch.demoBits;
      runLabEvaluation();
      document.getElementById("workbench").scrollIntoView({ behavior: "smooth" });
    });
  });
}

async function handleAdenaPublish() {
  const noteEl = document.getElementById("adena-status");
  if (!window.adena) {
    noteEl.textContent = "Adena wallet extension not detected in this browser. Copy the gnokey command below or open the realm in gnoweb.";
    return;
  }
  const chId = document.getElementById("lab-challenge").value;
  const slug = document.getElementById("lab-slug").value.trim();
  const title = document.getElementById("lab-title").value.trim();
  const netlist = document.getElementById("lab-netlist").value;
  try {
    await window.adena.AddEstablish("Nandloom");
    const acct = await window.adena.GetAccount();
    const caller = acct?.data?.address;
    if (!caller) {
      noteEl.textContent = "Adena account not unlocked.";
      return;
    }
    noteEl.textContent = "Awaiting Adena signature for Onyx SubmitChip transaction…";
    const res = await window.adena.DoContract({
      messages: [
        {
          type: "/vm.m_call",
          value: {
            caller,
            send: "",
            pkg_path: REALM_PATH,
            func: "SubmitChip",
            args: [chId, slug, title, "Submitted via Nandloom workbench", netlist],
          },
        },
      ],
      gasFee: 2000000,
      gasWanted: 200000000,
      memo: "Nandloom verified chip",
    });
    noteEl.textContent = res?.status === "success"
      ? `Broadcast succeeded on Onyx. Hash: ${res?.data?.hash || "confirmed"}`
      : `Adena returned: ${res?.message || "transaction cancelled"}`;
  } catch (err) {
    noteEl.textContent = `Adena call failed: ${err.message || err}`;
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  // Populate challenge select
  const sel = document.getElementById("lab-challenge");
  for (const ch of DEFAULT_CHALLENGES) {
    const opt = document.createElement("option");
    opt.value = ch.id;
    opt.textContent = `${ch.title} (${ch.id})`;
    sel.appendChild(opt);
  }

  bootstrapLocalState(null);
  renderHeroBench();
  renderChallengeBoard();
  loadChallengeIntoLab("half_adder");
  renderRegistryTable();

  // Tier filter buttons
  document.querySelectorAll("[data-tier]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTierFilter = btn.getAttribute("data-tier");
      document.querySelectorAll("[data-tier]").forEach((b) => b.setAttribute("aria-pressed", b === btn ? "true" : "false"));
      renderChallengeBoard();
    });
  });

  // Lab tabs
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeLabTab = btn.getAttribute("data-tab");
      document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b === btn ? "true" : "false"));
      document.getElementById("lab-svg-out").classList.toggle("is-hidden", activeLabTab !== "schematic");
      document.getElementById("lab-wave-out").classList.toggle("is-hidden", activeLabTab !== "waveform");
      document.getElementById("lab-gno-out").classList.toggle("is-hidden", activeLabTab !== "gno");
    });
  });

  // Preset loaders
  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = PRESETS[btn.getAttribute("data-preset")];
      if (!p) return;
      document.getElementById("lab-challenge").value = p.challenge;
      document.getElementById("lab-slug").value = p.slug;
      document.getElementById("lab-title").value = p.title;
      document.getElementById("lab-bits").value = p.bits;
      document.getElementById("lab-netlist").value = p.netlist;
      runLabEvaluation();
    });
  });

  sel.addEventListener("change", () => loadChallengeIntoLab(sel.value));
  document.getElementById("lab-netlist").addEventListener("input", runLabEvaluation);
  document.getElementById("lab-bits").addEventListener("input", runLabEvaluation);
  document.getElementById("lab-slug").addEventListener("input", runLabEvaluation);
  document.getElementById("lab-title").addEventListener("input", runLabEvaluation);

  document.getElementById("btn-adena").addEventListener("click", handleAdenaPublish);
  document.getElementById("btn-copy-cli").addEventListener("click", async () => {
    const txt = document.getElementById("lab-cli-out").textContent;
    const noteEl = document.getElementById("adena-status");
    try {
      await navigator.clipboard.writeText(txt);
      noteEl.textContent = "Copied gnokey command to clipboard.";
    } catch {
      noteEl.textContent = "Select the command block below to copy.";
    }
  });

  // Live probe Onyx testnet RPC in background without blocking first paint
  const liveSnap = await probeOnyxLive();
  if (liveSnap) {
    bootstrapLocalState(liveSnap);
    renderHeroBench();
    renderChallengeBoard();
    renderRegistryTable();
    runLabEvaluation();
  }
});
