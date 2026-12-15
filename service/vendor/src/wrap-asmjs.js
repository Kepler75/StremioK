// build.sh's last step: wasm2js's output (an ES module) made a CommonJS module in ES5 that a
// TV's old Node (4.x, no WebAssembly) can require: module.exports.create() -> the same exports
// as the WebAssembly module's (memory.buffer, dts_*, ac3_*), each call a fresh instance.
'use strict';
var fs = require('fs');
var src = fs.readFileSync(process.argv[2], 'utf8');
var at = src.indexOf('var retasmFunc = asmFunc(');
if (at < 0) { throw new Error('wasm2js output not as expected'); }
var body = src.slice(0, at).replace(/^\s*import\s.*$/mg, '');
if (/\b(let|const|class)\s|=>|^\s*export\s/m.test(body)) { throw new Error('not ES5'); }
var out = '/* StremioK DTS -> PCM / AC-3 converter: service/vendor/src (C) built by build.sh, made\n' +
    ' * JavaScript by binaryen\'s wasm2js, for a Node without WebAssembly. GNU LGPL 2.1 or later\n' +
    ' * (derived from FFmpeg): see service/vendor/src/dts_common.h and COPYING.LGPL. Generated: do not edit. */\n' +
    '"use strict";\n' + body + '\nmodule.exports = { create: function () { return asmFunc({}); } };\n';
fs.writeFileSync(process.argv[3], out);
