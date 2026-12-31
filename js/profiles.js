/* Profiles: who's watching. Global namespace: Profiles
   Each profile keeps its own addons, settings, progress, watched marks, history and sign-ins
   (Trakt, a Stremio account, media servers) and IPTV playlists; what's the TV's — USB drives and
   network folders, plugins, API keys, the streaming server, what the TV plays, Diagnostics —
   every profile shares (TV below). A profile can have a PIN, and be a Kids profile with an age
   limit (view-detail.js ageGate).
   - Kept as one list (stremiok.profiles, the TV's): each profile's id, name, color and slot.
   - A profile's saved state is StremioK's usual keys under its slot: the first profile's are the
     names StremioK has always used (stremiok.progress), another's carry its slot
     (stremiok.p2.progress). With one profile nothing changes, nothing is moved, and an older
     StremioK still finds its data.
   - U.store and U.bigStore turn each key into the active profile's (key()): the rest of
     StremioK keeps its key names. The active profile is the one StremioK started in: switching
     starts StremioK again.
   Loaded before everything else (it reads the TV's storage itself); nothing here needs U. */
var Profiles = (function () {
    'use strict';
    var KEY = 'stremiok.profiles', MAX = 5, SLOTS = ['', 'p2', 'p3', 'p4', 'p5'];
    // The TV's own (every profile shares them): stremiok.<name>, or its own keys under <name>.
    var TV = ['profiles', 'manifests', 'discoverempty', 'tmdbproviders', 'integrations', 'server', 'dlclient', 'formats', 'resblock',
        'appshortcuts', 'appsallowed', 'bigdb', 'importurl', 'aspects',
        'iptv.every', 'iptv.size', 'iptv.measured', 'liveformat', 'livefix', 'local.index', 'local.indexes', 'local.matches',
        'local.fixes', 'local.matching', 'local.hidden', 'netfolders', 'plugins', 'plugins.atOnce', 'downloads', 'homesnap', 'homecache',
        'homepreview', 'session', 'lastlog', 'startup', 'latest', 'ratings', 'localDetails', 'homeassistant'];   // (plugins.atOnce: how many plugins run at once, the TV's memory)   // (ratings: titles' age ratings from TMDB, js/stremio.js ageRating; localDetails: their names and synopses in a language, keyed by it)   // (latest: the newest StremioK on npm, Settings › About — the TV's)
    var TV_PREFIX = ['iptv.cache.', 'local.index.', 'plugins.code.', 'upd.'];   // (upd.: in-place updates, the TV's: index.html's boot reads them before any profile)   // (a playlist's channels by its id: a copy of it in two profiles shares them)
    // A profile's own IPTV (2.4.15: each its own playlists, the TV's before): what's copied into
    // every other profile once, from the first profile's (where the TV's always were), so no one's
    // playlists go missing.
    var IPTV_OWN = ['iptv.playlists', 'iptv.stalkerall', 'iptv.stalkerkeep', 'iptv.tidy', 'iptv.extraguides', 'iptv.guidenames', 'iptv.last', 'xtvod.cats', 'stvod.cats'];
    var SLOT_KEY = /^stremiok\.(p[2-9])\./;   // (a profile's own key, other than the first's)
    var COLORS = ['indigo', 'teal', 'orange', 'pink', 'green', 'red', 'purple', 'amber'];

    function valid(d) {
        if (!d || typeof d !== 'object' || !Array.isArray(d.list) || !d.list.length || d.list.length > MAX) { return false; }
        var seen = {};
        return d.list.every(function (p) {
            var ok = p && typeof p.id === 'string' && /^[a-z0-9]{2,12}$/.test(p.id) && typeof p.name === 'string' && SLOTS.indexOf(p.slot) !== -1 && !seen['s' + p.slot] && !seen['i' + p.id];
            if (ok) { seen['s' + p.slot] = 1; seen['i' + p.id] = 1; }
            return ok;
        });
    }
    function read() {
        try { var d = JSON.parse(window.localStorage.getItem(KEY) || 'null'); return valid(d) ? d : null; } catch (e) { return null; }
    }
    var _data = read();
    // When StremioK opens (Settings › Profiles): ask (the default), the last profile used, or one
    // profile always (_data.start, with ask off) — except right after a switch (see setActive).
    function recentSwitch() { var at = _data && +_data.switched, now = Date.now(); return !!at && at <= now && now - at < 60000; }
    if (_data && _data.ask === false && _data.start && _data.start !== _data.active && !recentSwitch()) {
        for (var s0 = 0; s0 < _data.list.length; s0++) { if (_data.list[s0].id === _data.start) { _data.active = _data.start; save(); break; } }   // (save: hoisted, below)
    }
    function active() {
        if (!_data) { return null; }
        for (var i = 0; i < _data.list.length; i++) { if (_data.list[i].id === _data.active) { return _data.list[i]; } }
        return _data.list[0];
    }
    var _slot = (active() || { slot: '' }).slot;   // (fixed for this run: switching starts StremioK again)
    if (_data && !_data.iptvOwn) {
        _data.list.forEach(function (p) {
            if (!p.slot) { return; }
            IPTV_OWN.forEach(function (k) {
                try {
                    var v = window.localStorage.getItem('stremiok.' + k), to = 'stremiok.' + p.slot + '.' + k;
                    if (v !== null && window.localStorage.getItem(to) === null) { window.localStorage.setItem(to, v); }
                } catch (e) {}
            });
        });
        _data.iptvOwn = 1; save();
    }

    // A key of StremioK's: the TV's own, or a profile's.
    function isTv(k) {
        k = '' + k;
        if (k.indexOf('stremiok.') !== 0) { return true; }   // (not StremioK's: left alone)
        var n = k.slice(9);
        if (TV.indexOf(n) !== -1) { return true; }
        for (var i = 0; i < TV_PREFIX.length; i++) { if (n.indexOf(TV_PREFIX[i]) === 0) { return true; } }
        return false;
    }
    // The key as kept for the active profile: the TV's as it is; a profile's under its slot (none
    // for the first profile). A key already under a slot is left as it is.
    function key(k) {
        k = '' + k;
        if (!_slot || SLOT_KEY.test(k) || isTv(k)) { return k; }
        return 'stremiok.' + _slot + '.' + k.slice(9);
    }
    function keyFor(slot, k) {
        k = '' + k;
        if (!slot || isTv(k)) { return k; }
        return 'stremiok.' + slot + '.' + k.slice(9);
    }
    // Whose a kept key is: the slot of the profile it belongs to ('' the first's), or null (the TV's).
    function slotOf(physical) {
        var m = SLOT_KEY.exec('' + physical);
        if (m) { return m[1]; }
        return isTv(physical) ? null : '';
    }
    function pub(p) { return { id: p.id, name: p.name, color: p.color, slot: p.slot, at: p.at, pic: picOf(p), pin: !!pinOf(p), kids: kidsOf(p), unrated: p.unrated === 'allow' ? 'allow' : 'block' }; }
    function list() { return _data ? _data.list.map(pub) : []; }

    // ---- PIN and Kids (Settings › Profiles › a profile) ----
    // A PIN: 4 digits, kept only as a hash of them with the profile's id (it keeps the kids out of
    // a profile, it isn't a safe: the TV's storage can be read). Asked to start in the profile.
    // Kids: an age limit (KIDS_AGES); titles rated above it (and, unless allowed, ones with no
    // rating) aren't played there without a grown-up's PIN, and its Settings ask for one.
    var KIDS_AGES = [7, 10, 13, 16];
    function pinHash(id, pin) {
        var t = 'stremiok-pin:' + id + ':' + pin, h = 0x811c9dc5;
        for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
        return ('0000000' + h.toString(16)).slice(-8);
    }
    function pinOf(p) { return p && typeof p.pin === 'string' && /^[0-9a-f]{8}$/.test(p.pin) ? p.pin : ''; }
    function kidsOf(p) { return p && KIDS_AGES.indexOf(+p.kids) !== -1 ? +p.kids : 0; }
    function goodPin(pin) { return /^\d{4}$/.test('' + pin); }
    function setPin(id, pin) {
        var p = find(id);
        if (!p || (pin && !goodPin(pin))) { return false; }
        if (pin) { p.pin = pinHash(p.id, '' + pin); } else { delete p.pin; }
        return save();
    }
    function checkPin(id, pin) { var p = find(id); return !!(p && pinOf(p) && goodPin(pin) && pinOf(p) === pinHash(p.id, '' + pin)); }
    function hasPin(id) { return !!pinOf(find(id)); }
    function setKids(id, age) {
        var p = find(id);
        if (!p) { return false; }
        if (KIDS_AGES.indexOf(+age) !== -1) { p.kids = +age; } else { delete p.kids; delete p.unrated; }
        return save();
    }
    function setUnrated(id, v) { var p = find(id); if (!p) { return false; } if (v === 'allow') { p.unrated = 'allow'; } else { delete p.unrated; } return save(); }
    // A grown-up: a profile that isn't a Kids one, with a PIN. grownUpPin(pin, but): one of theirs
    // (but: not that profile's — a forgotten PIN cleared with another grown-up's).
    function grownUps() { return _data ? _data.list.filter(function (p) { return !kidsOf(p) && pinOf(p); }) : []; }
    function grownUpPin(pin, but) { return grownUps().some(function (p) { return p.id !== but && checkPin(p.id, pin); }); }
    // The parental PIN (one for the TV, Settings › Profiles): what a Kids profile's limits answer to —
    // a title over the limit opened, its Settings, any change to a Kids profile. Kept as a hash too.
    function parentalHash(pin) { return pinHash('parental', pin); }
    function hasParental() { return !!(_data && typeof _data.parental === 'string' && /^[0-9a-f]{8}$/.test(_data.parental)); }
    function checkParental(pin) { return hasParental() && goodPin(pin) && _data.parental === parentalHash('' + pin); }
    function setParental(pin) {
        if (!_data || (pin && !goodPin(pin))) { return false; }
        if (pin) { _data.parental = parentalHash('' + pin); } else { delete _data.parental; }
        return save();
    }
    // Who may change a profile's PIN, delete it: its own PIN, the parental PIN, or another
    // grown-up's (a forgotten PIN).
    function canManage(id, pin) { return checkPin(id, pin) || checkParental(pin) || grownUpPin(pin, id); }
    // The value of a profile's own key in every other profile (IPTV: a playlist another profile
    // still has keeps its channels).
    function inOthers(k) {
        var out = [];
        if (!_data) { return out; }
        _data.list.forEach(function (p) {
            if (p.slot === _slot) { return; }
            try { var v = window.localStorage.getItem(keyFor(p.slot, k)); if (v !== null) { out.push(JSON.parse(v)); } } catch (e) {}
        });
        return out;
    }
    // A profile's picture (Settings › Profiles › Picture): a small JPEG as a data: link (made
    // PIC_PX square by the app or the phone), PIC_MAX characters at most; '' none.
    var PIC_MAX = 120000;
    function picOf(p) { return p && typeof p.pic === 'string' && p.pic.length <= PIC_MAX && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(p.pic) ? p.pic : ''; }
    function setPic(id, pic) {
        var p = find(id);
        if (!p) { return false; }
        if (pic) { if (!picOf({ pic: pic })) { return false; } p.pic = pic; } else { delete p.pic; }
        return save();
    }

    // ---- changing the list (Settings › Profiles, the picker) ----
    function save() { try { window.localStorage.setItem(KEY, JSON.stringify(_data)); return true; } catch (e) { return false; } }
    function newId() {
        var s = '', used = _data ? _data.list.map(function (p) { return p.id; }) : [];
        do { s = ''; while (s.length < 6) { s += Math.floor(Math.random() * 36).toString(36); } } while (used.indexOf(s) !== -1);   // (an id only: not a secret)
        return s;
    }
    // The list made the first time a second profile is added: the profile StremioK has always
    // run as becomes the first (firstName), in the slot it always had.
    function ensure(firstName) {
        if (_data) { return; }
        _data = { v: 1, active: '', ask: true, list: [{ id: newId(), slot: '', name: firstName, color: COLORS[0], at: Date.now() }] };
        _data.active = _data.list[0].id;
    }
    function find(id) { return _data ? _data.list.filter(function (p) { return p.id === id; })[0] || null : null; }
    function cleanName(n) { return ('' + (n || '')).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24); }
    // A new profile (MAX at most), in the first free slot: its entry, or null (full).
    function add(name, color, firstName) {
        ensure(firstName);
        if (_data.list.length >= MAX) { return null; }
        var taken = _data.list.map(function (p) { return p.slot; }), slot = SLOTS.filter(function (x) { return taken.indexOf(x) === -1; })[0];
        var p = { id: newId(), slot: slot, name: cleanName(name) || 'Profile', color: COLORS.indexOf(color) !== -1 ? color : COLORS[_data.list.length % COLORS.length], at: Date.now() };
        _data.list.push(p);
        save();
        return { id: p.id, name: p.name, color: p.color, slot: p.slot };
    }
    function rename(id, name) { var p = find(id); if (p && cleanName(name)) { p.name = cleanName(name); save(); } }
    function recolor(id, color) { var p = find(id); if (p && COLORS.indexOf(color) !== -1) { p.color = color; save(); } }
    function setAsk(on) { if (_data) { _data.ask = !!on; delete _data.start; save(); } }
    // 'ask' | 'last' | a profile's id.
    function startChoice() { if (!_data || _data.ask !== false) { return 'ask'; } return (_data.start && find(_data.start)) ? _data.start : 'last'; }
    function setStart(v) {
        if (!_data) { return; }
        if (v === 'ask') { _data.ask = true; delete _data.start; } else if (v === 'last' || !find(v)) { _data.ask = false; delete _data.start; } else { _data.ask = false; _data.start = v; }
        save();
    }
    // The profile StremioK starts in next time (switching: then started again, see setActive's caller).
    // switched: chosen just now (a switch, which restarts StremioK): the restart doesn't ask
    // "Who's watching?" again (justSwitched, read once, within a minute).
    function setActive(id, switched) { if (find(id)) { _data.active = id; if (switched) { _data.switched = Date.now(); } else { delete _data.switched; } save(); } }
    function justSwitched() {
        if (!_data || !_data.switched) { return false; }
        var was = recentSwitch();
        delete _data.switched; save();
        return was;
    }
    // A profile's own keys in the settings storage: [physical key].
    function keysOf(slot) {
        var out = [];
        try {
            var ls = window.localStorage;
            for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && slotOf(k) === slot && k !== KEY) { out.push(k); } }
        } catch (e) {}
        return out;
    }
    // What a new profile copies from the one it's made from, when asked to: its addons and their
    // order, its settings and its media server sign-ins (not its history, nor its Trakt or Stremio
    // account, nor a server's device id).
    var COPY = ['addons', 'addonsoff', 'addonorigin', 'aiomanager', 'feeds', 'searchfeeds', 'sourcefeeds', 'ranking', 'youtube', 'prefs',
        'subcfg', 'audiocfg', 'playercfg', 'jellyfin.servers', 'jellyfin.libs', 'plex.servers', 'plex.libs'].concat(IPTV_OWN.filter(function (k) { return k !== 'iptv.last'; }));
    function copyInto(toSlot, fromSlot) {
        var n = 0;
        COPY.forEach(function (k) {
            try {
                var v = window.localStorage.getItem(keyFor(fromSlot, 'stremiok.' + k));
                if (v !== null) { window.localStorage.setItem(keyFor(toSlot, 'stremiok.' + k), v); n++; }
            } catch (e) {}
        });
        return n;
    }
    // A profile gone: removed from the list, and everything it kept with it (the settings storage
    // here; the TV's database through bigRemove(physical key), StremioK's own). Never the active
    // one, nor the last.
    var BIG = ['trakt.watched', 'media.watched', 'stremio.items'];
    function remove(id, bigRemove) {
        var p = find(id);
        if (!p || p.id === _data.active || _data.list.length < 2) { return false; }
        keysOf(p.slot).forEach(function (k) { try { window.localStorage.removeItem(k); } catch (e) {} });
        if (bigRemove) { BIG.forEach(function (k) { bigRemove(keyFor(p.slot, 'stremiok.' + k)); }); }
        _data.list = _data.list.filter(function (x) { return x.id !== id; });
        if (_data.start === id) { delete _data.start; }   // (opened in: then the last one used)
        save();
        return true;
    }

    return {
        KEY: KEY, MAX: MAX, COLORS: COLORS,
        key: key, keyFor: keyFor, isTv: isTv, slotOf: slotOf,
        slot: function () { return _slot; },
        list: list,
        active: function () { var a = active(); return a ? pub(a) : null; },
        KIDS_AGES: KIDS_AGES, setPin: setPin, checkPin: checkPin, hasPin: hasPin, setKids: setKids, setUnrated: setUnrated,
        hasGrownUps: function () { return grownUps().length > 0; }, grownUpPin: grownUpPin,
        hasParental: hasParental, checkParental: checkParental, setParental: setParental, canManage: canManage,
        anyKids: function () { return !!(_data && _data.list.some(function (p) { return kidsOf(p); })); }, inOthers: inOthers, IPTV_OWN: IPTV_OWN,
        kids: function () { return kidsOf(active()); },
        count: function () { return _data ? _data.list.length : 1; },
        justSwitched: justSwitched,
        ask: function () { return !!(_data && _data.list.length > 1 && _data.ask !== false); },
        askSetting: function () { return !_data || _data.ask !== false; },
        ensure: function (firstName) { ensure(firstName); save(); }, add: add, rename: rename, recolor: recolor, setPic: setPic, setAsk: setAsk, startChoice: startChoice, setStart: setStart, setActive: setActive, remove: remove, copyInto: copyInto, keysOf: keysOf, COPY: COPY,
        __data: function () { return _data; }, __reload: function () { _data = read(); _slot = (active() || { slot: '' }).slot; }
    };
})();
