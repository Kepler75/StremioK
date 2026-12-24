/* Home Assistant over MQTT (Settings › Content › Integrations › Home Assistant).
   Phase 1: what StremioK is doing, for Home Assistant to show. StremioK's service keeps the
   connection to the MQTT broker (service/index.js haControl: one device with its sensors and
   poster picture, Home Assistant's discovery, online / offline); this side keeps the settings
   (the TV's own, every profile's) and tells the service what's on: every few seconds it looks,
   and sends it when it changed (while playing: its position every 15 s too, and anyway every
   30 s, or the service takes StremioK to be closed). Not in a desktop browser (no service).
   Phase 2 (Accept commands, off by default): Home Assistant's buttons (the remote's keys), the
   playing video's audio track and subtitle language, Go to (a Home tab, Search, Discover,
   Settings), and Open (a search; a link only with Play
   links on, never in a Kids profile). The service keeps them (StremioK brought forward if it's
   hidden or closed); this side waits for them (/ha { op: 'wait' }, held open by the service).
   ES5 only. */
var HomeAssistant = (function () {
    'use strict';
    var ICON = 'https://cdn.jsdelivr.net/npm/stremiok/icon.png';
    var KEY = 'stremiok.homeassistant', LOOK_MS = 3000, POSITION_MS = 15000, ALIVE_MS = 30000, RETRY_MS = 30000;
    var _sent = '', _sentAt = 0, _posAt = 0, _timer = null, _configured = false, _status = null, _busy = false, _failAt = 0, _onStatus = null, _waiting = false, _waitGen = 0, _busyAt = 0, _waitAt = 0, _lookGen = 0;

    function cfg() {
        var c = U.store.get(KEY, null);
        if (!c || typeof c !== 'object') { c = {}; }
        if (!/^[a-z0-9]{8}$/.test(c.id || '')) {   // (this TV's own: its topics and its device in Home Assistant)
            var id = ''; for (var i = 0; i < 8; i++) { id += 'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36)); }
            c.id = id; U.store.set(KEY, c);
        }
        return { on: !!c.on, host: c.host || '', port: +c.port || 1883, user: c.user || '', pass: c.pass || '', name: c.name || 'StremioK', id: c.id, cmd: !!c.cmd, links: !!c.links };
    }
    function set(changes) {
        var c = U.store.get(KEY, null) || {};
        for (var k in changes) { if (changes.hasOwnProperty(k)) { c[k] = changes[k]; } }
        U.store.set(KEY, c);
        _configured = false; _sent = ''; _waitGen++; _waiting = false;
        if (cfg().on) { start(); } else { sendConfig(); }
    }
    function available() { return typeof YTPlay !== 'undefined' && YTPlay.haAsk && YTPlay.installMode && YTPlay.installMode() !== 'browser'; }
    function model() {
        try { var pi = typeof webapis !== 'undefined' && webapis.productinfo; if (pi && pi.getRealModel) { return pi.getRealModel() || ''; } } catch (e) {}
        try { return tizen.systeminfo.getCapability('http://tizen.org/system/model_name') || ''; } catch (e2) { return ''; }   // (productinfo isn't loaded here: the 2017 TV)
    }
    function version() { var tag = document.querySelector('script[src*="homeassistant.js"]'), m = tag && /[?&]v=([0-9][0-9.]*)/.exec(tag.getAttribute('src') || ''); return m ? m[1] : ''; }
    function took(r) { _status = r || null; if (_onStatus) { try { _onStatus(_status); } catch (e) {} } return r; }
    function sendConfig() {
        if (!available()) { return Promise.resolve(null); }
        var c = cfg();
        c.model = model(); c.version = version();
        try { c.app = tizen.application.getCurrentApplication().appInfo.id; } catch (e) { c.app = ''; }   // (the service brings it forward by it)
        delete c.links;   // (the app's own: the service only passes commands on)
        return YTPlay.haAsk({ op: 'config', cfg: c }).then(function (r) { _configured = true; return took(r); }, function (e) { _failAt = Date.now(); took({ on: c.on, connected: false, why: 'StremioK\'s service didn\'t take it (' + ((e && e.message) || e) + ')' }); return null; });
    }

    // What StremioK is doing now (the service publishes it as is; the picture's address apart).
    function snapshot() {
        // Private viewing (on, or this playback private: a link): nothing of what's on, only that it's private
        if (typeof Player !== 'undefined' && ((Player.isPrivate && Player.isPrivate()) || (Player.privateNow && Player.privateNow()))) { return { state: 'private', poster: ICON }; }
        var screen = typeof App !== 'undefined' && App.current ? App.current() : '', out = { state: 'browsing', screen: screen || '' };
        var S = typeof Player !== 'undefined' && Player.nowPlaying ? Player.nowPlaying() : null, c = S ? S.ctx : null;
        if (screen === 'home' && !c && typeof Views !== 'undefined' && Views.homeTab) { out.tab = Views.homeTab() || ''; }   // (the player over Home: not its tab)
        if (c) {
            out.screen = 'player';
            out.state = S.paused ? 'paused' : (S.playing ? (S.buffering ? 'buffering' : 'playing') : 'opening');
            out.title = String(c.name || '').replace(/\s+/g, ' ').slice(0, 200);   // (a channel's "list   ·   name": one space)
            out.type = c.type || '';
            out.live = !!S.isLive;
            var m = /^(tt\d+)(?::(\d+):(\d+))?$/.exec(String(c.id || ''));
            if (m) { out.imdb = m[1]; if (m[2]) { out.season = +m[2]; out.episode = +m[3]; } }
            if (c.parent && c.parent.name) { out.series = String(c.parent.name).slice(0, 200); }
            if (!S.isLive) { out.position = Math.floor(S.cur || 0); out.duration = Math.floor(S.dur || 0); }
            out.poster = c.poster || '';
            var f = S.info || {};   // (the stream info, BLUE: its facts as they are)
            for (var k in f) { if (f.hasOwnProperty(k) && out[k] === undefined && typeof f[k] !== 'object') { out[k] = typeof f[k] === 'string' ? f[k].slice(0, 300) : f[k]; } }
        } else if (screen === 'detail' && typeof Views !== 'undefined' && Views.detailSnapshot) {
            var d = (Views.detailSnapshot() || {}).d;
            if (d && d.meta) { out.title = String(d.meta.name || '').slice(0, 200); out.type = d.type || ''; out.imdb = /^tt\d+$/.test(d.id || '') ? d.id : ''; out.poster = d.meta.poster || ''; }
        }
        if (typeof Profiles !== 'undefined' && Profiles.count && Profiles.count() > 1 && Profiles.active) { var p = Profiles.active(); if (p && p.name) { out.profile = String(p.name).slice(0, 40); } }
        if (!/^https?:\/\//.test(out.poster || '')) { out.poster = ICON; }   // (none, or not a web address: a channel's letters; StremioK's icon, not the one before)
        return out;
    }
    // A request with no answer long past its time-out (seen on the 2017 TV after StremioK was hidden
    // and brought forward: neither its answer nor its time-out came): given up, so the next can go.
    var STUCK_MS = 20000;
    function look() {
        var now = Date.now();
        if (_busy && now - _busyAt > STUCK_MS) { _busy = false; _lookGen++; U.log('ha', 'a request to the service never ended: given up'); }
        if (_waiting && now - _waitAt > WAIT_MS + STUCK_MS) { _waiting = false; _waitGen++; U.log('ha', 'a wait for commands never ended: given up'); }
        if (_busy || !cfg().on || !available()) { return; }
        var lg = _lookGen;
        if (!_configured) { if (now - _failAt < RETRY_MS) { return; } _busy = true; _busyAt = now; sendConfig().then(function () { if (lg === _lookGen) { _busy = false; } }, function () { if (lg === _lookGen) { _busy = false; } }); return; }
        var st = snapshot(), pos = st.position, bw = st.bandwidth_mbps, br = st.bitrate, key, c = cfg();
        delete st.position; delete st.bandwidth_mbps; delete st.bitrate;   // (these change all the time: sent with the position's turn)
        var tr = c.cmd ? tracks(st) : null;
        key = JSON.stringify(st) + JSON.stringify(tr);
        if (c.cmd && !_waiting) { waitLoop(); }
        var playing = st.state === 'playing';
        if (key === _sent && !(playing && now - _posAt >= POSITION_MS) && now - _sentAt < ALIVE_MS) { return; }
        if (pos !== undefined) { st.position = pos; _posAt = now; }
        if (bw !== undefined) { st.bandwidth_mbps = bw; }
        if (br !== undefined) { st.bitrate = br; }
        _busy = true; _busyAt = now;
        YTPlay.haAsk({ op: 'state', state: st, tracks: tr || undefined }).then(function (r) {
            if (lg !== _lookGen) { return; }
            _busy = false; _sent = key; _sentAt = now;
            if (r && !r.config) { _configured = false; }   // (the service started again since: the settings first)
            took(r);
        }, function () { if (lg !== _lookGen) { return; } _busy = false; _configured = false; _failAt = Date.now(); });
    }
    // Go to: the Home tabs this TV shows now (hidden ones, Guide without a guide, Local without a
    // drive left out: Views.availableTabs), then Search, Discover, Settings. Fixed English names, so
    // automations keep working in any language.
    var TAB_NAMES = { 'continue': 'Watching', calendar: 'Calendar', movie: 'Movies', series: 'Series', tv: 'IPTV', guide: 'Guide', radio: 'Radio', sport: 'Sports', youtube: 'YouTube', local: 'Local' };
    var PLACES = [['Search', 'search'], ['Discover', 'discover'], ['Settings', 'settings']];
    function places() {
        var out = [];
        try { (Views.availableTabs() || []).forEach(function (t) { if (TAB_NAMES[t.key]) { out.push([TAB_NAMES[t.key], 'tab:' + t.key]); } }); } catch (e) {}
        return out.concat(PLACES);
    }
    function placeNow(st) {   // (where StremioK is, as one of them; '' on a title page, in the player…)
        if (st.screen === 'home' && st.tab) { return TAB_NAMES[st.tab] || ''; }
        for (var i = 0; i < PLACES.length; i++) { if (PLACES[i][1] === st.screen) { return PLACES[i][0]; } }
        return '';
    }
    // The selects' options: the playing video's tracks (nothing during Private viewing or with nothing playing), and Go to's
    function tracks(st) {
        var out = { audio: [], subtitles: [], audio_now: '', subtitles_now: '' };
        if (st.state !== 'private' && st.screen === 'player' && typeof Player !== 'undefined' && Player.haTracks) { out = Player.haTracks() || out; }
        out.screens = places().map(function (p) { return p[0]; });
        out.screen_now = st.state === 'private' ? '' : placeNow(st);
        return out;
    }
    function go(name) {
        var p = places().filter(function (x) { return x[0] === name; })[0];
        if (!p) { U.toast(U.t('Home Assistant: nothing to choose')); return; }
        stopThen(function () {
            if (p[1].indexOf('tab:') === 0) { App.goHome(p[1].slice(4)); }
            else if (p[1] === 'search') { App.openSearch(); }
            else if (p[1] === 'discover') { App.openDiscover(); }
            else { App.openSettings(); }   // (a Kids profile with a parental PIN: asked for, as from the menu)
        });
        _sent = '';
    }
    // Commands: waited for while Accept commands is on (one wait at a time; again at once after
    // an answer, after RETRY_WAIT_MS after a failure)
    var RETRY_WAIT_MS = 5000, WAIT_MS = 32000;
    function waitLoop() {
        var gen = _waitGen;
        if (_waiting || !cfg().on || !cfg().cmd || !available() || document.hidden) { return; }   // (hidden: none, or the service takes it to be in front; again once it's back)
        _waiting = true; _waitAt = Date.now();
        YTPlay.haAsk({ op: 'wait' }, WAIT_MS).then(function (r) {
            if (gen !== _waitGen) { return; }
            _waiting = false;
            ((r && r.cmds) || []).forEach(run);
            setTimeout(waitLoop, 0);
        }, function () {
            if (gen !== _waitGen) { return; }
            _waiting = false;
            setTimeout(waitLoop, RETRY_WAIT_MS);
        });
    }
    function playing() { return typeof Player !== 'undefined' && Player.isActive && Player.isActive(); }
    function stopThen(fn) {   // (the player closed first: Home, Open)
        if (!playing()) { fn(); return; }
        if (Player.exit) { Player.exit(); } else { Keys.press('STOP'); }   // (closed straight: an open panel would take a STOP press)
        setTimeout(fn, 400);
    }
    // Any command wakes the screen, as a key does: StremioK's own dimming (Settings › Appearance ›
    // Dim the screen after), and the TV's screen saver (off for a moment: the TV takes it down;
    // allowed again unless a video plays, as the player leaves it)
    function wake() {
        try { if (U.idleKey) { U.idleKey(); } } catch (e) {}
        try {
            var ac = window.webapis && webapis.appcommon, st = ac && ac.AppCommonScreenSaverState;
            if (!ac || !ac.setScreenSaver || !st) { return; }
            ac.setScreenSaver(st.SCREEN_SAVER_OFF, function () {}, function () {});
            setTimeout(function () {
                var np = Player.nowPlaying ? Player.nowPlaying() : null;
                if (!(np && np.playing && !np.paused)) { ac.setScreenSaver(st.SCREEN_SAVER_ON, function () {}, function () {}); }
            }, 2000);
        } catch (e2) {}
    }
    function run(cmd) {
        if (!cmd || typeof cmd !== 'object') { return; }
        wake();
        U.log('ha', 'command: ' + (cmd.key || (cmd.pick ? cmd.pick : cmd.open ? 'open' : cmd.go ? 'go to ' + cmd.go : '?')));
        if (cmd.go) { go(String(cmd.go)); return; }
        if (cmd.key === 'HOME') { stopThen(function () { App.goHome((Views.homeTab && Views.homeTab()) || 'movie'); }); return; }
        if (cmd.key) { Keys.press(cmd.key); return; }
        if (cmd.pick) {
            if (!(Player.haPick && Player.haPick(cmd.pick, String(cmd.label || '')))) { U.toast(U.t('Home Assistant: nothing to choose')); }
            _sent = '';   // (the select shows what's chosen now)
            return;
        }
        if (cmd.open) {
            var text = String(cmd.open).trim();
            if (/^https?:\/\//i.test(text)) {
                if (!cfg().links) { U.toast(U.t('Home Assistant: Play links is off (Settings › Integrations)'), 5000); return; }
                if (typeof Profiles !== 'undefined' && Profiles.kids && Profiles.kids()) { U.toast(U.t('Not in a Kids profile')); return; }
                stopThen(function () { App.openSearch(); Views.playLink(text); });
                return;
            }
            stopThen(function () { App.openSearch(); Views.searchFor(text.slice(0, 120)); });
        }
    }
    function shown(visible) { if (cfg().on && cfg().cmd && available()) { YTPlay.haAsk({ op: 'shown', visible: visible }).then(null, function () {}); } }
    function start() {
        if (_timer || !available()) { if (_timer) { look(); } return; }
        if (!cfg().on) { return; }
        _timer = setInterval(look, LOOK_MS);
        // (back in front: a new timer: the 2017 TV's, made before it was hidden, never ticks again)
        try { document.addEventListener('visibilitychange', function () { if (!document.hidden) { _sent = ''; clearInterval(_timer); _timer = setInterval(look, LOOK_MS); look(); } else { shown(false); } }, false); } catch (e) {}
        look();
    }
    // Settings' status line: { on, connected, why, since } or null (not asked yet).
    function status(cb) {
        _onStatus = cb || null;
        if (!available()) { return Promise.resolve(null); }
        return YTPlay.haAsk({ op: 'status' }).then(function (r) { return took(r); }, function () { return null; });
    }
    function topicBase() { return 'stremiok/' + cfg().id; }
    return { start: start, cfg: cfg, set: set, available: available, status: status, topicBase: topicBase, __snapshot: snapshot, __run: run, __tracks: tracks };
})();
