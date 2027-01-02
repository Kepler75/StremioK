/* Player, part 5 of 7 — subtitles: addon tracks (download, parse, draw, timing), the file's
   own tracks, and the subtitle menus.
   Parts share one namespace, PlayerParts (P): see js/player-core.js. */
(function (P) {
    'use strict';
    var S = P.S;
    var avplay = P.avplay;   // (P.useAV: the TV's player's playback or the page's, as it is now: see player-core's engineFor)

    // ----- from the other parts -----
    function updateHint() { return P.updateHint.apply(null, arguments); }   // core
    function getSubCfg() { return P.getSubCfg.apply(null, arguments); }   // store
    function recallSub() { return P.recallSub.apply(null, arguments); }   // store
    function rememberSub() { return P.rememberSub.apply(null, arguments); }   // store
    function setSubCfg() { return P.setSubCfg.apply(null, arguments); }   // store
    function styleSpan() { return P.styleSpan.apply(null, arguments); }   // store
    function langKey() { return P.langKey.apply(null, arguments); }   // lang
    function langMatches() { return P.langMatches.apply(null, arguments); }   // lang
    function langName() { return P.langName.apply(null, arguments); }   // lang
    function langRank() { return P.langRank.apply(null, arguments); }   // lang
    function trackLang() { return P.trackLang.apply(null, arguments); }   // lang
    function closeMenu() { return P.closeMenu.apply(null, arguments); }   // controls
    function menuOpen() { return P.menuOpen.apply(null, arguments); }   // controls
    function pushMenu() { return P.pushMenu.apply(null, arguments); }   // controls
    function replaceTop() { return P.replaceTop.apply(null, arguments); }   // controls
    function popMenu() { return P.popMenu.apply(null, arguments); }   // controls
    function topMenu() { return P.topMenu.apply(null, arguments); }   // controls

    var _subTracks = [];     // [{lang,url,_addon}]
    var _cues = null;        // [{start,end,text}]
    var _cueIdx = 0;         // cues before this index ended before _cueT (renderSubs scan start)
    var _cueT = 0;           // playback time of the last renderSubs pass
    var _subOn = false;
    var _subLabel = '';
    var _subTrackUrl = '';
    var _subDelay = 0;       // seconds added to addon-subtitle timing (+ later, − earlier)
    var _subTrackId = null;  // id of the loaded addon subtitle track (per-title timing memory)
    // built-in (embedded) subtitle tracks, drawn from AVPlay's onsubtitlechange text
    var _embSub = null;      // index of the selected built-in text track, or null
    var _embLang = '';
    var _embWant = null;     // { index?, lang } to select once playback runs
    var _embLate = null;     // one waiting for the sound to settle (a 2015–2016 TV: see applyEmbeddedWant)
    var _picks = 0, _picksBase = 0;   // your own picks so far, and as this playback began (see subPicked)
    var _embTimer = null;
    var _embDelay = 0;       // seconds a built-in track's lines are held back (later only: see showEmbeddedText)
    var _embQueue = [];      // held lines: { due (playback s), from (s when it came), text, duration }
    var _ticked = false;     // this AVPlay attempt has reported play time (tracks can be switched)
    // the second subtitle (Settings › Subtitles › Second subtitle): an addon track in that
    // language, at the top, with the main one's timing
    var _cues2 = null, _sub2Label = '', _sub2Gen = 0, _cue2Idx = 0, _cue2T = 0;

    // A new playback: no subtitles yet. (_ticked too: the next episode started from the player
    // keeps the one before's file in the TV's player until its own opens — after its headers are
    // read, Leave out other subtitle tracks — and a pick made meanwhile took that file's tracks,
    // or your second choice's subtitle file)
    function resetSubs() {
        _subGen++; stopSubLoad(); _ticked = false; _picksBase = _picks;
        _subTracks = []; _cues = null; _subOn = false; _subLabel = ''; _subTrackUrl = '';
        _subDelay = 0; _subTrackId = null; _embSub = null; _embLang = ''; _embWant = null; _embLate = null;
        _embDelay = 0; _embQueue = []; _embNudge = null; _rw = null; _rwShown = false;
        if (_embTimer) { clearTimeout(_embTimer); _embTimer = null; }
        S.subsEl.className = 'hidden'; U.clear(S.subsEl);
        secondOff();
    }
    // Playback stopped.
    function closeSubs() {
        S.subsEl.className = 'hidden'; U.clear(S.subsEl);
        _subOn = false; _cues = null; _subTracks = [];
        secondOff();
    }

    function startSubtitles(ctx) {
        // Fetch subtitle tracks in parallel; enables the UP menu when ready. A YouTube video:
        // its own captions too, after the addons' (the uploader's, then the automatic ones).
        // A file on a USB drive: the subtitle files next to it first; the addons asked with its
        // hash, size and name (a plain file, not matched to a title: no addons).
        // A trailer: its own captions only (the addons know the title, not its trailer).
        // An addon's source: its file's name, size and fingerprint when the source gives them, so
        // OpenSubtitles puts the subtitles made for that release first (as Stremio asks).
        var local = typeof LocalMedia !== 'undefined' && ctx.localFile;
        var fromAddons = (ctx.trailer || (local && LocalMedia.isPlainId(ctx.id))) ? Promise.resolve([])
            : (local ? LocalMedia.subtitleExtra(ctx.localFile) : Promise.resolve(fileHints(ctx.subExtra))).then(function (extra) {
                return Stremio.getSubtitles(ctx.addonType || ctx.type, ctx.id, extra || undefined);   // (a YouTube channel's video: its addon's own type)
            }).then(null, function () { return []; });
        var fromYouTube = S.ytInfoP ? S.ytInfoP.then(function (info) { return youTubeCaptions(ctx, info); }, function () { return []; }) : Promise.resolve([]);
        var localReady = local ? LocalMedia.ready() : Promise.resolve();   // (the subtitle files' links need the service's token)
        // The subtitle files next to a USB video are offered as soon as their links are ready (not
        // after the addons answer): one that's your remembered choice or default language starts
        // at once. The addons' join them when they come; what's showing (or what you chose
        // meanwhile) is kept.
        var localSubs = ctx.localSubs || [], early = false;
        // Any source of a movie / an episode (not the drive's own file): the subtitle files on a USB
        // drive for that title too, after the addons' (the alternative you pick: LocalMedia.subsForTitle)
        var usbSubs = (!local && !ctx.trailer && !ctx.yt && typeof LocalMedia !== 'undefined' && LocalMedia.subsForTitle && LocalMedia.present && LocalMedia.present() &&
            (ctx.type === 'movie' || ctx.type === 'series') && /^tt\d+/.test('' + ctx.id))
            ? LocalMedia.ensure().then(function () { return LocalMedia.ready(); }).then(function () { return LocalMedia.subsForTitle(ctx.type, ctx.id); }).then(null, function () { return []; })
            : Promise.resolve([]);
        if (localSubs.length) { localReady.then(function () { early = pickSubs(localSubs, true); }); }
        // (your default language built into the file: on as soon as it plays, not after the addons)
        var cfg0 = getSubCfg();
        var mem0 = recallSub(ctx.id);
        var memIdle = !!(mem0 && mem0.embedded && mem0.nth == null && !(mem0.file && mem0.file === embFileKey(ctx)) && !(mem0.lang && !P.langUnstated(mem0.lang)));   // (a built-in track's place from another file, its language unknown: not used, see pickSubs)
        if ((!mem0 || memIdle) && cfg0.lang && cfg0.lang !== 'off' && P.useAV) { wantEmbedded({ lang: cfg0.lang, early: true }); }
        Promise.all([fromAddons, fromYouTube, localReady, usbSubs]).then(function (r) {
            // (in the order they're picked in: a source's own, made for its file, then the addons' in
            // their order, then a USB drive's, then YouTube's; built-in tracks before all: applyEmbeddedWant)
            var all = (ctx.sourceSubs || []).concat(r[0] || [], localSubs, r[3] || [], r[1] || []);
            if (!S.active || S.ctx !== ctx) { return; }   // (another playback started meanwhile: not its tracks)
            if (early || _subOn || _embSub != null || pickedHere()) { _subTracks = all; updateHint(); startSecond(); return; }
            pickSubs(all, false);
            startSecond();
        });
        // Choose a track: your remembered one for this title, else your default language (else one
        // built into the file). partial: only these tracks so far (the subtitle files) — nothing
        // chosen unless one of them is it. Returns whether something was chosen.
        function pickSubs(tracks, partial) {
            if (!S.active || S.ctx !== ctx) { return false; }
            if (partial && !pickedHere() && (_subOn || _embSub != null)) { return false; }
            _subTracks = tracks || [];
            updateHint();
            if (partial && pickedHere()) { return false; }   // (in the menu; your pick stays)

            // 1) A remembered choice for this exact title wins: an addon track (subtitle id,
            //    then url, then any track in that language), a built-in track, or "off".
            var mem = recallSub(ctx.id);
            if (mem) {
                if (mem.off) { return true; }
                // (a built-in track: by its place only in the file it was chosen in, as it was then —
                // another source, or its subtitle tracks left out differently, has other places;
                // there, its language, if the track said one; else as if nothing were remembered)
                if (mem.embedded) {
                    if (partial) { return false; }
                    var cfgE = getSubCfg(), stated = mem.lang && !P.langUnstated(mem.lang);
                    if (mem.nth != null || (mem.file && mem.file === embFileKey(ctx))) { wantEmbedded({ index: mem.index, lang: mem.lang, nth: mem.nth }); _embDelay = Math.max(0, +mem.delay || 0); return true; }
                    if (stated) { wantEmbedded({ lang: mem.lang, auto: true, lang2: cfgE.lang && cfgE.lang !== 'off' && langKey(cfgE.lang) !== langKey(mem.lang) ? cfgE.lang : null }); return true; }
                }
                var exact =
                    (mem.trackId != null ? _subTracks.find(function (t) { return t.id === mem.trackId; }) : null) ||
                    (mem.url ? _subTracks.find(function (t) { return t.url === mem.url; }) : null);
                var remembered = exact ||
                    (mem.lang ? _subTracks.find(function (t) { return langKey(t.lang) === langKey(mem.lang); }) : null);
                if (remembered && !mem.embedded) {
                    // the timing adjustment belongs to that exact file
                    loadTrack(remembered, function () { if (exact && mem.delay) { _subDelay = mem.delay; renderSubs(); } });
                    return true;
                }
                if (partial && !mem.embedded) { return false; }
            }

            // 2) Otherwise your default language: built into the file, else an addon's (in their
            //    order), a USB drive's, YouTube's; then the second choice, the same way. Decided in
            //    applyEmbeddedWant, once the file's own tracks are known (all the files in by then).
            var cfg = getSubCfg();
            if (!cfg.lang || cfg.lang === 'off') { return !partial; }
            if (partial) { return false; }
            wantEmbedded({ lang: cfg.lang, lang2: (cfg.lang2 && cfg.lang2 !== 'none' && cfg.lang2 !== cfg.lang) ? cfg.lang2 : null, auto: true });
            return true;
        }
    }

    // A source's file details as subtitle addons take them: only what looks right (a name, a
    // size that's a number, a 16-hex-digit fingerprint), or null.
    function fileHints(h) {
        if (!h || typeof h !== 'object') { return null; }
        var o = {}, any = false;
        if (typeof h.filename === 'string' && h.filename) { o.filename = h.filename.slice(0, 200); any = true; }
        if (typeof h.videoSize === 'number' && isFinite(h.videoSize) && h.videoSize > 0) { o.videoSize = Math.floor(h.videoSize); any = true; }
        if (typeof h.videoHash === 'string' && /^[0-9a-f]{16}$/.test(h.videoHash)) { o.videoHash = h.videoHash; any = true; }
        return any ? o : null;
    }

    function youTubeCaptions(ctx, info) {
        if (typeof YTPlay === 'undefined' || !YTPlay.subsUrl) { return []; }
        var list = U.listOf(info && info.captions, 60, function (t) { return typeof t.lang === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,2}$/.test(t.lang); });
        list = list.filter(function (t) { return !t.auto; }).concat(list.filter(function (t) { return t.auto; }));
        return list.map(function (t) {
            return { id: 'yt:' + t.lang + (t.auto ? ':auto' : ''), lang: t.lang, url: YTPlay.subsUrl(ctx.yt, t.lang, !!t.auto), _addon: t.auto ? U.t('YouTube (automatic)') : 'YouTube' };
        });
    }

    // A new AVPlay attempt (re-open, quality switch, retry): a built-in track is selected
    // again once it plays.
    function subsBeforeOpen() {
        _ticked = false;
        if (_embLate) { _embWant = _embLate; _embLate = null; }
        if (_embSub != null) { _embWant = { index: _embSub, lang: _embLang, file: embFileKey() }; _embSub = null; }
    }
    // The attempt reports play time: built-in tracks can be switched now.
    function subsOnTick() {
        if (!_ticked) { _ticked = true; if (_embWant) { try { applyEmbeddedWant(); } catch (eS) {} } }
        if (_embLate && !P.audioSettling()) { _embWant = _embLate; try { applyEmbeddedWant(); } catch (eL) {} }
        if (_embNudge && Date.now() >= _embNudge.at && !S.buffering && S.pendingSeek == null) { try { nudgeEmbedded(); } catch (eN) {} }
    }
    // A built-in track picked on its own when playback starts (remembered, or your language)
    // can be taken by the TV without its subtitles following (shown as selected, nothing on
    // screen; picking it again by hand works). So it's picked once more when playback has run
    // a moment: through another text track first (or off and on, with only one), since picking
    // the track the TV already reports is ignored.
    // The way back after a moment (EMB_NUDGE_GAP_MS: the 2017 TV ignores two switches in a row,
    // as with audio; its lines meanwhile not shown), then a look at what the TV reports a few
    // seconds on (EMB_CHECK_MS): not the track picked, picked once more.
    var EMB_NUDGE_MS = 2500, EMB_NUDGE_GAP_MS = 1000, EMB_CHECK_MS = 4000, _embNudge = null, _embQuiet = 0;
    // (taken: noted for this open, see player-core's seekLocks)
    function selectText(index) {
        try { avplay.setSelectTrack('TEXT', index); S.textSwitched = true; }
        catch (e) { try { avplay.setSelectTrack('TEXT', '' + index); S.textSwitched = true; } catch (e2) {} }
    }
    function textNow() {   // the text track the TV reports playing, or null
        try { var l = avplay.getCurrentStreamInfo() || []; for (var i = 0; i < l.length; i++) { if (('' + l[i].type).toUpperCase() === 'TEXT') { return '' + l[i].index; } } } catch (e) {}
        return null;
    }
    function nudgeEmbedded() {
        var n = _embNudge; _embNudge = null;
        if (!n || _subOn || _embSub !== n.index) { return; }   // (another choice meanwhile)
        var other = getTextTracks().filter(function (t) { return t.index !== n.index; })[0];
        _embQuiet = Date.now() + EMB_NUDGE_GAP_MS + 500;
        if (other) { selectText(other.index); }
        else { try { avplay.setSilentSubtitle(true); } catch (e2) {} }
        setTimeout(function () {
            if (_subOn || _embSub !== n.index || !S.active) { return; }
            try { avplay.setSilentSubtitle(false); } catch (e3) {}
            selectText(n.index);
            setTimeout(function () {
                if (_subOn || _embSub !== n.index || !S.active) { return; }
                var now = textNow();
                if (now !== null && now !== '' + n.index) { U.log('player', 'Built-in subtitle: the TV played track ' + now + ', not ' + n.index + ': picked again'); selectText(n.index); }
            }, EMB_CHECK_MS);
        }, EMB_NUDGE_GAP_MS);
    }
    // An audio switch: the 2017 TV goes back to its first text track meanwhile (the one picked
    // still ticked; a pause and play brings it back): picked once more, the same way, a moment on.
    P.subsAfterAudio = function () { if (_embSub != null && !_subOn) { _embNudge = { index: _embSub, at: Date.now() + EMB_NUDGE_MS }; } };
    // Stream info's "Subtitles" line.
    function subtitleSummary() {
        return _subOn ? (_subLabel + (_subDelay ? '  (' + fmtDelay(_subDelay) + ')' : '')) : (_embSub != null ? (_embLang || U.t('on')) + '  ' + U.t('(built-in)') : U.t('Off'));
    }
    // The second subtitle, as the Info panel says it (Blue / INFO): its language, and where it comes
    // from (an addon's file, or the file's own track read by the service: built-in); '' when none is
    // on screen (off, nothing loaded, or the language already at the bottom).
    function secondSummary() {
        var want = getSubCfg().second;
        if (!_cues2 || !want || want === 'off' || langKey(want) === mainKey()) { return ''; }
        if (/^emb:/.test(_sub2Label)) { return langName(langKey(want)) + '  ' + U.t('(built-in)'); }
        var t = _subTracks.filter(function (x) { return x.url === _sub2Label; })[0];   // (#37: which copy — "Next to the file", an addon's)
        return langName(langKey(want)) + (t && t._addon ? '  ·  ' + t._addon + (t._file ? '  ·  ' + t._file : '') : '');
    }

    // ---------- subtitles ----------
    // Parses SRT or VTT: HH:MM:SS,mmm / HH:MM:SS.mmm timing lines, or WebVTT's MM:SS.mmm
    // (its hours are optional).
    // WebVTT: a block starting with NOTE is a comment (an addon may set aside a line its own
    // banner overlaps there, timing and all); STYLE and REGION blocks aren't text either.
    var WEBVTT_ASIDE = /^(NOTE|STYLE|REGION)([ \t]|$)/;
    // Character codes (&amp; &gt; &#8212; …) as the characters they stand for.
    var CHAR_CODES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
    // A subtitle's tags taken out, a stray < with them: one pass, in time with the text's length
    // however it's made (a run of < with no > after it used to hold the remote for seconds).
    // Its text is only ever shown as text (textContent): this is for how it reads.
    function noTags(t) {
        var out = '', i = 0, n = t.length;
        while (i < n) {
            var lt = t.indexOf('<', i);
            if (lt === -1) { out += t.slice(i); break; }
            out += t.slice(i, lt);
            var gt = t.indexOf('>', lt + 1);
            if (gt === -1) { out += t.slice(lt + 1).split('<').join(''); break; }   // (no tag ends after it: the rest, its < gone)
            i = gt + 1;
        }
        return out;
    }
    function charCodes(t) {
        if (t.indexOf('&') === -1) { return t; }
        return t.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]+);/g, function (all, c) {
            if (c.charAt(0) === '#') {
                var n = /^#[xX]/.test(c) ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
                if (!(n > 0 && n <= 0xFFFF)) { return all; }
                return String.fromCharCode(n);
            }
            return CHAR_CODES.hasOwnProperty(c) ? CHAR_CODES[c] : all;
        });
    }
    // A file's cues: CUES_MAX at most, CUE_TEXT_MAX characters of text each (a broken or hostile
    // file can't hold the remote: the whole parse stays in time with the file's length).
    // A cue: { start, end, text } (text: as read, plain), with runs when it has styling: [{ t, i, b,
    // u, c }] (italic, bold, underline, a color '#rrggbb'), pieces drawn as text (drawCues).
    // The format told by the file's content, whatever its name: ASS / SSA, SAMI, MicroDVD, MPL2,
    // TMPlayer, else SRT / WebVTT.
    var CUES_MAX = 20000, CUE_TEXT_MAX = 1000;
    function parseCues(text) {
        text = ('' + text).replace(/\r/g, '').replace(/^﻿/, '');
        var head = text.slice(0, 4096), cues;
        if (/^\s*\[script info\]/i.test(head) || /^\[v4\+? styles\]/im.test(head) || /^dialogue\s*:/im.test(head)) { cues = parseAss(text); }
        else if (/<sami[\s>]/i.test(head)) { cues = parseSami(text); }
        else if (/^\s*\{\d+\}\{\d*\}/.test(head)) { cues = parseFramed(text); }
        else if (/^\s*\[\d+\]\[\d*\]/.test(head)) { cues = parseMpl2(text); }
        else if (/^\s*\d{1,2}:\d{2}:\d{2}[:=]/.test(head) && head.indexOf('-->') === -1) { cues = parseTmp(text); }
        else { cues = parseSrt(text); }
        cues.sort(function (a, b) { return a.start - b.start; });
        return cues;
    }
    // A cue from its runs: neighbours styled alike joined, the ends' spaces trimmed; runs kept only
    // when one is styled; Skip lines with applied (a line taken out: the cue plain).
    function makeCue(start, end, runs, skip) {
        var out = [];
        runs.forEach(function (r) {
            if (!r.t) { return; }
            var last = out[out.length - 1];
            if (last && !!last.i === !!r.i && !!last.b === !!r.b && !!last.u === !!r.u && (last.c || '') === (r.c || '')) { last.t += r.t; return; }
            out.push(runOf(r.t, r));
        });
        while (out.length && !/\S/.test(out[0].t)) { out.shift(); }
        while (out.length && !/\S/.test(out[out.length - 1].t)) { out.pop(); }
        if (!out.length) { return null; }
        out[0].t = out[0].t.replace(/^\s+/, '');
        out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, '');
        var plain = out.map(function (r) { return r.t; }).join('').slice(0, CUE_TEXT_MAX);
        var txt = skip(plain);
        if (!txt) { return null; }
        var cue = { start: start, end: end, text: txt };
        if (txt === plain && out.some(function (r) { return r.i || r.b || r.u || r.c; })) { cue.runs = out; }
        return cue;
    }
    function runOf(t, st) {
        var r = { t: t };
        if (st.i) { r.i = true; } if (st.b) { r.b = true; } if (st.u) { r.u = true; } if (st.c) { r.c = st.c; }
        return r;
    }
    // A color as '#rrggbb': #rgb / #rrggbb, or a plain color name (red); else none.
    function cssColor(x) {
        x = ('' + (x || '')).trim().toLowerCase().replace(/^["']|["']$/g, '');
        var m = /^#?([0-9a-f]{6})$/.exec(x);
        if (m) { return '#' + m[1]; }
        m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(x);
        if (m) { return '#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]; }
        return /^[a-z]{3,20}$/.test(x) ? x : '';
    }
    // HTML-like text (SRT, WebVTT, SAMI) as runs: <i> <b> <u> <font color> kept as styling, <br> a new
    // line, other tags and a stray < left out (one pass, in time with the text's length), character
    // codes read after (one written as &lt; is the file's own text: "<b>" shown as written).
    function tagRuns(t) {
        var runs = [], st = { i: 0, b: 0, u: 0 }, colors = [], i = 0, n = t.length;
        function add(s) { if (s) { runs.push(runOf(charCodes(s), { i: st.i > 0, b: st.b > 0, u: st.u > 0, c: colors[colors.length - 1] })); } }
        while (i < n) {
            var lt = t.indexOf('<', i);
            if (lt === -1) { add(t.slice(i)); break; }
            add(t.slice(i, lt));
            var gt = t.indexOf('>', lt + 1);
            if (gt === -1) { add(t.slice(lt + 1).split('<').join('')); break; }   // (no tag ends after it: the rest, its < gone)
            var m = /^\s*(\/?)\s*([a-zA-Z]+)([\s\S]*)$/.exec(t.slice(lt + 1, gt));
            i = gt + 1;
            if (!m) { continue; }
            var close = m[1] === '/', name = m[2].toLowerCase();
            if (name === 'i' || name === 'b' || name === 'u') { st[name] = close ? Math.max(0, st[name] - 1) : st[name] + 1; }
            else if (name === 'font') {
                if (close) { colors.pop(); }
                else { var cm = /color\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(m[3]); colors.push(cm ? cssColor(cm[1]) : colors[colors.length - 1]); }
            }
            else if (name === 'br' && !close) { runs.push({ t: '\n' }); }
        }
        return runs;
    }
    function parseSrt(text) {
        var blocks = text.split(/\n\n+/);
        var cues = [], skip = skipper();   // (Skip lines with: your words)
        var re = /(?:(\d{1,3}):)?(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,3}):)?(\d{2}):(\d{2})[,.](\d{1,3})/;
        function ms(x) { return +((x + '00').slice(0, 3)) / 1000; }   // (".5" is half a second)
        for (var i = 0; i < blocks.length && cues.length < CUES_MAX; i++) {
            var lines = blocks[i].replace(/^\n+/, '').split('\n');
            if (WEBVTT_ASIDE.test(lines[0])) { continue; }   // (a WebVTT comment, style or region: not shown)
            var ti = -1;
            for (var j = 0; j < lines.length; j++) { if (lines[j].indexOf('-->') !== -1) { ti = j; break; } }
            if (ti === -1) { continue; }
            var m = lines[ti].match(re);
            if (!m) { continue; }
            var start = (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + ms(m[4]);
            var end = (+(m[5] || 0)) * 3600 + (+m[6]) * 60 + (+m[7]) + ms(m[8]);
            var cue = makeCue(start, end, tagRuns(lines.slice(ti + 1).join('\n').slice(0, CUE_TEXT_MAX).replace(/\{\\[^}]*\}/g, '')), skip);   // ({\an8}: an ASS position, not shown)
            if (cue) { cues.push(cue); }
        }
        return cues;
    }
    // SAMI (.smi): <SYNC Start=ms> marks; a line shows until the next one (a blank one ends it).
    function parseSami(text) {
        var cues = [], skip = skipper(), re = /<sync[^>]*?start\s*=\s*["']?(\d+)[^>]*>/gi, marks = [], m;
        while ((m = re.exec(text)) && marks.length < CUES_MAX) { marks.push({ at: +m[1] / 1000, from: re.lastIndex, to: text.length }); if (marks.length > 1) { marks[marks.length - 2].to = m.index; } }
        for (var i = 0; i < marks.length; i++) {
            var body = text.slice(marks[i].from, Math.min(marks[i].to, marks[i].from + CUE_TEXT_MAX * 4)).replace(/<\/(body|sami)>[\s\S]*$/i, '').replace(/\s*\n\s*/g, ' ');
            var end = i + 1 < marks.length ? marks[i + 1].at : marks[i].at + 4;
            var cue = makeCue(marks[i].at, end, tagRuns(body), skip);
            if (cue) { cues.push(cue); }
        }
        return cues;
    }
    // A line's own styling in the frame-based formats: MicroDVD's {y:i} {y:b} {y:u} {c:$BBGGRR} at its
    // start, a / starting a line for italics (MPL2, often MicroDVD); | between lines.
    function slashRuns(body, st) {
        var runs = [];
        body.split('|').forEach(function (line, k) {
            if (k) { runs.push({ t: '\n' }); }
            var it = /^\s*\//.test(line);
            runs.push(runOf(line.replace(/^\s*\//, '').replace(/\{[^}]*\}/g, ''), { i: st.i || it, b: st.b, u: st.u, c: st.c }));
        });
        return runs;
    }
    // MicroDVD (.sub, .txt): {start frame}{end frame}text, at the frame rate its first line gives
    // ({1}{1}25.000), else 23.976.
    function parseFramed(text) {
        var lines = text.split('\n'), cues = [], skip = skipper(), fps = 23.976, re = /^\s*\{(\d+)\}\{(\d*)\}(.*)$/;
        for (var i = 0; i < lines.length && cues.length < CUES_MAX; i++) {
            var m = re.exec(lines[i]);
            if (!m) { continue; }
            var rate = /^\s*(\d{1,3}(?:\.\d+)?)\s*$/.exec(m[3]);
            if (!cues.length && rate && +rate[1] >= 10 && +rate[1] <= 120 && +m[1] <= 1) { fps = +rate[1]; continue; }
            var body = m[3].slice(0, CUE_TEXT_MAX), st = {}, code;
            while ((code = /^\s*\{([a-zA-Z]):([^}]*)\}/.exec(body))) {
                var k = code[1].toLowerCase(), v = code[2].toLowerCase();
                if (k === 'y') { st.i = v.indexOf('i') !== -1; st.b = v.indexOf('b') !== -1; st.u = v.indexOf('u') !== -1; }
                else if (k === 'c') { var hx = /\$?([0-9a-f]{6})/.exec(v); if (hx) { st.c = '#' + hx[1].slice(4, 6) + hx[1].slice(2, 4) + hx[1].slice(0, 2); } }
                body = body.slice(code[0].length);
            }
            var start = +m[1] / fps, end = m[2] !== '' ? +m[2] / fps : start + 3;
            var cue = makeCue(start, end, slashRuns(body, st), skip);
            if (cue) { cues.push(cue); }
        }
        return cues;
    }
    // MPL2 (.txt): [start][end] in tenths of a second.
    function parseMpl2(text) {
        var lines = text.split('\n'), cues = [], skip = skipper(), re = /^\s*\[(\d+)\]\[(\d*)\](.*)$/;
        for (var i = 0; i < lines.length && cues.length < CUES_MAX; i++) {
            var m = re.exec(lines[i]);
            if (!m) { continue; }
            var start = +m[1] / 10, end = m[2] !== '' ? +m[2] / 10 : start + 3;
            var cue = makeCue(start, end, slashRuns(m[3].slice(0, CUE_TEXT_MAX), {}), skip);
            if (cue) { cues.push(cue); }
        }
        return cues;
    }
    // TMPlayer (.txt): hh:mm:ss:text, no end: each line until the next, TMP_MAX seconds at most.
    var TMP_MAX = 5;
    function parseTmp(text) {
        var lines = text.split('\n'), marks = [], skip = skipper(), re = /^\s*(\d{1,2}):(\d{2}):(\d{2})[:=](.*)$/, cues = [];
        for (var i = 0; i < lines.length && marks.length < CUES_MAX; i++) {
            var m = re.exec(lines[i]);
            if (m) { marks.push({ at: (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]), body: m[4].slice(0, CUE_TEXT_MAX) }); }
        }
        for (var j = 0; j < marks.length; j++) {
            var next = j + 1 < marks.length ? marks[j + 1].at : Infinity;
            var cue = makeCue(marks[j].at, Math.min(next, marks[j].at + TMP_MAX), slashRuns(marks[j].body, {}), skip);
            if (cue) { cues.push(cue); }
        }
        return cues;
    }
    // ASS / SSA: its Dialogue lines, with each line's style (its color, bold, italic, underline) and
    // the overrides in it ({\i1} {\b1} {\u1} {\c&HBBGGRR&} {\r}); drawings ({\p1}) and positions left out.
    function assColor(x) {
        x = ('' + (x || '')).trim();
        var v = /^&h/i.test(x) ? parseInt(x.replace(/^&h/i, '').replace(/&$/, ''), 16) : parseInt(x, 10);
        if (isNaN(v)) { return ''; }
        var hex = function (n) { return ('0' + n.toString(16)).slice(-2); };
        var c = '#' + hex(v & 0xFF) + hex((v >> 8) & 0xFF) + hex((v >> 16) & 0xFF);
        return c === '#ffffff' ? '' : c;   // (white: a file's usual color, yours shown instead)
    }
    function assTime(s) {
        var m = /^\s*(\d+):(\d{2}):(\d{2})[.:](\d{1,3})\s*$/.exec(s || '');
        return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + +((m[4] + '00').slice(0, 3)) / 1000 : null;
    }
    function parseAss(text) {
        var lines = text.split('\n'), sect = '', sFmt = null, eFmt = null, styles = {}, cues = [], skip = skipper();
        function on(v) { v = ('' + (v || '')).trim(); return v !== '' && v !== '0'; }
        function fields(rest, fmt) {
            var parts = rest.split(','), f = {}, n = fmt.length;
            if (parts.length < n) { return null; }
            for (var k = 0; k < n - 1; k++) { f[fmt[k]] = parts[k].trim(); }
            f[fmt[n - 1]] = parts.slice(n - 1).join(',');
            return f;
        }
        for (var i = 0; i < lines.length && cues.length < CUES_MAX; i++) {
            var l = lines[i], h = /^\s*\[([^\]]+)\]\s*$/.exec(l), m;
            if (h) { sect = h[1].toLowerCase(); continue; }
            if ((m = /^\s*format\s*:\s*(.*)$/i.exec(l))) {
                var fmt = m[1].split(',').map(function (x) { return x.trim().toLowerCase(); });
                if (/styles/.test(sect)) { sFmt = fmt; } else if (sect === 'events') { eFmt = fmt; }
                continue;
            }
            if ((m = /^\s*style\s*:\s*(.*)$/i.exec(l)) && sFmt) {
                var s = fields(m[1], sFmt);
                if (s) { styles[(s.name || '').toLowerCase()] = { i: on(s.italic), b: on(s.bold), u: on(s.underline), c: assColor(s.primarycolour || s.primarycolor) }; }
                continue;
            }
            if (!(m = /^\s*dialogue\s*:\s*(.*)$/i.exec(l))) { continue; }
            var f = fields(m[1], eFmt || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text']);
            if (!f) { continue; }
            var start = assTime(f.start), end = assTime(f.end);
            if (start === null || end === null) { continue; }
            var cue = makeCue(start, end, assRuns(('' + (f.text || '')).slice(0, CUE_TEXT_MAX * 2), styles, (f.style || '').replace(/^\*/, '').toLowerCase()), skip);
            if (cue) { cues.push(cue); }
        }
        return cues;
    }
    function assRuns(t, styles, name) {
        var base = styles[name] || styles['default'] || {}, st = runOf('', base), runs = [], draw = false, i = 0, n = t.length;
        function add(s) {
            if (!s || draw) { return; }
            runs.push(runOf(s.replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' '), st));
        }
        while (i < n) {
            var ob = t.indexOf('{', i);
            if (ob === -1) { add(t.slice(i)); break; }
            add(t.slice(i, ob));
            var cb = t.indexOf('}', ob + 1);
            if (cb === -1) { break; }
            var block = t.slice(ob + 1, cb), re = /\\(1c|c|[ibu]|r|p)([^\\]*)/g, m;
            i = cb + 1;
            while ((m = re.exec(block))) {
                var k = m[1], v = m[2].trim();
                if (k === 'i' || k === 'u') { if (/^[01]$/.test(v)) { st[k] = v === '1'; } }
                else if (k === 'b') { if (/^\d+$/.test(v)) { st.b = v === '1' || +v >= 600; } }
                else if (k === 'c' || k === '1c') { var c = /^&?h([0-9a-f]{1,8})&?$/i.exec(v); if (c || !v) { st.c = c ? assColor('&H' + c[1]) : base.c; } }   // (\c alone: the style's; \clip isn't a color)
                else if (k === 'r') { var to = (v && styles[v.toLowerCase()]) || base; st = runOf('', to); }
                else if (k === 'p') { draw = /^\d+$/.test(v) && +v > 0; }
            }
        }
        return runs;
    }

    // Lines that overlap (dialogue and a sign) show together, up to SHOW_MAX, the earliest first.
    var SHOW_MAX = 4;
    function renderSubs() {
        if (_embQueue.length) { flushEmbQueue(); }
        renderSecond();
        var list = _cues, t = S.cur - _subDelay;   // timing adjustment: + shows later, − earlier
        if (!_subOn || !_cues) {
            if (!rewindOn()) { if (_rwShown) { _rwShown = false; if (_embSub == null) { S.subsEl.className = 'hidden'; } } return; }
            list = _rw.cues; t = S.cur; _rwShown = true;   // (after a jump back: see subsOnJump)
        }
        if (list !== _cueList) { _cueList = list; _cueIdx = 0; _cueT = 0; }
        var show = [], key = '';
        // Skip the prefix of cues that already ended (they can't show again unless we go
        // back in time, which resets the index), then scan as before. Same cues as a full
        // scan from 0, without walking the whole list late in a movie on every tick.
        // (A long cue keeps the index at it: those after it that ended are passed over below.)
        if (t < _cueT) { _cueIdx = 0; }
        _cueT = t;
        while (_cueIdx < list.length && list[_cueIdx].end < t) { _cueIdx++; }
        for (var i = _cueIdx; i < list.length && show.length < SHOW_MAX; i++) {
            if (list[i].start > t) { break; }
            if (t <= list[i].end) { show.push(list[i]); key += i + ','; }
        }
        if (show.length) {
            S.subsEl.className = '';
            var span = S.subsEl.firstChild;
            if (!span) { span = document.createElement('span'); S.subsEl.appendChild(span); styleSpan(span); }
            key += P.subCfgVersion ? P.subCfgVersion() : '';
            if (span.__cues !== key || span.__list !== list) { drawCues(span, show); span.__cues = key; span.__list = list; }   // (drawn again only when what shows changes)
        } else {
            S.subsEl.className = 'hidden';
        }
    }
    // The line's text, from its cues: each its own line; a styled cue's pieces each their own span,
    // written as text (textContent: never markup). The file's colors only with Subtitles ›
    // Appearance › The file's colors On (else yours: the line's own color).
    function drawCues(span, cues) {
        var colors = getSubCfg().fileColors === 'on';
        U.clear(span);
        cues.forEach(function (cue, k) {
            var runs = (k ? [{ t: '\n' }] : []).concat(cue.runs || [{ t: cue.text }]);   // (each cue its own line: the break unstyled)
            runs.forEach(function (r) {
                var piece = document.createElement('span');
                piece.textContent = r.t;
                if (r.i) { piece.style.fontStyle = 'italic'; }
                if (r.b) { piece.style.fontWeight = 'bold'; }
                if (r.u) { piece.style.textDecoration = 'underline'; }
                if (r.c && colors) { piece.style.color = r.c; }
                span.appendChild(piece);
            });
        });
    }

    // Settings › Subtitles › After a jump back › Show them for that bit (Notflix's idea): watching
    // without subtitles, a jump back of REWIND_MAX s at most shows an addon track's lines (your
    // language's, else the first) from where it lands to where it was, then they go again.
    var REWIND_MAX = 120, _rw = null, _rwShown = false, _cueList = null;   // (_rw: { ctx, url, until, cues })
    function rewindOn() { return !!(_rw && _rw.cues && _rw.ctx === S.ctx && S.cur < _rw.until && getSubCfg().rewind === 'on'); }
    function rewindTrack() {
        var cfg = getSubCfg(), tracks = _subTracks.filter(function (t) { return t.url && U.parseUrl(t.url); });
        var langs = [cfg.lang, cfg.lang2, typeof I18N !== 'undefined' && I18N.lang ? I18N.lang() : ''].filter(function (l) { return l && l !== 'off' && l !== 'none'; });
        for (var i = 0; i < langs.length; i++) {
            var hit = tracks.filter(function (t) { return langMatches(langs[i], t.lang); })[0];
            if (hit) { return hit; }
        }
        return tracks[0] || null;
    }
    P.subsOnJump = function (from, to) {
        if (_rw && _rw.ctx !== S.ctx) { _rw = null; }
        if (getSubCfg().rewind !== 'on' || _subOn || _embSub != null || !(to < from - 1) || from - to > REWIND_MAX) {
            if (_rw) { _rw.until = 0; }   // (a jump forward, or subtitles on: over)
            return;
        }
        var track = rewindTrack();
        if (!track) { return; }
        var until = Math.max(from, _rw && _rw.url === track.url && _rw.until > to ? _rw.until : 0) + 1;
        if (_rw && _rw.url === track.url && _rw.cues) { _rw.until = until; return; }
        var rw = _rw = { ctx: S.ctx, url: track.url, until: until, cues: null };
        subText(track).then(function (text) {
            if (_rw !== rw) { return; }
            var cues = parseCues(text);
            if (cues.length) { rw.cues = cues; renderSubs(); }
        }, function () {});
    };

    // Each choice (a track, Off, a built-in one) is a new one: a download still on its way
    // for an earlier choice is dropped when it comes, without a word (_subGen).
    var _subGen = 0;
    // A subtitle file's time to arrive: some servers build it when asked (12 s, seen from an
    // OpenSubtitles proxy); the video plays on meanwhile.
    var SUB_FILE_MS = 20000;
    // The download under way (_subLoad: { url, ctx, cancel, timer, done, onFail }): the same track picked
    // again while it comes waits for it (it used to be asked for again, what was on its way
    // dropped: slow servers took several picks); another choice stops it, its connection freed.
    // The files downloaded (the last SUB_FILES_MAX, while StremioK runs) come back at once.
    var _subLoad = null, SUB_FILES_MAX = 8, _subFiles = [];   // ([{ url, text }], newest last)
    // Subtitle files that failed this session (not downloaded, unreadable, or only an error from
    // their server): passed over when one is picked for you. { url: true }
    var _badSubs = {};
    // A file that is only its server's error, shown as a subtitle ("error getting sub, Sub ID: …",
    // OpenSubtitles' when a download fails): 1 or 2 lines saying so. The text, or ''.
    var SUB_ERROR = /\b(error|errors|sub id|not found|unavailable|quota|limit|denied|forbidden|failed|try again|vip)\b/i;
    function errorOnly(cues) {
        if (!cues || cues.length > 2) { return ''; }
        var t = cues.map(function (c) { return c.text || ''; }).join(' ').replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim();   // (only matched and logged, never shown as HTML)
        return t.length <= 200 && SUB_ERROR.test(t) ? t : '';
    }
    function hostOf(url) { var u = U.parseUrl(url); return (u && u.hostname) || '?'; }
    function subFile(url) { for (var i = 0; i < _subFiles.length; i++) { if (_subFiles[i].url === url) { return _subFiles[i].text; } } return null; }
    function keepSubFile(url, text) {
        _subFiles = _subFiles.filter(function (f) { return f.url !== url; });
        _subFiles.push({ url: url, text: text });
        if (_subFiles.length > SUB_FILES_MAX) { _subFiles.shift(); }
    }
    function forgetSubFile(url) { _subFiles = _subFiles.filter(function (f) { return f.url !== url; }); }
    function stopSubLoad() {
        var l = _subLoad;
        _subLoad = null;
        if (l) { clearInterval(l.timer); l.cancel.cancel(); }
    }
    // A subtitle file in an old Windows encoding, read as UTF-8, has lost its letters (�). Its bytes
    // again, the encoding worked out from them (as the service does for files it reads: service
    // oldEncoding), and decoded by the TV's browser (TextDecoder): Western, Central European,
    // Cyrillic, Greek, Turkish, Hebrew or Arabic.
    function oldCharset(buf) {
        var high = 0, ascii = 0, ce = 0, we = 0, tr = 0, alLam = 0, n = Math.min(buf.length, 262144), c = [], k;
        for (k = 0; k < 256; k++) { c[k] = 0; }
        function letter(b) { return (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A) || b >= 0xC0; }
        for (var i = 0; i < n; i++) {
            var b = buf[i], prev = i ? buf[i - 1] : 0x20, next = i + 1 < n ? buf[i + 1] : 0x20;
            if ((b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A)) { ascii++; continue; }
            if (b < 0x80) { continue; }
            c[b]++;
            if (b === 0xC7 && next === 0xE1) { alLam++; }
            if (b === 0xD0 || b === 0xDD || b === 0xDE || b === 0xF0 || b === 0xFD || b === 0xFE) { tr++; }
            if (b >= 0xC0) { high++; }
            if (b === 0x8C || b === 0x8D || b === 0x8F || b === 0x9C || b === 0x9D || b === 0x9F || b === 0xA5 || b === 0xB9 || b === 0xB3) { ce += 3; }
            else if (b === 0xBF) { if (letter(prev)) { ce += 3; } else if (letter(next)) { we += 2; } }
            else if (b === 0xA3) { if (letter(next)) { ce += 1; } }
            else if (b === 0xF8 || b === 0xD8 || b === 0xEC || b === 0xF9) { ce += 1; }
            else if (b === 0xE0 || b === 0xC0 || b === 0xA1) { we += 2; }
        }
        function sum(bs) { var t = 0; for (var j = 0; j < bs.length; j++) { t += c[bs[j]]; } return t; }
        if (high > 20 && high > (high + ascii) * 0.45) {
            var lowHigh = 0, all = 0;
            for (k = 0xC0; k <= 0xFF; k++) { all += c[k]; if (k < 0xE0) { lowHigh += c[k]; } }
            var s = [[sum([0xEE, 0xE5, 0xE0, 0xE8, 0xED, 0xF2]), 'windows-1251'],
                [sum([0xE1, 0xEF, 0xE9, 0xE5, 0xF4, 0xED]) + 2 * sum([0xDC, 0xDD, 0xDE, 0xDF, 0xFC, 0xFD, 0xFE]), 'windows-1253'],
                [sum([0xC7, 0xE1, 0xED, 0xE3, 0xE6, 0xE4]) + 3 * alLam, 'windows-1256'],
                [lowHigh > all * 0.1 ? 0 : sum([0xE9, 0xE5, 0xE4, 0xEC, 0xE0, 0xEE]), 'windows-1255']];
            s.sort(function (x, y) { return y[0] - x[0]; });
            return s[0][1];
        }
        if (tr >= 3 && tr > ce) { return 'windows-1254'; }
        return ce >= 2 && ce > we ? 'windows-1250' : 'windows-1252';
    }
    function oldText(bytes) {
        try { return new TextDecoder(oldCharset(bytes)).decode(bytes); } catch (e) { return null; }
    }
    // A zipped subtitle file (ZIP or gzip: by its name, or by what came): the TV's browser can't
    // unpack it, so the service does (/fsunzip), and from a ZIP of a season's files picks this
    // episode's (its number from the playing title's id, "tt…:season:episode").
    var ZIPPED_NAME = /\.(zip|gz)([?#]|$)/i;
    function looksZipped(text) {
        var t = '' + text;
        return t.indexOf('PK\u0003\u0004') === 0 || (t.charCodeAt(0) === 0x1f && (t.charCodeAt(1) === 0x8b || t.charCodeAt(1) === 0xFFFD));
    }
    function episodeOf(ctx) {
        var m = ctx && ctx.type === 'series' && /:(\d{1,4}):(\d{1,5})$/.exec(String(ctx.id || ''));
        return m ? { s: +m[1], e: +m[2] } : null;
    }
    function unzipped(track) {
        if (typeof LocalMedia === 'undefined' || !LocalMedia.askService || !LocalMedia.serviceUrl || !LocalMedia.serviceUrl('')) { return Promise.reject(new Error('no StremioK service here')); }
        var ep = episodeOf(S.ctx);
        return LocalMedia.askService('/fsunzip?u=' + encodeURIComponent(track.url) + (ep ? '&s=' + ep.s + '&e=' + ep.e : ''), SUB_FILE_MS + 8000, 6291456).then(function (r) {
            if (!r || typeof r.text !== 'string') { throw new Error('nothing unpacked'); }
            U.log('subs', 'A zipped subtitle file unpacked by the service' + (r.name ? ': ' + r.name + (r.files > 1 ? ' (of ' + r.files + ')' : '') : ''));
            return r.text;
        });
    }
    // A subtitle file: from those kept, else downloaded (the same one shared by whoever asks).
    function subText(track, cancel) {
        var kept = subFile(track.url);
        if (kept !== null) { return Promise.resolve(kept); }
        if (ZIPPED_NAME.test(track.url) && !track.headers) { return unzipped(track).then(function (text) { keepSubFile(track.url, text); return text; }); }
        return U.getText(track.url, SUB_FILE_MS, undefined, cancel || null, false, track.headers || null).then(function (text) {   // (a USB file's: the service's header where there's no token)
            if (!track.headers && looksZipped(text)) { return unzipped(track); }
            if (('' + text).indexOf('\uFFFD') === -1 || track.headers || typeof TextDecoder === 'undefined' || !U.getBytes) { return text; }
            return U.getBytes(track.url, SUB_FILE_MS).then(function (bytes) {
                var t2 = bytes && bytes.length ? oldText(bytes) : null;
                if (t2) { U.log('subs', 'A subtitle file in an old encoding: read as ' + oldCharset(bytes)); }
                return t2 || text;
            }, function () { return text; });
        }).then(function (text) { keepSubFile(track.url, text); return text; });
    }
    // onFail (a track picked for you): called when it can't be used, so the next one is tried.
    function loadTrack(track, onDone, onFail) {
        if (!U.parseUrl(track.url)) { U.toast(U.t('That subtitle track has no usable link')); return; }   // (http(s) only)
        var l = _subLoad;
        if (l && l.url === track.url && l.ctx === S.ctx) {   // (still coming: waited for, not asked for again)
            if (onDone) { l.done.push(onDone); }
            l.onFail = onFail || null;   // (picked by you while it came for you: yours now, no next one tried)
            U.toast(U.t('Still loading subtitles… {n} s', { n: l.secs }), 1500);
            return;
        }
        stopSubLoad();
        var forCtx = S.ctx, gen = ++_subGen;
        function stale() { return !S.active || S.ctx !== forCtx || gen !== _subGen; }   // (another playback, or another choice, meanwhile)
        var cancel = U.cancelToken(), mine = { url: track.url, ctx: forCtx, cancel: cancel, secs: 0, done: onDone ? [onDone] : [], onFail: onFail || null, timer: null };
        if (subFile(track.url) === null) {   // (a download: how long it's been, every second, till it's in)
            _subLoad = mine;
            U.toast(U.t('Loading subtitles…'), 1500);
            mine.timer = setInterval(function () { mine.secs++; if (_subLoad === mine) { U.toast(U.t('Loading subtitles… {n} s', { n: mine.secs }), 1500); } }, 1000);
        }
        // (it isn't coming: the built-in one that waited meanwhile, now, or once it plays)
        function notLoaded() { if (_embWant && _ticked) { wantEmbedded(_embWant); } }
        function finished() { clearInterval(mine.timer); if (_subLoad === mine) { _subLoad = null; } }
        function bad(why, toast) {
            _badSubs[track.url] = true;
            forgetSubFile(track.url);
            U.log('subs', 'A subtitle file' + (track.lang ? ' (' + track.lang + ')' : '') + ' from ' + hostOf(track.url) + ' ' + why + (mine.onFail ? ': the next one tried' : ''));
            if (mine.onFail && mine.onFail()) { return; }
            U.toast(toast);
            notLoaded();
        }
        onDone = function () { mine.done.forEach(function (f) { try { f(); } catch (e) {} }); };
        subText(track, cancel).then(function (text) {
            finished();
            if (stale()) { return; }
            var cues = parseCues(text), err = errorOnly(cues);
            if (!cues.length) { bad('couldn\'t be read', U.t('Could not parse subtitles')); return; }
            if (err) { bad('was only an error from its server: “' + err + '”', U.t('Failed to download subtitles')); return; }
            _embWant = null; _embLate = null; embOff();   // an addon track replaces a built-in one (one still waiting too)
            _cues = cues; _cueIdx = 0; _cueT = 0; _subOn = true; _subLabel = track.lang || 'on'; _subTrackUrl = track.url;
            _subTrackId = (track.id != null) ? track.id : null; _subDelay = 0;
            renderSubs();
            U.toast(U.t('Subtitles: {what}', { what: track.lang || U.t('on') }));
            onDone();
        }, function (e) { finished(); if (!stale()) { bad('couldn\'t be downloaded (' + ((e && e.message) || 'error') + ')', U.t('Failed to download subtitles')); } });
    }

    // ---------- the second subtitle ----------
    function secondEl() {
        var el = U.byId('subs2');
        if (!el) { el = document.createElement('div'); el.id = 'subs2'; el.className = 'hidden'; (S.subsEl.parentNode || document.body).appendChild(el); }
        return el;
    }
    function secondOff() {
        _sub2Gen++; _cues2 = null; _sub2Label = ''; sub2Stop();
        var el = U.byId('subs2');
        if (el) { el.className = 'hidden'; U.clear(el); }
    }
    // The language at the bottom (not shown twice).
    function mainKey() { return _subOn ? langKey(_subLabel) : (_embSub != null ? langKey(_embLang) : ''); }
    // The file's own text track in a language (#37), the variant chosen first: its place among
    // the file's subtitle tracks, or -1 (not an MKV through the service, none in it).
    function fileSub2(want, mi) {
        mi = mi || S.mi;
        var subs = (mi && mi.container === 'mkv' && mi.subs) || [], k = langKey(want), best = -1;
        if (!P.canSub2 || !P.canSub2() || !k) { return -1; }
        subs.forEach(function (t, i) {
            if (t.text === false || t.forced || !langMatches(k, t.lang || '')) { return; }
            if (best < 0 || (P.variantRank && P.variantRank(want, t) < P.variantRank(want, subs[best]))) { best = i; }
        });
        return best;
    }
    // The copy picked in Green › Second subtitle (#37), when it's in the language wanted and still
    // there: { url } (an addon's or a file next to the video) or { emb } (the file's own track);
    // null: the first addon track, else the file's own (startSecond). Kept with the playback
    // (ctx._sub2Pick), through another source of the same title as long as it's there.
    function sub2Pick(want, mi) {
        var p = S.ctx && S.ctx._sub2Pick;
        if (!p || !want || langKey(p.lang) !== langKey(want)) { return null; }
        if (p.url) { return _subTracks.some(function (t) { return t.url === p.url; }) ? p : null; }
        mi = mi || S.mi;
        var t = mi && mi.container === 'mkv' && (mi.subs || [])[p.emb];
        return (t && t.text !== false && P.canSub2 && P.canSub2() && langMatches(langKey(want), t.lang || '')) ? p : null;
    }
    // Has the file text tracks a second subtitle can come from (#37: the menu offers it then too)?
    function fileSub2Any() {
        var mi = S.mi;
        return !!(P.canSub2 && P.canSub2() && mi && mi.container === 'mkv' && (mi.subs || []).some(function (t) { return t.text !== false && !t.forced; }));
    }
    // (the file opened through the service anyway, its other subtitle tracks left out: the second
    // subtitle's track asked for in the same go — no addon track in that language known yet)
    P.sub2For = function (mi) {
        var want = getSubCfg().second, pick = sub2Pick(want, mi);
        if (pick) { return pick.emb >= 0 ? pick.emb : -1; }
        if (!want || want === 'off' || _subTracks.some(function (t) { return t.url && langMatches(want, t.lang); })) { return -1; }
        return fileSub2(want, mi);
    };
    // Its text from StremioK's service, asked for near the playing time as playback goes
    // (SUB2_POLL_MS), each answer merged into the second subtitle's cues.
    var SUB2_POLL_MS = 2500, _sub2Poll = null;
    function sub2Stop() { if (_sub2Poll) { clearTimeout(_sub2Poll); _sub2Poll = null; } }
    function sub2Fetch(i, forCtx, gen) {
        sub2Stop();
        if (!S.active || S.ctx !== forCtx || gen !== _sub2Gen) { return; }
        var url = P.sub2Cues ? P.sub2Cues() : '';
        function again() { _sub2Poll = setTimeout(function () { sub2Fetch(i, forCtx, gen); }, SUB2_POLL_MS); }
        if (!url) { if (!(S.ctx && S.ctx._sub2 >= 0)) { _sub2Label = ''; _cues2 = null; return; } again(); return; }   // (the file not through the service yet; another source: asked anew by startSecond)
        U.getJSON(url + (url.indexOf('?') === -1 ? '?' : '&') + 'from=' + Math.max(0, Math.floor(S.cur - _subDelay)), 4000, 1048576).then(function (r) {
            if (!S.active || S.ctx !== forCtx || gen !== _sub2Gen) { return; }
            var got = (r && r.cues) || [];
            if (got.length) {
                var have = _cues2 || [], seen = {};
                have.forEach(function (c) { seen[c.start + '|' + c.text] = 1; });
                got.forEach(function (c) { var cue = { start: +c.s, end: +c.e, text: '' + c.t }; if (!seen[cue.start + '|' + cue.text] && cue.end > cue.start) { have.push(cue); seen[cue.start + '|' + cue.text] = 1; } });
                have.sort(function (a, b) { return a.start - b.start; });
                if (have.length > 6000) { var t = S.cur; have = have.filter(function (c) { return Math.abs(c.start - t) < 1800; }); }
                _cues2 = have; _sub2Label = 'emb:' + i; _cue2Idx = 0; _cue2T = 0;
                secondEl(); renderSecond();
            }
            again();
        }, function (e) {
            if (/HTTP 404/.test((e && e.message) || '')) { U.log('subs', 'Second subtitle: the file\'s own track can\'t be read here (not an MKV from a share or a source)'); return; }   // (a folder kind the service doesn't read: not asked again)
            again();
        });
    }
    // Load the second language's first addon track (when it's set and isn't what's at the bottom);
    // none: the file's own track in it, through StremioK's service (fileSub2).
    function startSecond() {
        var want = getSubCfg().second;
        if (!want || want === 'off') { secondOff(); return; }
        var pick = sub2Pick(want);
        var track = pick ? (pick.url ? _subTracks.filter(function (t) { return t.url === pick.url; })[0] : null)
            : _subTracks.filter(function (t) { return t.url && langMatches(want, t.lang); })[0];
        if (!track) {
            var i = pick ? pick.emb : fileSub2(want);
            if (i < 0) { secondOff(); return; }
            if (!S.playing) { setTimeout(function () { if (S.active) { startSecond(); } }, 1500); return; }   // (opened again only once it plays: not in the middle of its start)
            if (_sub2Label === 'emb:' + i && _sub2Poll) { return; }
            if (_sub2Label !== 'emb:' + i) { _cues2 = null; }
            var g2 = ++_sub2Gen;
            _sub2Label = 'emb:' + i;
            P.sub2Open(i);
            sub2Fetch(i, S.ctx, g2);
            return;
        }
        if (_cues2 && _sub2Label === track.url) { return; }
        sub2Stop();
        var forCtx = S.ctx, gen = ++_sub2Gen;
        subText(track).then(function (text) {
            if (!S.active || S.ctx !== forCtx || gen !== _sub2Gen) { return; }
            var cues = parseCues(text);
            if (!cues.length) { return; }
            _cues2 = cues; _sub2Label = track.url; _cue2Idx = 0; _cue2T = 0;
            secondEl();
            renderSecond();
        }, function () {});
    }
    function renderSecond() {
        var el = U.byId('subs2');
        if (!el) { return; }
        var want = getSubCfg().second, show = '';
        if (_cues2 && want !== 'off' && langKey(want) !== mainKey()) {
            var t = S.cur - _subDelay;
            if (t < _cue2T) { _cue2Idx = 0; }
            _cue2T = t;
            while (_cue2Idx < _cues2.length && _cues2[_cue2Idx].end < t) { _cue2Idx++; }
            for (var i = _cue2Idx; i < _cues2.length; i++) {
                if (_cues2[i].start <= t && t <= _cues2[i].end) { show = _cues2[i].text; break; }
                if (_cues2[i].start > t) { break; }
            }
        }
        if (!show) { el.className = 'hidden'; return; }
        el.className = '';
        var span = el.firstChild;
        if (!span) { span = document.createElement('span'); el.appendChild(span); }
        var ver = P.subCfgVersion ? P.subCfgVersion() : -1;
        if (span.__styled !== ver || ver === -1) {   // (styled when made, and when the subtitle settings change: not every tick)
            styleSpan(span);
            el.style.bottom = '';   // (styleSpan places the bottom one: this one stays at the top)
            span.__styled = ver;
        }
        if (span.textContent !== show) { span.textContent = show; }
    }
    // Green › Second subtitle: Off, or a language the addons have (the same setting as Settings').
    function secondMenu() {
        var keys = [], cur = getSubCfg().second;
        _subTracks.forEach(function (t) { var k = langKey(t.lang); if (t.url && k && keys.indexOf(k) === -1) { keys.push(k); } });
        // (and the file's own text tracks' languages, when it can play through StremioK's service: #37)
        if (P.canSub2 && P.canSub2() && S.mi && S.mi.container === 'mkv') {
            (S.mi.subs || []).forEach(function (t) { var k = langKey(t.lang || ''); if (t.text !== false && !t.forced && k && keys.indexOf(k) === -1) { keys.push(k); } });
        }
        var items = [{ label: U.t('Off'), sel: cur === 'off', run: function () { var c = getSubCfg(); c.second = 'off'; setSubCfg(c); secondOff(); popMenu(); } }];
        keys.forEach(function (k) {
            var opts = sub2Options(k);
            items.push({ label: langName(k), sel: langKey(cur) === k,
                detail: opts.length > 1 ? U.tn(opts.length, '{n} option', '{n} options') : undefined,
                run: function () {
                    if (opts.length > 1) { pushMenu(secondTracksMenu(k)); return; }   // (#37: which copy — built into the file, next to it, an addon's)
                    var c = getSubCfg(); c.second = /^[a-z]{2,3}$/.test(k) ? k : 'off'; setSubCfg(c);
                    if (S.ctx) { delete S.ctx._sub2Pick; }
                    secondOff(); startSecond(); popMenu();
                } });
        });
        var idx = 0;
        items.forEach(function (it, i) { if (it.sel) { idx = i; } });
        return { title: U.t('Second subtitle (at the top)'), items: items, idx: idx };
    }
    // A language's copies for the second subtitle (#37): the file's own text tracks first (read by
    // StremioK's service), then each addon's or file next to the video, as the main menu lists them.
    function sub2Options(k) {
        var out = [];
        if (P.canSub2 && P.canSub2() && S.mi && S.mi.container === 'mkv') {
            (S.mi.subs || []).forEach(function (t, i) { if (t.text !== false && !t.forced && langKey(t.lang || '') === k) { out.push({ emb: i, t: t }); } });
        }
        _subTracks.forEach(function (t) { if (t.url && langKey(t.lang) === k) { out.push({ track: t }); } });
        return out;
    }
    function secondTracksMenu(k) {
        var idx = 0, nAddon = 0, nEmb = 0, opts = sub2Options(k), cur = getSubCfg().second;
        var items = opts.map(function (o, j) {
            var on = langKey(cur) === k && (o.track ? _sub2Label === o.track.url : _sub2Label === 'emb:' + o.emb);
            if (on) { idx = j; }
            var label;
            if (o.track) {
                var t = o.track;
                nAddon++;
                label = t._file ? t._addon + '  ·  ' + t._file : (t._addon || U.t('Source')) + '  ·  ' + U.t('option {n}', { n: nAddon });
            } else {
                nEmb++;
                var name = o.t.name ? ('' + o.t.name).slice(0, 60) : '';
                label = U.t('Built into the file') + '  ·  ' + (name || U.t('track {n}', { n: o.emb + 1 }));
            }
            return { label: label, sel: on, run: function () {
                var c = getSubCfg(); c.second = /^[a-z]{2,3}$/.test(k) ? k : 'off'; setSubCfg(c);
                if (S.ctx) { S.ctx._sub2Pick = o.track ? { lang: k, url: o.track.url } : { lang: k, emb: o.emb }; }
                secondOff(); startSecond();
                if (menuOpen()) { replaceTop(secondTracksMenu(k)); }
            } };
        });
        return { title: U.t('Second subtitle: {language}', { language: langName(k) }), items: items, idx: idx };
    }

    // Your own pick in the menu (Off, a built-in track, an addon's, closed captions; Home
    // Assistant's too): a built-in one still waiting to be put on (your default, the one from
    // before the film opened again) is dropped, not put on over it. (Not in subsOff:
    // selectEmbeddedSub calls that for the waiting one itself.)
    // keep: a pick that has yet to come (an addon's file, captions): what was on, or picked, before
    // the film opened again goes on waiting, in case it doesn't.
    function subPicked(keep) {
        _picks++;
        if (!keep || !yours(_embWant)) { _embWant = null; }
        if (!keep || !yours(_embLate)) { _embLate = null; }
    }
    function yours(w) { return !!w && !!(w.file || w.picked); }   // (it was on, or you picked it: not a default still waiting)
    function pickedHere() { return _picks !== _picksBase; }   // (you have picked in this playback: nothing is chosen for you any more)
    function subsOff() {
        _subGen++; stopSubLoad();   // (a download under way for a track: stopped)
        _subOn = false; _cues = null; _subLabel = ''; _subTrackUrl = ''; _subTrackId = null; _subDelay = 0;
        _embLate = null; embOff();
        S.subsEl.className = 'hidden'; U.clear(S.subsEl);
    }

    // ---------- built-in (embedded) subtitle tracks ----------
    // AVPlay lists the file's own text tracks (e.g. an MKV's SRT/ASS tracks) and, once
    // one is selected and not silenced, hands over each line via onsubtitlechange;
    // StremioK draws it like an addon subtitle. Like audio, a track is only switched
    // once playback runs. Image-based tracks (PGS) produce no text and show nothing.
    function getTextTracks() {
        if (!P.useAV) { return []; }
        try {
            var all = avplay.getTotalTrackInfo() || [], out = [];
            for (var i = 0; i < all.length; i++) { if (('' + all[i].type).toUpperCase() === 'TEXT') { out.push(all[i]); } }
            return out;
        } catch (e) { return []; }
    }
    // A built-in track's language: the TV's, else the file's own for it (the 2017 TV states none
    // for an MKV's subtitle tracks: P.fileTrack).
    // The file a built-in track's place belongs to: the source's file (its name and size, else its
    // link without the query), and which of its subtitle tracks StremioK's service kept (that
    // changes the places).
    function embFileKey(ctx) {
        ctx = ctx || S.ctx;
        if (!ctx) { return ''; }
        var bh = (ctx.stream && ctx.stream.behaviorHints) || {};
        var base = bh.filename ? bh.filename + '|' + (bh.videoSize || '') : ('' + (ctx.url || '')).split(/[?#]/)[0];
        return base + (ctx._blank ? '|kept:' + ctx._blank.join(',') : '');
    }
    function rememberEmb(sel) { sel.embedded = true; sel.file = embFileKey(); rememberSub(S.ctx.id, sel); }
    function textLang(tr) {
        var l = trackLang(tr);
        if (l && !P.langUnstated(l)) { return l; }
        var tracks = getTextTracks(), i = -1;
        for (var k = 0; k < tracks.length; k++) { if (tracks[k].index === tr.index) { i = k; break; } }
        var own = i >= 0 && P.fileTrack ? P.fileTrack('subs', tracks, i) : null;
        return own && own.lang ? own.lang : l;
    }

    // (applied once playback runs and the TV lists its tracks; at once when there can be none to
    // wait for: no TV player, a YouTube video, a file whose details list no subtitle track)
    function noBuiltIn() { return !P.useAV || !!(S.ctx && S.ctx.yt) || !!(S.mi && S.mi.container && !(S.mi.subs || []).length); }
    function wantEmbedded(w) { _embWant = w; if (_ticked || noBuiltIn()) { applyEmbeddedWant(); } }
    // The file's details in (or not to be had): a pick that waited for them, now.
    P.subsMiIn = function () { if (_embWant && _ticked) { try { applyEmbeddedWant(); } catch (e) {} } try { startSecond(); } catch (e2) {} };   // (the file's tracks known: a built-in second subtitle may be one of them)
    function applyEmbeddedWant() {
        var w = _embWant; _embWant = null; _embLate = null;
        if (!w || (_subOn && !w.picked)) { return; }   // an addon track was chosen meanwhile (captions you picked replace it)
        if (_subLoad && (w.nth == null || w.picked)) { _embWant = w; return; }   // (its file is still coming: kept in case it doesn't, see loadTrack; captions turned on by themselves don't wait for that)
        var tracks = getTextTracks(), pick = null, key = w.lang ? langKey(w.lang) : '';
        // (of a language's tracks, by the file's header: a plain one in text, then SDH, then a
        // forced one — a picture one, PGS, shows nothing here, so last)
        var own = P.fileTracks ? P.fileTracks('subs', tracks) : null;
        // (pref: the language chosen, maybe a variant, "spa-419": its tracks first, by their tag or name)
        function best(match, pref) {
            var c = tracks.filter(match);
            if (c.length < 2) { return c[0] || null; }
            var o = function (t) { return (own && own[tracks.indexOf(t)]) || {}; };
            var vr = function (t) { var f = o(t); return P.variantRank(pref, { lang: textLang(t), bcp: f.bcp, name: f.name }); };
            var rank = function (t) { var f = o(t); return f.text === false ? 3 : f.forced ? 2 : f.hi ? 1 : 0; };
            return c.slice().sort(function (x, y) { return vr(x) - vr(y) || rank(x) - rank(y) || c.indexOf(x) - c.indexOf(y); })[0];
        }
        // (a subtitle file in that language, the variant chosen first, else in the list's order)
        function bestFile(k, pref) {
            var c = _subTracks.filter(function (t) { return !_badSubs[t.url] && langMatches(k, t.lang); });
            return c.slice().sort(function (x, y) { return P.variantRank(pref, x) - P.variantRank(pref, y) || c.indexOf(x) - c.indexOf(y); })[0] || null;
        }
        if (w.file && w.file !== embFileKey()) { w = { lang: w.lang, lang2: w.lang2, auto: w.auto, file: embFileKey() }; }   // (reopened with other tracks: its place means nothing there)
        if (w.index != null) {
            pick = tracks.find(function (t) { return t.index === w.index && (!key || langKey(textLang(t)) === key); }) || null;
        }
        if (!pick && key) { pick = best(function (t) { return langMatches(key, textLang(t)); }, w.lang); }
        // (no language from the TV, the file's details still being read: picked once they're in,
        // subsMiIn, so your language built into the file isn't passed over)
        if (!pick && P.miPending && P.miPending() && tracks.length && tracks.every(function (t) { return P.langUnstated(trackLang(t)); })) { _embWant = w; return; }
        if (!pick && w.early) { return; }   // (only a built-in one, early: the rest once the files are in)
        // (your default language not built in: a subtitle file in it, in the list's order)
        var file = !pick && key && w.auto ? bestFile(key, w.lang) : null;
        if (file) { loadTrack(file, null, nextFile(key, w.lang, 3)); return; }
        if (!pick && w.nth != null && S.ctx && S.ctx._relayCc) { pick = tracks[w.nth] || null; }   // (a live channel's closed captions: in the order asked for)
        if (!pick && w.lang2) {   // nothing in the default language anywhere: the second choice, the same way
            var key2 = langKey(w.lang2);
            pick = best(function (t) { return langMatches(key2, textLang(t)); }, w.lang2);
            var dl = pick ? null : bestFile(key2, w.lang2);
            if (dl) { loadTrack(dl, null, nextFile(key2, w.lang2, 3)); return; }
        }
        // (a 2015–2016 TV: the sound's own switch and its reload first — after this one, that reload opens the film again)
        if (pick && !S.isLive && P.tizen2() && P.audioSettling()) { _embLate = w; return; }
        if (pick) { selectEmbeddedSub(pick); _embNudge = { index: pick.index, at: Date.now() + EMB_NUDGE_MS }; }
    }
    // (a file picked for you that can't be used: the next in that language, up to left more; true: one tried)
    function nextFile(k, pref, left) {
        return function () {
            if (left <= 0) { return false; }
            var c = _subTracks.filter(function (t) { return !_badSubs[t.url] && langMatches(k, t.lang); });
            var f = c.slice().sort(function (x, y) { return P.variantRank(pref, x) - P.variantRank(pref, y) || c.indexOf(x) - c.indexOf(y); })[0];
            if (!f) { return false; }
            loadTrack(f, null, nextFile(k, pref, left - 1));
            return true;
        };
    }
    function selectEmbeddedSub(tr) {
        subsOff();   // addon subtitles (and any other built-in track) off
        try { avplay.setSilentSubtitle(false); } catch (e) {}
        selectText(tr.index);
        _embSub = tr.index; _embLang = textLang(tr);
        U.toast(U.t('Subtitles: {what}', { what: (_embLang || U.t('on')) + ' ' + (S.ctx && S.ctx._relayCc ? U.t('(closed captions)') : U.t('(built-in)')) }), 1800);
    }
    function embOff() {
        if (_embSub != null) { try { avplay.setSilentSubtitle(true); } catch (e) {} }
        _embSub = null; _embLang = ''; _embQueue = [];
        if (_embTimer) { clearTimeout(_embTimer); _embTimer = null; }
    }
    // A built-in track's line, as the TV's player hands it over (at its time: so it can be held
    // back for later, never shown earlier). Held, it's drawn once playback reaches its time
    // (renderSubs, every play-time report); a jump in between drops it.
    // Settings › Subtitles › Skip lines with: a line with one of your words in it (capitals or not:
    // "OPENSUBTITLES" for the subtitle site's ads, ".srt" for a file's own name) isn't shown; a
    // subtitle with nothing else isn't either. None by default. And [Sounds] and speaker names ›
    // Left out (an idea from APL TV): noSounds.
    // skipper() -> fn(text) -> the text without those lines (read once per track: not per line)
    var _skipRe = { key: null, re: null };
    function skipper() {
        var cfg = getSubCfg(), words = cfg.skip || [], key = words.join('\u0001'), sdh = cfg.sounds === 'off';
        if (!words.length && !sdh) { return function (t) { return t; }; }
        if (words.length && _skipRe.key !== key) { _skipRe = { key: key, re: new RegExp(words.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|'), 'i') }; }
        var re = words.length ? _skipRe.re : null;
        return function (text) {
            text = '' + text;
            if (re && re.test(text)) { text = text.split('\n').filter(function (l) { return !re.test(l); }).join('\n').trim(); }
            return sdh ? noSounds(text) : text;
        };
    }
    // Subtitles for the hard of hearing, as plain ones: [door creaks] and (laughs) left out, and a
    // speaker's name in capitals before a colon (JOHN:, MAN 2:, - NARRATOR:), the dialogue dash
    // kept; a line left with nothing to read (a "♪" alone, a dash) goes.
    var SDH_NOTE = /\[[^\]\n]{0,80}\]|\([^)\n]{0,80}\)/g;
    var SDH_NAME = /^(\s*[-\u2013\u2014]?\s*)(?=(?:[^:\n]*?[A-Z\u00c0-\u00de\u0410-\u042f\u0401]){2})[A-Z0-9\u00c0-\u00de\u0410-\u042f\u0401][A-Z0-9\u00c0-\u00de\u0410-\u042f\u0401 .'\u2019&#-]{0,30}:(?!\d)\s*/;
    function noSounds(text) {
        if (!/[\[(:\u266a\u266b]/.test(text)) { return text; }
        return text.split('\n').map(function (l) {
            return l.replace(SDH_NOTE, ' ').replace(SDH_NAME, '$1').replace(/[ \t]{2,}/g, ' ').replace(/^(\s*[-\u2013\u2014])\s+/, '$1 ').trim();
        }).filter(function (l) { return /[^\s\-\u2013\u2014\u266a\u266b#*.,:;!?\u2026]/.test(l); }).join('\n');
    }
    function showEmbeddedText(text, duration) {
        if (_embSub == null || _subOn || Date.now() < _embQuiet) { return; }   // (the other track's, while nudging)
        text = skipper()('' + (text || ''));
        if (!text) { return; }
        if (_embDelay > 0) {
            _embQueue.push({ due: S.cur + _embDelay, from: S.cur, text: text, duration: duration });
            if (_embQueue.length > 50) { _embQueue.shift(); }
            return;
        }
        drawEmbedded(text, duration);
    }
    function flushEmbQueue() {
        var keep = [], show = null;
        _embQueue.forEach(function (q) {
            if (S.cur < q.from - 1 || S.cur > q.due + 3) { return; }   // (a jump back or ahead since: dropped)
            if (S.cur >= q.due) { show = q; } else { keep.push(q); }
        });
        _embQueue = keep;
        if (show) { drawEmbedded(show.text, show.duration); }
    }
    function drawEmbedded(text, duration) {
        if (_embSub == null || _subOn) { return; }
        if (_embTimer) { clearTimeout(_embTimer); _embTimer = null; }
        var t = noTags(('' + (text || '')).replace(/<br\s*\/?>/gi, '\n')).replace(/\{[^}]+\}/g, '').trim();
        if (!t) { S.subsEl.className = 'hidden'; return; }
        S.subsEl.className = '';
        var span = S.subsEl.firstChild;
        if (!span) { span = document.createElement('span'); S.subsEl.appendChild(span); styleSpan(span); }
        span.textContent = t; span.__list = null;
        _embTimer = setTimeout(function () { S.subsEl.className = 'hidden'; }, Math.max(500, (+duration) || 3000));
    }

    // ---------- menus ----------
    function applyStyleNow() {
        var span = S.subsEl.firstChild;
        if (span) { styleSpan(span); }
    }

    function subConfigMenu() {
        var items = [
            { label: U.t('Language'), run: function () { pushMenu(langMenu()); } },
            { label: U.t('Size'), run: function () { pushMenu(sizeMenu()); } },
            { label: U.t('Color'), run: function () { pushMenu(optionMenu(U.t('Subtitle color'), 'color', P.SUB_COLORS)); } },
            { label: U.t('Background'), run: function () { pushMenu(optionMenu(U.t('Subtitle background'), 'bg', P.SUB_BGS)); } },
            { label: U.t('Edge'), run: function () { pushMenu(optionMenu(U.t('Subtitle edge'), 'edge', P.SUB_EDGES)); } },
            { label: U.t('Position'), run: function () { pushMenu(optionMenu(U.t('Subtitle position'), 'pos', P.SUB_POSITIONS)); } },
            { label: U.t('Font'), run: function () { pushMenu(fontMenu()); } }
        ];
        // timing applies to addon subtitles (built-in ones are timed by the player)
        if (_subOn) { items.splice(1, 0, { label: U.t('Timing'), detail: fmtDelay(_subDelay), run: function () { pushMenu(timingMenu(5)); } }); }   // (opens on the small steps)
        else if (_embSub != null) { items.splice(1, 0, { label: U.t('Timing'), detail: fmtDelay(_embDelay) + '  ·  ' + U.t('built-in: later only'), run: function () { pushMenu(embTimingMenu(0)); } }); }
        return { title: U.t('Subtitles'), idx: 0, items: items, rebuild: subConfigMenu };
    }

    function fmtDelay(d) { return (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toFixed(1) + ' s'; }
    // Nudge addon subtitles earlier/later; kept per title with that subtitle file.
    function timingMenu(idx) {
        function to(next) {
            return function () {
                _subDelay = Math.round(next() * 10) / 10;
                rememberSub(S.ctx.id, { lang: _subLabel, url: _subTrackUrl, trackId: _subTrackId, delay: _subDelay });
                renderSubs();
                replaceTop(timingMenu(topMenu().idx));
                U.toast(U.t('Subtitles: {what}', { what: fmtDelay(_subDelay) + ' ' + (_subDelay > 0 ? U.t('(later)') : _subDelay < 0 ? U.t('(earlier)') : U.t('(as in the file)')) }), 1500);
            };
        }
        return { title: U.t('Subtitle timing: {delay}', { delay: fmtDelay(_subDelay) }), idx: idx || 0, items: [
            // by ear: the moment you hear a line sets the timing (then the steps fine-tune it)
            { label: U.t('Press when you hear it'), detail: U.t('the next line: OK the moment it’s said'), run: function () { pushMenu(earMenu()); } },
            { label: U.t('Pick the line being said'), detail: U.t('from the lines around now'), run: function () { pushMenu(lineMenu()); } },
            // (a file made for another release can be seconds off: the big steps get there)
            { label: U.t('Earlier  −5 s'), run: to(function () { return _subDelay - 5; }) },
            { label: U.t('Earlier  −1 s'), run: to(function () { return _subDelay - 1; }) },
            { label: U.t('Earlier  −0.5 s'), run: to(function () { return _subDelay - 0.5; }) },
            { label: U.t('Earlier  −0.1 s'), run: to(function () { return _subDelay - 0.1; }) },
            { label: U.t('Later  +0.1 s'), run: to(function () { return _subDelay + 0.1; }) },
            { label: U.t('Later  +0.5 s'), run: to(function () { return _subDelay + 0.5; }) },
            { label: U.t('Later  +1 s'), run: to(function () { return _subDelay + 1; }) },
            { label: U.t('Later  +5 s'), run: to(function () { return _subDelay + 5; }) },
            { label: U.t('Reset'), run: to(function () { return 0; }) }
        ] };
    }

    // Sync by ear: the line said now is the file's line at `start`, so the timing is the gap.
    function syncTo(start) {
        _subDelay = Math.round((S.cur - start) * 10) / 10;
        rememberSub(S.ctx.id, { lang: _subLabel, url: _subTrackUrl, trackId: _subTrackId, delay: _subDelay });
        renderSubs();
        popMenu();
        replaceTop(timingMenu(topMenu().idx));
        U.toast(U.t('Subtitles: {what}', { what: fmtDelay(_subDelay) + ' ' + (_subDelay > 0 ? U.t('(later)') : _subDelay < 0 ? U.t('(earlier)') : U.t('(as in the file)')) }), 1800);
    }
    function lineText(c) { return '“' + noTags('' + c.text).replace(/\s+/g, ' ').trim().slice(0, 70) + '”'; }
    // The next line coming up (as timed now): OK the moment it's said.
    function earMenu() {
        var t = S.cur - _subDelay, next = null;
        for (var i = 0; _cues && i < _cues.length; i++) { if (_cues[i].start > t + 0.3) { next = _cues[i]; break; } }
        if (!next) { return { title: U.t('Press when you hear it'), idx: 0, items: [{ label: U.t('No line coming up'), run: function () { popMenu(); } }] }; }
        return { title: U.t('Press OK when you hear it'), idx: 0, items: [{ label: lineText(next), detail: U.t('OK the moment it’s said   ·   BACK: never mind'), run: function () { syncTo(next.start); } }] };
    }
    // The lines around now (as timed now): pick the one being said, or just said.
    function lineMenu() {
        var t = S.cur - _subDelay, at = 0;
        for (var i = 0; _cues && i < _cues.length; i++) { if (_cues[i].start <= t) { at = i; } }
        var from = Math.max(0, at - 4), list = (_cues || []).slice(from, at + 4);
        if (!list.length) { return { title: U.t('Pick the line being said'), idx: 0, items: [{ label: U.t('No lines in this file'), run: function () { popMenu(); } }] }; }
        return { title: U.t('Pick the line being said'), idx: at - from, items: list.map(function (c) {
            return { label: lineText(c), detail: U.t('at {at} in the file', { at: U.fmtTime(c.start) }), run: function () { syncTo(c.start); } };
        }) };
    }

    // A built-in track's timing: its lines held back (later); they can't come earlier than the
    // TV's player gives them. Kept per title with that track.
    function embTimingMenu(idx) {
        function to(next) {
            return function () {
                var want = Math.round(next() * 10) / 10;
                _embDelay = Math.max(0, want);
                _embQueue = [];
                rememberEmb({ index: _embSub, lang: _embLang, delay: _embDelay });
                replaceTop(embTimingMenu(topMenu().idx));
                U.toast(want < 0 ? U.t('Built-in subtitles can\'t come earlier than the file has them') : U.t('Subtitles: {what}', { what: fmtDelay(_embDelay) + ' ' + (_embDelay ? U.t('(later)') : U.t('(as in the file)')) }), 1800);
            };
        }
        return { title: U.t('Built-in subtitle timing: {delay}', { delay: fmtDelay(_embDelay) }), idx: idx || 0, items: [
            { label: U.t('Later  +0.1 s'), run: to(function () { return _embDelay + 0.1; }) },
            { label: U.t('Later  +0.5 s'), run: to(function () { return _embDelay + 0.5; }) },
            { label: U.t('Later  +1 s'), run: to(function () { return _embDelay + 1; }) },
            { label: U.t('Later  +5 s'), run: to(function () { return _embDelay + 5; }) },
            { label: U.t('Back  −0.5 s'), run: to(function () { return _embDelay - 0.5; }) },
            { label: U.t('Back  −1 s'), run: to(function () { return _embDelay - 1; }) },
            { label: U.t('Reset (as in the file)'), run: to(function () { return 0; }) }
        ] };
    }

    // Level 1: Off + one row per language (with option count).
    // Level 1: one entry per language, spellings merged ("en", "eng" and "English" are one
    // group), named in full, with the file's own tracks in the same groups as the addons'.
    // Order: the language showing now, the preferred language, then by name.
    // Only my languages (Settings, Off by default): just your default, second-choice and
    // second-subtitle languages, the one showing, and tracks that don't say their language;
    // Other languages, after them, lists the rest (all: that list).
    function langMenu(all) {
        var groups = Object.create(null), order = [];   // (no inherited names: a language an addon calls "__proto__" is just a key)
        function key(l) { var k = langKey(l); return P.langUnstated(k) ? '' : k; }   // (no language, "und"…: one Unknown language)
        function add(k, item) {
            if (!groups[k]) { groups[k] = []; order.push(k); }
            groups[k].push(item);
        }
        getTextTracks().forEach(function (tr, i) { add(key(textLang(tr)), { emb: tr, n: i }); });
        var offer = S.ctx && !S.ctx._relayCc ? S.ctx._ccOffer : null;   // (a live channel's closed captions, not on yet)
        (offer || []).forEach(function (c, i) { add(key(c.lang || ''), { cc: c, n: i, emb: true }); });
        _subTracks.forEach(function (tr) { add(key(tr.lang), { track: tr }); });
        var curKey = _subOn ? key(_subLabel) : (_embSub != null ? key(_embLang) : null);
        var pref = getSubCfg().lang;
        var prefs = [curKey, pref].filter(function (x) { return x && x !== 'off'; });
        var cfg = getSubCfg(), hidden = 0;
        var mine = [cfg.lang, cfg.lang2, cfg.second].filter(function (l) { return l && l !== 'off' && l !== 'none'; });
        if (cfg.only === 'on' && !all && mine.length) {
            order = order.filter(function (k) {
                var keep = k === curKey || k === '' || mine.some(function (l) { return langKey(l) === k || langMatches(l, k); });
                if (!keep) { hidden++; }
                return keep;
            });
        }
        order.sort(function (a, b) {
            var ra = langRank(a, prefs), rb = langRank(b, prefs);
            if (ra !== rb) { return ra - rb; }
            var na = langName(a), nb = langName(b);
            return na < nb ? -1 : na > nb ? 1 : 0;
        });
        var items = [{ label: U.t('Off'), lang: true, sel: !_subOn && _embSub == null, run: function () { subPicked(); subsOff(); secondOff(); rememberSub(S.ctx.id, { off: true }); closeMenu(); } }];
        order.forEach(function (k) {
            var list = groups[k], n = list.length, emb = list.filter(function (x) { return x.emb; }).length;
            items.push({ label: langName(k),
                detail: U.tn(n, '{n} option', '{n} options') + (emb ? ', ' + (emb === n ? inFile() : emb + ' ' + inFile()) : ''),
                sel: (k === curKey),
                run: function () { pushMenu(langTracksMenu(k, list)); },
                lang: true, choose: function () { var m = langTracksMenu(k, list), it = m.items[m.idx] || m.items[0]; if (it) { it.run(); } } });   // (Home Assistant: the language's chosen track, or its first)
        });
        if (hidden) { items.push({ label: U.t('Other languages'), detail: U.t('{n} more', { n: hidden }), run: function () { pushMenu(langMenu(true)); } }); }
        var sec = getSubCfg().second;
        if (_subTracks.length || fileSub2Any()) { items.push({ label: U.t('Second subtitle:') + ' ' + (sec === 'off' ? U.t('Off') : langName(sec)), detail: U.t('At the top, at the same time'), run: function () { pushMenu(secondMenu()); } }); }
        var idx = 0;
        for (var i = 0; i < items.length; i++) { if (items[i].sel) { idx = i; break; } }
        return { title: all ? U.t('All subtitle languages') : U.t('Subtitle language'), items: items, idx: idx, rebuild: function () { return langMenu(all); } };
    }

    function inFile() { return S.ctx && (S.ctx._relayCc || S.ctx._ccOffer) ? U.t('closed captions') : U.t('in the file'); }
    // Level 2: the tracks in one language: the file's own first, then each addon's.
    // Picking a track keeps the menu open, the checkmark on it (an addon's once it loads), so
    // several can be tried in a row: the file's own the same as an addon's.
    function langTracksMenu(key, list) {
        var idx = 0, nAddon = 0;
        list = list.filter(function (x) { return x.emb; }).concat(list.filter(function (x) { return !x.emb; }));
        var items = list.map(function (x, i) {
            if (x.cc) {   // (turning a live channel's closed captions on: it restarts with them)
                var c = x.cc;
                return { label: U.t('Closed captions ({ch})', { ch: c.ch }), detail: U.t('The channel restarts with them'),
                    run: function () {
                        closeMenu(); subPicked(true); _subGen++; stopSubLoad();   // (an addon's file under way: not over this pick)
                        if (_embWant && _ticked) { wantEmbedded(_embWant); }   // (the built-in one that waited for that file: on, in case the captions don't come)
                        rememberSub(S.ctx.id, { embedded: true, nth: x.n, lang: c.lang }); P.ccOn(c);
                    } };
            }
            if (x.emb) {
                var tr = x.emb, l = textLang(tr), own = P.fileTrack ? P.fileTrack('subs', getTextTracks(), x.n) : null;
                if (_embSub === tr.index) { idx = i; }
                var named = l && !P.langUnstated(l) ? langName(langKey(l)) : '';   // ("English", as the audio list says it)
                return { label: (S.ctx && S.ctx._relayCc ? U.t('Closed captions') : U.t('Built into the file')) + (named ? '  ·  ' + named : l ? '  (' + l + ')' : '  ·  ' + U.t('track {n}', { n: x.n + 1 })), sel: _embSub === tr.index,
                    detail: own && P.fileTrackNote ? P.fileTrackNote(own) || undefined : undefined,   // (its own name and marks, from the file's header)
                    run: function () {
                        subPicked(); _embDelay = 0; _embQueue = []; _embNudge = null;
                        // (before the first play-time report: put on then; a switch ahead of the opening jump freezes a 2015–2016 TV)
                        if (_ticked) { selectEmbeddedSub(tr); } else { subsOff(); _embWant = { index: tr.index, lang: l, file: embFileKey() }; }
                        rememberEmb({ index: tr.index, lang: l });
                        if (menuOpen()) { replaceTop(langTracksMenu(key, list)); }
                    } };
            }
            var t = x.track;
            nAddon++;
            if (_subTrackUrl === t.url) { idx = i; }
            return { label: t._file ? t._addon + '  ·  ' + t._file : (t._addon || U.t('Source')) + '  ·  ' + U.t('option {n}', { n: nAddon }) +
                    (t.lang && langName(t.lang).toLowerCase() !== ('' + t.lang).toLowerCase() ? '  (' + t.lang + ')' : ''),
                sel: (_subTrackUrl === t.url),
                run: function () {
                    subPicked(true);   // (a built-in one still waiting: not put on over this pick)
                    loadTrack(t, function () {
                        if (menuOpen()) { replaceTop(langTracksMenu(key, list)); }
                    });
                    rememberSub(S.ctx.id, { lang: t.lang, url: t.url, trackId: t.id });
                } };
        });
        return { title: U.t('{language} subtitles', { language: langName(key) }), items: items, idx: idx };
    }

    function optionMenu(title, key, opts) {
        var cfg = getSubCfg();
        var idx = 0;
        var items = opts.map(function (p, i) {
            if (cfg[key] === p[0]) { idx = i; }
            return { label: p[1], sel: (cfg[key] === p[0]), run: function () {
                var c = getSubCfg(); c[key] = p[0]; setSubCfg(c); applyStyleNow();
                replaceTop(optionMenu(title, key, opts)); // refresh checkmark
            } };
        });
        return { title: title, items: items, idx: idx };
    }
    function sizeMenu() {
        return optionMenu(U.t('Subtitle size'), 'size',
            [['small', U.t('Small')], ['medium', U.t('Medium')], ['large', U.t('Large')], ['xlarge', U.t('Extra Large')]]);
    }
    function fontMenu() { return optionMenu(U.t('Subtitle font'), 'font', P.SUB_FONTS); }

    // ----- for the other parts (and js/player.js) -----
    // The player's number keys (player-controls' numberKey): 1 / 2 / 3 timing (an addon track's
    // earlier / as the file / later, kept for the title as the Timing menu's; a built-in track's
    // later only), 4 / 5 / 6 position, 7 / 8 / 9 size. Each says what it did.
    var KEY_POS = { 4: ['lower', U.t('Lower')], 5: ['bottom', U.t('Bottom')], 6: ['raised', U.t('Raised')] };
    var KEY_SIZE = { 7: ['medium', U.t('Medium')], 8: ['large', U.t('Large')], 9: ['xlarge', U.t('Extra Large')] };
    function subsKey(n) {
        if (n >= 1 && n <= 3) {
            var step = n === 1 ? -0.1 : n === 3 ? 0.1 : 0;
            if (_subOn) {
                _subDelay = step ? Math.round((_subDelay + step) * 10) / 10 : 0;
                rememberSub(S.ctx.id, { lang: _subLabel, url: _subTrackUrl, trackId: _subTrackId, delay: _subDelay });
                renderSubs();
                U.toast(U.t('Subtitles: {what}', { what: fmtDelay(_subDelay) + ' ' + (_subDelay > 0 ? U.t('(later)') : _subDelay < 0 ? U.t('(earlier)') : U.t('(as in the file)')) }), 1500);
            } else if (_embSub != null) {
                var was = _embDelay;
                _embDelay = step ? Math.max(0, Math.round((_embDelay + step) * 10) / 10) : 0;
                rememberEmb({ index: _embSub, lang: _embLang, delay: _embDelay });
                U.toast(U.t('Subtitles: {what}', { what: fmtDelay(_embDelay) + (step < 0 && was === 0 ? ' ' + U.t('(built-in: later only)') : '') }), 1500);
            } else {
                U.toast(U.t('No subtitles on'), 1500);
            }
            return;
        }
        var look = KEY_POS[n] ? ['pos', KEY_POS[n]] : KEY_SIZE[n] ? ['size', KEY_SIZE[n]] : null;
        if (!look) { return; }
        var cfg = getSubCfg();
        cfg[look[0]] = look[1][0];
        setSubCfg(cfg);
        var span = S.subsEl && S.subsEl.firstChild;
        if (span) { styleSpan(span); }
        U.toast(U.t('Subtitles: {what}', { what: look[0] === 'size' ? U.t('{size} size', { size: look[1][1] }) : look[1][1] }), 1500);
    }
    // The subtitle that's on, for a download (player-controls): an addon's file { url, lang },
    // { embedded: true } (built into the video: it comes with it), or null (off).
    function activeSub() {
        if (_subOn && /^file:/.test('' + _subTrackId)) { return null; }   // (a file on a USB drive: there already)
        if (_subOn && /^https?:\/\//i.test(_subTrackUrl || '')) { return { url: _subTrackUrl, lang: _subLabel }; }
        if (_embSub != null) { return { embedded: true }; }
        return null;
    }
    P.activeSub = activeSub; P._oldCharset = oldCharset;
    P.subsKey = subsKey;
    P.fileHints = fileHints; P.looksZipped = looksZipped; P.episodeOf = episodeOf; P.parseCues = parseCues; P.drawCues = drawCues; P.loadTrack = loadTrack; P.subsOff = subsOff;
    P.resetSubs = resetSubs; P.closeSubs = closeSubs; P.startSubtitles = startSubtitles;
    P.subsBeforeOpen = subsBeforeOpen; P.subsOnTick = subsOnTick; P.subtitleSummary = subtitleSummary; P.secondSummary = secondSummary;
    P.wantEmbedded = wantEmbedded; P.subPicks = function () { return _picks; }; P.subPickedHere = pickedHere;
    P.renderSubs = renderSubs; P.showEmbeddedText = showEmbeddedText; P.subConfigMenu = subConfigMenu; P.langMenu = langMenu;
})(PlayerParts);
