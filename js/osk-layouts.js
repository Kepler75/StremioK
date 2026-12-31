/* StremioK's own keyboard (after voverloker's, MIT), part 2 of 3 — the layouts, as data.
   Global namespace: OSKLayouts
   A layout: { label (its name on the language key), abc (a letter layout's name on the key back
   from the digits page), name (in Settings), rows (strings, a character a key; up to 12 a row),
   offsets (each row's indent, in key widths), insert (optional: a key's character -> what it
   types), rtl (written right to left), compose / erase (optional: what a key or ← makes of the
   text so far: Korean's letters joined into syllables) }. A Latin language's own letters are a row of their own above QWERTY. 'sym' is the
   digits and symbols page, reached from any of them. Layouts are named by the interface
   language they go with (js/i18n.js: pt-BR's is pt). */
var OSKLayouts = (function () {
    'use strict';

    var L = {}, ORDER = [];

    function add(id, def) {
        L[id] = def;
        if (!def.symbols && ORDER.indexOf(id) === -1) { ORDER.push(id); }
    }
    function get(id) { return L[id] || null; }
    // Every letter layout, in Settings' order.
    function letters() { return ORDER.slice(); }
    // The letter layout after `id` among `list` (the ones picked in Settings; back to the first after the last).
    function next(id, list) { list = list && list.length ? list : ORDER; var i = list.indexOf(id); return list[(i + 1) % list.length]; }
    // A key's characters: one a key (every character here is a single UTF-16 unit).
    function keys(id, row) { var d = L[id]; return d && d.rows[row] ? d.rows[row].split('') : []; }
    function rowCount(id) { var d = L[id]; return d ? d.rows.length : 0; }
    // What a key types: lower case (searches ignore case), or the layout's own choice.
    function typed(id, ch) {
        var d = L[id];
        if (d && d.insert && d.insert[ch] !== undefined) { return d.insert[ch]; }
        return d && d.symbols ? ch : ch.toLowerCase();
    }
    // The layout that goes with an interface language (or nothing: Hindi, Japanese and Chinese
    // keep to English here; the TV's keyboard has theirs).
    function forLang(code) { var id = ('' + (code || '')).split('-')[0]; return L[id] && !L[id].symbols ? id : null; }

    // Hangul: jamo typed one by one, joined into syllables (U+AC00 + (initial × 21 + vowel) × 28 + final).
    var Hangul = (function () {
        var L = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', V = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
        var T = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
        var VV = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
        var TT = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
        function pairOf(map, v) { for (var k in map) { if (map.hasOwnProperty(k) && map[k] === v) { return k; } } return null; }
        function make(l, v, t) { return String.fromCharCode(0xAC00 + (l * 21 + v) * 28 + t); }
        function split(c) {   // a syllable's { l, v, t } (indexes), or null
            var n = c ? c.charCodeAt(0) - 0xAC00 : -1;
            return n >= 0 && n < 11172 ? { l: Math.floor(n / 588), v: Math.floor((n % 588) / 28), t: n % 28 } : null;
        }
        function add(text, j) {
            var last = text.slice(-1), head = text.slice(0, -1), s = split(last);
            if (V.indexOf(j) === -1) {   // a consonant: the last syllable's final, if it can be
                if (s && !s.t && T.indexOf(j) > 0) { return head + make(s.l, s.v, T.indexOf(j)); }
                if (s && s.t && TT[T[s.t] + j]) { return head + make(s.l, s.v, T.indexOf(TT[T[s.t] + j])); }
                return text + j;
            }
            if (L.indexOf(last) !== -1 && last) { return head + make(L.indexOf(last), V.indexOf(j), 0); }   // (ㄱ ㅏ: 가)
            if (s && !s.t && VV[V.charAt(s.v) + j]) { return head + make(s.l, V.indexOf(VV[V.charAt(s.v) + j]), 0); }
            if (s && s.t) {   // the final moves on to start the next syllable (각 ㅏ: 가가; 값 ㅏ: 갑사)
                var two = pairOf(TT, T[s.t]), keep = two ? T.indexOf(two.charAt(0)) : 0, move = two ? two.charAt(1) : T[s.t];
                if (L.indexOf(move) !== -1) { return head + make(s.l, s.v, keep) + make(L.indexOf(move), V.indexOf(j), 0); }
            }
            return text + j;
        }
        function erase(text) {   // one letter of the last syllable back
            var last = text.slice(-1), head = text.slice(0, -1), s = split(last);
            if (!s) { return head; }
            if (s.t) { var two = pairOf(TT, T[s.t]); return head + make(s.l, s.v, two ? T.indexOf(two.charAt(0)) : 0); }
            var vv = pairOf(VV, V.charAt(s.v));
            return head + (vv ? make(s.l, V.indexOf(vv.charAt(0)), 0) : L.charAt(s.l));
        }
        return { add: add, erase: erase };
    })();

    var QWERTY = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM\'-'], Q_OFF = [0, 0.25, 0.75];
    function latin(id, label, name, own, insert) {
        add(id, { label: label, abc: 'ABC', name: name, rows: [own].concat(QWERTY), offsets: [0].concat(Q_OFF), insert: insert });
    }

    add('en', { label: 'EN', abc: 'ABC', name: 'English', rows: QWERTY, offsets: Q_OFF });
    // Ukrainian ЙЦУКЕН (Ґ at the end of the middle row). Its apostrophe key shows ʼ and types
    // the plain ' that titles and addons' searches use.
    add('uk', { label: 'UA', abc: 'АБВ', name: 'Українська', rows: ['ЙЦУКЕНГШЩЗХЇ', 'ФІВАПРОЛДЖЄҐ', 'ЯЧСМИТЬБЮʼ'], offsets: [0, 0.25, 0.75],
        insert: { 'ʼ': '\'' } });
    add('ru', { label: 'RU', abc: 'АБВ', name: 'Русский', rows: ['ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ'], offsets: [0, 0.25, 0.75] });
    latin('de', 'DE', 'Deutsch', 'ÄÖÜß');
    latin('es', 'ES', 'Español', 'ÑÁÉÍÓÚÜ');
    latin('ca', 'CA', 'Català', 'ÇÀÈÉÍÏÒÓÚÜ·');
    latin('fr', 'FR', 'Français', 'ÉÈÊÀÂÇÔÛÙËÏŒ');
    latin('it', 'IT', 'Italiano', 'ÀÈÉÌÒÙ');
    latin('pt', 'PT', 'Português', 'ÃÕÁÂÉÊÍÓÚÇÀ');
    latin('fi', 'FI', 'Suomi', 'ÄÖÅ');
    latin('pl', 'PL', 'Polski', 'ĄĆĘŁŃÓŚŹŻ');
    // Turkish: dotted İ types i (not i + a combining dot), dotless ı shown as it is.
    latin('tr', 'TR', 'Türkçe', 'ÇĞİıÖŞÜ', { 'İ': 'i' });
    // Greek: its own letters, and the accented vowels above them; final ς as it's typed.
    add('el', { label: 'ΕΛ', abc: 'ΑΒΓ', name: 'Ελληνικά', rows: ['ΆΈΉΊΌΎΏΪΫ', 'ςΕΡΤΥΘΙΟΠ', 'ΑΣΔΦΓΗΞΚΛ', 'ΖΧΨΩΒΝΜ'], offsets: [0, 0, 0.25, 0.75] });
    // Hebrew (SI-1452's letters, final forms where they are on it) and Arabic (its usual layout;
    // alef with hamza or madda on a row above): written right to left (the field's dir="auto").
    add('he', { label: 'עב', abc: 'אבג', name: 'עברית', rtl: true, rows: ['קראטוןםפ', 'שדגכעיחלךף', 'זסבהנמצתץ'], offsets: [0.5, 0.25, 0.75] });
    add('ar', { label: 'ع', abc: 'أبت', name: 'العربية', rtl: true, rows: ['أإآ', 'ضصثقفغعهخحجد', 'شسيبلاتنمكط', 'ئءؤرىةوزظذ'], offsets: [0, 0, 0.25, 0.75] });
    // Korean (두벌식, the double consonants and ㅒ ㅖ on a row above): its letters joined into
    // syllables as they're typed (가 from ㄱ ㅏ), and ← takes back one letter of the last.
    add('ko', { label: '한', abc: '가나다', name: '한국어', rows: ['ㅃㅉㄸㄲㅆㅒㅖ', 'ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ', 'ㅁㄴㅇㄹㅎㅗㅓㅏㅣ', 'ㅋㅌㅊㅍㅠㅜㅡ'], offsets: [0, 0, 0.25, 0.75],
        compose: function (text, ch) { return Hangul.add(text, ch); }, erase: function (text) { return Hangul.erase(text); } });
    add('sym', { label: '&123', symbols: true, rows: ['1234567890', '-\':!?&().,', '#+/"@%_|'], offsets: [0, 0.25, 0.5] });

    return { Hangul: Hangul, add: add, get: get, next: next, letters: letters, keys: keys, rowCount: rowCount, typed: typed, forLang: forLang };
})();
