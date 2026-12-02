# MediaPipe WASM fallback files

The original app already shipped the SIMD MediaPipe Vision loader, WASM and model. `FilesetResolver.forVisionTasks()` also selects a separate loader and WASM on browsers where its WebAssembly SIMD check fails. Those two files were absent.

The new `wasm/vision_wasm_nosimd_internal.js` and `wasm/vision_wasm_nosimd_internal.wasm` are redistributed from the Apache-2.0-licensed [`@mediapipe/tasks-vision@1.0.0`](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.0.0) package. Their bytes were verified against the package's published npm integrity entries before inclusion.

The pre-existing SIMD WASM is not byte-identical to the 1.0.0 package’s SIMD WASM, so this is a tested compatibility pairing, not a claim that the entire vendored runtime comes from 1.0.0. The existing SIMD files and `vision_bundle.mjs` are unchanged. The regression test `node tools/nosimd_fallback_qa.mjs` loads each path and runs a real face-detection pass in desktop Chromium, forcing the SIMD feature probe to fail for the fallback case. That establishes compatibility for the tested runtime, not that the original iOS Safari or Android provider errors were caused or resolved by these assets.

Apache License 2.0 text: `LICENSE-APACHE-2.0.txt`.
