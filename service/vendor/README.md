# service/vendor: DTS decoder and AC-3 encoder

What the service's DTS conversion (`dtsConverter` in `service/index.js`, Settings › Playback ›
Audio › *Convert DTS on the TV*) runs:

| File | What |
|------|------|
| `dts.wasm` | The decoder, resampler and encoder as WebAssembly (MVP features only: Node 8's V8 takes it) |
| `dts.asm.js` | The same code as ES5 asm.js (binaryen's `wasm2js`), for a Node without WebAssembly (Tizen 3's Node 4) |
| `src/dts_core.c` | DTS Coherent Acoustics **core** decoder, mixed down to stereo in the subband domain, or kept as 5.1 with its LFE (L C R Ls Rs LFE); a linear-interpolation resampler |
| `src/dts_tables.c`, `src/dts_huff.c` | FFmpeg's DCA tables (`dcadata.c`, `dcahuff.c`) |
| `src/ac3_enc.c` | AC-3 encoder, stereo 2/0 or 5.1 (3/2 + LFE), after FFmpeg's `ac3enc` |
| `src/build.sh` | Builds both outputs: clang (wasm32 target), wasm-ld, binaryen (`wasm-opt`, `wasm2js`) |
| `src/wrap-asmjs.js` | Turns `wasm2js`'s ES module into an ES5 CommonJS one |

## Licence

The C sources are derived from FFmpeg 6.1 (`libavcodec/dca_core.c`, `dcadsp.c`,
`synth_filter.c`, `dcadata.c`, `dcahuff.c`, `ac3enc*.c`, `ac3tab.c`), and like FFmpeg's they're
under the **GNU Lesser General Public License, version 2.1 or later** (`COPYING.LGPL`); so are
`dts.wasm` and `dts.asm.js`, built from them. The rest of StremioK stays under its MIT licence:
the service loads these files as a separate module and only calls their exported functions, and
anyone can rebuild them from the sources in `src/` and put theirs in place. The TV package and
the npm package leave `src/` out; it's in StremioK's GitHub repository, beside this file.

Why this decoder: it had to run inside the TV's own Node service without native code (a TV
app can't ship a `.node` addon), on Node 4's ES5 as well as on a newer Node, with no download at
run time. FFmpeg's DCA core decoder is the reference-quality open one, and LGPL lets it ship with
an MIT app as a separate, replaceable module. libdca (GPL) would have made the whole app GPL.

## Building

```bash
BINARYEN=/path/to/binaryen/bin ./src/build.sh
```

Needs clang with the wasm32 target, wasm-ld, binaryen (tested with versions 119 and 134) and node.
Freestanding: no libc, no imports, its memory exported; the outputs are byte-identical in
what they produce (checked against each other and against FFmpeg).
