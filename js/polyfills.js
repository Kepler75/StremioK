/* Minimal polyfills for Tizen 3.0 (Chromium ~47) and 2016 TVs (Tizen 2.4, WebKit 538). Each is feature-guarded. */
(function () {
    'use strict';

    // setInterval as a chain of setTimeouts on a TV: the 2017 TV (Tizen 3) never ticks an interval
    // made before StremioK was hidden once it's back in front (its timeouts carry on): saving the
    // session, the screen dimming, the clock, the syncs and Home Assistant stopped after that.
    // Each tick schedules the next before it runs (a clearInterval inside it still ends it); the
    // handles are numbers of their own (from 100000000, never a timeout's), cleared by either clear.
    if (typeof window !== 'undefined' && window.tizen && !window.__intervalsAsTimeouts) {
        window.__intervalsAsTimeouts = true;
        var nativeSetTimeout = window.setTimeout, nativeClearTimeout = window.clearTimeout, nativeClearInterval = window.clearInterval;
        var live = {}, nextId = 100000000;
        window.setInterval = function (fn, ms) {
            var args = Array.prototype.slice.call(arguments, 2), id = ++nextId, every = Math.max(4, +ms || 0);
            if (typeof fn !== 'function') { return 0; }
            function tick() {
                if (!live.hasOwnProperty(id)) { return; }
                live[id] = nativeSetTimeout(tick, every);
                fn.apply(window, args);
            }
            live[id] = nativeSetTimeout(tick, every);
            return id;
        };
        var clear = function (id) {
            if (live.hasOwnProperty(id)) { nativeClearTimeout(live[id]); delete live[id]; return true; }
            return false;
        };
        window.clearInterval = function (id) { if (!clear(id)) { nativeClearInterval(id); } };
        window.clearTimeout = function (id) { if (!clear(id)) { nativeClearTimeout(id); } };
    }

    if (typeof Object.assign !== 'function') {
        Object.assign = function (target) {
            for (var i = 1; i < arguments.length; i++) {
                var src = arguments[i];
                if (src) { for (var k in src) { if (Object.prototype.hasOwnProperty.call(src, k)) { target[k] = src[k]; } } }
            }
            return target;
        };
    }

    if (!Array.prototype.find) {
        Array.prototype.find = function (fn) {
            for (var i = 0; i < this.length; i++) { if (fn(this[i], i, this)) { return this[i]; } }
            return undefined;
        };
    }

    if (!Array.prototype.findIndex) {
        Array.prototype.findIndex = function (fn) {
            for (var i = 0; i < this.length; i++) { if (fn(this[i], i, this)) { return i; } }
            return -1;
        };
    }

    if (!Array.prototype.includes) {
        Array.prototype.includes = function (v) { return this.indexOf(v) !== -1; };
    }

    if (!String.prototype.includes) {
        String.prototype.includes = function (v) { return this.indexOf(v) !== -1; };
    }

    if (!Array.from) {
        Array.from = function (arrLike) {
            var out = []; for (var i = 0; i < arrLike.length; i++) { out.push(arrLike[i]); } return out;
        };
    }

    // requestAnimationFrame fallback (usually present, but be safe)
    if (!window.requestAnimationFrame) {
        window.requestAnimationFrame = function (cb) { return window.setTimeout(function () { cb(Date.now()); }, 16); };
    }

    // ---- For 2016 TVs (Tizen 2.4, WebKit 538): no Promise, no Element.matches/closest, no
    // Uint8Array.prototype.slice (found by the Tizen 2.4 probe). Unused where the TV has them.

    if (!Element.prototype.matches) {
        Element.prototype.matches = Element.prototype.webkitMatchesSelector || function (sel) {
            var all = (this.ownerDocument || document).querySelectorAll(sel);
            for (var i = 0; i < all.length; i++) { if (all[i] === this) { return true; } }
            return false;
        };
    }
    if (!Element.prototype.closest) {
        Element.prototype.closest = function (sel) {
            for (var el = this; el && el.nodeType === 1; el = el.parentNode) { if (el.matches(sel)) { return el; } }
            return null;
        };
    }

    if (typeof Uint8Array !== 'undefined' && !Uint8Array.prototype.slice) {
        Uint8Array.prototype.slice = function (a, b) {
            var n = this.length;
            a = a === undefined ? 0 : (a < 0 ? Math.max(n + a, 0) : Math.min(a, n));
            b = b === undefined ? n : (b < 0 ? Math.max(n + b, 0) : Math.min(b, n));
            var out = new Uint8Array(Math.max(b - a, 0));
            out.set(this.subarray(a, Math.max(a, b)));
            return out;
        };
    }

    // Promise (the parts StremioK uses: then/catch/finally, resolve, reject, all, race), its
    // callbacks run after the current script as a real one's (a MutationObserver: a microtask).
    if (typeof window.Promise !== 'function') { window.Promise = (function () {   // (its own function: no function declarations in a block)
        var queue = [], soon;
        (function () {
            var MO = window.MutationObserver || window.WebKitMutationObserver;
            function run() { var q = queue; queue = []; for (var i = 0; i < q.length; i++) { q[i](); } }
            if (MO) {
                var flip = 0, node = document.createTextNode('');
                new MO(run).observe(node, { characterData: true });
                soon = function (fn) { queue.push(fn); if (queue.length === 1) { node.data = String(flip = 1 - flip); } };
            } else {
                soon = function (fn) { queue.push(fn); if (queue.length === 1) { setTimeout(run, 0); } };
            }
        })();
        var PENDING = 0, FULFILLED = 1, REJECTED = 2;
        var P = function (executor) {
            if (!(this instanceof P)) { throw new TypeError('Promise needs new'); }
            this._s = PENDING; this._v = undefined; this._h = [];
            var self = this, done = false;
            function res(v) { if (!done) { done = true; resolveWith(self, v); } }
            function rej(r) { if (!done) { done = true; settle(self, REJECTED, r); } }
            try { executor(res, rej); } catch (e) { rej(e); }
        };
        function settle(p, s, v) {
            if (p._s !== PENDING) { return; }
            p._s = s; p._v = v;
            var h = p._h; p._h = null;
            for (var i = 0; i < h.length; i++) { handle(p, h[i]); }
        }
        function resolveWith(p, v) {
            if (v === p) { settle(p, REJECTED, new TypeError('A promise resolved with itself')); return; }
            if (v && (typeof v === 'object' || typeof v === 'function')) {
                var then;
                try { then = v.then; } catch (e) { settle(p, REJECTED, e); return; }
                if (typeof then === 'function') {
                    var called = false;
                    try {
                        then.call(v, function (y) { if (!called) { called = true; resolveWith(p, y); } },
                            function (r) { if (!called) { called = true; settle(p, REJECTED, r); } });
                    } catch (e) { if (!called) { called = true; settle(p, REJECTED, e); } }
                    return;
                }
            }
            settle(p, FULFILLED, v);
        }
        function handle(p, h) {
            if (p._s === PENDING) { p._h.push(h); return; }
            soon(function () {
                var fn = p._s === FULFILLED ? h.ok : h.no;
                if (typeof fn !== 'function') { (p._s === FULFILLED ? h.res : h.rej)(p._v); return; }
                var r;
                try { r = fn(p._v); } catch (e) { h.rej(e); return; }
                h.res(r);
            });
        }
        P.prototype.then = function (ok, no) {
            var self = this;
            return new P(function (res, rej) { handle(self, { ok: ok, no: no, res: res, rej: rej }); });
        };
        P.prototype['catch'] = function (no) { return this.then(null, no); };
        P.prototype['finally'] = function (fn) {
            return this.then(function (v) { return P.resolve(fn()).then(function () { return v; }); },
                function (r) { return P.resolve(fn()).then(function () { throw r; }); });
        };
        P.resolve = function (v) { return v instanceof P ? v : new P(function (res) { res(v); }); };
        P.reject = function (r) { return new P(function (res, rej) { rej(r); }); };
        P.all = function (list) {
            return new P(function (res, rej) {
                var arr = Array.prototype.slice.call(list), left = arr.length, out = new Array(arr.length);
                if (!left) { res(out); return; }
                arr.forEach(function (x, i) { P.resolve(x).then(function (v) { out[i] = v; if (--left === 0) { res(out); } }, rej); });
            });
        };
        P.race = function (list) {
            return new P(function (res, rej) { Array.prototype.slice.call(list).forEach(function (x) { P.resolve(x).then(res, rej); }); });
        };
        return P;
    })(); }
})();
