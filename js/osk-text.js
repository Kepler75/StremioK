/* StremioK's own keyboard (after voverloker's, MIT), part 1 of 3 — the text being typed, without any DOM (so it can be
   tested on its own). Global namespace: OSKText
   Typing only ever adds at the end and erases from the end: a remote has no cursor keys to
   spare, and a search is short. */
var OSKText = (function () {
    'use strict';

    var MAX = 120;   // (a search, not an essay: longer is pasted from the phone)

    // A text, starting as `value` (cut to `max` characters).
    function create(value, max) {
        var t = { value: '', max: max > 0 ? max : MAX };
        t.set = function (v) { t.value = ('' + (v === null || v === undefined ? '' : v)).slice(0, t.max); return t.value; };
        t.insert = function (s) { return s ? t.set(t.value + s) : t.value; };
        // A space: never at the start, never two in a row (they'd only make a search miss).
        t.space = function () { return (!t.value || t.value.charAt(t.value.length - 1) === ' ') ? t.value : t.insert(' '); };
        t.backspace = function () { return t.set(t.value.slice(0, -1)); };
        t.clear = function () { return t.set(''); };
        // What's searched for: the text without spaces at either end.
        t.query = function () { return t.value.replace(/^\s+|\s+$/g, ''); };
        t.set(value);
        return t;
    }

    return { create: create, MAX: MAX };
})();
