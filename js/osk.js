/* StremioK's own keyboard (after voverloker's, MIT), part 3 of 3 — the keys on screen. Global namespace: OSK
   A panel of keys opened under a text field (Search's), typing into it without the TV's own
   keyboard: the field never gets the DOM's focus, so the TV's keyboard never opens. The keys are
   ordinary .focusable items whose __go* hooks say where each arrow goes (Focus asks them first):
   along a row and round from its end to its start, up and down to the nearest key. Focus leaving
   the panel (to the field, the results, the top menu) closes it; BACK on a key does too, the text
   kept. Used only when Settings › Appearance › Keyboard is StremioK's (on()). The language key goes
   through the layouts picked there (layouts()); the one last used is remembered (stremiok.osk.layout). */
var OSK = (function () {
    'use strict';

    var STORE_KEY = 'stremiok.osk.layout';
    var KEY_STEP = 60;   // a key's width and the gap after it (css/osk.css), for a row's indent

    // The open keyboard: { o (open's options), panel, text (OSKText), layout (a letter layout's
    // id), page (what's shown: layout, or 'sym'), rows (each row's keys), side (the right column) }
    var _k = null;
    var _listening = false;

    // Settings › Appearance › Keyboard: StremioK's (true) or the TV's (the default).
    function on() { return typeof Stremio !== 'undefined' && Stremio.getPrefs && Stremio.getPrefs().keyboard === 'stremiok'; }
    // The letter layouts on the language key: those picked in Settings, else the interface
    // language's (if it has one) and English.
    function defaults() {
        var lang = (typeof I18N !== 'undefined' && I18N.lang) ? I18N.lang() : 'en', own = OSKLayouts.forLang(lang);
        return own && own !== 'en' ? [own, 'en'] : ['en'];
    }
    function layouts() {
        var picked = (typeof Stremio !== 'undefined' && Stremio.getPrefs) ? Stremio.getPrefs().oskLayouts : null;
        var ok = (picked || []).filter(function (id) { var d = OSKLayouts.get(id); return d && !d.symbols; });
        return ok.length ? ok : defaults();
    }
    // The letter layout to start with: the last one used (if still picked), else the first picked.
    function startLayout() {
        var saved = U.store.get(STORE_KEY, ''), list = layouts();
        return list.indexOf(saved) !== -1 ? saved : list[0];
    }

    // o: { field (the <input> it types into), after (the node the panel goes after), host
    // (optional: marked .osk-on while open, for the page's own layout), onChange(text),
    // onSubmit(query), down() (optional: where DOWN from the bottom row goes, or nothing),
    // cls (the panel's own class: Discover's floats over its grid), go (the last key's name:
    // Search, or Confirm for a setting's words), extra (keys of their own on the bottom row, a
    // comma for a list of words),
    // onLeave(node) (optional: focus went to node, the panel closed) }
    function open(o) {
        if (_k) { close(); }
        listen();
        var panel = U.el('div', 'osk' + (o.cls ? ' ' + o.cls : ''));
        o.after.parentNode.insertBefore(panel, o.after.nextSibling);
        if (o.host) { o.host.classList.add('osk-on'); }
        o.field.classList.add('osk-open');
        var layout = startLayout();
        _k = { o: o, panel: panel, text: OSKText.create(o.field.value), layout: layout, page: layout, rows: [], side: [] };
        draw(null);
    }

    function close() {
        if (!_k) { return; }
        var k = _k;
        _k = null;
        if (k.panel.parentNode) { k.panel.parentNode.removeChild(k.panel); }
        if (k.o.host) { k.o.host.classList.remove('osk-on'); k.o.host.classList.remove('osk-tall-on'); }
        k.o.field.classList.remove('osk-open');
    }

    function isOpen() { return !!_k; }
    function onKey() { return !!_k && _k.panel.contains(Focus.current()); }

    // BACK on a key: the panel closed, focus on the field, the text kept. False when it isn't ours.
    function back() {
        if (!onKey()) { return false; }
        Focus.setFocus(_k.o.field);   // (focus leaving the panel closes it: listen)
        return true;
    }
    // A number key on the remote, on a key: typed. False when it isn't ours.
    function digit(n) {
        if (!onKey()) { return false; }
        type('' + n);
        return true;
    }

    // Focus anywhere outside the open panel closes it.
    function listen() {
        if (_listening) { return; }
        _listening = true;
        Focus.onFocus(function (node) {
            if (!_k || _k.panel.contains(node)) { return; }
            var leave = _k.o.onLeave;
            close();
            if (leave) { leave(node); }
        });
    }

    function changed() {
        _k.o.field.value = _k.text.value;
        if (_k.o.onChange) { _k.o.onChange(_k.text.value); }
    }
    // (compose: the layout's own joining of what's typed, Korean's)
    function type(s, compose) { if (compose) { _k.text.set(compose(_k.text.value, s)); } else { _k.text.insert(s); } changed(); }
    function submit() {
        var k = _k, q = k.text.query();
        Focus.setFocus(k.o.field);   // (closes the panel; results arriving take focus from the field)
        if (k.o.onSubmit) { k.o.onSubmit(q); }
    }

    function key(label, cls, fn) {
        var n = U.el('div', 'osk-key focusable' + (cls ? ' ' + cls : ''), label);
        n.__onselect = fn;
        return n;
    }

    // Draw the keys of the page shown; focus goes to `want` (a function picking a key from the
    // new rows/side), else the first key.
    function draw(want) {
        var k = _k, panel = k.panel;
        U.clear(panel);
        var main = U.el('div', 'osk-main'), side = U.el('div', 'osk-side');
        var def = OSKLayouts.get(k.page);
        k.rows = [];
        for (var r = 0; r < OSKLayouts.rowCount(k.page); r++) {
            var row = U.el('div', 'osk-row'), list = [];
            row.style.paddingLeft = Math.round(((def.offsets && def.offsets[r]) || 0) * KEY_STEP) + 'px';
            OSKLayouts.keys(k.page, r).forEach(function (ch) {
                var n = key(ch, '', function () { type(OSKLayouts.typed(k.page, ch), def.compose); });
                row.appendChild(n); list.push(n);
            });
            main.appendChild(row); k.rows.push(list);
        }
        // the bottom row: Space (drawn as a space bar: no words to translate), Clear
        var last = U.el('div', 'osk-row');
        var space = key('', 'osk-wide osk-space', function () { k.text.space(); changed(); });
        space.appendChild(U.el('span', 'osk-space-bar'));
        var clear = key(U.t('Clear'), 'osk-wide osk-fn', function () { k.text.clear(); changed(); });
        var bottom = [space];
        ('' + (k.o.extra || '')).split('').forEach(function (ch) { bottom.push(key(ch, '', function () { type(ch === ',' ? ', ' : ch); })); });   // (a list's comma: a space after it)
        bottom.push(clear);
        bottom.forEach(function (n) { last.appendChild(n); });
        if (bottom.length > 2) { space.classList.add('osk-space-short'); }
        main.appendChild(last); k.rows.push(bottom);
        // the right column: erase, digits ⇄ letters, the next language, Search
        var letters = OSKLayouts.get(k.layout), list = layouts(), nextId = OSKLayouts.next(k.layout, list);
        var sideKeys = [
            key('←', 'osk-fn osk-erase', function () { if (def.erase) { k.text.set(def.erase(k.text.value)); } else { k.text.backspace(); } changed(); }),
            key(k.page === 'sym' ? (letters.abc || letters.label) : OSKLayouts.get('sym').label, 'osk-fn osk-page', function () {
                k.page = k.page === 'sym' ? k.layout : 'sym';
                draw(function () { return k.side[1]; });
            }),
            key(OSKLayouts.get(nextId).label, 'osk-fn osk-lang' + (nextId === k.layout ? ' osk-one' : ''), function () {
                if (nextId === k.layout) { U.toast(U.t('More keyboard layouts: Settings › Appearance › Keyboard layouts'), 3000); return; }
                k.layout = nextId;
                k.page = k.layout;
                U.store.set(STORE_KEY, k.layout);
                draw(function () { return k.side[2]; });
            }),
            key(k.o.go || U.t('Search'), 'osk-fn osk-go', submit)
        ];
        sideKeys.forEach(function (n) { var row = U.el('div', 'osk-row'); row.appendChild(n); side.appendChild(row); });
        // (a layout with a fourth row of letters: the side keys spread over the taller panel)
        side.style.paddingTop = Math.max(0, k.rows.length - sideKeys.length) * 52 + 'px';
        var tall = k.rows.length > sideKeys.length;
        panel.classList[tall ? 'add' : 'remove']('osk-tall');
        if (k.o.host) { k.o.host.classList[tall ? 'add' : 'remove']('osk-tall-on'); }
        k.side = sideKeys;
        panel.appendChild(main); panel.appendChild(side);
        hooks(k);
        Focus.setFocus((want && want()) || k.rows[0][0]);
    }

    // The key in `list` nearest across to `from` (by their middles).
    function nearest(list, from) {
        var r = from.getBoundingClientRect(), x = r.left + r.width / 2, best = null, bd = Infinity;
        for (var i = 0; i < list.length; i++) {
            var b = list[i].getBoundingClientRect(), d = Math.abs(b.left + b.width / 2 - x);
            if (d < bd) { bd = d; best = list[i]; }
        }
        return best;
    }

    // Where each arrow goes from each key: a row goes round through its right-column key (four
    // of those; with five rows, the top two share the first); UP from the top row to the field,
    // DOWN from the bottom one to o.down() (or stays).
    function hooks(k) {
        var R = k.rows.length, S = k.side.length;
        function sideOf(r) { return k.side[Math.max(0, r - (R - S))]; }
        function rowOf(si) { return si + (R - S); }   // (the row a side key goes LEFT into)
        k.rows.forEach(function (keys, r) {
            var seq = keys.concat([sideOf(r)]);
            seq.forEach(function (n, i) {
                if (i === seq.length - 1) { return; }   // (the side keys: below)
                n.__goLEFT = function () { return seq[(i - 1 + seq.length) % seq.length]; };
                n.__goRIGHT = function () { return seq[i + 1]; };
                n.__goUP = function () { return r === 0 ? k.o.field : nearest(k.rows[r - 1], n); };
                n.__goDOWN = function () { return r === R - 1 ? ((k.o.down && k.o.down()) || false) : nearest(k.rows[r + 1], n); };
            });
        });
        k.side.forEach(function (n, si) {
            var row = k.rows[rowOf(si)];
            n.__goLEFT = function () { return row[row.length - 1]; };
            n.__goRIGHT = function () { return row[0]; };
            n.__goUP = function () { return si === 0 ? k.o.field : k.side[si - 1]; };
            n.__goDOWN = function () { return si === S - 1 ? ((k.o.down && k.o.down()) || false) : k.side[si + 1]; };
        });
    }

    return { open: open, close: close, isOpen: isOpen, back: back, digit: digit, on: on, layouts: layouts, defaults: defaults };
})();
