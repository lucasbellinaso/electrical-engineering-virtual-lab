# spice-ts schematic source snapshot

Upstream: https://github.com/spicets/spice-ts/tree/21159f75ea841530c8cdcaf64e5a98a844d79d47/packages/ui/src/schematic
Commit: 21159f75ea841530c8cdcaf64e5a98a844d79d47
License: MIT (see LICENSE; originally at repository root).

Original Git blob hashes (verified against pinned upstream and copied files):
- LICENSE: 4afc8c569b129d5f12d72e2f1abc0a221e42903b
- layout.ts: b519ee1c45b70773c9bf9dab9d648833057001c8
- types.ts: fb939c372ca62c79c287b22814da5c76ce2190f4
- symbols.ts: 20146f5f293cbe22196ef611cf94ff1cadd8e053
- symbol-styles.ts: 911c7547a26f1a5a26f6dcb050ff78b30585c5c5

Unmodified TypeScript source, not browser-ready. Do not import it from applications.
Run the development-only generator `node scripts/vendor-spice-schematic.mjs` with Node >=22.13 to create JavaScript modules, review, test and commit them before enabling any browser consumer. No Pages build is required. The types-only imports are erased; no core simulator or React dependency is needed for these particular runtime files. No npm installation is required.
