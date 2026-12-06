# spice-ts real sparse solver (MIT)

This document describes the immutable base snapshot in UPSTREAM.json. The later
MIT tokenizer/MNA/RLC extension has separate provenance in FOUNDATION.json;
its device.js is compiled from a source already present in the base snapshot.
See [linear foundation](../../../../docs/LINEAR-SPICE.md). Base sources, emitted
hashes and UPSTREAM.json are not rewritten by that extension.

Pinned upstream: https://github.com/spicets/spice-ts/tree/21159f75ea841530c8cdcaf64e5a98a844d79d47

Original sources and notices are preserved byte-for-byte in source/. LICENSE is
the upstream MIT notice. UPSTREAM.json records per-file SHA-256, Git blob IDs,
dependency/license audit and emitted JS hashes. Do not rewrite hashes to bless
source edits. Adapters belong in assets/js/core/, outside this snapshot.

Runtime closure: six solver files (LU wrapper, SparseMatrix, CSC conversion,
solver factory, Gilbert–Peierls, AMD ordering) and errors.js. No external runtime
package. The public EEVL adapter imports only the factory and its dependencies;
the other audited entry points are retained for upstream benchmarking/regression.

Only the seven dist/ JavaScript modules are executable browser resources. Original
types.ts and devices/device.ts are included for audit/provenance, not imported
by dist/. errors.ts has a type-only edge into types.ts: three exact telemetry
interfaces are extracted by the compiler AST into a separate declaration file.
Originals are not edited. BSIM4/ECL, model fixtures, benchmark corpora and
ngspice/WASM are excluded. This is not the complete spice-ts simulator.

Development build: TypeScript 5.9.3 (Apache-2.0, development only), strict checking,
noEmitOnError, ES2022, NodeNext. Uses the existing audited benchmark generator:

```
npm install --prefix artifacts/benchmark-tools --no-audit --no-fund --ignore-scripts --save-exact typescript@5.9.3
node scripts/vendor-spice-solver.mjs
node scripts/vendor-spice-solver.mjs --check
```

The compiler/cache is only needed for regeneration. npm test and published
applications use committed JS directly, without network or a browser build.
Source verification may download missing pinned files; no model files are sent.
Full evidence and integration decision: docs/SPARSE-LINEAR.md.
