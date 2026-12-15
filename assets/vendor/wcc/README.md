# WCC (XCC) WebAssembly compiler

- Project: https://github.com/tyfkda/xcc, MIT, copyright tyfkda; see LICENSE.
- Source examined: commit `465449dbfa2be73b8d9bd867f7c8b9af76d27438`.
- Artifacts extracted from upstream demo `https://tyfkda.github.io/xcc/wccfiles.zip` (downloaded 2026-12-15), SHA-256 `33040cfbebc9183015e22149fd2ead0362c35e4485026d62c9fc55290aa26522`.
- `1/cc.wasm`: upstream `usr/bin/cc`, SHA-256 `90c7624982cf21d142d0ab801218c6bc10f1f83643ab9df50fe2643430f324c3`.
- `1/sysroot.json`: deterministic JSON mapping of upstream `usr/include` and `usr/lib` paths to base64 bytes, SHA-256 `407fae3fcbfdde1867cce56b3bd57d75b3e02948f16cc00a4e12f19b1c8ef9b9`.

Compiler and every sysroot file have been rebuilt from the pinned commit and verified byte for byte with `scripts/check-wcc-provenance.sh`. The rebuild used GCC 14.2.0, GNU Make 4.4.1 and Zig 0.14.0-dev.2456 `zig ar` as `llvm-ar`. The demo web application and its dependencies are not included.
