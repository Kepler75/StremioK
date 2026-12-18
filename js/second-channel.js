/* A second IPTV channel in a small picture over the one playing (#49). Only on a TV whose own
   Diagnostics › Multiview test played 2 at once (kept: MV_KEY), on Samsung's extra player
   (webapis.avplaystore), the way 2 played there: 'tv' (the big one on the TV's player, the small
   one on an extra player with a full-screen <object>, APL TV's way) or 'store' (an <object> of
   the small picture's size). Your playlists' channels only; not DRM, YouTube, or a playlist
   allowing one connection at a time. The big one keeps the sound, subtitles and controls; the
   small one plays silent where the player can be (the Android app's), and stops when the big
   one does. Over a film or an episode (anything not live) it can be watched full screen
   (big(true): what's playing paused by the player, the channel shown big with its sound, CH+ /
   CH− through the group it was picked from: step()), and back small (big(false)).
   Global namespace: Second */
var Second = (function () {
    'use strict';
    var MV_KEY = 'multiviewResult';   // { most, way, at, model }: the last Multiview test's
    var W = 500, H = 281, M = 60;     // (the small picture, and its distance from the edges)
    var CORNERS = ['tr', 'tl', 'bl', 'br'];
    var _s = null;   // { id, name, p, el, frame, corner, way, gen }
    var _gen = 0, _corner = 'tr', _big = false;

    function result() { var r = U.store.get(MV_KEY, null); return r && typeof r.most === 'number' ? r : null; }
    // (from the Multiview test: what it found, kept; not a stopped run, nor one where not even
    // one test video played: that says nothing about the TV)
    function setResult(r) {
        if (!r || r.stopped || r.noStore || !(r.most >= 1)) { return; }
        U.store.set(MV_KEY, { most: r.most, way: r.way || 'store', at: Date.now(), model: r.model || '' });
    }
    function store() { return window.webapis && webapis.avplaystore && webapis.avplaystore.getPlayer ? webapis.avplaystore : null; }
    // (this TV's own test played 2 at once, and it has the extra players)
    function can() { var r = result(); return !!(r && r.most >= 2 && store()); }
    function active() { return !!_s; }
    function id() { return _s ? _s.id : ''; }
    function name() { return _s ? _s.name : ''; }
    function corner() { return _corner; }
    function cornerName(c) {
        c = c || _corner;
        return c === 'tl' ? U.t('Top left') : c === 'bl' ? U.t('Bottom left') : c === 'br' ? U.t('Bottom right') : U.t('Top right');
    }

    function rect(c) {
        var x = c === 'tl' || c === 'bl' ? M : 1920 - M - W, y = c === 'tl' || c === 'tr' ? M : 1080 - M - H;
        return [x, y, W, H];
    }
    function place(el, r, zi) {
        var z = (U.zoom && U.zoom()) || 1;
        el.style.position = 'absolute'; el.style.left = Math.round(r[0] / z) + 'px'; el.style.top = Math.round(r[1] / z) + 'px';
        el.style.width = Math.round(r[2] / z) + 'px'; el.style.height = Math.round(r[3] / z) + 'px'; el.style.zIndex = zi;
    }
    function draw() {   // (the small picture where its corner is, and its frame with the name; big: full screen)
        if (!_s) { return; }
        var r = _big ? [0, 0, 1920, 1080] : rect(_corner);
        place(_s.el, _s.way === 'tv' ? [0, 0, 1920, 1080] : r, 2);
        place(_s.frame, [r[0] - 4, r[1] - 4, r[2] + 8, r[3] + 8], 3);
        _s.frame.style.display = _big ? 'none' : '';
        try { if (_s.p) { _s.p.setDisplayRect(r[0], r[1], r[2], r[3]); } } catch (e) {}
    }
    function mute(p) { if (p && p.setMute) { try { p.setMute(!_big); } catch (e) {} } }   // (not Samsung's: the Android app's)

    // Why a channel can't go in the small picture ('' when it can)
    function refuse(st, chId) {
        if (!st || !st.url) { return U.t('This channel has no link'); }
        if (st._yt) { return U.t('YouTube channels don’t play in the small picture'); }
        if (st._drm) { return U.t('Protected (DRM) channels don’t play in the small picture'); }
        var pl = IPTV.channelPlaylist ? IPTV.channelPlaylist(chId) : '';
        if (pl && IPTV.oneConn && IPTV.oneConn(pl)) { return U.t('Its playlist allows one channel at a time'); }
        return '';
    }
    // The link the TV's player opens: a channel with its own headers through StremioK's service
    function linkOf(st) {
        if (!st._headers || typeof YTPlay === 'undefined' || !YTPlay.liveOpen) { return Promise.resolve(st.url); }
        return YTPlay.liveOpen(st.url, st._headers, true, { fix: false }).then(function (r) {
            return r && typeof r.url === 'string' && /^http:\/\/localhost:\d+\/live\//.test(r.url) ? r.url : st.url;
        }, function () { return st.url; });
    }

    function failed(gen, why) {
        if (!_s || _s.gen !== gen) { return; }
        U.log('second', 'Second channel “' + _s.name + '” didn’t play: ' + why);
        close();
        U.toast(U.t('The second channel didn’t play: this TV may have no room for another video'), 5000);
    }
    // c: { id, name } of your playlists' channel. Replaces the one in the small picture, if any.
    // known: its stream as the big picture just played it (a swap): used as it is, no lookup;
    // since: when the swap began (its time logged). row: { list: [metas], idx }, the group it
    // was picked from (CH+ / CH− while it's big: step()).
    function open(c, known, since, row) {
        if (!c || !c.id) { return; }
        if (!can()) { U.toast(U.t('Run Settings › Diagnostics › Multiview test first: it needs to play 2 at once'), 5000); return; }
        var keepBig = _big;   // (another channel while it's big: big too)
        close(true);
        _big = keepBig;
        var gen = ++_gen, r = result();
        var el = document.createElement('object');
        el.setAttribute('type', 'application/avplayer');
        el.id = 'second-video';
        var frame = U.el('div', null);
        frame.id = 'second-frame';
        frame.appendChild(U.el('div', 'second-name', c.name || ''));
        document.body.appendChild(el); document.body.appendChild(frame);
        _s = { id: c.id, name: c.name || '', p: null, el: el, frame: frame, way: r.way === 'tv' ? 'tv' : 'store', gen: gen, row: row || null };
        // (where its link leads is looked at, as when zapping: a provider's .ts link may lead to
        // an HLS playlist, or to YouTube; a swap's stream is known already)
        var reuse = !!(known && !refuse(known, c.id));
        if (!reuse && IPTV.zapping) { IPTV.zapping(); }
        (reuse ? Promise.resolve([known]) : IPTV.streams(c.id)).then(function (list) {
            if (!_s || _s.gen !== gen) { return; }
            var st = list && list[0], no = refuse(st, c.id);
            if (no) { close(); U.toast(no, 4000); return; }
            // (its link, then its fallbacks: an Xtream .ts link's HLS one)
            var tries = [st].concat((st._fallbacks || []).filter(function (x) { return x && x.url && !x._yt && !x._drm; }));
            function attempt(k) {
                return linkOf(tries[k]).then(function (url) {
                    if (!_s || _s.gen !== gen) { return; }
                    if (_s.p) { try { _s.p.stop(); } catch (e2) {} try { _s.p.close(); } catch (e3) {} }
                    var p = store().getPlayer();
                    _s.p = p;
                    p.open(url);
                    p.setListener({ onerror: function (e) { failed(gen, 'error ' + e); }, onstreamcompleted: function () { failed(gen, 'ended'); },
                        onbufferingstart: function () {}, onbufferingcomplete: function () {}, oncurrentplaytime: function () {}, onevent: function () {} });
                    mute(p);
                    draw();
                    p.prepareAsync(function () {
                        if (!_s || _s.gen !== gen) { return; }
                        draw();
                        try { p.play(); } catch (e1) { failed(gen, 'play: ' + (e1 && (e1.name || e1.message))); return; }
                        _s.st = tries[k];
                        U.log('second', 'Second channel: “' + _s.name + '”, ' + cornerName() + ' (' + _s.way + (k ? ', its fallback ' + k : '') + ')' +
                            (since ? ', ' + (Date.now() - since) + ' ms after the swap' + (reuse ? ' (its link known)' : '') : ''));
                    }, function (e) {
                        if (!_s || _s.gen !== gen) { return; }
                        if (k + 1 < tries.length) { attempt(k + 1); return; }
                        failed(gen, 'prepare: ' + (e && (e.name || e.message) || e));
                    });
                });
            }
            return attempt(0);
        }).catch(function (e) { failed(gen, U.problem ? U.problem(e) : String(e)); });
    }
    var _onBigEnd = null;
    function onBigEnd(fn) { _onBigEnd = fn; }   // (the player's: told when a big one goes)
    function close(replacing) {
        if (!_s) { return; }
        var s = _s, wasBig = _big;
        _s = null; _big = false;
        if (wasBig && !replacing && _onBigEnd) { try { _onBigEnd(); } catch (e0) {} }
        if (s.p) { try { s.p.stop(); } catch (e1) {} try { s.p.close(); } catch (e2) {} }
        [s.el, s.frame].forEach(function (el) { if (el && el.parentNode) { el.parentNode.removeChild(el); } });
    }
    // Full screen with its sound (on), or back in its corner, silent (off)
    function big(on) {
        if (!_s) { return; }
        _big = !!on;
        draw(); mute(_s.p);
    }
    function isBig() { return !!(_s && _big); }
    // While big: the next (1) / previous (-1) channel of the group it was picked from
    function step(dir) {
        var row = _s && _s.row;
        if (!row || !row.list || row.list.length < 2) { return; }
        var n = row.list.length, i = ((row.idx + dir) % n + n) % n, m = row.list[i];
        U.toast((i + 1) + ' / ' + n + '    ' + (m.name || ''), 1600);
        open({ id: m.id, name: m.name }, null, 0, { list: row.list, idx: i });
    }
    function move() {   // (the next corner, clockwise from top right)
        _corner = CORNERS[(CORNERS.indexOf(_corner) + 1) % CORNERS.length];
        draw();
        return _corner;
    }

    return { setResult: setResult, result: result, can: can, active: active, id: id, name: name, open: open, close: close,
        move: move, corner: corner, cornerName: cornerName, rect: rect, big: big, isBig: isBig, step: step, onBigEnd: onBigEnd, MV_KEY: MV_KEY };
})();
