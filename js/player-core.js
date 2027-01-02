/* Player, part 1 of 7 — the playback session: opening a stream on AVPlay (or the desktop's
   <video>), the progress bar, seeking, credits and the next episode, stall recovery, stopping.
   Parts share one namespace, PlayerParts (P). The playback session every part reads is
   P.S (below); anything else a part keeps to itself. Each part publishes the functions the
   others use and borrows theirs through the small forwarders at its top (resolved when
   called). This file loads first; js/player.js, last, assembles Player. */
var PlayerParts = {};
(function (P) {
    'use strict';

    // ----- from the other parts -----
    function addToContinue() { return P.addToContinue.apply(null, arguments); }   // store
    function getResume() { return P.getResume.apply(null, arguments); }   // store
    function progressAll() { return P.progressAll.apply(null, arguments); }   // store
    function progressKey() { return P.progressKey.apply(null, arguments); }   // store
    function removeProgress() { return P.removeProgress.apply(null, arguments); }   // store
    function setWatched() { return P.setWatched.apply(null, arguments); }   // store
    function isPrivate() { return P.isPrivate.apply(null, arguments); }   // store
    function writeProgress() { return P.writeProgress.apply(null, arguments); }   // store
    function adaptiveInfo() { return P.adaptiveInfo.apply(null, arguments); }   // quality
    function clearStartNote() { return P.clearStartNote.apply(null, arguments); }   // quality
    function qualityHeight() { return P.qualityHeight.apply(null, arguments); }   // quality
    function qualityOnStart() { return P.qualityOnStart.apply(null, arguments); }   // quality
    function resetQuality() { return P.resetQuality.apply(null, arguments); }   // quality
    function tryFallback() { _auto = true; try { return P.tryFallback.apply(null, arguments); } finally { _auto = false; } }   // quality
    function closeSubs() { return P.closeSubs.apply(null, arguments); }   // subs
    function renderSubs() { return P.renderSubs.apply(null, arguments); }   // subs
    function resetSubs() { return P.resetSubs.apply(null, arguments); }   // subs
    function showEmbeddedText() { return P.showEmbeddedText.apply(null, arguments); }   // subs
    function startSubtitles() { return P.startSubtitles.apply(null, arguments); }   // subs
    function subsBeforeOpen() { return P.subsBeforeOpen.apply(null, arguments); }   // subs
    function subsOnTick() { return P.subsOnTick.apply(null, arguments); }   // subs
    function applyPreferredAudio() { return P.applyPreferredAudio.apply(null, arguments); }   // audio
    function audioOnStart() { return P.audioOnStart.apply(null, arguments); }   // audio
    function audioOnTick() { return P.audioOnTick.apply(null, arguments); }   // audio
    function audioOnReady() { return P.audioOnReady.apply(null, arguments); }   // audio
    function resetAudio() { return P.resetAudio.apply(null, arguments); }   // audio
    function applyAspect() { return P.applyAspect.apply(null, arguments); }   // controls
    function closeControls() { return P.closeControls.apply(null, arguments); }   // controls
    function renderScrub() { return P.renderScrub.apply(null, arguments); }   // controls
    function resetControls() { return P.resetControls.apply(null, arguments); }   // controls
    function scrubbing() { return P.scrubbing.apply(null, arguments); }   // controls
    function ytLinksTick() { return P.ytLinksTick ? P.ytLinksTick.apply(null, arguments) : undefined; }   // controls
    function showSkip() { return P.showSkip.apply(null, arguments); }   // controls
    function skipTick() { return P.skipTick.apply(null, arguments); }   // controls
    function barShown() { return P.barShown.apply(null, arguments); }   // controls
    function subsPosPx() { return P.subsPosPx.apply(null, arguments); }   // store
    function skipShown() { return P.skipShown.apply(null, arguments); }   // controls

    // A channel's preview (the IPTV tab's channel browser: S.pip) says nothing over the menus:
    // no toast, no spinner; one that doesn't play just stops (pipEnd).
    function toast() { if (S.pip) { return; } return U.toast.apply(U, arguments); }
    function spinner(on) { if (S.pip && on) { return; } return U.spinner.apply(U, arguments); }

    var avplay = (window.webapis && webapis.avplay) ? webapis.avplay : null;
    // useAV: this playback is the TV's player's (everything but a ClearKey channel: see startShaka);
    // the page's own <video> otherwise, and in a desktop browser. P.useAV says which, as it is now.
    var hasAV = !!avplay, useAV = hasAV;
    P.avplay = avplay; P.useAV = useAV;

    // The playback session: read by every part, written here (and a few fields where noted).
    var S = P.S = {
        active: false,
        ctx: null,           // { id, type, name, poster, resumeSec, url, ... } of what's playing
        dur: 0,              // seconds
        cur: 0,              // seconds
        isLive: false,       // live stream (sports/IPTV): no fixed duration
        speed: 1,            // the menu's Speed (this title; see setSpeed)
        playStarted: false,  // this AVPlay attempt was prepared (opened, ready to play)
        playing: false,      // ...and actually played: its position moved for a second (see oncurrentplaytime)
        // seek robustness (AVPlay can error if you seek mid-buffer)
        buffering: false,
        pendingSeek: null,
        lastSeekAt: 0,       // (also set by an audio switch's reload seek)
        // page elements (init)
        videoEl: null,       // html5 fallback
        subsEl: null,        // the subtitle line
        subMenuEl: null,     // in-player menu
        barEl: null,         // contextual quick-action bar (UP)
        skipEl: null         // skip intro/recap/credits prompt
    };

    var objEl = null;
    var _onExit = null;
    var _ticker = null, _liveTicker = null;
    var _osdTimer = null;
    var _seekRecovering = false;
    var _playToken = 0;      // invalidates callbacks from closed/replaced AVPlay attempts
    var _relayGen = 0, _relayWait = null;   // (the file relay being opened: only the latest one starts, see startFileRelay)
    var _playsAt = '';       // the address behind the addon's link that this attempt opened, straight or through the service (see addressPlayed)
    var _prefetchedNext = false; // the next episode's sources were requested
    var _lastTickMs = null;  // this attempt's last play time, and how much it has actually played (2 s: the
    var _playedMs = 0;       // source counts as played, reportStart; a seek's jump doesn't count)

    // skip segments (TheIntroDB) + auto-advance
    var _sbDone = {};        // SponsorBlock sections already skipped / offered this playback (by index)
    var _segments = null;    // { intro, recap, credits, preview } arrays of {start,end} sec
    var _creditsSec = null;  // credits start (sec) if known
    var _creditsHandled = false;

    // stall watch (see checkStall)
    var _stall = { t: -1, since: 0, bufSince: 0, recoveries: [] };

    // Jumps ahead the player makes on its own (see checkJump): the last play time and when
    // it came, and where one was last undone.
    var JUMP_SLACK_SECS = 5, JUMP_BACK_MS = 20000;
    var _tick = null;        // { pos (s), wall (ms) }
    var _jumpUndone = null;  // the position (s) a jump was last taken back to
    var _pausedOnce = false; // paused since this was opened (it only happens after pauses)
    var _pausedSince = 0;    // when it was paused (Date.now), 0 playing: a long pause re-anchors the TV's player (play_)
    var _jumpBack = null;    // a jump taken back: { to (s), at (ms), tries }, checked on the next play times (checkJump)
    var _asked = null;       // a jump you asked for (a seek, a skip): { to (s), sent (Date.now its seek last went to the TV, 0 not yet) }: see askJump
    var _sent = null;        // where the last seek this page sent the TV goes (s), asked for or not, see checkJump
    var ASKED_MS = 20000, ASK_SETTLE_MS = 6000;

    function init() {
        objEl = U.byId('av-player');
        S.videoEl = U.byId('html5-player');
        S.subsEl = U.byId('subs');
        S.subMenuEl = U.byId('sub-menu');
        S.barEl = U.byId('player-bar');
        S.skipEl = U.byId('skip-prompt');
        try { document.addEventListener('visibilitychange', onVisibility, false); } catch (e) {}
        // (After a long pause › Buffer while paused: back at the TV — any key, the app focused — a long-paused video starts buffering)
        try { document.addEventListener('keydown', function () { fastPrebuffer(false); }, true); window.addEventListener('focus', function () { fastPrebuffer(false); }, false); } catch (e2) {}
    }

    // ---------- StremioK in the background (the TV's Home, another app) ----------
    // A movie or an episode is paused and its place saved (on Trakt too), as if stopped: if
    // the TV then closes StremioK there, nothing is lost. The TV's player is suspended (as
    // Samsung asks of apps that go to the background) and restored on the way back, where a
    // paused video waits for you; a live channel plays on. If the player can't be restored,
    // the stream is opened again where it was.
    var _bg = null;   // { paused, suspended, reopen } while in the background with a playback open
    // Paused by you, or on the way to the background, with something open or not: what opens then
    // opens paused. Until Play, a Reload, another title, or a quality or sound you pick (_auto: a
    // change the player makes itself keeps it). A live channel is only held while in the background.
    var _hold = false, _auto = false;
    function held() { return !!(_bg || (_hold && !S.isLive)); }
    function picked() { if (!_auto) { _hold = false; } }
    // A film that has played, opened again and paused before a second of it played: no play time comes
    // in, so S.playing stays false. An error then isn't a start that failed (see onerror).
    var _pausedAt = -1;   // the open (_playToken) that was paused so
    function ran() { var c = S.ctx; return !!(S.playing || (c && c._played && !S.isLive && S.playStarted && _pausedAt === _playToken)); }
    // Just after a stream starts, the TV's player takes pause() without an error and plays on (some 300 ms,
    // its buffering not counted). So a pause is asked again until the player says PAUSED: every 40 ms, 25
    // times, then at each play time it tells. Over with Play, another open or an exit.
    var _pausing = null, PAUSE_TRIES = 25, PAUSE_GIVEUP_MS = 2000;   // { tok, n (tries), moved (ms played), last, timer }
    function pausing() { return !!(_pausing && _pausing.tok === _playToken && _hold); }
    function askPause() { _pausing = { tok: _playToken, n: 0, moved: 0, last: null, timer: null }; pauseAgain(); }
    function pauseAgain() { if (!pausing()) { return; } _pausing.n = 0; if (!_pausing.timer) { pauseTry(_pausing); } }
    function pauseTry(job) {
        if (_pausing !== job) { return; }
        job.timer = null;
        if (!pausing()) { _pausing = null; return; }
        if (_bg) { return; }   // (suspended: asked again on the way back)
        if (state() === 'PLAYING') { try { avplay.pause(); } catch (e) {} }
        if (state() !== 'PLAYING') { _pausing = null; renderPause(); return; }
        if (++job.n < PAUSE_TRIES) { job.timer = setTimeout(function () { pauseTry(job); }, 40); }
    }
    // It plays, though a pause is asked. After 2 s of that the player won't pause: said so, and it plays on.
    function pauseMoved(ms) {
        if (!pausing()) { return; }
        var d = _pausing.last === null ? 0 : ms - _pausing.last;
        _pausing.last = ms;
        if (d > 0 && d < 1500 * (S.speed || 1)) { _pausing.moved += d; }
        if (_pausing.moved < PAUSE_GIVEUP_MS) { pauseAgain(); return; }
        _pausing = null; _hold = false; _pausedSince = 0;
        U.log('player', 'The TV\'s player didn\'t pause: it plays on');
        lagResume(); updateHint(); screenSaver(false); renderPause();
    }
    // Asked by whatever opens the player: in the background nothing does, it's opened on the way back.
    function away() {
        if (!_bg) { return false; }
        _bg.reopen = true; _openedAt = 0;
        return true;
    }
    function appHidden() { try { return !!document.hidden; } catch (e) { return false; } }
    function onVisibility() { if (appHidden()) { toBackground(); } else { fromBackground(); } }
    function toBackground() {
        if (!S.active || _bg) { return; }
        _bg = { paused: false, suspended: false, reopen: false };
        if (U.crumb) { U.crumb('player in the background'); }
        jumpPlace();
        if (!S.isLive && !_hold && (useAV || nothingOpen())) { pause_(); _bg.paused = true; }   // (one that opens too: it opens paused)
        saveProgress();
        // (where you stopped to Trakt; past 80% nothing: Trakt takes no paused place there, and you
        // may come back)
        if (!S.isLive && !_creditsHandled && S.ctx && !notStarted() && !S.ctx.trailer && !S.ctx.private && !isNotice() && !/^iptv:/.test(S.ctx.id || '') && S.cur > 60 && typeof Trakt !== 'undefined' && Trakt.onProgress &&
            !(S.dur > 0 && S.cur / S.dur >= 0.8)) {
            Trakt.onProgress(S.ctx.type, S.ctx.id, S.cur, S.dur, S.ctx.name);
        }
        // (just opened, and the pause not taken yet: closed, as one still opening is)
        if (pausing() && !S.playing) { away(); ++_playToken; try { avplay.stop(); } catch (e1) {} try { avplay.close(); } catch (e2) {} return; }
        if (useAV && S.playStarted) { try { avplay.suspend(); _bg.suspended = true; } catch (e) {} }
    }
    function fromBackground() {
        var bg = _bg;
        _bg = null;
        if (!bg || !S.active) { return; }
        if (S.ctx._played && S.ctx._relay) { S.ctx._redirOld = true; }   // (its address may have expired meanwhile: opened again, it's asked for again)
        _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;   // (time away isn't a stall)
        if (bg.reopen) { reopen(U.t('Opening the stream again…')); return; }   // (it had to open meanwhile)
        if (bg.suspended) {
            try {
                avplay.restore();
                try { var vr = videoRect(); avplay.setDisplayRect(vr.x, vr.y, vr.w, vr.h); } catch (e1) {}
                applyAspect(true); pipFit();
            } catch (e) {
                U.log('player', 'The TV\'s player couldn\'t be restored after the background: opening the stream again');
                reopen(U.t('Opening the stream again…'));
                return;
            }
        }
        if (_openedAt && !S.playing) { _openedAt = Date.now(); setTimeout(startCheck, startMs() + 500); }   // (its time to start, again from here)
        if (S.isLive) { if (isPaused()) { play_(); } return; }
        if (_hold && useAV && state() === 'PLAYING') { askPause(); }   // (not pause_(): paused since you left)
        jumpHeld();
        if (!_hold && isPaused()) { play_(); return; }   // (Play, sent while it was in the background)
        fastPrebuffer(true);   // (Buffer while paused: buffered again while it waits for you)
        if (bg.paused) { showOSD(true); }   // (paused where you left: OK plays on)
    }
    function inBackground() { return !!_bg; }

    function isActive() { return S.active && !S.behind; }   // (live TV behind the menus: the menus are in use)
    function inUse() { return S.active; }
    function isBehind() { return !!(S.active && S.behind); }

    // fromTicker: the save while it plays, at most every SAVE_EVERY_MS: skipped when nothing moved
    // since the last one (paused); a stop, a leave or a jump always saves.
    var _savedSig = '', _savedAt = 0, SAVE_EVERY_MS = 60000;
    // Opened (or opened again) at a place to resume and not playing yet: the TV says 0:00, which isn't where you are.
    function stuckAtStart() { return !!(useAV && S.ctx && !S.playing && S.cur < 1 && opensAhead()); }
    // Opens at a place, not at 0:00: past 5 s, or wherever a jump made as it opened went.
    function opensAhead() { return S.ctx.resumeSec > (S.ctx._jumped ? 0 : 5); }
    // Where to open again (a reload, a retry, another source): where it is, else where it was to open.
    function placeNow() { return stuckAtStart() ? S.ctx.resumeSec : S.cur; }
    P.placeNow = placeNow;
    // A jump you ask for is noted, its place standing in for the play time the TV reports: that one
    // says the old place till the jump lands, and nothing in it tells whether it has. So it's held for
    // ASK_SETTLE_MS from when the seek last went to the TV (it may wait first: buffering, a relay),
    // then till a play time near it, ASKED_MS at most (checkJump). A new open keeps it: it opens there,
    // and its time counts from then.
    // Whatever opens next (a reload, the service, see directRetry) starts there too, 0:00 included
    // (_jumped: not the place saved, on the next source either), or, once it plays, where it is.
    // Not from S.cur before that: the TV says 0:00 first.
    function askJump(to) {
        if (!useAV) { return; }
        _asked = { to: to, sent: 0 };
        if (S.ctx) { S.ctx.resumeSec = Math.floor(to); S.ctx._jumped = true; }
    }
    function jumpSent(to) { S.pendingSeek = null; _sent = to; if (_asked) { _asked.sent = Date.now(); } }   // (the newest seek counts: one still waiting is over)
    // (the sound's reload goes a little back: a jump still noted goes there now)
    P.moveJump = function (to) { if (_asked) { askJump(to); } };
    // (a pause, or time away, doesn't use up a jump's time: the first play time near it ends it, see checkJump)
    function jumpHeld() { if (_asked && _asked.sent) { _asked.sent = Math.max(_asked.sent, Date.now() - ASK_SETTLE_MS); } }
    // (playback taken back elsewhere, see checkJump: that jump is over, unless its seek still waits)
    function jumpDropped() { if (_asked && _asked.sent) { _asked = null; } }
    // The film's place is where that jump goes, written down too: it outlives a new open.
    function jumpPlace() { if (_asked) { S.cur = _asked.to; } }
    // Whatever opens the film again, or moves on from its place, asks here for it (P.placeNow only shows it).
    function reopenPlace() { jumpPlace(); return _asked ? _asked.to : placeNow(); }
    P.reopenPlace = reopenPlace;
    // The source hasn't played yet (_played: kept through a reload, not by another source; the page's
    // video never sets it): it changes nothing in Continue Watching, watched or your accounts.
    function notStarted() { return !!(useAV && S.ctx && !S.ctx._played); }
    function saveProgress(fromTicker) {
        if (notStarted()) { return; }
        // (opened again, at 0:00 on the clock: that would delete the place saved; only a jump's place is saved)
        if (stuckAtStart()) { if (fromTicker || !_asked) { return; } jumpPlace(); }
        if (!S.ctx || typeof S.ctx.id !== 'string' || !S.ctx.id || !S.dur || S.isLive || S.ctx.trailer || S.ctx.private || isNotice() || /^iptv:/.test(S.ctx.id || '')) { return; }   // (a notice clip, private viewing, a film in a playlist: nothing saved, nothing removed)
        var sig = progressKey(S.ctx) + '|' + Math.floor(S.cur) + '|' + Math.floor(S.dur);
        if (fromTicker && (sig === _savedSig || Date.now() - _savedAt < SAVE_EVERY_MS)) { return; }
        _savedSig = sig; _savedAt = Date.now();
        // Past the credits the episode is watched: its entry was removed and the next one
        // queued (handleCredits). Saving again would put it back next to the next episode.
        if (_creditsHandled) { return; }
        var all = progressAll();
        var k = progressKey(S.ctx);
        var added = all[k] && all[k].added;   // put there with "Add to Continue Watching"
        if (S.cur / S.dur > 0.95) {
            delete all[k];
        } else if (S.cur < 5) {
            if (!added) { delete all[k]; }        // an added title stays until it's finished
        } else {
            all[k] = { id: S.ctx.id, type: S.ctx.type, name: S.ctx.name, poster: S.ctx.poster, background: S.ctx.background, parent: S.ctx.parent,
                       position: Math.floor(S.cur), duration: Math.floor(S.dur), updated: Date.now(),
                       url: S.ctx.yt || savedUrl(S.ctx), headers: S.ctx._headers,   // the exact stream, to resume it directly (YouTube: its page)
                       torrent: torrentOf(S.ctx.stream),   // (through a streaming server: its link made again from the one set then)
                       fileHints: (P.fileHints && P.fileHints(S.ctx.subExtra)) || undefined,   // (its file, for subtitles made for it)
                       added: added || undefined };
        }
        writeProgress(all);
        if (typeof StremioSync !== 'undefined' && StremioSync.onProgress && !(typeof YouTube !== 'undefined' && YouTube.hiddenFromCw && YouTube.hiddenFromCw(S.ctx.id))) { StremioSync.onProgress(S.ctx, S.cur, S.dur, !fromTicker); }   // (your Stremio account's place)
        if (!fromTicker && typeof NuvioSync !== 'undefined' && NuvioSync.soon) { NuvioSync.soon(); }   // (a Nuvio account's: js/nuvio-sync.js)
    }
    // What's saved to resume: a converted playback's own link (not the server's conversion), and a
    // torrent's infoHash, file and trackers (its link depends on the server set when it resumes).
    function savedUrl(ctx) { return (ctx._convertedFrom && /\/hlsv2\//.test(ctx.url || '')) ? ctx._convertedFrom : ctx.url; }
    function torrentOf(st) {
        if (!st || !st._torrent) { return undefined; }
        return { infoHash: st.infoHash, fileIdx: st.fileIdx, sources: Array.isArray(st.sources) ? st.sources.slice(0, 20) : undefined };
    }

    // ---------- OSD ----------
    // Subtitles move up above the progress bar while it's on screen (above the UP bar too,
    // when that's open), and back to their position after.
    var SUBS_OVER_OSD = 240, SUBS_OVER_BAR = 340;
    function liftSubs(px) {
        S.subsLift = px || 0;
        if (S.subsEl) { S.subsEl.style.bottom = Math.max(subsPosPx(), S.subsLift) + 'px'; }
    }
    function showOSD(sticky) {
        if (S.behind) { return; }   // (playing behind the menus: no controls over them)
        var wasHidden = osdHidden();
        U.byId('player-osd').className = '';
        liftSubs(barShown() ? SUBS_OVER_BAR : SUBS_OVER_OSD);
        if (wasHidden && S.ctx) { renderOSD(); }   // it isn't kept current while hidden
        if (_osdTimer) { clearTimeout(_osdTimer); _osdTimer = null; }
        var ms = osdMs();
        if (!sticky && ms) { _osdTimer = setTimeout(hideOSD, ms); }
        loneClock(false);   // (the bar's own clock shows: not the one on its own)
    }
    function hideOSD() { U.byId('player-osd').className = 'hidden'; liftSubs(0); lingerClock(); }
    // Settings › Playback › Player screen › Progress bar on screen: OSD_MS (as it always was), twice
    // that, or always (until hidden: BACK, with that choice, or a key that hides it).
    var OSD_MS = 4000;
    function osdMs() { var v = P.playerCfg ? P.playerCfg().osd : 'normal'; return v === 'always' ? 0 : v === 'double' ? OSD_MS * 2 : OSD_MS; }
    // ...Clock on screen: the time of day (and when it ends) at the top right with the progress bar
    // (as it always was), or on its own after the bar has gone, OSD_MS more (twice the bar's time), or
    // always while something plays (not behind the menus, nor a channel's preview).
    var _clockTimer = null, _clockTick = null;
    function lingerClock() {
        var v = P.playerCfg ? P.playerCfg().clock : 'bar';
        if (!S.active || S.behind || v === 'bar') { loneClock(false); return; }
        loneClock(true);
        if (v === 'double') { _clockTimer = setTimeout(function () { loneClock(false); }, OSD_MS); }
    }
    function loneClock(on) {
        if (_clockTimer) { clearTimeout(_clockTimer); _clockTimer = null; }
        var el = U.byId('player-clock');
        if (!on) {
            if (_clockTick) { clearInterval(_clockTick); _clockTick = null; }
            if (el) { el.className = 'hidden'; }
            return;
        }
        if (!el) { el = U.el('div', 'hidden'); el.id = 'player-clock'; document.body.appendChild(el); }
        fillClock(el);
        el.className = '';
        if (!_clockTick) { _clockTick = setInterval(function () { var c = U.byId('player-clock'); if (c && c.className !== 'hidden' && S.active) { fillClock(c); } }, 10000); }
    }
    function osdHidden() { return U.byId('player-osd').className.indexOf('hidden') !== -1; }

    // ---------- chapters (a YouTube video's, from the service: S.ytInfo.chapters; a Jellyfin
    // file's named ones: its source's _jf.chapters) ----------
    function chapters() {
        if (S.isLive) { return []; }
        var jf = S.ctx && S.ctx.stream && S.ctx.stream._jf;
        return (S.ytInfo && S.ytInfo.chapters) || (jf && Array.isArray(jf.chapters) ? jf.chapters : []);
    }
    // The chapter playing at `sec`: its index, or -1 (no chapters, or before the first).
    function chapterAt(sec) {
        var list = chapters(), at = -1;
        for (var i = 0; i < list.length && list[i].t <= sec; i++) { at = i; }
        return at;
    }
    function chapterLabel(i) {
        var list = chapters(), c = list[i];
        return c ? (i + 1) + '/' + list.length + '  ·  ' + (c.title || U.t('Chapter {n}', { n: i + 1 })) : '';
    }
    // A gap in the bar where each chapter starts (but the first), as on YouTube; redrawn
    // only when the chapters or the length change.
    var _chapKey = '', _sbKey = '';
    // Sections on the progress bar, colored as SponsorBlock does: a YouTube video's
    // SponsorBlock sections (not the off ones), a movie's or episode's intro, recap,
    // credits and preview (TheIntroDB, as the Skip prompts use them; credits to the end).
    function barSegments() {
        if (S.isLive) { return []; }
        var out = (S.sponsor || []).slice();
        ['recap', 'intro', 'credits', 'preview'].forEach(function (k) {
            ((_segments && _segments[k]) || []).forEach(function (g) {
                var a = g.start != null ? +g.start : 0, b = g.end != null ? +g.end : S.dur;
                if (b > a) { out.push({ cat: k === 'credits' ? 'outro' : k, action: 'skip', start: a, end: b }); }
            });
        });
        return out;
    }
    function renderSponsor() {
        var box = U.byId('osd-sponsor');
        var list = barSegments(), key = S.dur > 0 && list.length ? S.dur + '|' + (S.ctx && S.ctx.id) + '|' + list.map(function (g) { return g.cat + g.start; }).join(',') : '';
        if (!box || key === _sbKey) { return; }
        _sbKey = key;
        U.clear(box);
        if (!key) { return; }
        list.forEach(function (g) {
            if (g.action === 'full' || g.start >= S.dur) { return; }
            var m = U.el('div', g.action === 'poi' ? 'osd-sb-poi' : 'osd-sb');
            m.style.left = (g.start / S.dur * 100) + '%';
            if (g.action !== 'poi') {
                m.style.width = (Math.max(0.2, (Math.min(g.end, S.dur) - g.start) / S.dur * 100)) + '%';
                m.style.background = SB_COLORS[g.cat] || '#00d400';
            }
            box.appendChild(m);
        });
    }
    function renderChapters() {
        renderSponsor();
        var box = U.byId('osd-chapters'), line = U.byId('osd-chapter');
        var list = chapters(), key = S.dur > 0 && list.length ? S.dur + '|' + list.length + '|' + list[1].t : '';
        if (box && key !== _chapKey) {
            _chapKey = key;
            U.clear(box);
            if (key) {
                list.forEach(function (c, i) {
                    if (i === 0 || c.t >= S.dur) { return; }
                    var m = U.el('div', 'osd-chapter-mark');
                    m.style.left = (c.t / S.dur * 100) + '%';
                    box.appendChild(m);
                });
            }
        }
        if (line) {
            var txt = key ? chapterLabel(chapterAt(placeNow())) : '';
            line.textContent = txt;
            line.className = txt ? '' : 'hidden';
        }
    }

    // What's playing, in short (next to the duration): the source's formats (ctx.formatInfo, else
    // read from its link), with what the TV's player reports where it does (read once it plays).
    function renderTags() {
        var el = U.byId('osd-tags');
        if (!el) { return; }
        var t = '';
        if (S.ctx && !S.ctx.trailer && typeof Stremio !== 'undefined' && Stremio.formatTags) {
            if (S.playStarted && !S.actual) { S.actual = playerFormats(); }
            t = Stremio.formatTags(S.ctx.formatInfo || (Stremio.streamInfo ? Stremio.streamInfo({ url: S.ctx.url, name: S.ctx.name }) : null), S.actual);
        }
        if ((S.speed || 1) !== 1) { t = (t ? t + '   ' : '') + speedName(S.speed); }   // (not at 1×: the speed)
        var dl = (P.dtsLabel ? P.dtsLabel() : '') || (P.pcmLabel && (!P.pcmPlaying || P.pcmPlaying()) ? P.pcmLabel() : '');   // (#53: PCM's only while that track plays)
        if (dl) { t = (t ? t + '   ' : '') + dl; }   // (its DTS converted on the TV: dtsCheck)
        if (el.textContent !== t) { el.textContent = t; }
    }
    function playerFormats() {
        var out = {};
        if (!useAV) { if (S.videoEl && S.videoEl.videoHeight) { out.height = S.videoEl.videoHeight; } return out; }
        try {
            (avplay.getCurrentStreamInfo() || []).forEach(function (x) {
                var t = ('' + x.type).toUpperCase(), e = {};
                try { e = typeof x.extra_info === 'string' ? JSON.parse(x.extra_info) : (x.extra_info || {}); } catch (er) {}
                if (t === 'VIDEO') { out.height = +(e.Height || e.height) || 0; out.codec = e.fourCC || e.codec || ''; out.fps = parseFps(e.FrameRate || e.frameRate || e.fps || e.framerate); }
                if (t === 'AUDIO') { out.audio = e.fourCC || e.codec || ''; out.channels = +(e.channels || e.Channels) || 0; }
            });
        } catch (er2) {}
        return out;
    }
    // The TV's frame rate ("50", "25000/1000", "29.97"): frames a second, or 0 when it says none
    // that makes sense.
    function parseFps(raw) {
        if (raw === undefined || raw === null || raw === '') { return 0; }
        var s = ('' + raw).trim(), frac = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(s);
        var v = frac ? (+frac[2] > 0 ? +frac[1] / +frac[2] : 0) : (parseFloat(s) || 0);
        if (!isFinite(v) || v < 10 || v > 120) { return 0; }
        return Math.abs(v - Math.round(v)) < 0.02 ? Math.round(v) : Math.round(v * 100) / 100;
    }
    P.parseFps = parseFps;
    // A live IPTV channel, LIVE_MEASURE_MS after it starts: what its link really plays as (the
    // TV's report), shown in the tags and kept for ranking its channel's copies (IPTV.noteMeasured).
    var LIVE_MEASURE_MS = 3000;
    function measureLive(token) {
        if (!S.isLive) { return; }
        setTimeout(function () {
            if (!S.active || token !== _playToken || !S.isLive) { return; }
            S.actual = playerFormats();
            renderTags();
            var st = S.ctx && S.ctx.stream;
            if (st && st.url && /^iptv:/.test(S.ctx.id || '') && typeof IPTV !== 'undefined' && IPTV.noteMeasured) { IPTV.noteMeasured(st.url, S.actual); }
        }, LIVE_MEASURE_MS);
    }
    // An IPTV channel's TV guide (js/epg.js): { now, next } or null.
    function guideNow() { return (typeof EPG !== 'undefined' && S.ctx && (EPG.knows ? EPG.knows(S.ctx.id) : /^iptv:/.test(S.ctx.id || ''))) ? EPG.now(S.ctx.id) : null; }
    function clock(sec) { var d = U.localDate(sec * 1000); return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); }
    if (typeof EPG !== 'undefined' && EPG.onChange) { EPG.onChange(function () { if (S.active && S.isLive) { renderOSD(); } }); }
    function timeShown() { return P.playerCfg ? P.playerCfg().time : 'ends'; }
    // The time of day, and under it, when what plays has a length, when it ends (at this pace: later
    // while paused). The bar's clock, and the one on its own (Clock on screen).
    function fillClock(ck) {
        ck.textContent = clock(Date.now() / 1000);
        var left = !S.isLive && S.dur > 0 ? S.dur - placeNow() : 0;
        if (left > 30 && timeShown() !== 'left' && timeShown() !== 'clock') { ck.appendChild(U.el('div', 'osd-ends', U.t('Ends {time}', { time: clock(Date.now() / 1000 + left / (S.speed || 1)) }))); }
    }
    // While paused (Settings › Playback › Player screen › While paused: The title's details): the
    // title (its logo when it has one), the episode, the synopsis and the time left, over the
    // paused picture; ctx.info from the title page (view-detail's pauseInfo). Not for live.
    function renderPause() {
        var el = U.byId('osd-pause');
        if (!el) { return; }
        var info = S.ctx && S.ctx.info, on = !!(info && S.active && !S.isLive && P.playerCfg().pause === 'details' && isPaused() && S.playStarted);
        el.className = on ? '' : 'hidden';
        if (!on) { if (el.__for) { U.clear(el); el.__for = null; } return; }
        var key = S.ctx.id + '|' + Math.round(S.cur / 60);
        if (el.__for === key) { return; }
        el.__for = key;
        U.clear(el);
        if (info.logo) { var img = U.el('img', 'op-logo'); img.onerror = function () { img.parentNode && img.parentNode.replaceChild(U.el('div', 'op-title', info.title || ''), img); }; img.src = info.logo; el.appendChild(img); }
        else if (info.title) { el.appendChild(U.el('div', 'op-title', info.title)); }
        if (info.line) { el.appendChild(U.el('div', 'op-line', info.line)); }
        if (info.overview) { el.appendChild(U.el('div', 'op-text', info.overview)); }
        if (S.dur > 0) {
            var left = Math.max(0, S.dur - S.cur);
            el.appendChild(U.el('div', 'op-time', U.t('{time} left', { time: U.fmtTime(left) }) + '   ·   ' + U.t('Ends {time}', { time: clock(Date.now() / 1000 + left / (S.speed || 1)) })));
        }
    }
    P.renderPause = renderPause;
    function renderOSD() {
        U.byId('osd-title').textContent = S.ctx ? S.ctx.name : '';
        renderPause();
        var ck = U.byId('osd-clock');   // (the time of day, top right while the bar is on screen)
        if (ck) { fillClock(ck); }
        renderTags();
        renderChapters();
        if (S.isLive) {
            var cur = U.byId('osd-cur'), g = guideNow();
            cur.className = 'live';
            if (g && g.now) {   // an IPTV channel with a TV guide: what's on, how far along, and next
                var t = Date.now() / 1000;
                U.byId('osd-bar').style.display = '';
                U.byId('osd-progress').style.width = Math.max(0, Math.min(100, Math.round((t - g.now.start) / (g.now.stop - g.now.start) * 100))) + '%';
                cur.textContent = '● ' + U.t('LIVE') + '   ' + clock(g.now.start) + '–' + clock(g.now.stop) + '   ' + g.now.title;
                U.byId('osd-dur').textContent = g.next ? U.t('Next') + '  ' + clock(g.next.start) + '   ' + g.next.title : '';
                return;
            }
            U.byId('osd-bar').style.display = 'none';
            cur.textContent = U.t('● LIVE');
            U.byId('osd-dur').textContent = '';
            return;
        }
        U.byId('osd-bar').style.display = '';
        U.byId('osd-cur').className = '';
        var at = placeNow(), pct = S.dur > 0 ? (at / S.dur * 100) : 0;
        U.byId('osd-progress').style.width = pct + '%';
        U.byId('osd-cur').textContent = U.fmtTime(at);
        // (Settings › Playback › Player screen › Time shown: the length, or what's left as −mm:ss)
        U.byId('osd-dur').textContent = timeShown() === 'ends' || timeShown() === 'clock' || !(S.dur > 0) ? U.fmtTime(S.dur) : '−' + U.fmtTime(Math.max(0, S.dur - at));
        if (scrubbing()) { renderScrub(); }
    }

    // ---------- lifecycle ----------
    // Another YouTube video from this one's end screen or a card: played in its place, where
    // you are now saved first; stopping it goes back where this one was opened from.
    function playLinked(link) {
        if (!S.active || typeof YTPlay === 'undefined') { return; }
        saveProgress();
        var page = 'https://www.youtube.com/watch?v=' + link.id, lang = YTPlay.audioLang(page);
        play({ url: YTPlay.resolverUrl(page, 1080, false, lang), variantUrl: YTPlay.resolverUrl(page), initialQualityHeight: 1080,
            yt: page, ytLang: lang, type: 'YouTube', id: 'yt_id:' + link.id, parent: 'yt_id:' + link.id, name: link.title || 'YouTube',
            poster: 'https://i.ytimg.com/vi/' + link.id + '/hqdefault.jpg', streams: [], private: !!(S.ctx && S.ctx.private) || undefined }, _onExit);   // (from a private one: private too)
    }
    // ---------- a live Xtream channel's format ----------
    // An Xtream server sends a channel as MPEG-TS (…/live/USER/PASS/123.ts) or as HLS (….m3u8).
    // The menu's Format plays it the other way and keeps that for the channel (FORMAT_KEY, by its
    // id, the last FORMAT_KEEP), so it starts that way next time; its playlist's own way isn't
    // kept. ctx._ownUrl: the link as its playlist gives it.
    var FORMAT_KEY = 'stremiok.liveformat', FORMAT_KEEP = 300;
    var XT_LIVE = /^(https?:\/\/[^?#]+\/live\/[^\/?#]+\/[^\/?#]+\/[^\/?#.]+)\.(ts|m3u8)([?#].*)?$/i;
    function liveFormat(url) { var m = XT_LIVE.exec(url || ''); return m ? (m[2].toLowerCase() === 'm3u8' ? 'hls' : 'ts') : ''; }
    function withFormat(url, fmt) { var m = XT_LIVE.exec(url || ''); return m ? m[1] + '.' + (fmt === 'hls' ? 'm3u8' : 'ts') + (m[3] || '') : url; }
    function formatStart(ctx) {
        if (!S.isLive || !ctx.id || !liveFormat(ctx._ownUrl || ctx.url)) { return; }
        if (!ctx._ownUrl) { ctx._ownUrl = ctx.url; }
        var want = (U.store.get(FORMAT_KEY, {}) || {})[ctx.id];
        ctx.url = (want === 'ts' || want === 'hls') ? withFormat(ctx._ownUrl, want) : ctx._ownUrl;
    }
    function setLiveFormat(fmt) {
        var old = S.ctx;
        if (!S.active || !old || !old._ownUrl || !liveFormat(old.url) || liveFormat(old.url) === fmt) { return; }
        var all = U.store.get(FORMAT_KEY, {}) || {};
        delete all[old.id];
        if (fmt !== liveFormat(old._ownUrl)) {
            all[old.id] = fmt;
            var keys = Object.keys(all);
            keys.slice(0, Math.max(0, keys.length - FORMAT_KEEP)).forEach(function (k) { delete all[k]; });   // (the oldest picked)
        }
        U.store.set(FORMAT_KEY, all);
        var ctx = {};   // (the channel again, without what was learned from the other link: its relay, its look)
        Object.keys(old).forEach(function (k) { if (!/^_(relay|relayFor|relayCc|ccOffer|liveChecked)$/.test(k)) { ctx[k] = old[k]; } });
        ctx.switching = true;
        play(ctx, _onExit);
        spinner(true, U.t('Opening it as {format}…', { format: fmt === 'hls' ? 'HLS' : 'MPEG-TS' }));
    }
    P.liveFormat = function () { return S.active && S.ctx && S.isLive && S.ctx._ownUrl ? liveFormat(S.ctx.url) : ''; };
    P.setLiveFormat = setLiveFormat;

    // Another source of what's playing (the player's source list): played in its place, at
    // the same point, as a playback of its own — its quality ladder, YouTube details,
    // captions, SponsorBlock sections, headers and file details are the new source's, and so
    // is what's learned from it (s.stream, through ctx.learnFor); the title, its episodes and
    // whether it's private stay.
    var SOURCE_FIELDS = ['url', 'variantUrl', 'initialQualityHeight', 'yt', 'ytLang', '_headers', 'localSubs', 'localFile', 'subExtra', 'sourceSubs', 'formatInfo', 'onStarted', 'onFailed', 'stream',
        '_reported', 'fromStart', 'resumeSec', 'switching', 'viaService', '_relay', '_relayFor', '_relayCc', '_relayFix', '_ownUrl', '_av', '_played', '_svcTried', '_svcRetry', '_fmp4', '_gaveUp',
        '_blank', '_blankOf', '_blankChecked', '_audioOrder', '_sub2', '_audioServed', '_audioPlays', '_dts', '_dtsTrack', '_dtsTried', '_dtsDone', '_dtsServer', '_dtsWatch', '_directTried', '_directHost', '_lateOrder', '_svcOrderFailed', '_redirFor', '_redirTo', '_redirHost', '_redirOld', '_redirPlayed', '_relayTo'];   // (_ownUrl: each copy its own link, see formatStart; _played: this source has played a second, reloads or not; _blank…: Leave out other subtitle tracks, each file its own — the next source read anew; _dts…: its DTS converted on the TV, see dtsCheck; _directTried, _lateOrder, _svcOrderFailed: see directRetry, lateOrder, svcGone; _audioPlays: see startFileRelay; _redir…: where its own link led, see resolveRedirect)
    // Play from the start stays as it was. keep: a source that failed gives way to the next
    // (nextSourceOnFail): one that hadn't played, at the same place to resume; else where it was.
    function replaceSource(s, keep) {
        if (!S.active || !S.ctx || !s || !s.url) { return; }
        var place = reopenPlace(), old = S.ctx, ctx = {};
        if (S.behind) { _stayBehind = Date.now() + 20000; }   // (live TV behind the menus: the next copy stays behind them)
        Object.keys(old).forEach(function (k) { if (SOURCE_FIELDS.indexOf(k) === -1) { ctx[k] = old[k]; } });
        ctx.url = s.url; ctx.variantUrl = s.variantUrl; ctx.initialQualityHeight = s.initialQualityHeight;
        ctx.yt = s.yt || undefined;
        ctx.ytLang = (s.yt && typeof YTPlay !== 'undefined') ? YTPlay.audioLang(s.yt) : '';
        ctx._headers = U.sanitizeHeaders(s.headers) || undefined;   // this source's own (or none)
        ctx.localSubs = s.localSubs; ctx.localFile = s.localFile; ctx.subExtra = s.subExtra; ctx.sourceSubs = s.sourceSubs;
        ctx.formatInfo = (s.stream && typeof Stremio !== 'undefined' && Stremio.streamInfo) ? Stremio.streamInfo(s.stream) : undefined;
        ctx.stream = s.stream;   // (the addon's source: ⬇ Download, player-controls)
        var learn = (old.learnFor && s.stream) ? old.learnFor(s.stream, { converted: !!s.converted }) : {};   // (converted: not what the TV plays itself)
        ctx.onStarted = learn.onStarted; ctx.onFailed = learn.onFailed;
        // (the page's video, not loaded yet: S.cur is 0:00, its place the one it was to open at)
        var unread = !useAV && !S.isLive && S.cur < 1 && (!S.dur || !S.videoEl.readyState);
        ctx.resumeSec = (keep && !S.playing) || unread ? old.resumeSec : (S.isLive ? 0 : place);
        ctx._farJump = (!S.dur || isNotice()) && !!(_asked || old._farJump);   // (a jump no film's length has held back yet: this one's will)
        ctx.fromStart = old.fromStart;
        ctx.private = !!old.private;
        ctx.switching = true;
        ctx._held = _hold && keep !== undefined;   // (the player's own change of source, not one you picked: paused stays paused)
        saveProgress();
        play(ctx, _onExit);
    }

    // What's in the file playing, from its header (StremioK's service reads it: its container,
    // codecs, HDR, every audio and subtitle track with its name; see the service's mediaInfo):
    // asked once for the source as it opens, never for a list of them; the last MI_KEEP kept.
    // S.mi: the answer for what's playing, else null (not asked yet, not read, or not a file:
    // HLS, DASH, YouTube, a live channel, a trailer).
    var MI_KEEP = 40, _miSeen = U.lru(MI_KEEP), _miLook = null, _miFlight = {};   // (_miFlight: a read under way, by its key: fileInfoAsk)
    function fileInfoAsk(ctx, force) {
        if (!ctx || ctx.yt || ctx.trailer || S.isLive) { return null; }
        // (Settings › Playback › Seeking & buffering › Read the file's details: a USB drive's only
        // unless All files — the others are more requests to their server as playback starts;
        // force: asked whatever it says, for a jump in an MKV, see blankFirst)
        var want = P.playerCfg().fileInfo;
        if (!force && (want === 'off' || (want !== 'all' && !(ctx.localFile && !ctx.localFile.dav)))) { return null; }
        var url = '' + (ctx.url || ''), size = ctx.stream && ctx.stream.behaviorHints ? +ctx.stream.behaviorHints.videoSize || 0 : 0;
        if (ctx.localFile) {
            if (typeof LocalMedia === 'undefined' || !LocalMedia.fileInfo) { return null; }
            return { key: 'file:' + (ctx.localFile.dav || '') + ':' + ctx.localFile.abs + ':' + (ctx.localFile.size || 0), ask: function (c) { return LocalMedia.fileInfo(ctx.localFile, c); } };
        }
        if (!/^https?:\/\//i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url) || HLS_LINK.test(url) || /\.mpd(?:[?#]|$)/i.test(url)) { return null; }
        if (ctx.formatInfo && ctx.formatInfo.container === 'hls') { return null; }
        if (typeof YTPlay === 'undefined' || !YTPlay.mediaInfo || YTPlay.installMode() === 'browser') { return null; }
        var lan = typeof Stremio !== 'undefined' && Stremio.getPrefs ? !!Stremio.getPrefs().allowLocal : false;
        var key = 'link:' + url.split(/[?#]/)[0] + ':' + (size || url);   // (the link without its query, and the file's size: a new token, the same file)
        return { key: key, ask: function (c) {
            // (one read a file at a time: Leave out's before it starts and Read the file's details' as it
            // plays asked the same at once — three requests to the host with the link check, one
            // refused or too slow, seen on the 2017 TV; the second waits for the first's answer)
            var f = _miFlight[key];
            if (f) { return f; }
            f = _miFlight[key] = readHeader(ctx, url, lan, size, c);
            f.then(function () { if (_miFlight[key] === f) { delete _miFlight[key]; } }, function () { if (_miFlight[key] === f) { delete _miFlight[key]; } });
            return f;
        } };
    }
    // What the host sent may not be the file: a debrid service that refuses a request (too many
    // at once, say) can answer with a short stand-in clip instead (Real-Debrid: an 8 s, 0.4 MB
    // 720p MP4). Its details, kept as the file's, made an MKV look like an MP4 with no tracks for
    // the rest of the session (Leave out other subtitle tracks never applied). Not kept: under
    // 8 MB and as short as a notice (NOTICE_MAX_S), or under half the size the source says. (Not
    // any size other than the source's: a Usenet source's is the whole post's, recovery files too
    // — 9186 MB said for a 7414 MB file, 2.4.21.3 — and its real file's tracks were thrown away:
    // never left out.)
    var STANDIN_BYTES = 8 * 1048576;
    function miReal(ctx, m, size) {
        if (!m || typeof m !== 'object' || !m.container || !(m.size > 0)) { return m; }
        var off = (m.size < STANDIN_BYTES && m.duration > 0 && m.duration < NOTICE_MAX_S) || (size > 0 && m.size < size / 2);
        if (!off) { return m; }
        if (stillOn(ctx)) { U.log('player', 'The host sent something else than the file (' + (m.container + '').toUpperCase() + ', ' + Math.round(m.duration || 0) + ' s, ' + (m.size / 1048576).toFixed(1) + ' MB' + (size > 0 ? ' of ' + (size / 1048576).toFixed(0) + ' MB' : '') + '): its details not kept'); }
        return null;
    }
    // The header read at the address found for this source, if there is one (relayAddress). At the
    // link itself, or when that address is refused, a small file may be a notice's clip, whatever
    // its length: where the link leads is asked, and only the file's own details are given.
    function readHeader(ctx, url, lan, size, c) {
        var at = relayAddress(ctx, lan);
        function read(u) { return YTPlay.mediaInfo(u, U.sanitizeHeaders(ctx._headers), lan, c).then(function (m) { return miReal(ctx, m, size); }); }
        function readLink() {
            return read(url).then(function (m) {
                if (!m || !m.container || m.size >= NOTICE_MAX) { return m; }
                // (still to be downloaded, or links opened as they are: not asked, so not kept)
                if (REDIRECT_LINK.test(url) && (notReady(ctx) || P.playerCfg().redirect === 'as')) { return null; }
                return new Promise(function (resolve, reject) {
                    c.onCancel(function () { var e = new Error('cancelled'); e.cancelled = true; reject(e); });   // (whereLeads says nothing then)
                    whereLeads(ctx, url, 8000, c, resolve);
                }).then(function (to) {
                    if (to === url) { return m; }
                    var ok = hopOk(url, to, lan);
                    if (to && ok && !noticeName(to)) { return read(to); }
                    if (stillOn(ctx)) { U.log('player', 'The addon\'s link ' + (to ? (ok ? 'led to a notice' : 'led to an address that isn\'t allowed') : 'didn\'t say where it leads') + ': the details read there not kept'); }
                    return null;
                });
            });
        }
        if (at === url) { return readLink(); }
        return read(at).then(null, function (e) {
            if (c.cancelled || !/HTTP 4\d\d/.test((e && e.message) || '')) { throw e; }
            return readLink();
        });
    }
    function startFileInfo(ctx) {
        if (_miLook) { _miLook.cancel(); _miLook = null; }
        S.mi = null;
        // (one read earlier this session: nothing to ask, so given whatever the setting says)
        var kept = fileInfoAsk(ctx, true), known = kept && _miSeen.get(kept.key);
        if (known) { fileInfoIn(ctx, known); return; }
        var job = fileInfoAsk(ctx);
        if (!job || (_addrLook && _addrLook.first)) { return; }   // (its address asked for first: read once that is known, see play)
        var look = _miLook = U.cancelToken();
        // (meanwhile a built-in subtitle pick waits for it when the TV states no language: P.miPending)
        function over() { if (_miLook === look) { _miLook = null; } if (P.subsMiIn && S.ctx === ctx && S.active) { P.subsMiIn(); } }
        job.ask(look).then(function (mi) {
            if (look.cancelled) { return; }
            if (mi && typeof mi === 'object' && mi.container) { _miSeen.set(job.key, mi); if (S.ctx === ctx && S.active) { S.mi = mi; fileInfoIn(ctx, mi); } }
            over();
        }, function (e) { if (!look.cancelled) { if (stillOn(ctx)) { U.log('player', 'The file\'s details couldn\'t be read: ' + whyRead(ctx, e)); } over(); } });
    }
    // Why a read through the service failed, for the log: the source's host and what its host
    // answered ("pixeldrain.dev: HTTP 404"), never the link (it may carry a key); private viewing:
    // not even the host (Diagnostics doesn't say what was playing).
    function whyRead(ctx, e) {
        var m = /HTTP (\d{3})(?!.*HTTP \d{3})/.exec((e && e.message) || ''), host = ctx && ctx.private ? 'private playback' : hostOf(ctx && ctx.url);
        return (host ? host + ': ' : '') + (m ? 'HTTP ' + m[1] : /timed out|timeout/i.test((e && e.message) || '') ? 'no answer in time' : 'no answer');
    }
    // (a read's failure logged only while its source is still the one opening: not one given up on,
    // nor one another source has replaced, whose answer comes in after)
    function stillOn(ctx) { return S.active && S.ctx === ctx && !ctx._gaveUp; }
    function hostOf(u) { var m = /^https?:\/\/(?:[^@\/?#]*@)?([^\/?#:]+)/i.exec('' + (u || '')); return m ? m[1].toLowerCase() : ''; }
    P.hostOf = hostOf;
    // The answer in: S.mi, and the source's details corrected by it (Stremio.withFileInfo): what
    // the player shows (its tags, Stream info) and what Formats learns from it are the file's.
    function fileInfoIn(ctx, mi) {
        S.mi = mi;
        // (an audio file named like it, on a share, that the service left out: why, once a file, #53)
        if (mi && mi.xaNotes && mi.xaNotes.length && !ctx._xaLogged) { ctx._xaLogged = true; mi.xaNotes.slice(0, 4).forEach(function (n) { U.log('player', 'Audio file next to it: ' + String(n).slice(0, 200)); }); }
        if (P.subsMiIn) { setTimeout(function () { if (S.ctx === ctx && S.active) { P.subsMiIn(); } }, 0); }   // (the file's tracks known, however they were read: a built-in second subtitle may be one of them — a network folder's file too)
        if (typeof Stremio !== 'undefined' && Stremio.withFileInfo) { ctx.formatInfo = Stremio.withFileInfo(ctx.formatInfo || (Stremio.streamInfo ? Stremio.streamInfo({ url: ctx.url, name: ctx.name }) : null), mi); }
        if (!osdHidden()) { renderOSD(); }
    }
    // A start that failed for its format (not the network or the link), its file's header read:
    // what's in the file said ("HEVC 10-bit · Dolby Vision 5 · Dolby TrueHD 7.1"), else why as given.
    var NOT_FORMAT_ERR = /CONNECTION|NETWORK|DISCONNECT|INVALID_URI|TIMEOUT|TIMED_OUT|HTTP|license/i;
    function formatFailText(why, err) {
        if (!S.mi || !P.fileSummary || NOT_FORMAT_ERR.test('' + (err || '')) || (S.ctx && S.ctx._drmWhy)) { return why; }
        var what = P.fileSummary(S.mi);
        return what ? U.t('This TV didn’t play this file: {what}', { what: what }) : why;
    }
    P.miPending = function () { return !S.mi && ((!!_miLook && !_miLook.cancelled) || (!!_miBlank && _miBlank.ctx === S.ctx && !_miBlank.look.cancelled)); };
    P.fileInfoFor = function (ctx) { var j = fileInfoAsk(ctx); return j ? _miSeen.get(j.key) || null : null; };

    function play(ctx, onExit) {
        // A Kids profile: a film or a series over its age limit (or with no rating, while those are
        // blocked) isn't played from anywhere — a title page says why and offers the parental PIN
        // (view-detail.js ageGate); this is the net under every other way in. Not known yet: asked
        // first.
        var age = ctx && !ctx.preview && !ctx.localFile && !ctx.yt && typeof Stremio !== 'undefined' && Stremio.ageVerdict ? Stremio.ageVerdict(ctx.type, ctx.id) : 'ok';   // (your own files, YouTube: no limit)
        if (age === 'ask') { Stremio.ageRating(ctx.type, ctx.id).then(function () { if (Stremio.ageVerdict(ctx.type, ctx.id) !== 'ask') { play(ctx, onExit); } }); return; }
        if (age !== 'ok') { U.toast(U.t('Not for this profile: open the title to unlock it with the parental PIN'), 5000); U.log('kids', 'Kept from playing ' + (ctx.name || ctx.id) + ': ' + (age.why === 'unrated' ? 'no age rating' : 'rated ' + age.rating)); return; }
        // Replacing a YouTube stream that's playing (CH+/CH− to the next channel): the TV's
        // player can freeze on an open straight after closing it, so settle first (startAV).
        var settle = (S.active && S.ctx && S.ctx.yt) ? true : (S.active && S.isLive && S.ctx && !S.ctx.trailer) ? LIVE_SETTLE_MS : 0;
        if (settle === LIVE_SETTLE_MS && oneStreamSwitch(S.ctx, ctx)) { settle = ONE_CONN_MS; }   // (a one-stream account: its provider lets the last channel go first)   // (a live channel replaced, CH+/CH−: stopped, then a short wait, or this TV can freeze the picture)
        // (CH+ / CH− from behind the menus: the next channel stays behind them; anything else full screen)
        var stayBehind = !!(S.active && S.behind && _stayBehind > Date.now());
        _stayBehind = 0;
        if (S.behind) { S.behind = false; behindLook(false); }
        if (S.pip) { pipClosed(false); }   // (a preview replaced: by another, or by what's opened)
        // (the IPTV channel playing, replaced by another: the last channel, for 0 / PRE-CH)
        if (S.active && S.isLive && S.ctx && ctx && S.ctx.id !== ctx.id && /^iptv:/.test(S.ctx.id || '') && /^iptv:/.test(ctx.id || '')) { _lastLive = S.ctx.id; }
        if (S.ctx !== ctx) { stopLiveLook(); ++_playToken; }   // (another channel: the look at the one before stopped; what the TV still says about the one before isn't about this one)
        stopFileLook(); stopAddrLook(); _hold = !!ctx._held; ctx._held = false;
        S.ctx = ctx; _onExit = onExit;
        // (private viewing, a link played as it is, or one started from a private playback —
        // a video followed from it, another source: nothing recorded, see player-store)
        ctx.private = !ctx.trailer && (ctx.private === true || !!ctx.link || isPrivate());
        if (ctx.private && !ctx.switching && !ctx.preview) { toast(U.t('Private viewing: not tracked'), 2500); }
        if (_exitTimer) { clearTimeout(_exitTimer); _exitTimer = null; }
        if (U.crumb) { U.crumb('play ' + (ctx.type || '') + ' ' + (ctx.private ? '(private)' : /^file:/i.test(ctx.url || '') ? 'file .' + ('' + ctx.url).split('.').pop() : ('' + (ctx.url || '')).replace(/^https?:\/\/([^\/?#]+).*$/i, '$1'))); }   // (Diagnostics, after an unexpected close)
        S.active = true; S.cur = 0; S.dur = 0; S.actual = null;
        _bg = appHidden() ? { paused: false, suspended: false, reopen: false } : null;
        if (!ctx.switching) {   // (another source of the same title: its speed kept)
            S.speed = 1;
            if (S.videoEl) { try { S.videoEl.defaultPlaybackRate = 1; S.videoEl.playbackRate = 1; } catch (eS) {} }
        }
        // Stremio "tv" and "radio" types are strong live hints; refined after prepare.
        S.isLive = !(ctx.stream && ctx.stream._vod) && ((ctx.type === 'tv' || ctx.type === 'radio') || /^iptv:/.test(ctx.id || '') || !!ctx.isLive);   // (an IPTV channel: live, a sports one too; a film in a playlist isn't)
        if (S.isLive) { vodCheck(ctx); }   // (one whose manifest says it's a film: not live after all)
        formatStart(ctx);
        S.ctx.resumeSec = (ctx.trailer || (ctx.fromStart && !ctx.switching)) ? 0 : (ctx.resumeSec || (ctx._jumped || ctx.fromStart ? 0 : getResume(ctx.type, ctx.id)));   // (Play from start: 0:00, another source of it where it was; _jumped: see seekTo)
        // (a Jellyfin source: where Jellyfin last had it, when that's later than StremioK's place)
        if (!ctx.trailer && !ctx.fromStart && !ctx.switching && ctx.stream && ctx.stream._jf && typeof Jellyfin !== 'undefined' && Jellyfin.resumeFor) {
            var jfAt = Jellyfin.resumeFor(ctx.stream._jf, P.progressFor ? P.progressFor(ctx.type, ctx.id) : null, S.ctx.resumeSec);
            if (jfAt !== S.ctx.resumeSec) {
                S.ctx.resumeSec = jfAt;
                if (jfAt > 5) { toast(U.t('Carrying on from where {server} had it: {at}', { server: Jellyfin.sourceKind ? Jellyfin.sourceKind(ctx.stream._jf) : 'Jellyfin', at: U.fmtTime(jfAt) }), 3500); }
            }
        }

        // reset subtitle + audio + quality + on-screen controls state
        resetSubs();
        resetAudio();
        resetQuality(ctx);
        resetControls();
        _stall = { t: -1, since: 0, bufSince: 0, recoveries: [] };
        recoReset();
        _prefetchedNext = false; S.playStarted = false; S.playing = false;
        _segments = null; _creditsSec = null; _creditsHandled = false; _segmentsFor = null; openingReset(); if (_jumpWait && _jumpWait.timer) { clearTimeout(_jumpWait.timer); } _jumpWait = null; _blankAsk = null;
        S.buffering = false; S.pendingSeek = null; S.lastSeekAt = 0; S.settleFrom = 0; S.avCheckFrom = 0; _seekRecovering = false; _jumpUndone = null; _pausedOnce = false; _pausedSince = 0; _jumpBack = null; _asked = null; _fastPre = null;
        _openedAt = 0;   // (#53: the last title's start time cleared — its 45 s check, still pending, gave up on this one while it read its audio file beside it)
        lagReset();
        updateHint();

        if (stayBehind && S.isLive && ctx.behindOk) { S.behind = true; _onExit = null; behindLook(true); }   // (its way back is to where you are already)
        if (ctx.preview) { S.behind = true; S.pip = ctx.preview; _onExit = null; pipLook(true); }   // (a channel's preview: in its box, the menus in use)
        U.byId('app').className = S.behind ? '' : 'hidden';
        document.body.style.background = 'transparent';
        showOSD(true);
        renderOSD();   // show the NEW title immediately (not the previous item's)
        if (!S.behind) spinner(true, ctx.switching ? U.t('Switching source…') : ctx.initialQualityHeight ? U.t('Opening stream at {height}p…', { height: ctx.initialQualityHeight }) : U.t('Opening stream…'));

        engineFor(ctx);   // (the TV's player, or a ClearKey channel's own: see startShaka)
        linkCheck(ctx);   // (meanwhile: a dead link or a web page given up on at once)
        // (a TorrServer torrent that doesn't say which of its files: its file list asked for first)
        ctx._delay = canDelay(ctx) ? savedDelay(ctx) : 0;   // (this title's Audio delay, kept)
        var go = function () { blankBefore(ctx, function () { sub2Before(ctx, function () {
            if (ctx._gaveUp) { return; }   // (its link found dead meanwhile: linkCheck)
            var bj = !ctx._blank && fileInfoAsk(ctx, true), bmi = bj && _miSeen.get(bj.key);   // (its tracks known: see blankFits)
            if (bmi && !S.mi) { fileInfoIn(ctx, bmi); }   // (the link known only now, _pickFile: startFileInfo couldn't look)
            if (bmi && blankFits(ctx, bmi)) { setBlank(ctx, bmi); }
            sub2Preset(ctx);
            xaBefore(ctx, function () {
                if (fileViaService(ctx)) { startFileRelay(ctx, settle); return; }
                if (useAV) { startLive(ctx, settle); } else { startHTML5(ctx.url); }
            });
        }); }); };
        // (a network folder's file that plays through the service — Digest sign-in: its ticket
        // first, LocalMedia.prepare; asked or not, it then plays)
        var prep = ctx.localFile && typeof LocalMedia !== 'undefined' && LocalMedia.prepare ? LocalMedia.prepare(ctx.url) : null;
        if (prep) {
            var plain = go;
            go = function () { prep.then(function () { if (S.ctx === ctx && S.active) { plain(); } }, function () { if (S.ctx === ctx && S.active) { plain(); } }); };
        }
        if (redirectable(ctx)) {   // (an addon's redirect link: where it leads, asked first)
            var unresolved = go;
            // (the source before stopped: its time, and a jump of yours, would be this one's meanwhile)
            go = function () { stopBefore(); resolveRedirect(ctx, true).then(function () {
                if (S.ctx !== ctx || !S.active || ctx._gaveUp) { return; }
                unresolved();
                if (!S.mi && !_miLook) { startFileInfo(ctx); }
            }); };
        }
        if (ctx.stream && ctx.stream._pickFile && typeof Stremio !== 'undefined' && Stremio.torrentFile) {
            // (the source before stopped first: its callbacks are about it, not this one)
            ++_playToken; _openedAt = 0;
            stopBefore();
            spinner(true, U.t('Asking your streaming server for the torrent’s files…'));
            var ep = /:(\d+):(\d+)$/.exec(ctx.id || ''), look = _fileLook = U.cancelToken();
            Stremio.torrentFile(ctx.stream, ep ? +ep[1] : 0, ep ? +ep[2] : 0, look).then(function (url) {
                if (look.cancelled || S.ctx !== ctx || !S.active) { return; }
                _fileLook = null;
                if (url) { ctx.url = url; go(); return; }
                var why = U.t('The torrent has no file for {ep}', { ep: 'S' + ep[1] + 'E' + ep[2] });   // (another episode isn't played in its place)
                U.log('player', why);
                spinner(false);
                if (nextSourceOnFail({ text: why })) { return; }
                toast(why + '. Try another source.', 6000);
                exitLater();
            });
        } else { go(); }

        // A YouTube video (not a live channel): its audio languages and its links (end screen,
        // cards) from the service, for the menu and the overlays (player-quality / -controls).
        S.ytInfo = null; S.ytInfoP = null;
        if (ctx.yt && !S.isLive && typeof YTPlay !== 'undefined' && YTPlay.infoUrl) {
            S.ytInfoP = U.getJSON(YTPlay.infoUrl(ctx.yt), 20000, 256 * 1024);   // (its captions: player-subs)
            S.ytInfoP.then(function (info) {
                if (S.ctx !== ctx || !info) { return; }
                S.ytInfo = { audio: U.listOf(info.audio, 40, function (a) { return typeof a.lang === 'string'; }),
                    links: U.listOf(info.links, 16, function (l) { return /^[A-Za-z0-9_-]{11}$/.test(l.id || '') && (l.kind === 'end' || l.kind === 'card'); }),
                    chapters: U.listOf(info.chapters, 200, function (c) { return typeof c.t === 'number' && c.t >= 0 && typeof c.title === 'string'; }) };
                if (!osdHidden()) { renderOSD(); }
            }, function () {});
        }

        startFileInfo(ctx);

        // A trailer is just watched: no skip segments, progress or watched state. Its subtitles
        // (your language, else your second choice) from its own captions (see startSubtitles).
        if (ctx.trailer) { startSubtitles(ctx); return; }

        // A YouTube video: the sections SponsorBlock's viewers marked (sponsor, self-promotion…).
        S.sponsor = null; _sbDone = {};
        var ytv = ctx.yt && !S.isLive && ('' + ctx.yt).match(/(?:[?&]v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
        if (ytv && typeof YouTube !== 'undefined' && YouTube.sbOn && YouTube.sbOn()) {
            YouTube.videoExtras(ytv[1]).then(function (x) {
                if (S.ctx !== ctx || !x) { return; }
                var segs = x.segments.map(function (g) { return { cat: g.cat, action: g.action, start: g.start, end: g.end, mode: YouTube.sbMode(g.cat) }; })
                    .filter(function (g) { return g.mode !== 'off'; });
                S.sponsor = segs;
                var whole = segs.filter(function (g) { return g.action === 'full'; })[0];
                if (whole) { toast(U.t('SponsorBlock: this whole video is marked “{what}”', { what: YouTube.SB_NAMES[whole.cat] }), 5000); }
                if (!osdHidden()) { renderOSD(); }
            }, function () {});
        }

        if (ctx.preview) { return; }   // (a preview: the picture and its sound, nothing else)

        // Subtitle tracks from the addons, and the remembered or preferred one turned on.
        startSubtitles(ctx);

        // Skip segments (intro/recap/credits): asked for once the length is known (askSegments).
    }

    // TheIntroDB / SkipDB / IntroDB's segments for this playback: asked once its length is known (they
    // match it, and it checks them), and taken only by the playback that asked (another one
    // started meanwhile: dropped, so video A's credits can't end video B).
    var _segmentsFor = null;
    function askSegments() {
        var ctx = S.ctx;
        if (!ctx || ctx.trailer || S.isLive || !(S.dur > 0) || _segmentsFor === ctx) { return; }
        _segmentsFor = ctx;
        var dur = S.dur, asked = [];
        // (a Jellyfin source: its server's own media segments first, the services fill the rest)
        var own = (ctx.stream && ctx.stream._jf && typeof Jellyfin !== 'undefined' && Jellyfin.segments) ? Jellyfin.segments(ctx.stream._jf, asked) : Promise.resolve(null);
        own.then(function (start) { return Stremio.getIntroSegments(ctx.type, ctx.id, Math.round(dur * 1000), asked, ctx.titleIds, start); }).then(function (seg) {
            if (!S.active || S.ctx !== ctx) { return; }
            var notes = [];
            _segments = checkedSegments(seg, S.dur || dur, notes);
            // (Diagnostics: who was asked, what was used, and what didn't fit this video and why)
            if (asked.length) {   // (private: the title not named)
                U.log('skip', 'Skip times for ' + (ctx.private ? 'a private playback' : '“' + (ctx.name || ctx.id) + '”') + ' (' + U.fmtTime(S.dur || dur) + '): ' + asked.join(' · ') +
                    (notes.length ? '. ' + notes.join('; ') : ''));
            }
            var cr = _segments && _segments.credits && _segments.credits[0];
            _creditsSec = (cr && cr.start != null) ? cr.start : null;
            if (!osdHidden()) { renderOSD(); }   // (on the bar)
        }, function () {});
    }
    // Only what fits this video: inside its length, in order (a start before its end), and
    // where it can be (credits and a preview in its second half, an intro and a recap in its
    // first). Another file's (or a wrong) answer doesn't place anything.
    // Credits or a preview timed on a longer copy (running past this one's end: another
    // release, a few seconds longer) are cut at its end, not dropped: where they start is what
    // the prompt needs. notes (optional): told what was cut or dropped, and why.
    function checkedSegments(seg, dur, notes) {
        if (!seg || typeof seg !== 'object' || !(dur > 0)) { return null; }
        var out = {}, half = dur / 2, from = seg.from || {};
        function span(g) { return (g.start != null ? U.fmtTime(g.start) : '…') + '–' + (g.end != null ? U.fmtTime(g.end) : '…'); }
        function note(k, g, why) { if (notes) { notes.push(k + ' ' + span(g) + (from[k] ? ' (' + from[k] + ')' : '') + ': ' + why); } }
        ['intro', 'recap', 'credits', 'preview'].forEach(function (k) {
            var late = k === 'credits' || k === 'preview';
            out[k] = [];
            U.listOf(seg[k], 10).forEach(function (g) {
                var a = g.start, b = g.end;
                if (a != null && !(typeof a === 'number' && isFinite(a) && a >= 0 && a < dur)) { note(k, g, 'dropped, outside this video'); return; }
                if (b != null && !(typeof b === 'number' && isFinite(b) && b > 0)) { note(k, g, 'dropped, no usable end'); return; }
                if (a != null && b != null && !(b > a)) { note(k, g, 'dropped, ends before it starts'); return; }
                if (late && !(a != null && a >= half)) { note(k, g, 'dropped, not in this video\'s second half'); return; }
                if (b != null && b > dur + 5) {
                    if (!late) { note(k, g, 'dropped, runs past this video\'s end'); return; }
                    note(k, g, 'cut at this video\'s end');
                    g = { start: a, end: dur };
                }
                if (!late && (b != null ? b : a) > half) { note(k, g, 'dropped, not in this video\'s first half'); return; }
                out[k].push(g);
            });
        });
        return out;
    }

    function updateHint() {
        var base = S.isLive ? U.t('OK: Play/Pause') + (liveBehind() ? '   ' + U.t('Hold OK: back to live') : '') + (S.ctx && S.ctx.zapList && (!P.canChannels || P.canChannels()) ? '   ' + U.t('←: Channels') : '') : U.t('OK: Play/Pause   ←/→: Seek');
        base += '   ' + U.t('UP: Controls   DOWN: Menu   RETURN: Back');
        var h = U.byId('osd-hint');
        if (h) { h.textContent = base; }
    }

    // Decides live vs VOD from the reported duration (0 / non-finite = live).
    function markLiveFromDuration() {
        if (S.ctx && !(S.ctx.stream && S.ctx.stream._vod) && !S.ctx._vodManifest && (S.ctx.type === 'tv' || S.ctx.type === 'radio' || /^iptv:/.test(S.ctx.id || ''))) { S.isLive = true; }
        if ((!S.dur || S.dur <= 0 || !isFinite(S.dur)) && !(S.ctx && S.ctx.stream && S.ctx.stream._vod)) { S.isLive = true; }   // (a catch-up recording is never live)
        else if (S.ctx && S.ctx._vodManifest) { S.isLive = false; }   // (its manifest said it's a film before it was ready: see vodCheck)
    }

    // A playlist's entry whose link isn't a file's may still be a film: its manifest says so (DASH
    // type="static", or none; HLS #EXT-X-ENDLIST or PLAYLIST-TYPE:VOD, a master playlist's first
    // variant's). Read as it opens (with the channel's headers, through the service when it has
    // some), not for an Xtream /live/ link; once known, it plays as a film (seeking, no ● LIVE).
    var MANIFEST_LINK = /\.(mpd|m3u8?)(?:[?#]|$)/i, XT_LIVE_PATH = /\/live\/[^\/?#]+\/[^\/?#]+\/[^\/?#]+$/i;
    function manifestText(url, h) {
        if (!/\.mpd(?:[?#]|$)/i.test(url) && P.hlsMasterText) { return P.hlsMasterText(url, h); }   // (HLS: read once, with the quality list)
        if (h && (h.ua || h.ref || h.cookie) && typeof YTPlay !== 'undefined' && YTPlay.hlsMaster) { return YTPlay.hlsMaster(url, h); }
        return U.getText(url, 8000, 524288, null, true);
    }
    function linkFrom(base, ref) {
        if (/^https?:\/\//i.test(ref)) { return ref; }
        var m = /^(https?:\/\/[^\/?#]+)([^?#]*)/i.exec(base);
        if (!m) { return ''; }
        return ref.charAt(0) === '/' ? m[1] + ref : m[1] + m[2].replace(/[^\/]*$/, '') + ref;
    }
    function manifestVod(url, h, inner) {
        return manifestText(url, h).then(function (t) {
            t = '' + t;
            if (/<MPD[\s>]/i.test(t)) { return !/<MPD\b[^>]*\btype\s*=\s*["']dynamic["']/i.test(t); }
            if (/#EXT-X-ENDLIST|#EXT-X-PLAYLIST-TYPE:\s*VOD/i.test(t)) { return true; }
            var v = /#EXT-X-STREAM-INF[^\n]*\n\s*([^#\s][^\r\n]*)/i.exec(t), next = v ? linkFrom(url, v[1].trim()) : '';
            return next && !inner ? manifestVod(next, h, true) : false;
        });
    }
    function vodCheck(ctx) {
        if (!ctx || ctx.yt || ctx.trailer || (ctx.stream && ctx.stream._vod) || !/^iptv:/.test(ctx.id || '')) { return; }
        var url = ctx.url || '';
        if (!MANIFEST_LINK.test(url) || XT_LIVE_PATH.test(url.replace(/[?#].*$/, '').replace(/\.[a-z0-9]+$/i, ''))) { return; }
        manifestVod(url, U.sanitizeHeaders(ctx._headers)).then(function (vod) {
            if (!vod || S.ctx !== ctx) { return; }
            ctx._vodManifest = true;
            if (S.active && S.playStarted && S.dur > 0 && isFinite(S.dur) && S.isLive) { S.isLive = false; U.log('player', 'A playlist entry that\'s a film (its manifest): seeking on'); renderOSD(); }
        }, function () {});
    }

    // settle: a re-open of what's playing (a quality switch, or its retry). This TV's player
    // tends to fail the first open straight after closing a playing stream (YouTube
    // especially), so stop it properly and give it a moment before opening again.
    var SETTLE_MS = 300, LIVE_SETTLE_MS = 120, ONE_CONN_MS = 2000, _lastLive = '';
    P.lastLive = function () { return _lastLive; };
    P.oneStreamSwitch = function (a, b) { return oneStreamSwitch(a, b); };
    // Two channels of one playlist whose account allows one stream at a time (IPTV.oneConn): the
    // second opened ONE_CONN_MS after the first stopped, or the provider refuses it (still counting
    // the first). Another account's, or anything else: as usual.
    function oneStreamSwitch(was, next) {
        if (!was || !next || typeof IPTV === 'undefined' || !IPTV.oneConn || !IPTV.channelPlaylist) { return false; }
        var a = IPTV.channelPlaylist(was.parent || was.id), b = IPTV.channelPlaylist(next.parent || next.id);
        return !!a && a === b && IPTV.oneConn(a);
    }
    // A file on a USB drive over 2 GB: through StremioK's service (LocalMedia.openUrl), the
    // only way the 2017 TV's player jumps in one.
    var NET_FILE = /^http:\/\/(localhost|127\.0\.0\.1):\d+\/net\/[0-9a-f]{32}\/f\?/;   // (a network folder's file through the service)
    var FS_XA = /^http:\/\/(localhost|127\.0\.0\.1):\d+\/fsfile\?[^#]*&xa=1(&|$)/;   // (a USB drive's MKV with an audio file beside it, through the service: #40)
    function svcFile(u) { return NET_FILE.test(u) || FS_XA.test(u); }
    function opened(url) {
        var u = (typeof LocalMedia !== 'undefined' && LocalMedia.openUrl) ? LocalMedia.openUrl(url, S.ctx && S.ctx.localFile && S.ctx.localFile.size) : url;
        // (a network folder's file through the service, a built-in second subtitle asked for: its track on the link, #37)
        if (S.ctx && S.ctx.localFile && S.ctx._sub2 >= 0 && NET_FILE.test('' + u)) { u = ('' + u).replace(/&sub2=\d+/, '') + '&sub2=' + S.ctx._sub2; }
        // (and its audio tracks in the order wanted, yours first: the TV starts on it, #40)
        if (S.ctx && S.ctx.localFile && S.ctx._audioOrder && S.ctx._audioOrder.length && svcFile('' + u)) { u = ('' + u).replace(/&audio=[\d,]+/, '') + '&audio=' + S.ctx._audioOrder.join(','); S.ctx._audioServed = true; }
        // (its PCM sound left out, the TV having refused the file for it: pcmRetry, #53)
        if (S.ctx && S.ctx.localFile && S.ctx._pcmLeftOut && NET_FILE.test('' + u)) { u = ('' + u).replace(/&drop=[\d,]+/, '') + '&drop=' + S.ctx._pcmLeftOut.join(','); }
        // (its DTS converted on the TV: dtsCheck)
        if (S.ctx && S.ctx.localFile && NET_FILE.test('' + u)) { u = ('' + u).replace(/&dts=[a-z0-9]+(&dtsTrack=\d+)?/, '') + (S.ctx._dts ? '&dts=' + S.ctx._dts + (S.ctx._dtsTrack >= 0 ? '&dtsTrack=' + S.ctx._dtsTrack : '') : ''); }
        return u;
    }
    function startAV(url, settle) {
        if (away()) { return; }
        url = (S.ctx && S.ctx._relay && S.ctx._relayFor === url) ? S.ctx._relay : opened(url);   // (a live channel's sound repacked: see liveCheck)
        _playsAt = (S.ctx && S.ctx._relay === url && S.ctx._relayTo) || '';
        var token = ++_playToken;
        _relayWait = null;
        objEl.className = 'active';
        S.playStarted = false; S.playing = false; S.buffering = false;   // (the one before says no more that it's done buffering)
        lagReset();   // (a live channel opens at the live edge: what it was behind is over)
        _lastTickMs = null; _playedMs = 0;
        _tick = null; _pausedOnce = false;   // (a new open: the jump watch starts over, see checkJump)
        subsBeforeOpen();   // a built-in subtitle track is selected again once this attempt plays
        try { avplay.stop(); } catch (e0) {}   // (always stopped before it's closed)
        try {
            avplay.close();
        } catch (e) {}
        function open() {
            if (!S.active || token !== _playToken) { return; }
            if (settle) {
                setTimeout(function () { if (S.active && token === _playToken) { openAV(url, token); } }, typeof settle === 'number' ? settle : SETTLE_MS);
                return;
            }
            openAV(url, token);
        }
        if (S.ctx && S.ctx._relay === url) { open(); } else { withAddress(S.ctx, open); }   // (a relay has its address already)
    }
    // A DRM channel (its playlist's #KODIPROP lines, see IPTV's drmInto): set once the stream is
    // open, before it's prepared (Samsung's order). PlayReady: the player asks its license server
    // itself, with the playlist's headers. Widevine: the player hands over its license request
    // (ondrmevent's Challenge), posted by StremioK's service (drmEvent), and the answer given back;
    // Tizen 5 and later take its session in one call, earlier ones in three. ClearKey: Shaka's (see
    // startShaka); one whose keys can't be read, or another system: said so, not opened.
    function tizenMajor() { try { return parseInt(tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'), 10) || 0; } catch (e) { return 0; } }
    P.tizenMajor = tizenMajor;
    function drmSetup(drm) {
        try {
            if (drm.sys === 'playready') {
                var o = { DeleteLicenseAfterUse: true, LicenseServer: drm.url }, h = drm.h || {}, rest = [];
                Object.keys(h).forEach(function (k) {
                    if (/^user-agent$/i.test(k)) { o.UserAgent = h[k]; } else if (/^cookie$/i.test(k)) { o.Cookie = h[k]; } else { rest.push(k + ': ' + h[k]); }
                });
                if (rest.length) { o.HttpHeader = rest.join('\r\n'); }
                avplay.setDrm('PLAYREADY', 'SetProperties', JSON.stringify(o));
                return;
            }
            var session = 'stremiok-' + Date.now(), v = tizenMajor();
            if (!v || v >= 5) {
                try { avplay.setDrm('WIDEVINE_CDM', 'SetProperties', JSON.stringify({ AppSession: session, DataType: 'MPEG-DASH' })); return; } catch (e5) { if (v) { throw e5; } }   // (not known: the older calls next)
            }
            avplay.setDrm('WIDEVINE_CDM', 'Initialize', '');
            avplay.setDrm('WIDEVINE_CDM', 'widevine_app_session', session);
            avplay.setDrm('WIDEVINE_CDM', 'widevine_data_type', 'MPEG-DASH');
        } catch (e) { U.log('player', 'DRM not set up (' + (e && (e.name || e.message || e)) + ')'); }
    }
    function drmEvent(drm, data, token) {
        if (!drm || drm.sys !== 'widevine' || !data || data.name !== 'Challenge' || !data.challenge) { return; }
        var ctx = S.ctx;
        if (typeof YTPlay === 'undefined' || !YTPlay.drmLicense) { ctx._drmWhy = U.t('StremioK’s service isn’t there'); return; }
        YTPlay.drmLicense(drm.url, drm.h, data.challenge, drm.b64).then(function (r) {
            if (!S.active || token !== _playToken) { return; }
            if (!r || !r.license) { throw new Error((r && r.why) || 'no answer'); }
            avplay.setDrm('WIDEVINE_CDM', 'widevine_license_data', data.session_id + 'PARAM_START_POSITION' + r.license + 'PARAM_START_POSITION');
        }).then(null, function (e) {
            if (S.ctx !== ctx) { return; }
            ctx._drmWhy = U.problem(e);
            U.log('player', 'DRM: no license for this channel (' + ctx._drmWhy + ')');
        });
    }
    function drmName(d) { return { clearkey: 'ClearKey', widevine: 'Widevine', playready: 'PlayReady' }[d.sys] || U.t('its DRM'); }
    // (Fast and Fastest: from GingerJones' StremioK Fast, MIT — playing sooner after a jump, for a
    // fast connection; it may stop to load more often on a slow one)
    var BUFFERS = { fastest: [1, 1], fast: [2, 2], more: [8, 10], most: [15, 20] };
    // An IPTV channel played straight from its server (not through StremioK's service, which asks with its own)
    function iptvLive(url) { return !!(S.ctx && /^iptv:/.test(S.ctx.id || '') && !(S.ctx.stream && S.ctx.stream._vod) && !/^https?:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url || '')); }
    // Android: another app plays it (VLC, MX Player…: Settings › Playback › Player, or hold OK on a
    // source › Play in another app; android/web/shim.js's AndroidPlayers). Not a channel, a trailer,
    // YouTube or a notice clip, nor a link only this app can open. Where it stopped (MX Player
    // says; VLC doesn't) is saved as here; past FINISHED_END it's watched. ctx.external: true asks.
    var FINISHED_END = 0.95;
    function externalApp(ctx, url) {
        if (typeof AndroidPlayers === 'undefined' || !ctx || S.isLive || ctx.trailer || ctx.yt || isNotice() || !/^https?:\/\//i.test(url || '')) { return null; }
        if (ctx.external) { return ctx.external === true ? '' : '' + ctx.external; }
        var p = P.playerCfg().player;
        return !p ? null : p === 'ask' ? '' : p;
    }
    function externalName(pkg) {
        var hit = pkg ? AndroidPlayers.players().filter(function (a) { return a.pkg === pkg; })[0] : null;
        return hit ? hit.name : U.t('another app');
    }
    function externalPlay(url, token) {
        var ctx = S.ctx, pkg = externalApp(ctx, url);
        if (pkg === null) { return false; }
        var name = externalName(pkg), h = U.sanitizeHeaders(ctx._headers), hd = {};
        if (h && h.ua) { hd['User-Agent'] = h.ua; }
        if (h && h.ref) { hd.Referer = h.ref; }
        if (h && h.cookie) { hd.Cookie = h.cookie; }
        var subs = (ctx.sourceSubs || []).map(function (t) { return { url: t.url, lang: t.lang || '' }; });
        var ok = false;
        try {
            ok = AndroidPlayers.play(pkg, { url: redirected(url), title: ctx.name || '', position: Math.floor((ctx.resumeSec || 0) * 1000), headers: hd, subs: subs }, function (posMs, durMs) {
                if (!S.active || token !== _playToken || S.ctx !== ctx) { return; }
                spinner(false);
                U.log('player', 'Back from ' + name + (posMs >= 0 && durMs > 0 ? ' at ' + Math.floor(posMs / 1000) + ' s of ' + Math.floor(durMs / 1000) : ' (it didn’t say where it stopped)'));
                if (posMs >= 0 && durMs > 0) {
                    S.cur = posMs / 1000; S.dur = durMs / 1000; ctx._played = true; ctx.resumeSec = Math.floor(S.cur);   // (where it stopped, 0:00 too: see stuckAtStart)
                    if (S.cur / S.dur >= FINISHED_END) {
                        if (isNotice()) { onEnded(); return; }   // (its length is known only now)
                        _creditsHandled = true; markFinished(true);
                    }
                } else { S.dur = 0; }   // (nothing known: the place saved stays as it was)
                exit();
            });
        } catch (e) { ok = false; }
        if (!ok) {
            U.toast(U.t('{app} couldn’t play it: playing it here', { app: name }), 5000);
            return false;
        }
        U.log('player', 'Playing in ' + name + ' (' + where(url) + ')');
        spinner(true, U.t('Playing in {app}…', { app: name }));
        return true;
    }
    function openAV(url, token) {
        if (away()) { return; }
        var drm = S.ctx && S.ctx.stream && S.ctx.stream._drm;
        if (drm && !drm.ok && !(exoDrm() && drm.shaka)) {   // (ClearKey, or a license StremioK can't ask for; Android's ExoPlayer plays a ClearKey one)
            U.log('player', 'Not played: ' + drmName(drm) + (drm.sys === 'clearkey' ? '' : ' without a license server StremioK can use') + ' (' + where(url) + ')');
            spinner(false);
            failedStart(drm.sys === 'clearkey' ? U.t('This ClearKey channel’s keys can’t be read (its playlist’s #KODIPROP lines)') : U.t('This channel’s DRM can’t be played on the TV ({drm})', { drm: drmName(drm) }));
            return;
        }
        if (externalPlay(url, token)) { return; }
        try {
            if (redirected(url) !== url) { _playsAt = redirected(url); }
            S.textSwitched = false;
            avplay.open(redirected(url));   // (an addon's redirect followed: its debrid link, resolveRedirect)
            // Best-effort per-stream HTTP headers (some IPTV channels need a UA / Referer).
            // Guarded: unsupported properties simply throw and are ignored.
            try {
                var h = U.sanitizeHeaders(S.ctx && S.ctx._headers);
                // (none given, an IPTV channel's: the TV's browser's, not the player's own
                // "samsung-agent/1.1", which some channels' servers refuse their video to)
                var ua = h && h.ua ? h.ua : (iptvLive(url) ? (typeof navigator !== 'undefined' && navigator.userAgent) || '' : '');
                if (ua) { avplay.setStreamingProperty('USER_AGENT', ua); }
                if (h && h.ref) { avplay.setStreamingProperty('CUSTOM_MESSAGE', 'Referer:' + h.ref); }
                if (h && h.cookie) { avplay.setStreamingProperty('COOKIE', h.cookie); }
            } catch (eh) {}
            // A bigger buffer (Settings › Playback › Seeking & buffering): seconds loaded before it
            // starts, and before it goes on after running dry (the TV's own when Normal)
            var buf = BUFFERS[P.playerCfg().buffer];
            if (!buf && S.ctx && S.ctx._dts && !S.isLive) { buf = DTS_BUFFER; }   // (its DTS converted on the TV: a few seconds converted ahead before it plays, see dtsCheck)
            if (buf) {
                try {
                    avplay.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', buf[0]);
                    avplay.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', buf[1]);
                } catch (eb) {}
            }
            avplay.setListener({
                onbufferingstart: function () {
                    if (!S.active || token !== _playToken) { return; }
                    S.buffering = true; spinner(true, S.playStarted ? U.t('Buffering…') : undefined); fastPreBuffering();
                    if (S.isLive && S.playStarted && !_lag.bufFrom) { _lag.bufFrom = Date.now(); }
                },
                onbufferingcomplete: function () {
                    if (!S.active || token !== _playToken) { return; }
                    S.buffering = false; spinner(false);
                    if (_lag.bufFrom) { _lag.ms += Date.now() - _lag.bufFrom; _lag.bufFrom = 0; }
                    if (S.pendingSeek != null) { var pt = S.pendingSeek; S.pendingSeek = null; doAVSeek(pt, 0); }
                    pauseAgain();
                    fastPreDone();
                },
                onstreamcompleted: function () {
                    if (!S.active || token !== _playToken) { return; }
                    S.cur = S.dur; onEnded();
                },
                oncurrentplaytime: function (ms) {
                    if (!S.active || token !== _playToken) { return; }
                    pauseMoved(ms);
                    if (checkJump(ms / 1000)) { return; }
                    S.cur = ms / 1000; onProgress();
                    if (token !== _playToken) { return; }   // (a skip there opened it again)
                    // Played, not just opened: a file can open and then fail (or show nothing)
                    if (_lastTickMs !== null && ms > _lastTickMs && ms - _lastTickMs < 1500 * (S.speed || 1)) { _playedMs += ms - _lastTickMs; }
                    _lastTickMs = ms;
                    if (!S.playing && _playedMs >= 1000) { S.playing = true; S.ctx._played = true; addressPlayed(S.ctx); hostServed(S.ctx); _reco.tries = 0; }   // (started: playing, not just opened; a reconnect's tries start over)
                    if (_playedMs >= 2000 && !isNotice()) { reportStart(true); }   // (a notice clip proves nothing about the format)
                    audioOnTick();
                    if (token !== _playToken) { return; }   // (so did the sound's reload)
                    subsOnTick();
                },
                onsubtitlechange: function (duration, text) {
                    if (!S.active || token !== _playToken) { return; }
                    showEmbeddedText(text, duration);
                },
                ondrmevent: function (type, data) {
                    if (!S.active || token !== _playToken) { return; }
                    drmEvent(drm, data, token);
                },
                onerror: function (err) {
                    // stop()/close() may emit a late NOT_SUPPORTED_FORMAT for an HLS
                    // session that played successfully. Ignore callbacks after exit or
                    // after another quality/retry attempt has replaced this session.
                    if (!S.active || token !== _playToken) { return; }
                    if (away()) { return; }
                    spinner(false);
                    // A seek can throw a transient error on some HLS streams. If we just
                    // sought, try to recover (resume) instead of ending playback.
                    if (Date.now() - S.lastSeekAt < 6000 && !_seekRecovering) {
                        _seekRecovering = true;
                        if (!held()) { try { avplay.play(); } catch (e) {} }
                        setTimeout(function () { _seekRecovering = false; }, 4000);
                        return;
                    }
                    // A live channel that played: its connection dropped → opened again (liveDropped).
                    if (S.playing && liveReconnects()) { U.log('player', 'Playback error: ' + err + ' (' + where(S.ctx.url) + ')'); liveDropped('Connection lost'); return; }
                    // A reconnect's try that didn't play → the next try.
                    if (!S.playing && _reco.tries) { if (!relayFailed()) { liveDropped(U.t('Couldn’t reconnect')); } return; }
                    // The address the service relays may have expired since: asked for again.
                    if (ran() && S.ctx._relay && S.ctx._relayTo && S.ctx._relayTo !== S.ctx.url) {
                        U.log('player', 'Playback error: ' + err + ' (' + where(S.ctx.url) + ')');
                        if (!S.playing) { S.ctx._redirOld = true; }   // (only play time marks it otherwise, see addressPlayed)
                        recoverStall(U.t('Stream stopped loading'));
                        return;
                    }
                    // Failed before it ever played (opened, maybe, but nothing shown) → through the
                    // service once (serviceRetry) / retry / step down / Auto.
                    if (!S.playing && (directRetry(true) || pcmRetry() || relayFailed() || serviceRetry(failed))) { return; }
                    failed();
                    function failed() {
                        if (!S.playing && tryFallback()) { return; }
                        reportStart(false, err);   // (unless it had already played)
                        U.log('player', 'Playback error: ' + err + ' (' + where(S.ctx && S.ctx.url) + ')');
                        if (!S.playing) { failedStart(formatFailText(U.t('Playback error: {why}', { why: err }), err)); return; }
                        toast(U.t('Playback error: {why}', { why: err }));
                        exitLater();
                    }
                }
            });
            if (drm && exoDrm()) { avplay.setDrmInfo(JSON.stringify(drm)); }
            else if (drm) { drmSetup(drm); }
            try { avplay.setStreamingProperty('ADAPTIVE_INFO', adaptiveInfo()); } catch (e0) {}
            _openedAt = Date.now();
            setTimeout(startCheck, startMs() + 500);
            avplay.prepareAsync(function () {
                if (!S.active || token !== _playToken) { return; }
                if (away()) { ++_playToken; try { avplay.stop(); } catch (e6) {} try { avplay.close(); } catch (e7) {} return; }
                spinner(false);
                S.playStarted = true;
                qualityOnStart();
                try { var vr = videoRect(); avplay.setDisplayRect(vr.x, vr.y, vr.w, vr.h); } catch (e1) {}
                applyAspect(true); pipFit();
                try { S.dur = avplay.getDuration() / 1000; } catch (e3) { S.dur = 0; }
                markLiveFromDuration();
                // (a jump made before the length was known, in this source or the one before: no further than the end)
                if (!S.isLive && !isNotice()) {
                    if ((_asked ? _asked.to : S.ctx._farJump ? S.ctx.resumeSec : 0) > lastPlace()) { askJump(lastPlace()); jumpPlace(); }
                    S.ctx._farJump = false;
                }
                askSegments();
                updateHint();
                S.settleFrom = Date.now();   // (the start, or the resume jump just below: no other jump for a while, see player-audio's SETTLE_MS)
                audioOnStart();   // the audio track is picked once playback is running…
                var picked = audioOnReady();   // …or now, before it plays (Quick): the seek below loads its audio
                jumpSent(S.ctx.resumeSec || 0);   // (a jump made as it opened: it opens there)
                if (!S.isLive && opensAhead()) { try { avplay.seekTo(S.ctx.resumeSec * 1000); } catch (e4) {} }
                else if (picked) { try { avplay.seekTo(0); } catch (e5) {} }
                avplay.play();
                _pausedSince = 0;   // (it plays, or is paused again below: a pause from before a reload is over)
                if (_lag.from) { _lag.from = 0; updateHint(); }   // (nor is a live channel behind for it)
                if ((S.speed || 1) !== 1) { applySpeed(true); }   // (a reload or another source: the speed it had)
                S.settleFrom = Date.now();   // (counted again from here: on the 2017 TV the resume jump above takes seconds to return)
                liveCheck();
                screenSaver(false);
                renderOSD();
                startTicker();
                showOSD(false);
                measureLive(token);
                dtsCheckSoon(token);
                if (held()) { pause_(); } else { _hold = false; }   // (paused before it was open)
            }, function (err) {
                if (!S.active || token !== _playToken) { return; }
                if (away()) { return; }
                spinner(false);
                if (relayFailed()) { return; }
                if (_reco.tries) { liveDropped(U.t('Couldn’t reconnect')); return; }   // (a reconnect's try: the next one)
                if (directRetry(true)) { return; }
                // Prepare failed → through the service once (serviceRetry) / retry / step down / Auto.
                if (pcmRetry() || serviceRetry(failed)) { return; }
                failed();
                function failed() {
                    if (tryFallback()) { return; }
                    U.log('player', 'Could not open: ' + (err && (err.name || err.message || err)) + ' (' + where(url) + ')');
                    reportStart(false, err && (err.name || err.message || err));
                    failedStart(S.ctx && S.ctx._drmWhy ? U.t('No license for this channel: {why}', { why: S.ctx._drmWhy }) : formatFailText(U.t('Could not open stream'), err && (err.name || err.message || err)));
                }
            });
        } catch (e) {
            U.log('player', 'AVPlay failed: ' + (e && e.message));
            reportStart(false, e && e.message);
            spinner(false); toast(U.t('AVPlay failed: {why}', { why: e.message })); exitLater();
        }
    }
    // What a log entry names: the link, or, playing privately, nothing that says what.
    function where(u) { return S.ctx && S.ctx.private ? 'private playback' : u; }
    // After a failure: the player closes a moment later, unless by then something else plays
    // (another title, another source, a retry of this one): only the playback that failed.
    var _exitTimer = null;
    // A YouTube video (not a live channel, nor IPTV's) StremioK couldn't play: the player closes and
    // the YouTube app is offered for it, when the TV has one (TVApps.offerYouTube). false: not offered.
    function offerYouTubeApp(c, why) {
        if (!c || !c.yt || S.isLive || S.pip || /^iptv:/.test(c.id || '') || typeof TVApps === 'undefined' || !TVApps.youTubeApp()) { return false; }
        U.log('player', 'YouTube video not played here: the YouTube app offered');
        exit();
        setTimeout(function () { TVApps.offerYouTube(c.yt, why); }, 300);
        return true;
    }
    function exitLater() {
        if (S.pip) { pipEnd(true); return; }
        var ctx = S.ctx, token = _playToken;
        if (_exitTimer) { clearTimeout(_exitTimer); }
        _exitTimer = setTimeout(function () {
            _exitTimer = null;
            if (S.active && S.ctx === ctx && token === _playToken) { exit(); }
        }, 1500);
    }

    // Tell whoever started this playback, once, whether the source played (ctx.onStarted)
    // or couldn't be played at all (ctx.onFailed(err), after every retry / fallback).
    // Settings > Formats and Played before learn from this. Leaving before either: nothing.
    function reportStart(ok, err) {
        if (!S.ctx || S.ctx._reported) { return; }
        S.ctx._reported = true;
        var cb = ok ? S.ctx.onStarted : S.ctx.onFailed;
        if (cb) { try { cb(err, S.ctx); } catch (e) {} }
    }

    // The desktop's <video> has no start timeout of its own (AVPlay's prepare does): a
    // stream the browser never gets going would leave the spinner up for good.
    // A ClearKey channel (its playlist's #KODIPROP lines with keys or a key server, see IPTV's
    // drmShaka): the TV's player has no ClearKey, so it alone plays in the page's own <video>
    // through Shaka Player (js/vendor, Apache 2.0), loaded the first time one plays. Every other
    // playback stays with the TV's player (engineFor: chosen as each starts, and after one, back).
    var SHAKA_SRC = 'js/vendor/shaka-player.compiled.js', SHAKA_START_MS = 40000;
    var _shakaPl = null, _shakaGone = null, _shakaLoad = null;
    // (Android: ExoPlayer asks every DRM itself, ClearKey too: android/web/shim.js's setDrmInfo)
    function exoDrm() { return hasAV && typeof avplay !== 'undefined' && !!avplay && typeof avplay.setDrmInfo === 'function'; }
    function shakaDrm(ctx) { var d = ctx && ctx.stream && ctx.stream._drm; return d && d.sys === 'clearkey' && d.shaka && !exoDrm() ? d : null; }
    function loadShaka() {
        if (typeof shaka !== 'undefined') { return Promise.resolve(); }
        if (!_shakaLoad) {
            _shakaLoad = U.loadScript(SHAKA_SRC).then(function () { if (typeof shaka !== 'undefined' && shaka.polyfill) { shaka.polyfill.installAll(); } });
            _shakaLoad.then(null, function () { _shakaLoad = null; });
        }
        return _shakaLoad;
    }
    function shakaStop() {   // (its player let go: the <video> free for the next)
        var pl = _shakaPl;
        _shakaPl = null;
        if (pl) { _shakaGone = (_shakaGone || Promise.resolve()).then(function () { return pl.destroy(); }).then(null, function () {}); }
        return _shakaGone || Promise.resolve();
    }
    function engineFor(ctx) {
        var av = hasAV && !shakaDrm(ctx);
        if (av === useAV) { return; }
        if (useAV) { try { avplay.stop(); } catch (e0) {} try { avplay.close(); } catch (e1) {} objEl.className = ''; }   // (the TV's player shut, for the page's)
        else { shakaStop(); try { S.videoEl.pause(); S.videoEl.removeAttribute('src'); } catch (e2) {} S.videoEl.className = ''; }
        useAV = av; P.useAV = av;
    }
    // A key server, and a DASH manifest naming only other systems (Widevine, PlayReady): Shaka asks
    // a key server only for a system the manifest names (else its error 6012), so ClearKey is
    // named after each group of them, its key ids the manifest's own (their default_KID). One
    // naming it already (or its common key-id system), an HLS playlist: as they are.
    var CK_URI = 'urn:uuid:e2719d58-a985-b3c9-781a-b030af78d30e';
    var CP_RUN = /(?:<((?:[\w.-]+:)?)ContentProtection\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:[\w.-]+:)?ContentProtection>)\s*)+/g;
    var CK_NAMED = /e2719d58-a985-b3c9-781a-b030af78d30e|1077efec-c0b2-4d02-ace3-3c1e52e2fb4b/i;
    function ckNamed(text) {
        if (!/<(?:[\w.-]+:)?MPD\b/.test(text) || CK_NAMED.test(text)) { return text; }
        return text.replace(CP_RUN, function (run, pre) { return run + '<' + pre + 'ContentProtection schemeIdUri="' + CK_URI + '" value="ClearKey1.0"/>'; });
    }
    function ckManifests(pl) {
        var said = false, SU = shaka.util && shaka.util.StringUtils;
        if (!SU) { return; }
        pl.getNetworkingEngine().registerResponseFilter(function (type, resp) {
            if (type !== shaka.net.NetworkingEngine.RequestType.MANIFEST || !resp || !resp.data) { return; }
            var text = SU.fromUTF8(resp.data), out = ckNamed(text);
            if (out === text) { return; }
            resp.data = SU.toUTF8(out);
            if (!said) { said = true; U.log('player', 'ClearKey named in the manifest beside its other DRM, for the playlist’s key server'); }
        });
    }
    function shakaLoadInto(url, drm, token, fail) {
        loadShaka().then(function () {
            if (!S.active || token !== _playToken) { return; }
            if (typeof shaka === 'undefined' || !shaka.Player.isBrowserSupported()) { throw new Error(U.t('this TV’s browser can’t play it')); }
            return shakaStop().then(function () {
                if (!S.active || token !== _playToken || away()) { return; }
                var pl = _shakaPl = new shaka.Player(), cfg = { streaming: { bufferingGoal: 10 } };
                cfg.drm = drm.keys ? { clearKeys: drm.keys } : { servers: { 'org.w3.clearkey': drm.url } };
                pl.configure(cfg);
                if (!drm.keys) { ckManifests(pl); }
                var h = drm.h || {};
                if (!drm.keys && Object.keys(h).length) {   // (the key server's own headers: those a page may send)
                    pl.getNetworkingEngine().registerRequestFilter(function (type, req) {
                        if (type === shaka.net.NetworkingEngine.RequestType.LICENSE) { Object.keys(h).forEach(function (k) { if (!/^(user-agent|referer|cookie|host|origin)$/i.test(k)) { req.headers[k] = h[k]; } }); }
                    });
                }
                pl.addEventListener('error', function (ev) { if (token === _playToken) { fail(shakaWhy(ev.detail)); } });
                return pl.attach(S.videoEl).then(function () {
                    if (!S.active || token !== _playToken || away()) { return; }
                    return pl.load(url).then(function () {
                        if (!S.active || token !== _playToken) { return; }
                        _pageAt = token;
                        pagePlay();
                    });
                });
            });
        }).then(null, function (e) { if (S.active && token === _playToken) { fail(shakaWhy(e)); } });
    }
    function shakaWhy(e) { return e && e.code ? U.t('Shaka error {code}', { code: e.code }) : (e && e.message) || U.t('it didn’t start'); }
    var HTML5_START_MS = 20000;
    var _pageAt = 0;   // the open (_playToken) whose file the page's video has
    function pagePlay() {   // (open: it plays, unless it's held)
        if (held()) { return; }
        _hold = false;
        if (_lag.from) { _lag.from = 0; updateHint(); }
        var p = S.videoEl.play();
        if (p && p['catch']) { p['catch'](function () {}); }
    }
    function startHTML5(url) {
        if (away()) { return; }
        url = opened(url);
        var token = ++_playToken, loaded = false, waited = false, drm = shakaDrm(S.ctx), startIn = drm ? SHAKA_START_MS : HTML5_START_MS;
        S.videoEl.className = 'active';
        if (!drm) { S.videoEl.src = url; }
        setTimeout(function due() {
            if (loaded || !S.active || token !== _playToken) { return; }
            if (held() || waited) { waited = held(); setTimeout(due, startIn); return; }   // (held, it may not load: its time to start, again after Play)
            reportStart(false, 'TIMEOUT');
            spinner(false);
            if (!drm) { U.log('player', 'Not played (the page’s video player): no start in ' + Math.round(HTML5_START_MS / 1000) + ' s (' + where(url) + ')'); }
            toast(U.t('This stream didn\'t start')); exitLater();
        }, startIn);
        S.videoEl.onloadedmetadata = function () {
            if (!S.active || token !== _playToken) { return; }
            loaded = true;
            S.dur = S.videoEl.duration || 0;
            markLiveFromDuration();
            if (_pageAt === token && S.videoEl.paused) { pagePlay(); }   // (held, and it turns out live)
            askSegments();
            updateHint();
            try { applyPreferredAudio(); } catch (eA) {}
            if (!S.isLive && S.ctx.resumeSec > 5) { try { S.videoEl.currentTime = S.ctx.resumeSec; } catch (e) {} }
            reportStart(true);
            spinner(false); showOSD(false);
        };
        S.videoEl.ontimeupdate = function () {
            if (!S.active || token !== _playToken) { return; }
            S.cur = S.videoEl.currentTime; onProgress();
        };
        S.videoEl.onended = function () {
            if (S.active && token === _playToken) { onEnded(); }
        };
        S.videoEl.onerror = function () {
            if (!S.active || token !== _playToken || drm) { return; }   // (Shaka's own errors: see shakaLoadInto)
            var me = S.videoEl.error, mcode = me ? me.code : 0;
            reportStart(false, mcode === 2 ? 'NETWORK' : 'MEDIA_ERR');
            // (the page's player says little: its code, and a message where the engine has one)
            U.log('player', (loaded ? 'Stopped' : 'Not played') + ' (the page’s video player): ' + (['', 'aborted', 'a network error', 'the file couldn’t be decoded', 'a format or link it can’t play'][mcode] || 'an error') +
                (me && me.message ? ' (' + me.message + ')' : '') + ' (' + where(url) + ')');
            if (!loaded && nextSourceOnFail()) { return; }   // (one that never started: the next source, as with the TV's player)
            toast(U.t('Playback error')); exitLater();
        };
        if (drm) {
            shakaLoadInto(url, drm, token, function (why) {
                if (loaded) { U.log('player', 'ClearKey channel: ' + why); toast('Playback error: ' + why); exitLater(); return; }
                U.log('player', 'ClearKey channel didn’t play (' + why + ')');
                spinner(false);
                failedStart(U.t('This ClearKey channel didn’t play ({why})', { why: why }));
            });
        } else {
            _pageAt = token;
            pagePlay();
        }
        applyAspect(true);
        startTicker();
    }

    // (every 5 s; and a live channel's stall looked at every second too, _liveTicker: a dropped
    // one noticed sooner)
    function startTicker() {
        if (_ticker) { clearInterval(_ticker); }
        if (_liveTicker) { clearInterval(_liveTicker); _liveTicker = null; }
        if (S.isLive && useAV) {
            _liveTicker = setInterval(function () {
                if (inBackground() || !S.isLive) { return; }
                try { S.cur = avplay.getCurrentTime() / 1000; } catch (e) {}
                checkStall();
            }, 1000);
        }
        _ticker = setInterval(function () {
            if (inBackground()) { return; }   // (saved on the way there; nothing to watch until it's back)
            // (its address asked for, or the service's: nothing open yet, and the time could be the one's before)
            if (useAV) { try { if (!_addrLook && !/IDLE|NONE/.test(state())) { S.cur = avplay.getCurrentTime() / 1000; } } catch (e) {} onProgress(); checkStall(); }
            saveProgress(true);
        }, 5000);
    }

    // A debrid service's "not ready yet" notice: a few seconds of video standing in for a
    // file it's still downloading (Real-Debrid through AIOStreams…), or the clip of a request it
    // refused, 2 minutes long (shown as 02:00, so up to 121 s: 125 leaves some room). A movie or
    // an episode is never this short, so it isn't the title: not watched (nor on Trakt), not in
    // Continue Watching, no next episode, nothing learned about the source's format.
    var NOTICE_MAX_S = 125;
    function isNotice() {
        return !!S.ctx && !S.ctx.yt && !S.ctx.trailer && !S.isLive && (S.ctx.type === 'movie' || S.ctx.type === 'series') && S.dur > 0 && S.dur < NOTICE_MAX_S;
    }
    function onEnded() {
        // a live channel whose stream ended (its server stopped it): opened again (liveDropped)
        if (liveReconnects()) { liveDropped(U.t('The stream ended')); return; }
        if (isNotice()) {   // (back to its sources: another one, or this one later)
            toast(U.t('That source isn\'t ready yet (the debrid service is still getting it): try another, or this one later'), 6000);
            exit();
            return;
        }
        // reaching the end counts as watched + advances the series queue
        if (S.ctx) { handleCredits(true); }
        var after = S.ctx && typeof S.ctx.afterEnd === 'function' ? S.ctx.afterEnd : null;   // (a catch-up recording: its channel live, view-core's playCatchup)
        saveProgress();
        exit();
        if (after) { setTimeout(function () { try { after(); } catch (e) {} }, 0); }
    }

    // Load the next episode's sources shortly before the credits (or the last 8%), so
    // "Next" / "Skip Credits → Next" starts without waiting on the addons.
    var PREFETCH_LEAD = 90;
    function maybePrefetchNext() {
        if (_prefetchedNext || !S.ctx || !S.ctx.prefetchNext || S.isLive || !(S.dur > 0)) { return; }
        var end = (_creditsSec != null) ? _creditsSec : S.dur * 0.92;
        if (S.cur >= end - PREFETCH_LEAD) { _prefetchedNext = true; try { S.ctx.prefetchNext(); } catch (e) {} }
    }

    // A Jellyfin server's file: what you play told to it (Jellyfin.onPlayer: progress, pause,
    // stop, watched; never during private viewing).
    function jfTell(ev) {
        if (!S.ctx || !S.ctx.stream || !S.ctx.stream._jf || typeof Jellyfin === 'undefined' || !Jellyfin.onPlayer) { return; }
        if (ev !== 'stop' && notStarted()) { return; }
        var at = ev === 'stop' || S.cur > 0 ? placeNow() : 0;   // (0: not playing yet, nothing told)
        try { Jellyfin.onPlayer(ev, S.ctx, at, S.dur, ev === 'pause' || (ev === 'progress' && isPaused())); } catch (e) {}
    }
    function onProgress() {
        maybePrefetchNext();
        jfTell('progress');
        // The bar is redrawn on every time update only while it's on screen (showOSD
        // brings it up to date when it appears); hidden, it would just be wasted layout work.
        if (!osdHidden() || scrubbing()) { renderOSD(); }
        renderSubs();
        if (stuckAtStart()) { return; }   // (what's at 0:00 isn't skipped: it isn't where you are)
        checkSegments();
        skipTick();   // (a skip counting down: on its own once it reaches zero)
        checkSponsor();
        checkCredits();
        ytLinksTick();
    }

    // Show a transient Skip button when entering an intro/recap/credits segment.
    // No credits timing from TheIntroDB (none found, or the lookup failed): treat a series
    // episode's last 10 s as its credits, so "Skip Credits → Next" still comes up when
    // there's a next episode to go to.
    var FALLBACK_CREDITS_SEC = 10;
    function creditsSegments() {
        if (isNotice()) { return null; }
        if (_segments && _segments.credits && _segments.credits.length) { return _segments.credits; }
        if (S.ctx && S.ctx.type === 'series' && S.ctx.nextEpisode && S.dur > FALLBACK_CREDITS_SEC * 6) {
            return [{ start: S.dur - FALLBACK_CREDITS_SEC, fallback: true }];
        }
        return null;
    }

    // Recaps and intros (from GingerJones' StremioK Fast, MIT): every one in the skip data (not
    // only the first); a segment's last half second isn't inside it (landing at its end doesn't
    // bring the button back); the button offered again whenever you play or jump into one (not
    // once a playback); none for a moment after a skip, while the TV still reports the old time.
    // A recap and an intro OPENING_JOIN seconds apart at most: one button for both, and this
    // part's beside it.
    var OPENING_JOIN = 20, _opening = null;
    function openingReset() { _opening = { key: null, lastT: -1, quietUntil: 0, quietTo: -1 }; }
    openingReset();
    function openingSkipped(to) { _opening.quietUntil = Date.now() + 4000; _opening.quietTo = to; _opening.key = null; }
    function openingParts() {
        var parts = [];
        ['recap', 'intro'].forEach(function (k) {
            ((_segments && _segments[k]) || []).forEach(function (g) {
                var a = g && g.start != null ? g.start : 0;
                if (g && g.end != null && g.end > a + 1) { parts.push({ type: k, start: a, end: g.end }); }
            });
        });
        parts.sort(function (x, y) { return x.start - y.start; });
        return parts;
    }
    function openingSkip(t) {
        var st = _opening, i;
        var jumped = st.lastT >= 0 && Math.abs(t - st.lastT) > 3;
        st.lastT = t;
        if (st.quietTo >= 0) {   // (just skipped: the TV can still say the old time for a moment)
            if (t >= st.quietTo - 1) { st.quietTo = -1; }
            else if (Date.now() < st.quietUntil) { return true; }
            else { st.quietTo = -1; }
        }
        var parts = openingParts(), cur = null;
        for (i = 0; i < parts.length; i++) { if (t >= parts[i].start && t < parts[i].end - 0.5) { cur = parts[i]; break; } }
        if (!cur) { if (st.key) { st.key = null; P.hideOpening(); } return false; }
        var key = cur.type + '@' + cur.start;
        if (key === st.key && !jumped) { return true; }   // (offered already for this part, or put away)
        st.key = key;
        var end = cur.end, kinds = {};
        kinds[cur.type] = true;
        for (i = 0; i < parts.length; i++) {   // (the recap or intro that follows on from it: together)
            if (parts[i].start > cur.start && parts[i].start <= end + OPENING_JOIN) { end = Math.max(end, parts[i].end); kinds[parts[i].type] = true; }
        }
        P.showOpening(cur, end, !!(kinds.recap && kinds.intro));
        return true;
    }
    function checkSegments() {
        if (S.isLive) { return; }
        var t = S.cur;
        function inSeg(list, endRequired) {
            if (!list || !list.length) { return null; }
            var s = list[0];
            var start = (s.start != null ? s.start : 0);
            var end = (s.end != null ? s.end : (endRequired ? 0 : 1e9));
            if (endRequired) { return (t >= start && t <= end) ? s : null; }
            return (t >= start) ? s : null;  // credits/preview: open-ended
        }
        // priority: credits (near end) > recap > intro
        var credits = creditsSegments();
        if (inSeg(credits, false) && !skipShown('credits')) { showSkip('credits', credits[0]); return; }
        if (!_segments) { return; }
        if (openingSkip(t)) { return; }   // (recaps and intros: see openingSkip)
        // a preview with an end ("next time on…" in the middle; one running to the end comes with the credits)
        if (inSeg(_segments.preview, true) && !skipShown('preview')) { showSkip('preview', _segments.preview[0]); return; }
    }

    // SponsorBlock: playing into a marked section skips it ("Skip") or offers to ("Ask"), once
    // a playback (going back into it, it plays). Not while scrubbing: where you land is yours.
    var SB_COLORS = { sponsor: '#00d400', selfpromo: '#ffff00', interaction: '#cc00ff', intro: '#00ffff', outro: '#4f7cff', recap: '#008fd6', preview: '#008fd6',
        music_offtopic: '#ff9900', filler: '#7300ff' };
    function checkSponsor() {
        if (!S.sponsor || S.isLive || scrubbing()) { return; }
        var t = S.cur;
        for (var i = 0; i < S.sponsor.length; i++) {
            var g = S.sponsor[i];
            if (g.action !== 'skip' || _sbDone[i] || g.mode === 'show' || !(t >= g.start && t < g.end - 1)) { continue; }
            _sbDone[i] = true;
            var name = YouTube.SB_NAMES[g.cat] || 'section';
            if (g.mode === 'skip') {
                seekTo(g.end);
                toast(U.t('Skipped: {what}  ({length})', { what: name, length: U.fmtTime(g.end - g.start) }), 3000);
            } else {
                showSkip('sb', { end: g.end, label: U.t('Skip {what}', { what: name }) });
            }
            return;
        }
    }
    function sponsorHighlight() {
        var h = (S.sponsor || []).filter(function (g) { return g.action === 'poi'; })[0];
        return h ? h.start : null;
    }

    // Passing the credits threshold marks the item watched and queues the next episode.
    var WATCHED_MIN = 0.8;
    function checkCredits() {
        if (S.isLive || _creditsHandled || !S.ctx || S.ctx.trailer || isNotice()) { return; }
        // the credits (when known), but never before WATCHED_MIN of it has played: a wrong
        // answer can't mark it watched early ("Skip Credits → Next", chosen, still does)
        var threshold = (_creditsSec != null) ? Math.max(_creditsSec, S.dur * WATCHED_MIN) : (S.dur ? S.dur * 0.92 : Infinity);
        if (S.cur >= threshold && isFinite(threshold)) { handleCredits(false); }
    }

    var FINISHED_SHARE = 0.85;   // (stopped past it, with Trakt: watched, see exit)
    function handleCredits() {
        if (_creditsHandled || !S.ctx || notStarted() || S.ctx.trailer || isNotice()) { return; }
        _creditsHandled = true;
        if (S.ctx.private) { return; }   // (private viewing: not marked watched, nothing queued)
        // With Trakt: sent as a finish (Trakt's own way, which also clears a paused place it
        // kept for it), not as a separate "watched"
        if (S.dur > 0 && typeof Trakt !== 'undefined' && Trakt.onStopped && Trakt.isConnected && Trakt.isConnected()) {
            markFinished(true);
            Trakt.onStopped(S.ctx.type, S.ctx.id, S.cur, S.dur, S.ctx.name);
            return;
        }
        markFinished(false);
    }
    // Watched: off Continue Watching, the next episode queued. quiet: Trakt's been told another
    // way (stopped past 85%: a finished scrobble), so not as a separate "watched" too.
    function markFinished(quiet) {
        setWatched(S.ctx.type, S.ctx.id, true, quiet);   // (and to Trakt, when connected)
        jfTell('watched');
        removeProgress(S.ctx.type, S.ctx.id);
        if (S.ctx.nextEpisode && !(S.ctx.nextEpisode.airs > Date.now())) {   // (not one that hasn't aired)
            var ne = S.ctx.nextEpisode;
            addToContinue({ id: ne.id, type: ne.type, name: ne.name, poster: ne.poster, background: ne.background, parent: ne.parent || S.ctx.parent });
        }
    }

    // ---------- transport ----------
    function state() {
        if (useAV) { try { return avplay.getState(); } catch (e) { return ''; } }
        return S.videoEl.paused ? 'PAUSED' : 'PLAYING';
    }

    function nothingOpen() { return useAV ? !S.playStarted : _pageAt !== _playToken || S.videoEl.readyState < 1; }
    function isPaused() {
        if (nothingOpen()) { return held(); }   // (as it will open)
        if (useAV) { return pausing() || state() !== 'PLAYING'; }
        return S.videoEl.paused;
    }
    // Paused by you (or on the way to the background), once open: not a start that failed, nor a stall.
    function userPaused() { return !!(S.playStarted && _pausedSince && isPaused()); }
    // After a pause of LONG_PAUSE_MS or more the TV's player can jump ahead at its next buffering,
    // to where it would be had it never paused (its clock ran on: seen 115 s and 501 s on the Tizen
    // 6 TV): so it's set again at the paused place first (a jump to where it is), and plays on from
    // there. A short pause: as it is.
    var LONG_PAUSE_MS = 20000;
    // ---------- After a long pause (Settings › Playback › Seeking & buffering) ----------
    // From GingerJones' StremioK Fast (MIT). Setting it again at the paused place (above:
    // 'same', the default) empties what the TV had, so it buffers as you press play. The choices:
    // - Buffer while paused ('buffer'): as soon as you're back — any key, the app focused, back
    //   from the background — it's set again at the paused place while still paused, so the TV
    //   fills up first. Play waits (still paused) until that's done; play again plays at once.
    // - Play straight on ('on'): from what the TV has, no jump.
    // Any of them can go back a few seconds first (After a long pause, go back: 0–10 s).
    var _fastPre = null;   // { tok, state: 'buffering' | 'ready', at, start, saw, wantPlay, from, to }
    // Where to play from after a long pause: longBack seconds before where it was paused (a
    // second buffering after another long wait counts from the same pause, not again further back).
    function fastBackTarget() {
        jumpPlace();
        var back = +P.playerCfg().longBack || 0, p = _fastPre;
        var from = (p && p.tok === _playToken && p.to != null && Math.abs(S.cur - p.to) < 0.5) ? p.from : S.cur;
        return { from: from, to: Math.max(0, from - back), back: back };
    }
    function fastPrebuffer(force, wantPlay) {
        if (!P.playerCfg || P.playerCfg().longPause !== 'buffer') { return false; }
        if (!useAV || !S.active || S.isLive || S.behind || !S.playStarted || !isPaused() || !(S.cur > 0)) { return false; }
        if (!force && !(_pausedSince && Date.now() - _pausedSince >= LONG_PAUSE_MS)) { return false; }
        var p = _fastPre;
        if (p && p.tok === _playToken && (p.state === 'buffering' || Date.now() - p.at < LONG_PAUSE_MS)) {
            if (wantPlay) { p.wantPlay = true; }
            return true;   // (under way, or done a moment ago)
        }
        if (seekLocks()) { return false; }
        var bt = fastBackTarget();
        var job = _fastPre = { tok: _playToken, state: 'buffering', at: Date.now(), start: Date.now(), saw: false, wantPlay: !!wantPlay, from: bt.from, to: bt.to };
        U.log('player', 'Long pause: buffering at ' + U.fmtTime(bt.to) + (bt.back ? ' (' + bt.back + ' s back)' : '') + ' while paused');
        askJump(bt.to);   // (a jump asked for: not taken back)
        S.cur = bt.to;
        renderOSD();
        var acked = false;
        function onAck() {
            if (acked) { return; }
            acked = true;
            // (no buffering reported soon after: it has what it needs)
            setTimeout(function () { if (_fastPre === job && job.state === 'buffering' && !job.saw && !S.buffering) { fastPreDone(); } }, 1500);
        }
        jumpSent(bt.to);
        try { avplay.seekTo(Math.floor(bt.to * 1000), onAck, onAck); } catch (e) { onAck(); }
        setTimeout(function () { if (_fastPre === job && job.state === 'buffering') { U.log('player', 'Long pause: still buffering after 20 s, going on'); fastPreDone(true); } }, 20000);
        return true;
    }
    function fastPreBuffering() { if (_fastPre && _fastPre.state === 'buffering') { _fastPre.saw = true; } }
    function fastPreDone(force) {
        var job = _fastPre;
        if (!job || job.state !== 'buffering' || job.tok !== _playToken || (S.buffering && !force)) { return; }
        job.state = 'ready'; job.at = Date.now();
        U.log('player', 'Long pause: ready to play after ' + (Date.now() - job.start) + ' ms' + (job.saw ? '' : ' (nothing to buffer)'));
        if (job.wantPlay) { job.wantPlay = false; if (S.active && isPaused() && !held()) { spinner(false); play_(); } }
        else if (S.active && !S.buffering) { spinner(false); }
    }
    // From play_: 'wait' keeps it paused for now (it plays once ready: fastPreDone).
    function fastLongPause() {
        var cfg = P.playerCfg ? P.playerCfg() : {}, mode = cfg.longPause || 'same', p = _fastPre;
        if (mode === 'buffer') {
            if (p && p.tok === _playToken) {
                if (p.state === 'ready') { _fastPre = null; return; }                    // (buffered while paused: plays at once)
                if (p.wantPlay) { _fastPre = null; U.log('player', 'Long pause: played before it was ready (asked twice)'); return; }
            }
            if (fastPrebuffer(true, true)) { spinner(true, U.t('Buffering…')); return 'wait'; }
            if (!seekLocks()) { return; }   // (else as with 'same': opened again there)
        }
        var bt = fastBackTarget();
        if (mode === 'on' && !bt.back) { U.log('player', 'Long pause: playing straight on from ' + U.fmtTime(S.cur)); return; }
        if (mode !== 'on' && !bt.back) { doAVSeek(S.cur, 0); return; }   // (StremioK's own)
        askJump(bt.to);   // (a jump asked for: not taken back)
        S.cur = bt.to;
        U.log('player', 'Long pause: ' + bt.back + ' s back to ' + U.fmtTime(bt.to));
        doAVSeek(bt.to, 0);
        renderOSD();
    }
    function play_() {
        _hold = false;
        if (_bg) { if (!appHidden()) { fromBackground(); } return; }   // (it plays on the way back)
        if (nothingOpen()) {   // (it plays once it's open)
            _pausedSince = 0;
            lagResume();
            if (!useAV && _pageAt === _playToken) { S.videoEl.play(); }
        } else if (useAV) {
            if (!S.playing && userPaused()) { _openedAt = Date.now(); setTimeout(startCheck, startMs() + 500); }   // (paused before it had played a second: its time to start, again from here)
            if (_pausedSince && Date.now() - _pausedSince >= LONG_PAUSE_MS && !S.isLive && S.cur > 0) { if (fastLongPause() === 'wait') { return; } }
            _pausedSince = 0;
            lagResume();
            if (S.playStarted) { jumpHeld(); try { avplay.play(); } catch (e) {} }   // (not when it's being opened again: it plays then)
            if (S.playStarted && (S.speed || 1) !== 1) { applySpeed(true); }   // (the TV's player can go back to 1× after a pause)
        } else { lagResume(); S.videoEl.play(); }
        screenSaver(false);
        renderPause();
        if (S.isLive) { updateHint(); }
    }
    function pause_() { _hold = true; if (S.isLive && !_lag.from) { _lag.from = Date.now(); updateHint(); } _pausedOnce = true; _pausedSince = Date.now(); if (S.playStarted && !S.playing) { _pausedAt = _playToken; } jfTell('pause'); if (useAV) { try { avplay.pause(); } catch (e) {} if (S.playStarted && state() === 'PLAYING') { askPause(); } } else { S.videoEl.pause(); } screenSaver(true); setTimeout(renderPause, 50); }

    // The TV's screensaver stays off while a video plays and is allowed again when it's
    // paused or stopped. No-op where the Samsung appcommon API isn't available.
    function screenSaver(allow) {
        try {
            var ac = window.webapis && webapis.appcommon;
            if (!ac || !ac.setScreenSaver) { return; }
            var st = ac.AppCommonScreenSaverState || {};
            ac.setScreenSaver(allow ? st.SCREEN_SAVER_ON : st.SCREEN_SAVER_OFF, function () {}, function () {});
        } catch (e) {}
    }

    // The last place a jump goes to: a small margin from the very end (seeking to EOF can error).
    function lastPlace() { return S.dur ? Math.max(0, S.dur - 2) : 1e9; }
    function seekTo(sec) {
        if (S.isLive) { showOSD(false); toast(U.t('Live — seeking unavailable'), 1500); return; }
        var target = Math.max(0, Math.min(lastPlace(), sec));
        if (P.subsOnJump) { P.subsOnJump(placeNow(), target); }   // (After a jump back: player-subs)
        askJump(target);
        S.cur = target; _jumpBack = null;   // (a jump you asked for: not taken back)
        renderOSD();
        showOSD(false);
        if (useAV) {
            // Don't seek while buffering — queue it until buffering completes.
            if (S.buffering) { S.pendingSeek = target; spinner(true); return; }
            if (!blankFirst(target)) { doAVSeek(target, 0); }
        } else {
            try { S.videoEl.currentTime = target; } catch (e2) {}
        }
    }

    // After a jump, wait (Settings › Playback › Seeking & buffering; from GingerJones' StremioK
    // Fast, MIT): Off, as before. Otherwise a playing video is paused, sent to the new place, and
    // played again that many ms after the TV says it has landed (a little more of it loaded first).
    // A jump during the wait starts it over; a video you had paused stays paused.
    var _jumpWait = null;
    function jumpSeek(ms, st) {
        var wait = +P.playerCfg().jumpWait || 0;
        var resume = st === 'PLAYING' || !!(_jumpWait && _jumpWait.tok === _playToken && _jumpWait.resume);
        if (_jumpWait && _jumpWait.timer) { clearTimeout(_jumpWait.timer); }
        _jumpWait = null;
        if (!wait || !resume) { try { avplay.seekTo(ms); } catch (e) { /* non-fatal */ } return; }
        var tok = _playToken, job = _jumpWait = { tok: tok, resume: true, timer: null, started: false };
        try { avplay.pause(); } catch (e0) {}
        function landed() {
            if (_jumpWait !== job || job.started) { return; }
            job.started = true;
            if (job.timer) { clearTimeout(job.timer); }
            job.timer = setTimeout(function () {
                if (_jumpWait !== job) { return; }
                _jumpWait = null;
                if (S.active && tok === _playToken && !held()) { try { avplay.play(); } catch (e1) {} }
            }, wait);
        }
        job.timer = setTimeout(landed, 6000);   // (the TV never said: played anyway)
        try { avplay.seekTo(ms, landed, landed); } catch (e2) { landed(); }
    }

    // A Tizen 2 TV (2015–2016) never comes back from a seek in an open in which it took a built-in
    // subtitle switch: the app is frozen till it's closed (measured, up to 8 s after the switch,
    // paused or not). So the film is opened again at the place instead (the opening's own seek is
    // made before any such switch).
    function seekLocks() { return !!(S.textSwitched && P.tizen2()); }
    function jumpReopen(to) {
        P.moveJump(to);   // (one you didn't ask for isn't noted as yours: see checkJump)
        S.cur = to; S.ctx.resumeSec = Math.floor(to);
        _jumpBack = null; S.pendingSeek = null; S.lastSeekAt = 0;
        if (away()) { return; }   // (on the way back)
        ++_playToken; S.playStarted = false; S.playing = false; S.buffering = false;   // (the open left says no more, takes no jump)
        try { avplay.stop(); } catch (e) {}
        reopen(U.t('Opening stream…'));
    }

    // Seek only when AVPlay is in a seekable state; retry briefly otherwise.
    function doAVSeek(targetSec, attempt) {
        // (not open yet: it opens at the place noted; a retry: it opened there)
        if (seekLocks()) { if (S.playStarted && !attempt) { jumpReopen(targetSec); } return; }
        S.lastSeekAt = Date.now(); jumpSent(targetSec);
        var st = '';
        try { st = avplay.getState(); } catch (e) {}
        if (st === 'PLAYING' || st === 'PAUSED' || st === 'READY') {
            jumpSeek(Math.floor(targetSec * 1000), st);
        } else if (attempt < 4 && S.active) {
            var tok = _playToken, ask = _asked;
            setTimeout(function () { if (S.active && tok === _playToken && ask === _asked) { doAVSeek(targetSec, attempt + 1); } }, 350);   // (the same playback still, and no newer jump)
        }
    }

    function seekBy(delta) { seekTo(reopenPlace() + delta); }

    // ---------- an MKV with dozens of subtitle tracks ----------
    // The 2017 TV's player breaks after a forward jump in one (the picture stutters and loses
    // frames, subtitles on or off), and plays the same file clean with only its video and audio.
    // So such a file plays through the service's file relay with its other subtitle tracks blanked
    // (the service's mkvBlanker: nothing moves, seeking stays the file's). When (Settings ›
    // Playback › Seeking & buffering › Leave out other subtitle tracks): Always, or with more than
    // BLANK_MIN, from the start (its tracks read first, blankAskMs() at most); After a jump (the
    // default: more than BLANK_MIN, from the first jump, which reads them and reopens there);
    // Never. A file whose tracks are known plays through it from the start in the first three.
    // Kept: your subtitle languages' tracks (a choice made for the title first), BLANK_KEEP at
    // most; with none to keep, its first track. Not USB files, network folders, YouTube, DRM or live.
    var BLANK_MIN = 5, BLANK_KEEP = 4, BLANK_ASK_MS = 6000, BLANK_ASK_OLD_MS = 10000, _blankAsk = null, _miBlank = null;
    // (a Tizen 3 / 4 TV: 10 s — there it's what keeps a file with many tracks from breaking up, and
    // a slow host took 4.6 s for #30's 50-track file, close to 6)
    function blankAskMs() { return P.oldPlayer && P.oldPlayer() ? BLANK_ASK_OLD_MS : BLANK_ASK_MS; }
    // (said while a start or a jump waits for those tracks: the file's header read, not buffering)
    var READING_HEADERS = U.t('Reading the file’s headers…');
    function blankKeep(ctx, mi) {
        var cfg = P.getSubCfg(), mine = P.recallSub ? P.recallSub(ctx.id) : null;
        var prefs = [mine && mine.lang, cfg.lang, cfg.lang2].filter(function (l) { return l && l !== 'off' && l !== 'none'; });
        // (in the order wanted: the service puts them first in that order, so the TV's first text
        // track is yours. A language's: the variant chosen (Spanish (Latin America)…), then plain,
        // SDH, forced, pictures)
        var keep = [], subs = mi.subs || [];
        var rank = function (t) { return t.text === false ? 3 : t.forced ? 2 : t.hi ? 1 : 0; };
        prefs.forEach(function (pref) {
            var k = P.langKey(pref), vr = function (i) { return P.variantRank(pref, subs[i]); };
            subs.map(function (t, i) { return i; }).filter(function (i) { return keep.indexOf(i) === -1 && P.langMatches(k, subs[i].lang || ''); })
                .sort(function (a, b) { return vr(a) - vr(b) || rank(subs[a]) - rank(subs[b]) || a - b; })
                .forEach(function (i) { if (keep.length < BLANK_KEEP) { keep.push(i); } });
        });
        // (none of your languages in it, or none set: its first track stays — a plain text one if it
        // has one — so a file with dozens still plays clean (#30: 50) and one built-in subtitle is
        // still there to pick)
        if (!keep.length && subs.length) {
            var first = 0;
            for (var j = 0; j < subs.length; j++) { if (rank(subs[j]) === 0) { first = j; break; } }
            keep.push(first);
        }
        return keep;
    }
    function blankFits(ctx, mi) {
        var mode = P.playerCfg().blank;
        if (mode === 'never' || !useAV || !ctx || !mi || mi.container !== 'mkv' || !mi.subs || mi.subs.length <= (mode === 'always' ? 0 : BLANK_MIN)) { return false; }
        if (ctx.localFile || ctx.yt || ctx.trailer || S.isLive || (ctx.stream && ctx.stream._drm)) { return false; }
        var url = ctx.url || '';
        if (!/^https?:\/\//i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url)) { return false; }
        var kept = blankKeep(ctx, mi).length;
        if (!kept || kept >= mi.subs.length) { return false; }   // (every one kept: nothing to leave out; never all left out — none of yours: the first stays, blankKeep)
        return typeof YTPlay !== 'undefined' && !!YTPlay.fileOpen && YTPlay.installMode() !== 'browser';
    }
    // The audio tracks in the order wanted (a choice made for the title, your language, your second
    // choice; commentaries last): the service puts them so, the first is the one the TV starts on.
    function audioOrder(ctx, mi) {
        var cfg = P.getAudioCfg ? P.getAudioCfg() : {}, mine = P.recallAudio ? P.recallAudio(ctx.id) : null, aud = mi.audio || [];
        var prefs = [mine && mine.lang, cfg.lang, cfg.lang2].filter(function (l) { return l && l !== 'default' && l !== 'none'; });
        var out = [];
        prefs.forEach(function (pref) {   // (a language's: the variant chosen first, English (UK)…)
            var k = P.langKey(pref);
            aud.map(function (t, i) { return i; }).filter(function (i) { return out.indexOf(i) === -1 && !aud[i].commentary && P.langMatches(k, aud[i].lang || ''); })
                .sort(function (a, b) { return P.variantRank(pref, aud[a]) - P.variantRank(pref, aud[b]) || a - b; })
                .forEach(function (i) { out.push(i); });
        });
        return out;
    }
    function setBlank(ctx, mi) {
        ctx._blank = blankKeep(ctx, mi); ctx._blankOf = mi.subs.length; ctx._audioOrder = audioOrder(ctx, mi);
        var s2 = P.sub2For ? P.sub2For(mi) : -1;
        if (s2 >= 0 && ctx._sub2 === undefined) { ctx._sub2 = s2; }   // (a built-in second subtitle: its text kept in the same go, #37)
    }
    // Always / More than 5: an MKV's tracks read before it starts (when not known yet); then(): on.
    // A built-in second subtitle (#37): wanted (its language set) for a file that can play through
    // the service with it (an MKV from a source, a share, a media server): its tracks read before
    // it opens when not known yet (as blankBefore; BLANK_ASK_MS at most, a late answer still kept),
    // and that track asked for in the first open (sub2Preset) — not opened again once it plays,
    // where the TV started over on its first audio track (the 5.1 one chosen again: #37).
    function sub2Wanted(ctx) {
        var want = P.getSubCfg().second;
        return !!(want && want !== 'off' && ctx._sub2 === undefined && useAV && maybeMkv(ctx) && (canDelay(ctx) || netSub2(ctx)));
    }
    // (a share's or a media server's MKV, through the service anyway, an audio language set: its
    // tracks read first too, so the service can put yours first and the TV start on it — the TV
    // plays a file's first track whatever it flags, #40)
    function audioWanted(ctx) {
        var c = P.getAudioCfg ? P.getAudioCfg() : {};
        // (a 2016 TV, Tizen 2.x: an https file can go through the service (opened straight too, for this), and its player names no
        // track's language, so the pick can't be made by it once playing — the header read first, yours
        // put first: an idea sent in for 2016 TVs)
        return !!(c.lang && c.lang !== 'default' && !ctx._audioOrder && useAV && maybeMkv(ctx) && (netSub2(ctx) || audioSvc(ctx) || (oldHttps(ctx.url) && !S.isLive)));
    }
    function sub2Before(ctx, then) {
        if (!sub2Wanted(ctx) && !audioWanted(ctx)) { then(); return; }
        var job = fileInfoAsk(ctx, true);
        if (!job || _miSeen.get(job.key)) { then(); return; }
        var done = false;
        if (!S.behind) { spinner(true, READING_HEADERS); }
        function on() {
            if (done) { return; } done = true;
            if (S.ctx === ctx && S.active && !ctx._gaveUp) { if (!S.behind) { spinner(true, U.t('Opening stream…')); } then(); }
        }
        setTimeout(on, blankAskMs());
        job.ask(U.cancelToken()).then(function (m) {
            if (m && m.container) { _miSeen.set(job.key, m); if (S.ctx === ctx && S.active && !S.mi) { fileInfoIn(ctx, m); } }
            if (done && m && m.container) { lateOrder(ctx, m); }   // (after it was opened: your language put first now)
            on();
        }, function () { on(); });
    }
    // The file's tracks known only after it was opened (#53: its header read slowly the first
    // time, while the audio file beside it was read through): the TV started on the file's first
    // track, Russian, and a switch before it played was refused. Your language first now: opened
    // again once with it (not yet opened — the audio files read first, xaBefore —: taken as it opens).
    function lateOrder(ctx, m) {
        if (S.ctx !== ctx || !S.active || ctx._audioOrder || ctx._lateOrder || ctx._dts || ctx._gaveUp || m.container !== 'mkv' || !canOrder(ctx)) { return; }
        var ao = audioOrder(ctx, m);
        if (!ao.length || ao[0] === 0) { return; }
        ctx._lateOrder = true; ctx._audioOrder = ao;
        if (ctx._xaWaiting) { U.log('player', 'Audio: the file\'s track ' + (ao[0] + 1) + ' put first by StremioK\'s service (its tracks read late), so the TV starts on it'); return; }
        U.log('player', 'Audio: the file\'s tracks known only after it opened: opened again with its track ' + (ao[0] + 1) + ' first, so the TV starts on it');
        if (!ctx.localFile && oldDirect(ctx.url)) { ctx._relay = null; ctx._relayFor = null; }   // (a relay asked for without that order: asked again)
        reopen(U.t('Opening stream…'));
    }
    // A share's or WebDAV folder's MKV with audio files beside it (#40): those read through before
    // it opens (/net/<ticket>/xa) — an .mka's or AAC's frames take a while the first time (#53: some
    // 20 s over SMB), the TV gave up on the file meanwhile ("didn't start", then played on the retry).
    // Kept by the service: its opening is then quick, and the next time there's nothing to wait for.
    // Once a playback; XA_PREP_MS at most; then() whatever comes.
    var XA_PREP_MS = 90000, XA_NOTE_MS = 1500;
    function xaBefore(ctx, then) {
        var job = fileInfoAsk(ctx, true), mi = S.mi || (job && _miSeen.get(job.key)) || null, u = '' + opened(ctx.url);
        if (ctx._xaRead || !useAV || S.isLive || !netSub2(ctx) || /^dlna:/i.test(ctx.localFile.abs || '') || ctx._dts || ctx._pcmLeftOut || !/\.mkv$/i.test(netPath(u)) ||
            (mi && mi.audio && !mi.audio.some(function (a) { return a.sidecar; }))) { then(); return; }
        ctx._xaRead = true; ctx._xaWaiting = true;
        var done = false, noted = false, t0 = Date.now();
        var note = setTimeout(function () { if (!done && S.ctx === ctx && S.active && !S.behind) { noted = true; spinner(true, U.t('Reading the audio file beside it (only the first time)…')); } }, XA_NOTE_MS);
        var timer = setTimeout(function () { go('no answer in ' + Math.round(XA_PREP_MS / 1000) + ' s: opened anyway'); }, XA_PREP_MS);
        function go(why) {
            if (done) { return; }
            done = true; ctx._xaWaiting = false; clearTimeout(note); clearTimeout(timer);
            if (why) { U.log('player', 'Audio files beside it: ' + why); }
            if (S.ctx !== ctx || !S.active || ctx._gaveUp) { return; }
            if (noted && !S.behind) { spinner(true, U.t('Opening stream…')); }
            then();
        }
        U.getJSON(u.replace(/\/f\?/, '/xa?'), XA_PREP_MS, 4096).then(function (r) {
            go(r && r.tracks && Date.now() - t0 > XA_NOTE_MS ? r.tracks + ' read through first (' + Math.round((Date.now() - t0) / 1000) + ' s), so it opens at once' : '');
        }, function (e) { go('not read first (' + ((e && e.message) || e) + ')'); });
    }
    function sub2Preset(ctx) {
        var job0 = fileInfoAsk(ctx, true), mi0 = job0 && _miSeen.get(job0.key);
        // (the audio order, for a file that goes through the service: yours first, when it isn't already)
        if (mi0 && !ctx._audioOrder && mi0.container === 'mkv' && canOrder(ctx)) {
            var ao = audioOrder(ctx, mi0);
            if (ao.length && ao[0] !== 0) { ctx._audioOrder = ao; U.log('player', 'Audio: the file\'s track ' + (ao[0] + 1) + ' put first by StremioK\'s service, so the TV starts on it'); }
        }
        if (!sub2Wanted(ctx) || !P.sub2For) { return; }
        var job = fileInfoAsk(ctx, true), mi = job && _miSeen.get(job.key);
        var i = mi ? P.sub2For(mi) : -1;
        if (i >= 0) { ctx._sub2 = i; U.log('player', 'Second subtitle: the file\'s subtitle track ' + (i + 1) + ', asked for as it opens'); }
    }
    function blankBefore(ctx, then) {
        var mode = P.playerCfg().blank;
        if ((mode !== 'always' && mode !== 'many') || ctx._blank || ctx._blankChecked || !useAV || !maybeMkv(ctx)) { then(); return; }
        var job = fileInfoAsk(ctx, true);
        if (!job || _miSeen.get(job.key)) { then(); return; }
        ctx._blankChecked = true;
        var done = false, look = U.cancelToken();
        if (!S.behind) { spinner(true, READING_HEADERS); }   // (what it waits for now: the file's tracks, not the stream)
        function on(m) {
            if (done) { return; } done = true;
            if (S.ctx === ctx && S.active && !ctx._gaveUp) { if (!S.behind) { spinner(true, U.t('Opening stream…')); } then(); }
        }
        // (its answer kept whenever it comes: in time, the relay leaves the others out; later, it
        // still names the built-in tracks — a 2017 TV states no language for them — and a subtitle
        // in your language, the variant chosen first, waits for it rather than taking an addon's
        // file: P.miPending)
        var late = _miBlank = { ctx: ctx, look: look };
        function kept(m) {
            if (_miBlank === late) { _miBlank = null; }
            if (m && m.container) { _miSeen.set(job.key, m); if (S.ctx === ctx && S.active && !S.mi) { fileInfoIn(ctx, m); } }
            if (done && P.subsMiIn && S.ctx === ctx && S.active) { P.subsMiIn(); }
            // (late, after it opened straight from the server: through the service now, where it is,
            // its other subtitle tracks left out — a slow host's header no longer means never)
            if (done && m && m.container && S.ctx === ctx && S.active && !ctx._gaveUp && !ctx._relay && !ctx._blank && blankFits(ctx, m)) {
                if (oldDirect(ctx.url)) { ctx._blankChecked = false; return; }   // (a 2016 TV, opened straight: it plays on as it is; the first jump takes it through the service, blankFirst)
                var here = reopenPlace();
                U.log('player', 'The file\'s tracks came in late: playing on through StremioK\'s service from ' + U.fmtTime(here) + ' (' + whyLate(ctx) + ')');
                reopenBlank(ctx, m, here);
            }
        }
        job.ask(look).then(function (m) { kept(m); on(m); }, function (e) { if (!done && stillOn(ctx)) { U.log('player', 'The file\'s tracks couldn\'t be read: ' + whyRead(ctx, e)); } kept(null); on(null); });
        setTimeout(function () { if (!done && stillOn(ctx)) { U.log('player', 'The file\'s tracks couldn\'t be read: ' + whyRead(ctx, { message: 'timed out' }) + ' (' + (blankAskMs() / 1000) + ' s; kept if it comes later)'); } on(null); }, blankAskMs());
    }
    // Audio delay (the player's menu › Audio delay): an MKV played through StremioK's service with its
    // sound's blocks moved by that many ms (the service's mkvBlanker: the TV's player has no delay of
    // its own). Kept per title (its id; a series': each episode its own). Not live, YouTube, USB.
    var DELAY_KEY = 'stremiok.audiodelay', DELAY_KEEP = 300, DELAY_STEP = 20, DELAY_MAX = 500;
    function savedDelay(ctx) { var all = U.store.get(DELAY_KEY, {}) || {}, v = ctx && all[ctx.id]; return typeof v === 'number' && v >= -DELAY_MAX && v <= DELAY_MAX ? v : 0; }
    function saveDelay(ctx, ms) {
        var all = U.store.get(DELAY_KEY, {}) || {};
        delete all[ctx.id];
        if (ms) { all[ctx.id] = ms; }
        var ks = Object.keys(all);
        if (ks.length > DELAY_KEEP) { ks.slice(0, ks.length - DELAY_KEEP).forEach(function (k) { delete all[k]; }); }
        U.store.set(DELAY_KEY, all);
    }
    function canDelay(ctx) {
        if (!ctx || !useAV || S.isLive || ctx.yt || ctx.trailer || ctx.localFile || ctx._svcOrderFailed || (ctx.stream && ctx.stream._drm)) { return false; }
        if (typeof YTPlay === 'undefined' || !YTPlay.fileOpen || YTPlay.installMode() === 'browser') { return false; }
        var url = '' + (ctx.url || '');
        return /^https?:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url) && maybeMkv(ctx);
    }
    P.canDelay = function () { return canDelay(S.ctx); };
    P.audioDelay = function () { return (S.ctx && S.ctx._delay) || 0; };
    P.DELAY_STEP = DELAY_STEP; P.DELAY_MAX = DELAY_MAX;
    // A new delay: kept for the title, and the file opened again through the service where it is.
    P.setAudioDelay = function (ms) {
        var ctx = S.ctx;
        if (!ctx || !canDelay(ctx)) { return false; }
        ms = Math.max(-DELAY_MAX, Math.min(DELAY_MAX, Math.round(ms / DELAY_STEP) * DELAY_STEP));
        saveDelay(ctx, ms);
        if ((ctx._delay || 0) === ms) { return true; }
        picked();
        ctx._delay = ms;
        U.log('player', 'Audio delay: ' + (ms > 0 ? '+' : '') + ms + ' ms (the file through StremioK\'s service)');
        ctx._relay = null; ctx._relayFor = null;
        ctx.resumeSec = Math.floor(reopenPlace()); _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        clearStartNote(); spinner(true);
        startFileRelay(ctx, false);
        return true;
    };
    // The second subtitle from one of the file's own text tracks (#37: the TV shows one built-in
    // subtitle at a time): the file played on through StremioK's service, which keeps that track's
    // text as it passes (its /live/<id>/cues: P.sub2Cues). i: its place among the file's subtitle
    // tracks. Opened again where it is, once; asked again for the same track: nothing to do.
    // (a network folder's file plays through the service already, /net/<ticket>/f?p=…: its address
    // with &sub2=, opened again there — a share's (SMB) MKV; others answer with no text)
    // (its own address — smb://… — is turned into the service's when it's opened: opened)
    function audioSvc(ctx) { return !!(ctx && ctx.localFile && useAV && !S.isLive && FS_XA.test('' + opened(ctx.url || ''))); }   // (its audio order on the link too: #40)
    function netSub2(ctx) { return !!(ctx && ctx.localFile && useAV && !S.isLive && NET_FILE.test('' + opened(ctx.url || ''))); }
    // A share's (SMB) MKV the TV refused before it played, with PCM sound (#53: a trailer with PCM
    // and AC-3): Samsung's player won't take 24-bit PCM in an MKV, and one such track is enough to
    // refuse the whole file, while 16 bit plays. First: opened again once with that track made 16 bit
    // by the service, as DTS is (one of them — yours first, else the first —, the others left out);
    // refused again, or no 24/32-bit one, and another audio track there: its PCM tracks left out
    // (made Void as the file passes: nothing moves). true: done.
    function pcmRetry() {
        var ctx = S.ctx, mi = S.mi;
        if (!ctx || ctx._pcmDone || !netSub2(ctx) || !/^smb:/i.test(ctx.localFile.abs || '') || !/\.mkv$/i.test(netPath(opened(ctx.url)))) { return false; }
        if (!mi || mi.container !== 'mkv' || !mi.audio) { return false; }
        var pcm = [], wide = [], other = 0;
        mi.audio.forEach(function (a, i) { if (a.sidecar) { return; } if (a.codec === 'pcm') { pcm.push(i); if (a.bits === 24 || a.bits === 32) { wide.push(i); } } else { other++; } });
        if (!pcm.length) { return false; }
        if (ctx._pcmConv === undefined && wide.length) {
            var fi = (ctx._audioOrder || []).filter(function (x) { return wide.indexOf(x) !== -1; })[0];
            if (fi === undefined) { fi = wide[0]; }
            var rest = pcm.filter(function (x) { return x !== fi; });
            ctx._pcmConv = fi; ctx._pcmBits = mi.audio[fi].bits;
            ctx._dts = 'pcm'; ctx._dtsTrack = fi; ctx._dtsDone = ''; ctx._dtsWatch = null; ctx._dtsTried = true;
            ctx._pcmLeftOut = rest.length ? rest : null;
            if (ctx._audioOrder && rest.length) { ctx._audioOrder = ctx._audioOrder.filter(function (x) { return rest.indexOf(x) === -1; }); if (!ctx._audioOrder.length) { ctx._audioOrder = null; } }
            U.log('player', 'The TV refused the file: opened again with its ' + ctx._pcmBits + '-bit PCM sound (audio track ' + (fi + 1) + ') made 16 bit by StremioK\'s service' + (rest.length ? ', its other PCM track(s) ' + rest.map(function (x) { return x + 1; }).join(', ') + ' left out' : ''));
            reopen(U.t('Opening stream…'));
            return true;
        }
        return pcmLeaveOut(ctx, pcm, other, 'The TV refused the file');
    }
    // Its PCM tracks left out (the conversion refused too, or not possible): only with another audio track.
    function pcmLeaveOut(ctx, pcm, other, why) {
        if (!other) { return false; }
        ctx._pcmDone = true;
        if (ctx._pcmConv !== undefined) { ctx._dts = ''; ctx._dtsTrack = -1; ctx._dtsDone = ''; ctx._dtsWatch = null; }
        ctx._pcmLeftOut = pcm;
        if (ctx._audioOrder) { ctx._audioOrder = ctx._audioOrder.filter(function (x) { return pcm.indexOf(x) === -1; }); if (!ctx._audioOrder.length) { ctx._audioOrder = null; } }
        U.log('player', why + ': opened again without its PCM sound (audio track ' + pcm.map(function (x) { return x + 1; }).join(', ') + '), left out by StremioK\'s service');
        reopen(U.t('Opening stream…'));
        return true;
    }
    function pcmTracks(mi) {
        var pcm = [], other = 0;
        ((mi && mi.audio) || []).forEach(function (a, i) { if (a.sidecar) { return; } if (a.codec === 'pcm') { pcm.push(i); } else { other++; } });
        return { pcm: pcm, other: other };
    }
    P.canSub2 = function () { return canDelay(S.ctx) || netSub2(S.ctx); };
    P.sub2Open = function (i) {
        var ctx = S.ctx;
        if (!ctx || !(i >= 0)) { return false; }
        if (netSub2(ctx)) {
            if (ctx._sub2 === i) { return true; }
            ctx._sub2 = i;   // (on the link it's opened with: opened)
            U.log('player', 'Second subtitle: the file\'s subtitle track ' + (i + 1) + ', read as the share\'s file passes');
            reopen();
            return true;
        }
        if (!canDelay(ctx)) { return false; }
        if (ctx._sub2 === i) { return true; }
        ctx._sub2 = i;
        U.log('player', 'Second subtitle: the file\'s subtitle track ' + (i + 1) + ', through StremioK\'s service (' + where(ctx.url) + ')');
        ctx._relay = null; ctx._relayFor = null;
        ctx.resumeSec = Math.floor(reopenPlace()); _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        clearStartNote(); spinner(true);
        startFileRelay(ctx, false);
        return true;
    };
    // An audio track chosen for a file that plays through the service (#37: the TV's own switch froze
    // on a share's MKV with five AC3 tracks, a TV reboot needed): not switched in place but opened
    // again where it is with that track first. index: the TV's track; true when done so.
    P.audioReopen = function (index) {
        var ctx = S.ctx, mi = S.mi;
        if (!ctx || !useAV || S.isLive || !mi || mi.container !== 'mkv' || !mi.audio || mi.audio.length < 2) { return false; }
        var net = netSub2(ctx) || audioSvc(ctx), relay = !!(ctx._relay && ctx._relayFor === ctx.url && /\/live\/[0-9a-f]{32}\/f$/.test('' + ctx._relay));
        // (played straight, or its relay awaited: through the service too, unless that failed for it)
        var direct = !relay && !ctx._svcOrderFailed && directCfg(ctx.url) && fileSvcOk(ctx);
        if (!net && !relay && !direct && !dtsPicked(ctx, mi, index)) { return false; }
        var tracks = P.getAudioTracks ? P.getAudioTracks() : [], own = P.fileTracks ? P.fileTracks('audio', tracks) : null, k = -1;
        for (var i = 0; i < tracks.length; i++) { if (tracks[i].index === index) { k = i; break; } }
        var f = own && k >= 0 ? own[k] : null, fi = f ? mi.audio.indexOf(f) : -1;
        if (fi < 0) { return false; }
        picked();
        ctx._audioOrder = [fi].concat((ctx._audioOrder || []).filter(function (x) { return x !== fi; }));
        dtsFor(ctx, mi, fi);   // (a DTS track converted on the TV, another not: dtsCheck)
        U.log('player', 'Audio: the file\'s track ' + (fi + 1) + ' first, the file opened again where it is (not switched in place)');
        if (net) { reopen(U.t('Changing the audio…')); return true; }
        ctx._relay = null; ctx._relayFor = null;
        ctx.resumeSec = Math.floor(reopenPlace()); _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        clearStartNote(); spinner(true, U.t('Changing the audio…'));
        startFileRelay(ctx, false);
        return true;
    };
    // (not through the service yet, a DTS track chosen that it can convert: opened through it)
    function dtsPicked(ctx, mi, index) {
        if (!(tizenMajor() >= 4) || dtsMode() === 'off' || !canDelay(ctx)) { return false; }
        var tracks = P.getAudioTracks ? P.getAudioTracks() : [], own = P.fileTracks ? P.fileTracks('audio', tracks) : null;
        for (var i = 0; i < tracks.length; i++) { if (tracks[i].index === index) { return !!(own && own[i] && own[i].codec === 'dts'); } }
        return false;
    }
    // Where the service's kept text is asked for ('' not through it yet).
    P.sub2Cues = function () {
        var ctx = S.ctx;
        if (netSub2(ctx) && ctx._sub2 >= 0) { return ('' + opened(ctx.url)).replace(/\/f\?/, '/cues?'); }
        var r = ctx && ctx._sub2 >= 0 && ctx._relay && ctx._relayFor === ctx.url ? '' + ctx._relay : '';
        return /\/live\/[0-9a-f]{32}\/f$/.test(r) ? r.replace(/\/f$/, '/cues') : '';
    };
    // ---------- DTS converted on the TV (Settings › Playback › Audio › Convert DTS on the TV) ----------
    // Samsung's TVs from 2018 on (Tizen 4 and later) neither decode DTS nor pass it on: a file whose
    // track to play (your language's, player-audio's pick; DTS only where nothing else is) is DTS
    // plays without sound. Once it opened (the TV's track list known), such an MKV is opened again
    // where it is through StremioK's service, which turns that track into stereo PCM or AC-3 as the
    // file passes (the service's dtsConverter; the converted track first). With a streaming server
    // that converts (Settings › Content › Streaming server, Convert on): that one instead, as for a
    // source the TV refused. Then watched (dtsWatch): the service's [dts] lines into Diagnostics,
    // the realtime factor and how far ahead it is every DTS_LOG_MS, whether the TV lists the new
    // track; it failing (not convertible, too slow, no sound): said, and the next source.
    var DTS_POLL_MS = 3000, DTS_LOG_MS = 30000, DTS_SOUND_MS = 8000, DTS_READY_MS = 25000, DTS_BUFFER = [5, 5];
    function dtsMode() { var a = P.getAudioCfg ? P.getAudioCfg() : {}; return a.dts === 'off' || a.dts === 'ac3' || a.dts === 'ac351' ? a.dts : 'pcm'; }
    function dtsName(mode) { return mode === 'ac351' ? 'AC-3 5.1' : mode === 'ac3' ? 'AC-3' : 'PCM'; }
    function dtsLog(text) { U.log('dts', '[dts] ' + text); }
    function dtsLabel(mode) { return mode === 'ac351' ? U.t('DTS → AC-3 5.1 (converted on the TV)') : mode === 'ac3' ? U.t('DTS → AC-3 (converted on the TV)') : U.t('DTS → PCM (converted on the TV)'); }
    P.dtsLabel = function () { var c = S.ctx; return c && c._dts && c._dtsDone !== 'failed' && c._pcmConv === undefined ? dtsLabel(c._dts) : ''; };
    // (a 24/32-bit PCM track made 16 bit: pcmRetry — not DTS's: it keeps its place, picked as any other)
    P.pcmLabel = function () { var c = S.ctx; return c && c._dts && c._pcmConv !== undefined && !c._pcmDone && c._dtsDone !== 'failed' ? U.t('PCM {bits} bit → 16 bit (converted on the TV)', { bits: c._pcmBits || 24 }) : ''; };
    P.pcmConverted = function () { var c = S.ctx; return c && P.pcmLabel() ? c._pcmConv : -1; };
    function dtsCheckSoon(token) {
        var ctx = S.ctx;
        if (!ctx) { return; }
        if (ctx._dts) { dtsWatch(ctx, token); return; }   // (opened converted: watched)
        setTimeout(function () { if (S.active && S.ctx === ctx && token === _playToken) { dtsCheck(ctx, token); } }, 400);   // (the TV's track list settled)
    }
    function dtsCheck(ctx, token) {
        if (!useAV || S.isLive || ctx._dtsTried || ctx.yt || ctx.trailer || ctx.preview || (ctx.stream && ctx.stream._drm) || !(tizenMajor() >= 4)) { return; }
        var mode = dtsMode();
        if (mode === 'off' || !P.audioToPlay) { return; }
        var pick = P.audioToPlay(), http = canDelay(ctx), net = netDts(ctx);
        if (pick.kind === 'truehd') { return; }
        if (pick.kind !== 'dts' && pick.tracks.length) {
            // (the TV lists sound, but not in the language you want — your choice for this title, else
            // your language — while the file has it as DTS, which this TV leaves out of its list: that
            // one converted; no language set: the file's default track, when DTS and the TV lists
            // nothing in its language)
            var missing = P.audioMissingLangs ? P.audioMissingLangs() : null;
            if (!missing || missing.listed || (!http && !net) || !maybeMkv(ctx)) { return; }
            if (!missing.length && !S.mi && !ctx.localFile && !fileInfoAsk(ctx, false)) { return; }   // (no language set: the header read only where it's read anyway)
            ctx._dtsTried = true;
            dtsFileInfo(ctx, token, function (mi) {
                var hid = dtsHidden(mi), fi = -1, k, j;
                if (!hid.length) { return; }
                for (k = 0; k < missing.length && fi < 0; k++) { for (j = 0; j < hid.length; j++) { if (P.langMatches(missing[k], mi.audio[hid[j]].lang || '')) { fi = hid[j]; break; } } }
                if (fi < 0 && !missing.length) {
                    for (j = 0; j < hid.length; j++) { if (mi.audio[hid[j]].default && !(P.audioListsLang && P.audioListsLang(mi.audio[hid[j]].lang))) { fi = hid[j]; break; } }
                }
                dtsLog('The TV leaves out ' + hid.length + ' DTS track(s) of the file (' + hid.map(function (i) { var x = mi.audio[i]; return (i + 1) + ' ' + (x.lang || '?') + (x.default ? ' (default)' : ''); }).join(' | ') + ')' +
                    (fi >= 0 ? ': converting track ' + (fi + 1) + (missing.length ? ', in ' + missing.join(' / ') + ' as wanted' : ', the file\'s default') : missing.length ? ': none in ' + missing.join(' / ') + ', left as it is' : ': chosen from Audio track'));
                if (fi >= 0) { dtsStart(ctx, token, dtsMode(), fi, net); }
            });
            return;
        }
        if (pick.kind !== 'dts' || pick.pos < 0) {
            // (the TV lists no sound at all: it may leave out a track it can't play — the MKV's own
            // track list says which plays, its default; DTS: converted as below)
            if (pick.tracks.length || !maybeMkv(ctx)) { return; }
            ctx._dtsTried = true;
            dtsLog('The TV lists no audio track (Tizen ' + tizenMajor() + '); ' + (http || net ? 'reading the file\'s own track list' : 'not convertible here (' + (ctx.localFile ? 'a file not through the service' : 'not an MKV link') + ')'));
            if (!http && !net) { return; }
            dtsFileInfo(ctx, token, function (mi) {
                var au = (mi && mi.audio) || [], fi = -1, k;
                for (k = 0; k < au.length; k++) { if (au[k].default) { fi = k; break; } }
                if (fi < 0 && au.length) { fi = 0; }
                dtsLog('The file\'s audio tracks: ' + (au.map(function (x, i) { return (i + 1) + ' ' + x.codec + (x.channels ? ' ' + x.channels + ' ch' : '') + (x.lang ? ' ' + x.lang : '') + (x.default ? ' (default)' : ''); }).join(' | ') || (mi ? 'none' : 'not read')));
                if (!mi || mi.container !== 'mkv' || fi < 0 || au[fi].codec !== 'dts') { return; }
                dtsStart(ctx, token, mode, fi, net);
            });
            return;
        }
        ctx._dtsTried = true;
        var server = !ctx.localFile && !ctx._headers && typeof Stremio !== 'undefined' && Stremio.convertUrl ? Stremio.convertUrl(ctx.url) : null;
        dtsLog('The track to play is DTS (' + (pick.tracks.length) + ' audio tracks, this TV: Tizen ' + tizenMajor() + '); ' + (server ? 'converting it on the streaming server' : http || net ? 'converting it on the TV to ' + dtsName(mode) : 'not convertible here (' + (ctx.localFile ? 'a file not through the service' : 'not an MKV link') + ')'));
        if (server) {   // (a streaming server that converts: as convertOnFail, while it plays)
            ctx._dtsServer = true; ctx._converted = true; ctx._convertedFrom = ctx.url;
            replaceSource({ url: server, stream: ctx.stream, subExtra: ctx.subExtra, sourceSubs: ctx.sourceSubs, localSubs: ctx.localSubs, converted: true }, false);
            spinner(true, U.t('DTS: converting it on your streaming server…'));
            return;
        }
        if (!http && !net) { dtsFail(ctx, U.t('DTS sound, which this TV can’t play')); return; }
        // (which of the file's tracks: the file's header — read now if it wasn't — else the TV's order)
        dtsFileInfo(ctx, token, function (mi) {
            var own = mi && P.fileTracks ? P.fileTracks('audio', pick.tracks) : null, f = own ? own[pick.pos] : null;
            var fi = f && mi.audio ? mi.audio.indexOf(f) : -1;
            if (fi < 0) { fi = pick.pos; }
            if (mi && mi.container && mi.container !== 'mkv') { dtsFail(ctx, U.t('DTS sound in a {format} file: only an MKV’s is converted', { format: ('' + mi.container).toUpperCase() })); return; }
            if (mi && mi.audio && mi.audio[fi] && mi.audio[fi].codec !== 'dts') { dtsLog('The file\'s track ' + (fi + 1) + ' is ' + mi.audio[fi].codec + ', not DTS: left as it is'); return; }
            dtsStart(ctx, token, mode, fi, net);
        });
    }
    // The file's header (its tracks), read now if it wasn't: cb(mi or null), once, while it plays.
    function dtsFileInfo(ctx, token, cb) {
        var job = S.mi ? null : fileInfoAsk(ctx, true), look = U.cancelToken(), done = false;
        function go(mi) {
            if (done) { return; }
            done = true;
            if (!S.active || S.ctx !== ctx || token !== _playToken) { return; }
            cb(mi);
        }
        if (!job) { go(S.mi || null); return; }
        var mi0 = _miSeen.get(job.key);
        if (mi0) { if (!S.mi && S.ctx === ctx) { fileInfoIn(ctx, mi0); } go(mi0); return; }
        job.ask(look).then(function (m) { if (m && typeof m === 'object' && m.container) { _miSeen.set(job.key, m); if (!S.mi && S.ctx === ctx) { fileInfoIn(ctx, m); } go(m); } else { go(null); } }, function () { go(null); });
        setTimeout(function () { look.cancel(); go(S.mi || null); }, blankAskMs());
    }
    // The file opened again where it is, its audio track fi (the file's, from 0) converted.
    function dtsStart(ctx, token, mode, fi, net) {
        ctx._dts = mode; ctx._dtsTrack = fi;
        ctx._audioOrder = [fi].concat((ctx._audioOrder || []).filter(function (x) { return x !== fi; }));
        var place = reopenPlace();
        dtsLog('Opening it again at ' + U.fmtTime(place) + ' with the file\'s audio track ' + (fi + 1) + ' converted to ' + dtsName(mode) + ' (' + (net ? 'a share\'s file' : where(ctx.url)) + ')');
        var msg = U.t('DTS: converting the sound on the TV…');
        toast(dtsLabel(mode), 4000);
        if (net) { reopen(msg); return; }
        ctx._relay = null; ctx._relayFor = null;
        ctx.resumeSec = Math.floor(place); _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        clearStartNote(); spinner(true, msg);
        startFileRelay(ctx, false);
    }
    // A share's (SMB) or a media server's (DLNA) MKV: converted by the service; a WebDAV folder's isn't.
    function netDts(ctx) { return netSub2(ctx) && /^(smb|dlna):/i.test(ctx.localFile.abs || '') && /\.mkv$/i.test(netPath(opened(ctx.url))); }
    // The file's DTS tracks the TV leaves out of its list (Samsung's from 2018 list none they can't
    // play) and this TV could convert: their places in mi.audio. The TV's tracks matched to the
    // file's by language (P.fileTracks); unmatched, they're taken to be the file's non-DTS ones
    // when the counts say so.
    function dtsHidden(mi) {
        var ctx = S.ctx;
        if (!ctx || !mi || mi.container !== 'mkv' || !mi.audio || !useAV || S.isLive || !(tizenMajor() >= 4) || dtsMode() === 'off' || !(canDelay(ctx) || netDts(ctx))) { return []; }
        var tracks = P.getAudioTracks ? P.getAudioTracks() : [], own = tracks.length && P.fileTracks ? P.fileTracks('audio', tracks) : [], out = [], i;
        if (own) {
            for (i = 0; i < mi.audio.length; i++) { if (mi.audio[i].codec === 'dts' && own.indexOf(mi.audio[i]) === -1) { out.push(i); } }
            return out;
        }
        for (i = 0; i < mi.audio.length; i++) { if (mi.audio[i].codec === 'dts') { out.push(i); } }
        var tvDts = tracks.some(function (t) { return /\bdts/i.test('' + (P.trackInfo(t).fourCC || '')); });
        return !tvDts && tracks.length + out.length === mi.audio.length ? out : [];
    }
    // For Audio track's menu: [{ fi, f (the file's track), label }]; choosing one: P.dtsChoose(fi).
    P.dtsHidden = function () {
        var mode = dtsMode();
        return dtsHidden(S.mi).map(function (fi) {
            var f = S.mi.audio[fi];
            return { fi: fi, f: f, label: dtsLabel(mode) };
        });
    };
    P.dtsChoose = function (fi) {
        var ctx = S.ctx, mi = S.mi;
        if (!ctx || !mi || !mi.audio || !mi.audio[fi] || dtsHidden(mi).indexOf(fi) === -1) { return false; }
        ctx._dtsDone = ''; ctx._dtsWatch = null; ctx._dtsTried = true;
        dtsLog('The file\'s audio track ' + (fi + 1) + ' chosen (DTS, not in the TV\'s list)');
        dtsStart(ctx, _playToken, dtsMode(), fi, netDts(ctx));
        return true;
    };
    function netPath(u) { var m = /[?&]p=([^&#]*)/.exec('' + u); try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; } }
    // A track chosen from the menu (P.audioReopen): its DTS converted when it's DTS (convertible
    // here), else none; true when that changed.
    function dtsFor(ctx, mi, fi) {
        if (ctx._pcmConv !== undefined && !ctx._pcmDone) { return false; }   // (a 24-bit PCM track made 16 bit: kept whichever track plays)
        var want = useAV && !S.isLive && tizenMajor() >= 4 && dtsMode() !== 'off' && mi.audio[fi] && mi.audio[fi].codec === 'dts' && (canDelay(ctx) || netDts(ctx)) ? dtsMode() : '';
        if ((ctx._dts || '') === want && (!want || ctx._dtsTrack === fi)) { return false; }
        ctx._dts = want; ctx._dtsTrack = want ? fi : -1; ctx._dtsDone = ''; ctx._dtsWatch = null; ctx._dtsTried = true;
        dtsLog(want ? 'The file\'s audio track ' + (fi + 1) + ' chosen: DTS, converted to ' + dtsName(want) : 'The file\'s audio track ' + (fi + 1) + ' chosen: not DTS, nothing converted');
        return true;
    }
    // Where the service says how the conversion goes ('' none).
    function dtsStateUrl(ctx) {
        if (netDts(ctx)) { return ('' + opened(ctx.url)).replace(/\/f\?/, '/dts?'); }
        var r = ctx._relay && ctx._relayFor === ctx.url ? '' + ctx._relay : '';
        return /\/live\/[0-9a-f]{32}\/f$/.test(r) ? r.replace(/\/f$/, '/dts') : '';
    }
    function dtsFail(ctx, why) {
        if (ctx._dtsDone === 'failed') { return; }
        if (ctx._pcmConv !== undefined && !ctx._pcmDone) {
            var pt = pcmTracks(S.mi);
            dtsLog('PCM made 16 bit: given up (' + why + ')');
            if (pcmLeaveOut(ctx, pt.pcm, pt.other, 'Its PCM made 16 bit didn\'t play')) { return; }
        }
        ctx._dtsDone = 'failed';
        dtsLog('Given up: ' + why);
        renderOSD();
        if (nextSourceOnFail({ text: why }, true)) { return; }
        toast(why + '  ·  ' + U.t('No other source to try'), 8000);
    }
    function dtsWatch(ctx, token) {
        if (ctx._dtsWatch === token) { return; }
        ctx._dtsWatch = token;
        var url = dtsStateUrl(ctx), seen = 0, lastLog = 0, listed = false, startAt = Date.now(), soundAt = 0, first = true, answered = false;
        if (!url) { dtsLog('No conversion to watch (the file isn\'t through the service)'); return; }
        function on() { return S.active && S.ctx === ctx && token === _playToken && ctx._dtsDone !== 'failed'; }
        function poll() {
            if (!on()) { return; }
            U.getJSON(url + (url.indexOf('?') === -1 ? '?' : '&') + 'n=' + seen, 4000, 262144).then(function (st) {
                if (!on() || !st) { return; }
                answered = true;
                (st.log || []).forEach(function (l) { if (l.n > seen && (!first || l.t >= startAt - 60000)) { dtsLog('service: ' + l.text); } });   // (the service's own lines; at first only this opening's)
                first = false;
                seen = Math.max(seen, st.logAt || 0);
                if (st.ready && (st.why || !st.on)) { dtsFail(ctx, U.t('DTS conversion didn’t work: {why}', { why: st.why || st.engineWhy || '?' })); return; }
                if (st.slow) { dtsFail(ctx, U.t('DTS conversion is too slow on this TV ({x}× realtime)', { x: st.factor })); return; }
                var now = Date.now();
                if (st.on && !listed && S.playing) {   // (what the TV lists now: the new track first?)
                    listed = true;
                    var aud = [];
                    try { (avplay.getTotalTrackInfo() || []).forEach(function (x) { if (('' + x.type).toUpperCase() === 'AUDIO') { var e = P.trackInfo ? P.trackInfo(x) : {}; aud.push((e.fourCC || e.codec || '?') + (e.channels ? ' ' + e.channels + 'ch' : '') + (e.sample_rate ? ' ' + e.sample_rate + ' Hz' : '')); } }); } catch (e1) {}
                    dtsLog('The TV lists ' + aud.length + ' audio track(s): ' + (aud.join(' | ') || 'none') + (aud.length && /pcm|ac3|ac-3/i.test(aud[0]) ? ' (the converted one first)' : ''));
                }
                if (S.playing && !soundAt && now - startAt > DTS_SOUND_MS) {
                    soundAt = now;
                    var sum = streamTracksSummary();
                    dtsLog('Playing with ' + (sum.hasAudio ? 'a sound track' : 'NO sound track') + ' active (' + (st.src === 'pcm' ? 'PCM 16 bit ' + st.outRate + ' Hz, from PCM ' + st.bits + ' bit' : (st.mode !== 'pcm' ? 'AC-3 ' + (st.ch === 6 ? '5.1 ' : 'stereo ') + st.kbps + ' kb/s' + (st.why51 ? ', not 5.1: ' + st.why51 : '') : 'PCM ' + st.outRate + ' Hz') + ', from DTS ' + st.srcChannels + ' ch ' + Math.round(st.srcBitRate / 1000) + ' kb/s' + (st.hd ? ', DTS-HD core' : '')) + ')');
                    if (!sum.hasAudio && sum.hasVideo) { dtsFail(ctx, U.t('DTS conversion: the TV plays no sound from it')); return; }
                    if (ctx._dtsDone !== 'ok') { ctx._dtsDone = 'ok'; renderOSD(); }
                }
                if (!st.on && now - startAt > DTS_READY_MS) { dtsFail(ctx, U.t('DTS conversion didn’t start')); return; }
                if (st.on && now - lastLog >= DTS_LOG_MS) {
                    lastLog = now;
                    dtsLog('Realtime factor ' + st.factor + '× (' + st.engine + ', Node ' + st.node + '), converted up to ' + U.fmtTime(st.upTo) + ', ' + Math.max(0, Math.round((st.upTo - S.cur) * 10) / 10) + ' s ahead of the picture, ' + st.blocks + ' blocks, ' + st.errors + ' errors');
                }
                setTimeout(poll, DTS_POLL_MS);
            }, function (e) {
                if (!on()) { return; }
                dtsLog('The service didn\'t answer how the conversion goes: ' + ((e && e.message) || e));
                if (!answered && Date.now() - startAt > DTS_READY_MS) { dtsFail(ctx, U.t('DTS conversion didn’t start')); return; }   // (never answered: not converted there)
                setTimeout(poll, DTS_POLL_MS * 2);
            });
        }
        poll();
    }
    function whyLate(ctx) { return ctx && ctx.private ? 'private playback' : hostOf(ctx && ctx.url) || '?'; }
    // (an addon's file name may carry more after it: "…4kHdHub.Com.mkv|^|1080pMKVWEB-DL…", #30's)
    function maybeMkv(ctx) {
        var bh = (ctx.stream && ctx.stream.behaviorHints) || {};
        return /\.mkv(?:[?#]|$)/i.test(ctx.url || '') || /\.mkv\b/i.test(bh.filename || '') || !!(ctx.formatInfo && /mkv/i.test(ctx.formatInfo.container || '')) || !!(S.mi && S.mi.container === 'mkv');
    }
    // A jump: true when it's taken care of here (reopened through the relay, or once its tracks
    // are read); false: seek as usual. Asked once a playback.
    // A jump waiting for that read (_blankAsk) goes with the open it was made in, no later one.
    function blankLive(a) { return !!a && S.active && S.ctx === a.ctx && a.tok === _playToken; }
    function blankFirst(target) {
        var ctx = S.ctx;
        if (!ctx || ctx._blank || ctx._blankChecked || ctx._svcOrderFailed || P.playerCfg().blank === 'never' || !maybeMkv(ctx)) { return false; }
        if (blankLive(_blankAsk)) { _blankAsk.target = target; return true; }
        var job = fileInfoAsk(ctx, true), mi = S.mi || (job && _miSeen.get(job.key)) || null;
        if (mi || !job) { ctx._blankChecked = true; if (mi && blankFits(ctx, mi)) { reopenBlank(ctx, mi, target); return true; } return false; }
        var ask = _blankAsk = { target: target, done: false, ctx: ctx, tok: _playToken }, look = U.cancelToken();
        spinner(true, READING_HEADERS);   // (the jump waits for the file's tracks, not for buffering)
        function finish(m) {
            if (ask.done) { return; }
            ask.done = true;
            if (_blankAsk === ask) { _blankAsk = null; }
            if (!blankLive(ask)) { return; }   // (opened again meanwhile: the next jump asks for itself)
            if (_asked) { ask.target = _asked.to; }   // (a later jump, made as it buffered)
            ctx._blankChecked = true;
            if (m && blankFits(ctx, m)) { spinner(true, U.t('Opening stream…')); reopenBlank(ctx, m, ask.target); return; }
            spinner(false); doAVSeek(ask.target, 0);
        }
        job.ask(look).then(function (m) {
            if (m && typeof m === 'object' && m.container) { _miSeen.set(job.key, m); if (!S.mi && S.ctx === ctx) { fileInfoIn(ctx, m); } finish(m); } else { finish(null); }
        }, function () { finish(null); });
        setTimeout(function () { look.cancel(); finish(null); }, blankAskMs());
        return true;
    }
    function reopenBlank(ctx, mi, target) {
        setBlank(ctx, mi);
        ctx._relay = null; ctx._relayFor = null;
        ctx.resumeSec = Math.floor(target); S.cur = target;
        _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        clearStartNote();
        spinner(true);
        startFileRelay(ctx, false);
    }

    // ---------- jumps ahead on its own ----------
    // At normal speed, play time can't move ahead faster than the clock. After pauses, this
    // TV's player sometimes jumps forward at the next buffering, to where it would be had it
    // never paused (so this only watches once it has been paused). A jump like that we didn't ask for (no seek, skip or resume since the
    // last play time) is taken back to where you were, and noted in Diagnostics. A second
    // jump from the same place is let through (a real gap in the file: no endless loop).
    // Returns true when it took one back (that play time isn't shown).
    function checkJump(pos) {
        var now = Date.now(), t = _tick;
        // (a jump taken back: did the TV go back? One it ignored — asked while it buffered — is
        // asked again, twice at most, within JUMP_BACK_MS)
        var jb = _jumpBack;
        if (jb) {
            if (pos <= jb.to + JUMP_SLACK_SECS + 2 || now - jb.at > JUMP_BACK_MS) { _jumpBack = null; }
            else if (!S.buffering && S.pendingSeek == null && now - S.lastSeekAt > 1500) {
                if (jb.tries >= 2) { _jumpBack = null; U.log('player', 'Playback jumped ahead and didn\'t go back to ' + U.fmtTime(jb.to) + ': left at ' + U.fmtTime(pos)); }
                else { jb.tries++; _tick = { pos: jb.to, wall: now }; S.cur = jb.to; jumpDropped(); doAVSeek(jb.to, 0); return true; }
            } else { return true; }   // (on its way back: that play time isn't shown)
        }
        _tick = { pos: pos, wall: now };
        // (a jump you asked for — a seek, Skip intro — lands a tick or two late, the TV still
        // giving the old play time meanwhile: a play time near where you asked is never taken back)
        var ak = _asked, near = JUMP_SLACK_SECS + 5;
        if (ak) {
            if (pos < 1 && !S.playing && opensAhead()) { return false; }   // (0:00 before it has played: nothing about a jump, see placeNow)
            var late = ak.sent ? now - ak.sent : 0;
            if (late > ASKED_MS) { _asked = null; }
            else if (late < ASK_SETTLE_MS) { _jumpUndone = null; return false; }
            else if (pos >= ak.to - near && pos <= ak.to + late / 1000 * (S.speed || 1) + near) {
                _asked = null; _jumpUndone = null; return false;
            }
        }
        if (!t || !_pausedOnce || S.isLive || !useAV || scrubbing() || S.pendingSeek != null || S.lastSeekAt >= t.wall || (t.pos < 1 && !S.playing && opensAhead())) { return false; }
        var ahead = (pos - t.pos) - (now - t.wall) / 1000 * (S.speed || 1);   // (at 1.5×, 1.5 s a second isn't a jump)
        if (ahead <= JUMP_SLACK_SECS) { return false; }
        // (near where the page's own last seek goes, one you didn't ask for too — after a long
        // pause, the sound's reload — or one landing after a long buffering: that seek, not a jump of the TV's)
        if (_sent !== null && pos >= _sent - near && pos <= _sent + JUMP_SLACK_SECS) { return false; }
        if (_jumpUndone !== null && Math.abs(_jumpUndone - t.pos) < 3) {   // (the same one again)
            U.log('player', 'Playback jumped ahead ' + Math.round(ahead) + ' s again from ' + U.fmtTime(t.pos) + ': let through (a gap in the file?)');
            _jumpUndone = null;
            return false;
        }
        U.log('player', 'Playback jumped ahead ' + Math.round(ahead) + ' s on its own (' + U.fmtTime(t.pos) + ' -> ' + U.fmtTime(pos) + '): back to where it was');
        _jumpUndone = t.pos;
        _tick = { pos: t.pos, wall: now };
        S.cur = t.pos;
        _jumpBack = { to: t.pos, at: now, tries: 0 };
        // (it jumps as it buffers, when the TV ignores a seek: then asked once the buffering's done,
        // as any seek made then)
        jumpDropped();
        if (S.buffering) { S.pendingSeek = t.pos; } else { doAVSeek(t.pos, 0); }
        return true;
    }

    // ---------- a source that doesn't start ----------
    // Refused by the TV, or not started after AV_START_MS: with Settings › Source ranking › The
    // next source on (the default), the next best one this playback hasn't tried (the title's
    // page picks it: ctx.nextSource), at the same place, NEXT_TRIES more at most. Not for live
    // channels (but an IPTV channel's other copies: ctx.liveFallbacks), YouTube or a USB file.
    // playing: one that plays but without its sound or picture (checkLiveAV) gives way too.
    var NEXT_TRIES = 3, AV_START_MS = 45000, _openedAt = 0;
    function nextSourceOnFail(notice, playing) {
        var c = S.ctx;
        if (!c || !S.active || (S.playing && !playing) || (S.isLive && !c.liveFallbacks) || c.trailer || c.yt || c.localFile || !c.stream || typeof c.nextSource !== 'function') { return false; }
        if (typeof Stremio === 'undefined' || !Stremio.getPrefs || (!Stremio.getPrefs().nextOnFail && !(S.isLive && c.liveFallbacks))) { return false; }   // (a live channel's own copies: always)
        var tried = (c._tried || []).concat([Stremio.sourceId(c.stream)]);
        if (tried.length > NEXT_TRIES) { return false; }
        var n = null;
        try { n = c.nextSource(tried, c._avoid || []); } catch (e) { n = null; }
        if (!n || !n.source || !n.source.url) { return false; }
        c._tried = tried;   // (kept by the next one: not a source's own field)
        var next = { n: tried.length + 1, of: Math.min(n.total, NEXT_TRIES + 1) };
        var msg = notice ? notice.text + '  ·  ' + U.t('trying the next source ({n} of {of})…', next) : U.t('Didn’t start: trying the next source ({n} of {of})…', next);
        U.log('player', 'Source didn’t start: trying the next one (' + (tried.length + 1) + ')');
        replaceSource(n.source, true);
        spinner(true, msg); toast(msg, notice ? 7000 : 4000);
        return true;
    }
    // With Stremio's streaming server (Settings › Content › Streaming server, Convert on): a source
    // the TV refused is tried once more, converted by the server, before the next source. Once a
    // playback (the next sources aren't). Not a source that needs its own request headers.
    function convertOnFail() {
        var c = S.ctx;
        if (!c || !S.active || S.playing || S.isLive || c.trailer || c.yt || c.localFile || !c.stream || c._converted || c._headers || c.stream._drm) { return false; }
        var u = (typeof Stremio !== 'undefined' && Stremio.convertUrl) ? Stremio.convertUrl(c.url) : null;
        if (!u) { return false; }
        c._converted = true; c._convertedFrom = c.url;   // (kept by what replaces it: Continue Watching saves its own link)
        var msg = U.t('Didn’t start: converting it on your streaming server…');
        U.log('player', 'Source didn’t start: converting it on the streaming server');
        replaceSource({ url: u, stream: c.stream, subExtra: c.subExtra, sourceSubs: c.sourceSubs, localSubs: c.localSubs, converted: true }, true);
        spinner(true, msg); toast(msg, 5000);
        return true;
    }
    // A start that failed: is the link a debrid addon's notice video (Torrentio's failed_access,
    // limits_exceeded…: noticeOf)? Then that's said, and for the account's ones the next source
    // skips the addon's links through that service; then the next source, or what's to say.
    // A source's link checked by StremioK's service while the player opens it (not waited for):
    // the host answering an error (HTTP 4xx / 5xx) or a web page where the file should be, before
    // anything played, and it's given up on at once (said why, the next source tried) rather than
    // after AV_START_MS: the TV's player can sit on such an answer without an error. Anything
    // else (a video, no answer in time, the service not there): the player goes on as it was.
    // Files on the internet only (not HLS / DASH, live channels, YouTube, DRM, USB files,
    // torrents or the service's own links).
    var _linkLook = null;
    function linkCheckable(ctx) {
        var st = ctx && ctx.stream, url = '' + ((ctx && ctx.url) || '');
        if (!ctx || S.isLive || ctx.yt || ctx.trailer || ctx.localFile || ctx.preview || (st && (st._drm || st._torrent || st._pickFile))) { return false; }
        if (typeof YTPlay === 'undefined' || !YTPlay.linkProbe || YTPlay.installMode() === 'browser') { return false; }
        if (!/^https?:\/\//i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url) || HLS_LINK.test(url) || /\.mpd(?:[?#]|$)/i.test(url)) { return false; }
        return !(ctx.formatInfo && (ctx.formatInfo.container === 'hls' || ctx.formatInfo.container === 'dash'));
    }
    function linkCheck(ctx) {
        if (_linkLook) { _linkLook.cancel(); _linkLook = null; }
        if (!linkCheckable(ctx)) { return; }
        var url = ctx.url, look = _linkLook = U.cancelToken(), lan = typeof Stremio !== 'undefined' && Stremio.getPrefs ? !!Stremio.getPrefs().allowLocal : false;
        YTPlay.linkProbe(url, U.sanitizeHeaders(ctx._headers), lan, look).then(function (r) {
            if (look.cancelled) { return; }
            if (_linkLook === look) { _linkLook = null; }
            if (!r || (r.kind !== 'error' && r.kind !== 'page')) { return; }
            var host = ('' + (r.host || hostOf(url))).slice(0, 80);
            U.log('player', 'The source\'s link: ' + (r.kind === 'error' ? 'HTTP ' + r.status : 'a web page (' + (r.type || 'HTML') + '), not a video') + ' (' + (ctx.private ? 'private playback' : host || '?') + ')');
            if (!S.active || S.ctx !== ctx || ctx.url !== url || S.playStarted || S.playing) { return; }
            var why = r.kind === 'error' ? U.t('The link doesn’t work ({host}: HTTP {code})', { host: host, code: r.status }) : U.t('The link leads to a web page, not a video ({host})', { host: host });
            ctx._gaveUp = true;   // (what was still under way for it, the tracks' read, the relay: not opened after all)
            stopAddrLook();
            ++_playToken; _openedAt = 0;   // (what the player says about it from now on: not about this one)
            if (useAV) { try { avplay.stop(); } catch (e0) {} try { avplay.close(); } catch (e1) {} }
            else if (S.videoEl) { try { S.videoEl.pause(); S.videoEl.removeAttribute('src'); S.videoEl.load(); } catch (e2) {} }
            reportStart(false, r.kind === 'error' ? 'HTTP ' + r.status : 'web page');
            spinner(false);
            if (nextSourceOnFail({ text: why })) { return; }
            toast(why, 7000);
            exitLater();
        }, function () { if (_linkLook === look) { _linkLook = null; } });
    }
    function failedStart(why) {
        var c = S.ctx, token = _playToken, st = c && c.stream;
        function finish(notice, status) {
            if (!S.active || S.ctx !== c || token !== _playToken) { return; }   // (something else playing meanwhile)
            // (a catch-up recording the provider won't give: said so, not a playback error)
            if (!notice && st && st._catchup && status >= 400 && status < 500) {
                U.log('player', 'Catch-up refused by the provider: HTTP ' + status + ' (' + where(String(st.url).replace(/^(https?:\/\/[^\/?#]+).*$/i, '$1')) + ')');
                toast(U.t('Your provider refused this recording ({code}): catch-up may not be part of your account', { code: status }), 8000);
                exitLater();
                return;
            }
            if (notice) {
                U.log('player', 'The source sent a notice: ' + notice.kind + (notice.service ? ' (' + notice.service + ')' : ''));
                if (notice.account && notice.tag) { c._avoid = (c._avoid || []).concat([{ addon: st._addon, tag: notice.tag }]); }
            }
            if (!notice && convertOnFail()) { return; }
            if (nextSourceOnFail(notice)) { return; }
            if (offerYouTubeApp(c, notice ? notice.text : why)) { return; }
            toast(notice ? notice.text : why, notice ? 8000 : undefined);
            exitLater();
        }
        // (a 2016 TV, an HLS stream in fMP4 pieces: said so, the next source — a live channel's too)
        if (OLD_TLS && c && !c.yt && c._fmp4 !== false) {
            fmp4Look(c, function (f) {
                if (f) { finish({ kind: 'fmp4', service: '', tag: '', account: false, text: fmp4Text() }); return; }
                if (!st || c.localFile || (S.isLive && !st._catchup) || !/^https?:\/\//i.test(st.url || '')) { finish(null); return; }
                noticeOf(c, finish);
            });
            return;
        }
        if (!c || !st || c.yt || c.localFile || (S.isLive && !st._catchup) || !/^https?:\/\//i.test(st.url || '')) { finish(null); return; }
        noticeOf(c, finish);
    }
    // Where a source's link leads (its first bytes, asked for): a notice video, by its name, or null.
    // (slate.mp4, in any folder: MediaFusion on ElfHosted, the debrid service refusing for a few seconds)
    var NOTICE_PATH = /\/(?:(?:videos|static\/exceptions|static\/videos|exceptions)\/([a-z0-9_-]+?)(?:_v\d+)?|(slate))\.mp4$/i, NOTICE_MAX = 20 * 1048576;
    function noticeName(url) {
        var m = NOTICE_PATH.exec(('' + (url || '')).replace(/^https?:\/\/[^\/]+/i, '').split(/[?#]/)[0]);
        return m ? (m[1] || m[2]).toLowerCase() : '';
    }
    // (an engine without XHR.responseURL, Tizen 2.4: the service says where, see whereLeads; 8 s in all)
    function noticeOf(c, cb) {
        var st = c.stream, done = false, asked = false, t0 = Date.now(), look = U.cancelToken();
        function end(n, status) { if (!done) { done = true; clearTimeout(t); look.cancel(); cb(n, status || 0); } }
        function named(at, total, status) {
            var kind = noticeName(at);
            end(kind && (!total || total < NOTICE_MAX) ? describeNotice(kind, st) : null, status);
        }
        // (its error comes as an answer without a status, then as onerror: asked once)
        function askService(total, status) {
            if (asked) { return; }
            asked = true;
            if (status >= 400 || S.ctx !== c || !S.active) { end(null, status); return; }
            whereLeads(c, st.url, t0 + 8000 - Date.now(), look, function (to) { named(to, total, status); });
        }
        var t = setTimeout(function () { end(null); }, 8000), x;
        try {
            x = new XMLHttpRequest();
            x.open('GET', st.url, true);
            x.setRequestHeader('Range', 'bytes=0-15');
            x.onreadystatechange = function () {
                if (x.readyState !== 4) { return; }
                var total = +((/\/(\d+)\s*$/.exec(x.getResponseHeader('Content-Range') || '') || [])[1] || 0);
                if ('responseURL' in x) { named(x.responseURL, total, x.status); } else { askService(total, x.status); }
            };
            x.onerror = function () { if ('responseURL' in x) { end(null); } else { askService(0, 0); } };   // (the real file on another host, often unreadable here: no notice)
            x.send();
        } catch (e) { end(null); }
    }
    function describeNotice(kind, st) {
        var d = (typeof Stremio !== 'undefined' && Stremio.debridOf) ? Stremio.debridOf(st) : null;
        var svc = d ? d.name : U.t('The debrid service'), addon = st._addon || U.t('the addon'), key = d ? U.t('{service} key', { service: d.name }) : U.t('debrid key');
        var n = { kind: kind, service: d ? d.name : '', tag: d ? d.tag : '', account: false, text: '' };
        var w = { service: svc, addon: addon, key: key, what: kind.replace(/_/g, ' ') };
        if (/access|auth|unauthorized|forbidden|premium/.test(kind)) { n.account = true; n.text = U.t('{service} refused access ({addon}): check its {key} in the addon’s settings', w); }
        else if (/limit|too_many|exceeded/.test(kind)) { n.account = true; n.text = U.t('{service}: your limit is reached for now ({addon})', w); }
        else if (/infring|blocked|dmca|removed/.test(kind)) { n.text = U.t('{service} won’t give this file ({addon}): try another source', w); }
        else if (/download|caching|queued/.test(kind)) { n.text = U.t('Still downloading on {service} ({addon}): try again later', w); }
        else if (kind === 'slate') { n.text = U.t('{service} refused this file for now ({addon}): try again shortly, or another source', w); }
        else { n.text = U.t('{service} couldn’t give this file ({addon}: “{what}”)', w); }
        return n;
    }
    // Not playing after AV_START_MS (no answer from the server, or opened and nothing shown): the
    // next source when there's one; else it stops and says so. Neither while you've paused it: played
    // on, it has that long again (see play_). A
    // torrent through a streaming server has longer (Settings › Content › Streaming server: finding
    // people sharing it takes a while).
    // A live channel with other copies gives way sooner (LIVE_START_MS).
    var LIVE_START_MS = 15000;
    function startMs() {
        var st = S.ctx && S.ctx.stream;
        if (S.isLive && _reco.tries) { return RECO_START_MS; }   // (a reconnect's try: the next one sooner)
        if (S.isLive && !_reco.tries && S.ctx && S.ctx.liveFallbacks) { return LIVE_START_MS; }
        return (st && st._torrent && typeof Stremio !== 'undefined' && Stremio.server) ? Stremio.server().wait * 1000 : AV_START_MS;
    }
    function startCheck() {
        if (_bg) { return; }   // (again on the way back)
        if (!S.active || S.playing || !useAV || !_openedAt || Date.now() - _openedAt < startMs()) { return; }
        if (userPaused()) { return; }   // (first: a pause doesn't move on to the next source)
        if (_reco.tries) { liveDropped(U.t('Couldn’t reconnect')); return; }   // (a reconnect's try: the next one)
        if (!(S.playStarted && isPaused()) && directRetry()) { return; }   // (opened straight: the service before another source)
        if (nextSourceOnFail()) { return; }
        if (S.playStarted && isPaused()) { return; }
        U.log('player', 'Didn’t start: nothing played in ' + (startMs() / 1000) + ' s (' + where(S.ctx && S.ctx.url) + ')');
        spinner(false);
        if (offerYouTubeApp(S.ctx, U.t('YouTube’s video didn’t start here.'))) { return; }
        toast(U.t('Didn’t start: nothing played in {n} seconds. Try another source.', { n: startMs() / 1000 }), 6000);
        exitLater();
    }
    P.startCheck = startCheck;

    // ---------- a live channel's choppy sound ----------
    // Some IPTV servers cut a channel's AAC sound mid-frame, and the TV's player stutters on it.
    // Once a live HLS channel plays, StremioK's service looks (YTPlay.liveOpen); if its sound is
    // cut that way, the channel restarts through the service's relay, which repacks the sound.
    // The answer is kept per link (LIVE_KEY, LIVE_DAYS): a channel known to need it starts
    // through the relay (startLive), one known not to isn't asked about again.
    // The same look says which closed-caption channels (CC1–CC4) are in its picture (cc, kept
    // with it once sure). They're offered in the subtitle menu (ctx._ccOffer); turned on (picked
    // there, remembered for the channel, or in your default subtitle language), the channel plays
    // through the relay with them as subtitle tracks (ctx._relayCc), the sound as it is unless it
    // needs repacking too.
    // Your own choice for a channel (the audio menu: its sound straight from the server or repacked,
    // setLiveSound) is kept as its answer (mine), a year, over the look's.
    var LIVE_KEY = 'stremiok.livefix', LIVE_KEEP = 300, LIVE_DAYS = 14, LIVE_MINE_DAYS = 365;
    function liveFixable(ctx) {
        return useAV && S.isLive && !!ctx && !ctx.yt && !ctx.trailer && !(ctx.stream && ctx.stream._drm) && /^https?:\/\//i.test(ctx.url || '') &&
            typeof YTPlay !== 'undefined' && !!YTPlay.liveOpen && YTPlay.installMode() !== 'browser';
    }
    function liveKnown(url) {
        var k = (U.store.get(LIVE_KEY, {}) || {})[url];
        return (k && Date.now() - k.at < (k.mine ? LIVE_MINE_DAYS : LIVE_DAYS) * 86400000) ? k : null;
    }
    // The caption channels kept for a link: [{ ch: 'CC1', lang: 'en' }], or null (not known yet).
    function ccOf(k) {
        if (!k || !Array.isArray(k.cc)) { return null; }
        return k.cc.filter(function (c) { return c && /^CC[1-4]$/.test(c.ch) && (!c.lang || /^[a-z]{2,3}$/.test(c.lang)); }).slice(0, 4);
    }
    // hls: whether its sound can be repacked at all (HLS of plain MPEG-TS segments, or a raw MPEG-TS
    // stream: raw, with AAC sound, as the look found; not encrypted or fMP4 ones), kept with it,
    // with the look's version (lv: one kept by an older look is looked at again).
    var LIVE_LOOK = 2;
    function liveKeep(url, fix, cc, mine, hls, raw) {
        var all = U.store.get(LIVE_KEY, {}) || {}, prev = all[url];
        all[url] = { fix: fix ? 1 : 0, at: Date.now() };
        if (cc) { all[url].cc = cc; }
        if (mine || (prev && prev.mine && !!prev.fix === !!fix)) { all[url].mine = 1; }   // (yours stays yours)
        if (hls !== undefined) { all[url].hls = hls ? 1 : 0; all[url].lv = LIVE_LOOK; if (raw) { all[url].raw = 1; } }
        else if (prev && prev.hls !== undefined) { all[url].hls = prev.hls; if (prev.lv) { all[url].lv = prev.lv; } if (prev.raw) { all[url].raw = 1; } }
        var keys = Object.keys(all);
        if (keys.length > LIVE_KEEP) {
            keys.sort(function (a, b) { return all[a].at - all[b].at; }).slice(0, keys.length - LIVE_KEEP).forEach(function (k) { delete all[k]; });
        }
        U.store.set(LIVE_KEY, all);
    }
    // Captions on from the start: your choice for this channel (a closed-caption track picked
    // there last), else one in your default subtitle language (or second choice).
    function ccWanted(ctx, cc) {
        if (!cc || !cc.length) { return false; }
        var mem = P.recallSub(ctx.id);
        if (mem) { return !!mem.embedded; }
        var cfg = P.getSubCfg(), langs = [cfg.lang, cfg.lang2].filter(function (l) { return l && l !== 'off' && l !== 'none'; });
        return cc.some(function (c) { return c.lang && langs.some(function (l) { return P.langMatches(l, c.lang); }); });
    }
    function ccIndex(cc, w) { for (var i = 0; i < cc.length; i++) { if (cc[i].ch === w.ch) { return i; } } return 0; }
    // fix: the sound repacked through it (not only captions).
    function relayed(ctx, r, cc, fix) {
        if (!r || typeof r.url !== 'string' || !/^http:\/\/localhost:\d+\/live\//.test(r.url)) { return false; }
        ctx._relay = r.url; ctx._relayFor = ctx.url; ctx._relayCc = cc || null; ctx._ccOffer = cc ? null : ctx._ccOffer; ctx._relayFix = !!fix;
        return true;
    }
    // The audio menu's choice for a live channel (where its sound can be repacked: liveFixable):
    // null, or { repacked, mine }.
    // Only for a channel known to be repackable: an HLS link or format, or the look found HLS
    // segments (a raw MPEG-TS stream, an Xtream account's default, can't go through the relay).
    function liveSound() {
        var ctx = S.ctx;
        if (!S.active || !ctx || !liveFixable(ctx)) { return null; }
        var known = liveKnown(ctx.url);
        var hls = known && known.hls !== undefined ? known.hls === 1 : (HLS_LINK.test(ctx.url) || !!(ctx.formatInfo && ctx.formatInfo.container === 'hls'));
        // (an Xtream channel's MPEG-TS isn't looked at — a second connection, see liveCheck — so
        // its choice is offered unlooked, repacked as the raw stream it is)
        if (!hls && !(!known && liveFormat(ctx.url) === 'ts')) { return null; }
        return { repacked: !!(ctx._relay && ctx._relayFix), mine: !!(known && known.mine) };
    }
    // Your choice: the channel again, its sound repacked by the service's relay or straight from
    // the server (captions through the relay stay), kept for it (liveKeep, mine).
    function setLiveSound(repack) {
        var ctx = S.ctx;
        if (!S.active || !ctx || !liveFixable(ctx)) { return; }
        var known = liveKnown(ctx.url), cc = ctx._relayCc || null, raw = known ? !!known.raw : liveFormat(ctx.url) === 'ts';
        liveKeep(ctx.url, repack, known ? ccOf(known) : null, true);   // (its hls answer kept)
        U.log('player', 'Live sound ' + (repack ? 'repacked by StremioK\'s service' : 'straight from the server') + ': your choice for this channel');
        var msg = repack ? U.t('Repacking this channel’s sound…') : U.t('Playing the sound straight from the server…');
        if (!repack && !cc) { ctx._relay = null; ctx._relayFor = null; ctx._relayFix = false; reopen(msg); return; }
        function failed() { if (S.ctx === ctx && S.active) { toast(U.t('StremioK’s service didn’t answer: the sound stays as it was'), 5000); } }
        YTPlay.liveOpen(ctx.url, ctx._headers, true, { fix: !!repack, cc: raw ? null : cc, raw: raw }).then(function (r) {
            if (S.ctx !== ctx || !S.active) { return; }
            if (!relayed(ctx, r, cc, repack)) { failed(); return; }
            reopen(msg);
        }, failed);
    }
    P.liveSound = liveSound; P.setLiveSound = setLiveSound;
    // HLS through StremioK's service (Settings › Playback › Seeking & buffering: 'off' | 'headers'
    // (the default): sources with their own User-Agent, Referer or Cookie | 'all'; or
    // ctx.viaService, hold OK on a source): the relay without the look, so every playlist and piece
    // is fetched with the source's headers (the TV's player can't always send them). A film's relay
    // keeps every link (film=1). Not YouTube, DRM, USB files or the service's own links (hlsServiceOk);
    // the service not answering: as it is.
    var HLS_LINK = /\.m3u8?(?:[?#]|$)/i;
    // A 2016 TV (Tizen 2.x): its player has no Let's Encrypt root (CONNECTION_FAILED at once,
    // Tizen 2.4 probe 4), so every https source goes through the service, which carries its own
    // list of trusted certificates (service/cacert.pem).
    var OLD_TLS = typeof navigator !== 'undefined' && /Tizen 2\./.test(navigator.userAgent || '');
    // Settings › Playback › Seeking & buffering › Secure (https) sources on this TV at Straight to
    // the player (playerCfg().tls 'direct'): an https source goes straight to the TV's player,
    // without the service's copy of every byte (one busy core at 45 Mbit/s). Only a host that
    // failed to open this way (_noDirect, until StremioK closes: directRetry) goes through the
    // service.
    var _noDirect = {};
    // (the host the player really opens: where an addon's link led, kept when a reload drops that address)
    function directKey(url) { var c = S.ctx; return c && c._redirFor === url && c._redirHost ? c._redirHost : hostOf(url); }
    function oldHttps(url) { return OLD_TLS && /^https:\/\//i.test('' + (url || '')); }
    function oldDirect(url) { return oldHttps(url) && !oldTls(url); }   // (a 2016 TV's https source, opened straight)
    function directCfg(url) { return oldHttps(url) && P.playerCfg().tls === 'direct'; }   // (…or kept on the service: _noDirect)
    function oldTls(url) {
        if (!oldHttps(url)) { return false; }
        return P.playerCfg().tls !== 'direct' || !!_noDirect[directKey(url)];
    }
    // An https file opened straight that hasn't played yet, its current attempt failed (an error, a
    // timeout or a stall alike): one step on. Straight: once through the service. Through the
    // service: straight again, in the file's own order (svcGone). After that: false, the next
    // source. err: the TV said it failed (its host is then kept on the service: hostServed).
    // (HLS: serviceRetry does it; a live channel's repacked sound or captions: relayFailed.)
    // One that has played: only when its reload opened the address behind the addon's link
    // (redirected). Then the link itself, through the service if it can, and no host kept there: one
    // that played wasn't refused.
    function directRetry(err) {
        var c = S.ctx, svc = !!(c && c._relay);
        var again = !!(c && c._played && !svc && redirected(c.url) !== c.url);
        if (!c || S.playing || (c._played && !again) || _reco.tries) { return false; }
        var old = oldDirect(c.url) && !c._svcOrderFailed;
        if (again) {
            old = old && !c._directTried && fileSvcOk(c);
            if (c._redirPlayed === c._redirTo) { c._redirPlayed = ''; }
            c._redirTo = ''; c._redirHost = '';
            if (!old) {
                U.log('player', 'The address behind the addon\'s link didn\'t open again: the link itself (' + where(c.url) + ')');
                _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
                clearStartNote(); spinner(true, U.t('Opening stream…'));
                if (fileViaService(c)) { startFileRelay(c, false); } else { startAV(c.url); }
                return true;
            }
        }
        if (!old) { return false; }
        if (svc) {
            if (c._relayFor !== c.url || c._svcRetry || c._relayFix || c._relayCc || !fileSvcOk(c)) { return false; }
            c._relay = null; c._relayFor = null;
            svcGone(c);
        } else {
            if (c._directTried) { return false; }
            c._directTried = err && !again ? 2 : 1; c._directHost = directKey(c.url);
            if (!fileViaService(c)) { return false; }
            if (!again) { c._redirOld = true; }   // (its address failed: the service is given the one asked for again)
        }
        U.log('player', svc ? 'Didn’t start through StremioK’s service: straight to the player (' + where(c.url) + ')' : 'Didn’t open straight: through StremioK’s service from here on (' + where(c.url) + ')');
        _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        clearStartNote(); spinner(true, svc ? U.t('Opening stream…') : U.t('Trying it through StremioK’s service…'));
        if (!svc && !again) { startFileRelay(c, false); return true; }   // (it silences and stops the failed session: not one that has played)
        ++_playToken;   // (the failed session's second error callback says nothing more: see reopen)
        S.playStarted = false;
        if (useAV) { try { avplay.stop(); } catch (e0) {} }   // (timed out, not failed: still opening)
        if (again) { startFileRelay(c, false); } else { startAV(c.url); }
        return true;
    }
    // It plays: its host kept on the service for this session, when the TV refused it straight (an
    // error: a refused certificate gives one within seconds; a slow start proves nothing). Playing
    // straight after the service failed: forgotten, so a later relay (Audio delay) doesn't keep it.
    function hostServed(ctx) {
        if (!ctx._directTried) { return; }
        if (!(ctx._relay && ctx._relayFor === ctx.url)) { ctx._directTried = 0; return; }
        if (ctx._directTried === 2) { _noDirect[ctx._directHost || directKey(ctx.url)] = true; }
    }
    // The service didn't serve this file: it plays as it is, its tracks in the file's own order.
    // (Only a 2016 TV's https source, with Secure (https) sources on this TV at Straight to the player.)
    function svcGone(ctx) {
        ctx._relayTo = '';   // (a reload is not one of a relay: see reopen)
        if (!directCfg(ctx.url)) { return; }
        ctx._audioOrder = null; ctx._audioServed = false; ctx._audioPlays = null; ctx._svcOrderFailed = true;
    }
    function hlsServiceOk(ctx) {
        if (!useAV || !ctx || ctx.yt || ctx.trailer || ctx.localFile || (ctx.stream && ctx.stream._drm)) { return false; }
        if (typeof YTPlay === 'undefined' || !YTPlay.liveOpen || YTPlay.installMode() === 'browser') { return false; }
        var url = ctx.url || '';
        if (!/^https?:\/\//i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url)) { return false; }
        return HLS_LINK.test(url) || !!(ctx.formatInfo && ctx.formatInfo.container === 'hls');
    }
    function viaService(ctx) {
        if (!hlsServiceOk(ctx)) { return false; }
        if (ctx.viaService || oldTls(ctx.url)) { return true; }
        var mode = P.playerCfg().hls;
        return mode === 'all' || (mode === 'headers' && !!U.sanitizeHeaders(ctx._headers));
    }
    // An HLS stream the TV's player refused or couldn't open, before it played, not through the
    // service yet (_svcTried: this source has been): once through the relay (_svcRetry), before a
    // lower quality or the next source, whatever the setting: a host that wants headers the TV's
    // player can't send, or refuses it. That not starting either (relayFailed, or the service not
    // answering): failed(), the way it went on before, not the stream as it is again.
    // A 2016 TV (Tizen 2.x) and an HLS stream in fMP4 pieces (EXT-X-MAP): its player can't play those,
    // straight or through the service (Tizen 2.4 probe 6: CONNECTION_FAILED, NOT_SUPPORTED_FILE).
    // Asked of the service's look once a start failed: cb(true) when so; kept on the source.
    var FMP4_LOOK_MS = 8000;
    function fmp4Look(c, cb) {
        if (!OLD_TLS || !c || c._fmp4 === false || !hlsServiceOk(c)) { cb(false); return; }
        if (c._fmp4) { cb(true); return; }
        var done = false, end = function (v) { if (done) { return; } done = true; c._fmp4 = !!v; cb(!!v); };
        setTimeout(function () { end(false); }, FMP4_LOOK_MS);
        YTPlay.liveOpen(c.url, c._headers, false).then(function (r) { end(r && r.fmp4); }, function () { end(false); });
    }
    function fmp4Text() { return U.t('This stream comes in fMP4 pieces, which 2016 Samsung TVs can’t play'); }
    function serviceRetry(failed) {
        var c = S.ctx;
        if (S.playing || !c || c._played || c._relay || c._svcTried || _reco.tries || !hlsServiceOk(c)) { return false; }
        c._svcTried = c._svcRetry = true;
        if (OLD_TLS && c._fmp4 === undefined) {   // (a 2016 TV: fMP4 doesn't play through the service either — said, not tried)
            var tk = _playToken;
            spinner(true);
            fmp4Look(c, function (f) {
                if (S.ctx !== c || !S.active || tk !== _playToken) { return; }
                if (f) { spinner(false); U.log('player', 'Didn’t open: fMP4 pieces, which this TV (Tizen 2.x) can’t play (' + where(c.url) + ')'); failed(); return; }
                c._svcTried = false; serviceRetry(failed);
            });
            return true;
        }
        U.log('player', 'Didn’t open: trying it through StremioK’s service, with the source’s headers (' + where(c.url) + ')');
        spinner(true, U.t('Trying it through StremioK’s service…'));
        var live = !!S.isLive, token = _playToken;
        YTPlay.liveOpen(c.url, c._headers, true, { fix: false, film: !live }).then(function (r) {
            if (S.ctx !== c || !S.active || token !== _playToken) { return; }
            if (!relayed(c, r, null, false)) { spinner(false); failed(); return; }
            startAV(c.url);
        }, function () { if (S.ctx === c && S.active && token === _playToken) { spinner(false); failed(); } });
        return true;
    }
    function startViaService(ctx, settle) {
        ctx._svcTried = true;   // (not again by serviceRetry)
        var live = !!S.isLive, known = live && liveFixable(ctx) ? liveKnown(ctx.url) : null;
        YTPlay.liveOpen(ctx.url, ctx._headers, true, { fix: !!(known && known.fix), film: !live }).then(function (r) {
            if (S.ctx !== ctx || !S.active) { return; }
            relayed(ctx, r, null, !!(known && known.fix));
            startAV(ctx.url, settle);
        }, function () { if (S.ctx === ctx && S.active) { startAV(ctx.url, settle); } });
    }
    // A file (not HLS) through the service's file relay (/live/file): when it needs headers the
    // TV's player can't send (Origin, Accept, Accept-Language; under TizenBrew the page's player
    // sends none), or hold OK on it (ctx.viaService). Each request goes on with its headers and the
    // player's byte range. Not YouTube, DRM, USB files or the service's own links; redirects into
    // the home network as Local-network links from internet addons says; the service not
    // answering: as it is.
    // An addon's redirect link (Torrentio's …/resolve/realdebrid/…, …/playback/…): followed once
    // before it opens, stopping as the headers come (nothing downloaded), and the link it ends on
    // opened, so the TV's player talks to the debrid server itself, not the addon, on every jump
    // (Settings › Playback › Seeking & buffering › Addon links that redirect; from GingerJones'
    // StremioK Fast, MIT). Not asked, or no answer in time: the addon's link, as before.
    // An engine without XHR.responseURL (Tizen 2.4) can't say where it ended: the service is asked
    // instead (/live/where), if it's running. Once it has played, a reload asks again.
    // Asked too for a file that goes through the service (relayAddress): following the link itself,
    // it would land on a notice's clip as well. Not for HLS there: its lists have their own relay.
    var REDIRECT_LINK = /\/resolve\/|\/playback\//i;
    function redirectable(ctx) {
        return !!(ctx && P.playerCfg().redirect !== 'as' && !(ctx.viaService && !fileSvcOk(ctx)) && !ctx.localFile && !ctx.yt && !ctx.trailer && !S.isLive &&
            /^https?:\/\//i.test('' + (ctx.url || '')) && REDIRECT_LINK.test('' + (ctx.url || '')));
    }
    // The address is asked for once; a notice clip there (noticeName) instead of the film, for a
    // source not marked as still to be downloaded, is a refusal that passes: seen to last up to 7 s
    // on MediaFusion (a question every 2 s, a second or so each). So it's asked again ASK_AGAIN_MS
    // after each such answer, none later than ASK_FOR_MS (past the longest seen), over by ASK_END_MS.
    // Then, or with no answer: the address that played last (_redirPlayed), else the addon's link,
    // so the notice is told as before (noticeOf).
    var ASK_AGAIN_MS = 1500, ASK_FOR_MS = 9000, ASK_END_MS = 11000;
    // _addrLook: the question under way (a cancel token; first: for the source's first opening).
    // Stopped by another question, another source or the player closing: nothing opens after it.
    var _addrLook = null;
    function stopAddrLook() { if (_addrLook) { var look = _addrLook; _addrLook = null; look.cancel(); } }
    function resolveRedirect(ctx, first) {
        var url = ctx.url, t0 = Date.now(), refused = false, look;
        if (ctx._redirFor === url && !ctx._redirOld) { return Promise.resolve(); }   // (asked already for this link: a reopen)
        stopAddrLook();
        look = _addrLook = U.cancelToken(); look.first = !!first;
        return new Promise(function (resolve) {
            function finish(to) {
                _addrLook = null;
                if (!to && ctx._redirPlayed) {
                    to = ctx._redirPlayed;
                    U.log('player', 'The addon\'s link didn\'t give the file: the address that played, again');
                }
                ctx._redirFor = url; ctx._redirOld = false; ctx._redirTo = ''; ctx._redirHost = '';
                if (to && to !== url) {
                    ctx._redirTo = to; ctx._redirHost = hostOf(to);
                    U.log('player', 'The addon\'s link led to ' + (ctx.private ? 'the source' : hostOf(to)) + (fileViaService(ctx) ? '' : ': opened directly'));
                }
                resolve();
            }
            function ask() {
                if (look.cancelled) { return; }
                whereLeads(ctx, url, Math.min(8000, t0 + ASK_END_MS - Date.now()), look, function (to) {
                    var notice = noticeName(to);
                    if (notice && !refused) {
                        refused = true;
                        U.log('player', 'The addon\'s link led to a notice instead of the file (' + notice + ')');
                    }
                    if ((notice || (refused && !to)) && !notReady(ctx) && Date.now() + ASK_AGAIN_MS - t0 <= ASK_FOR_MS) { setTimeout(ask, ASK_AGAIN_MS); return; }
                    finish(notice ? '' : to);
                });
            }
            ask();
        });
    }
    // Marked as still to be downloaded: its notice is true, and each question may start work there.
    function notReady(ctx) {
        var info = ctx.formatInfo || (ctx.stream && typeof Stremio !== 'undefined' && Stremio.streamInfo ? Stremio.streamInfo(ctx.stream) : null);
        return !!info && info.cache === -1;
    }
    // One question: cb with where the link leads, '' when that isn't known in time; never once look is cancelled.
    function whereLeads(ctx, url, ms, look, cb) {
        var xhr = null, done = false, svc = U.cancelToken(), timer = setTimeout(function () { finish(''); }, ms);
        var off = look.onCancel(stop);
        function stop() {
            done = true; clearTimeout(timer);
            svc.cancel();
            try { if (xhr) { xhr.abort(); } } catch (e) {}
        }
        function finish(to) {
            if (done) { return; }
            off(); stop();
            cb(/^https?:\/\//i.test('' + (to || '')) ? to : '');
        }
        try {
            xhr = new XMLHttpRequest();
            if (!('responseURL' in xhr)) { askService(); return; }
            xhr.open('GET', url, true);
            xhr.onreadystatechange = function () { if (xhr.readyState >= 2) { finish(xhr.status > 0 && xhr.status < 400 ? xhr.responseURL : ''); } };
            xhr.onerror = function () { finish(''); };
            xhr.send();
        } catch (e) { finish(''); }
        function askService() {
            xhr = null;   // (never sent)
            if (typeof YTPlay === 'undefined' || YTPlay.installMode() === 'browser') { finish(''); return; }
            var lan = typeof Stremio !== 'undefined' && Stremio.getPrefs ? !!Stremio.getPrefs().allowLocal : false;
            YTPlay.linkWhere(url, U.sanitizeHeaders(ctx._headers), lan, svc).then(function (r) { finish(r && r.url); }, function () { finish(''); });
        }
    }
    // `open` once the source's address is known: at once, unless the one known has played (it may
    // have expired since, so a reload asks again).
    function withAddress(ctx, open) {
        if (!redirectable(ctx) || (ctx._redirFor === ctx.url && !ctx._redirOld)) { open(); return; }
        _openedAt = 0;   // (nothing opening to time out meanwhile, see startCheck)
        resolveRedirect(ctx).then(open);
    }
    // It plays: its address is kept for a reload the addon's link refuses (not a notice's clip), and
    // asked for again by the next one. (Not the one known last: a film plays on while another relay
    // is awaited, whose address is learned meanwhile)
    function addressPlayed(ctx) {
        if (_playsAt && _playsAt !== ctx.url && !isNotice()) { ctx._redirPlayed = _playsAt; }
        ctx._redirOld = true;
    }
    function redirected(url) { var c = S.ctx; return c && c._redirFor === url && c._redirTo ? c._redirTo : url; }
    // May the service be given `at`, the address found behind the link `from`? It takes what it's
    // given as the file's own host and checks only the redirects after it, so its rule (fileHopOk
    // in service/index.js) is applied here: anywhere with lan or from a link in the home network,
    // else only to an address that can be read and is outside it. A link that can't be read counts
    // as outside, as does one on *.localdomain (the service's rule doesn't know that name).
    function hopOk(from, at, lan) {
        function host(u) { var p = U.parseUrl(('' + u).replace(/^(https?:\/\/)[^\/?#\\]*@/i, '$1')); return p ? p.host : ''; }   // (without its sign-in, which parseUrl refuses)
        function home(h) { return U.isPrivateHost(h) || /\.home$/.test(h) || !/[.:]/.test(h); }   // (a name without a dot; an IPv6 address has colons)
        var own = host(from), to = host(at);
        return lan || (!!own && home(own) && !/\.localdomain$/.test(own)) || (!!to && !home(to));
    }
    // What the service is given: that address, as it would follow the addon's link again on every
    // request of the player's. The link itself for one over 2000 characters, which it refuses, or
    // one it wouldn't follow the link to (hopOk).
    function relayAddress(ctx, lan) {
        var at = redirected(ctx.url);
        return at.length <= 2000 && hopOk(ctx.url, at, lan) ? at : ctx.url;
    }
    // (whether the service can serve this file at all)
    function fileSvcOk(ctx) {
        if (!ctx || ctx.yt || ctx.trailer || ctx.localFile || (ctx.stream && ctx.stream._drm)) { return false; }
        if (typeof YTPlay === 'undefined' || !YTPlay.fileOpen || YTPlay.installMode() === 'browser') { return false; }
        var url = ctx.url || '';
        if (!/^https?:\/\//i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:\/]/i.test(url)) { return false; }
        return !(HLS_LINK.test(url) || (ctx.formatInfo && ctx.formatInfo.container === 'hls') || /\.mpd(?:[?#]|$)/i.test(url));
    }
    // (whether the service can put your audio language first: opened straight counts too — the order
    // then sends it through the service)
    function canOrder(ctx) { return netSub2(ctx) || (!ctx._svcOrderFailed && (fileViaService(ctx) || (oldDirect(ctx.url) && !S.isLive && fileSvcOk(ctx)))); }
    function fileViaService(ctx) {
        if (!ctx || ctx._relay || !fileSvcOk(ctx)) { return false; }
        var url = ctx.url || '';
        if (oldTls(url)) { return true; }   // (a 2016 TV: its player can't open a Let's Encrypt site)
        if (oldDirect(url)) {
            if (ctx._svcOrderFailed) { return false; }
            if (ctx._directTried || (ctx._audioOrder && ctx._audioOrder.length)) { return true; }   // (didn't open straight; or the TV starts on a file's first track)
        }
        if (ctx.viaService || ctx._blank || ctx._delay || ctx._sub2 >= 0 || ctx._dts) { return true; }   // (…its DTS converted on the TV: dtsCheck)   // (its other subtitle tracks blanked: blankFits; its sound moved: Audio delay; a built-in second subtitle: P.sub2Open)
        var h = U.sanitizeHeaders(ctx._headers);
        return !!h && (!useAV || !!(h.origin || h.accept || h.lang));
    }
    // The service not answering, for a file that can play straight: gone on without it after 60 s.
    // The time the service takes to start doesn't count (on a 2016 TV some 14 s after a cold launch,
    // up to 131 s right after the TV starts), but 200 s in all is the most. Looked at every 5 s.
    var FILE_RELAY_WAIT_MS = 60000, FILE_RELAY_MAX_MS = 200000, FILE_RELAY_STEP_MS = 5000;
    // (whether the service hasn't answered yet: only its answer or that limit moves this file on)
    function relayPending() { return !!S.ctx && _relayWait === S.ctx; }
    function startFileRelay(ctx, settle) {
        var lan = typeof Stremio !== 'undefined' && Stremio.getPrefs ? !!Stremio.getPrefs().allowLocal : false;
        // (one that hasn't played is over: stopped, it says nothing more. A film that has played
        // plays on until the answer, and is heard: its end, its errors, its place)
        var once = directCfg(ctx.url);
        if (once && !ctx._played && !S.playing) {
            ++_playToken;
            S.playStarted = false;
            if (useAV) { try { avplay.stop(); } catch (e) {} }
        }
        var gen = ++_relayGen, token = _playToken, done = false, left = FILE_RELAY_WAIT_MS, t0 = Date.now();
        // (a later relay since: this one says nothing. Nor after another open of the player; on other TVs, as before)
        function stale() { return gen !== _relayGen || (once && (done || token !== _playToken)) || S.ctx !== ctx || !S.active || ctx._gaveUp; }
        function go() {
            if (stale()) { return; }
            done = true; _relayWait = null;
            var ok = !!(ctx._relay && ctx._relayFor === ctx.url);
            if (!ok) { svcGone(ctx); }
            if (once) {
                ctx._audioServed = ok && !!(ctx._audioOrder && ctx._audioOrder.length);   // (the service puts them in that order: P.fileTracks follows it)
                ctx._audioPlays = ctx._audioServed ? ctx._audioOrder.slice() : null;   // (…and goes on following it when another order is asked for, until that is answered)
            }
            // (it played on meanwhile: from where it is now, or from where a jump goes)
            if (S.playing && S.cur >= 1) { ctx.resumeSec = Math.floor(reopenPlace()); }
            // (not played yet: it opens where it was to, not where the sound's reload had just sent the old session)
            else if (useAV && !S.isLive && opensAhead()) { S.cur = ctx.resumeSec; }
            if (useAV) { startLive(ctx, settle); } else { startHTML5(ctx._relay && ctx._relayFor === ctx.url ? ctx._relay : ctx.url); }
        }
        function limit() {
            if (stale()) { return; }
            if (!(YTPlay.starting && YTPlay.starting())) { left -= FILE_RELAY_STEP_MS; }
            if (left <= 0 || Date.now() - t0 >= FILE_RELAY_MAX_MS) { go(); return; }
            setTimeout(limit, FILE_RELAY_STEP_MS);
        }
        // (_openedAt: nothing opening to time out meanwhile, see startCheck, checkStall. _audioServed
        // is about the session that plays: here it changes with the answer, in go)
        if (once) { _relayWait = ctx; _openedAt = 0; }
        else { ctx._audioServed = !!(ctx._audioOrder && ctx._audioOrder.length); ctx._audioPlays = null; }
        withAddress(ctx, function () {
            if (stale()) { return; }
            t0 = Date.now();
            if (once) { setTimeout(limit, FILE_RELAY_STEP_MS); }
            var to = relayAddress(ctx, lan);
            YTPlay.fileOpen(to, U.sanitizeHeaders(ctx._headers), lan, ctx._blank || null, ctx._audioOrder || null, ctx._delay || 0, ctx._sub2 >= 0 ? ctx._sub2 : -1, ctx._dts || '', ctx._dts ? ctx._dtsTrack : -1).then(function (r) {
                if (!stale() && relayed(ctx, r, null, false)) {
                    ctx._relayTo = to;
                    U.log('player', ctx._blank ? 'Through StremioK\'s service: ' + ctx._blankOf + ' subtitle tracks, ' + ctx._blank.length + ' kept, the others left out (jumps stay clean; ' + where(ctx.url) + ')' : 'Through StremioK\'s service, with the source\'s headers (' + where(ctx.url) + ')');
                }
                go();
            }, go);
        });
    }
    function startLive(ctx, settle) {
        if (!ctx._relay && viaService(ctx)) { startViaService(ctx, settle); return; }
        var known = liveFixable(ctx) ? liveKnown(ctx.url) : null, cc = ccOf(known);
        if (cc && cc.length) { ctx._ccOffer = cc; }
        var withCc = ccWanted(ctx, cc) ? cc : null;
        if (cc) { ctx._liveChecked = true; }   // (both answers in: not asked again)
        if (!known || (!known.fix && !withCc)) { startAV(ctx.url, settle); return; }
        YTPlay.liveOpen(ctx.url, ctx._headers, true, { fix: !!known.fix, cc: withCc, raw: !!known.raw }).then(function (r) {
            if (S.ctx !== ctx || !S.active) { return; }
            relayed(ctx, r, withCc, !!known.fix);
            startAV(ctx.url, settle);
        }, function () { if (S.ctx === ctx && S.active) { startAV(ctx.url, settle); } });
    }
    // The look under way (_liveLook, a cancel token): stopped when another channel starts or the
    // player closes (stopLiveLook), the service's downloads for it with it.
    var _fileLook = null;   // (TorrServer's file list asked for: see play)
    // The source before, silenced: sound and picture would go on under this one's wait.
    function stopBefore() {
        if (useAV) { try { avplay.stop(); } catch (e0) {} try { avplay.close(); } catch (e1) {} }
        else if (S.videoEl) { try { S.videoEl.pause(); S.videoEl.removeAttribute('src'); } catch (e2) {} }
    }
    function stopFileLook() { if (_fileLook) { _fileLook.cancel(); _fileLook = null; } }
    var _liveLook = null;
    function stopLiveLook() { if (_liveLook) { _liveLook.cancel(); _liveLook = null; } }
    function liveCheck() {
        var ctx = S.ctx;
        if (!ctx || ctx._liveChecked || !liveFixable(ctx)) { return; }
        if (liveFormat(ctx.url) === 'ts') { return; }   // (an Xtream channel's MPEG-TS: the look is a second connection, which a one-connection account drops the picture for; Red › repack still works)
        ctx._liveChecked = true;
        var known = liveKnown(ctx.url);
        if (known && ccOf(known) && known.lv === LIVE_LOOK) { return; }   // (one kept by an older look: looked at again, once)
        var url = ctx.url;
        stopLiveLook();
        var look = _liveLook = U.cancelToken();
        YTPlay.liveOpen(url, ctx._headers, false, null, look).then(function (r) {
            if (_liveLook === look) { _liveLook = null; }
            if (!r || !r.sure) { return; }   // (couldn't tell: asked again next time)
            var cc = (r.ccSure || r.cc === undefined) ? (ccOf(r) || []) : null, fix = known ? !!known.fix : !!r.fix;   // (captions with no text yet: asked again next time; the sound's answer: as first found)
            var hls = !/not an HLS playlist|no variant|encrypted or fMP4|not MPEG-TS|no AAC sound|clock is on the sound/i.test(r.why || '');   // (repackable: its AAC sound reached)
            liveKeep(url, fix, cc, false, hls, !!r.raw);
            if (S.ctx !== ctx || !S.active || ctx.url !== url) { return; }
            if (cc && cc.length && !ctx._relayCc) { ctx._ccOffer = cc; }
            if (cc && cc.length && !subPickedHere() && ccWanted(ctx, cc)) { ccOn(ctx, U.t('Adding this channel’s captions…')); return; }
            // (the sound: restarted for on its first look only; a relay already that only passes it on
            // (HLS through StremioK's service, or serviceRetry): the look's, which repacks it, instead)
            if (known || !fix || (ctx._relay && (ctx._relayFix || ctx._relayCc)) || !relayed(ctx, r, null, true)) { return; }
            U.log('player', 'Live sound repacked by StremioK\'s service (' + (r.why || '') + ')');
            reopen(U.t('Fixing this channel’s sound…'));
        }, function () {});
    }
    // The channel again through the relay with its closed captions as subtitle tracks (the sound
    // repacked too when it needs it); then: true once it's reopening. want: a caption track to
    // select once it plays ({ ch, lang }): yours, from the menu. A subtitle picked while the service
    // answers: that one stays, the channel isn't opened again.
    function subPicks() { return P.subPicks ? P.subPicks() : 0; }
    function subPickedHere() { return !!(P.subPickedHere && P.subPickedHere()); }
    function ccOn(ctx, message, want) {
        var known = liveKnown(ctx.url), cc = ccOf(known) || ctx._ccOffer;
        if (!cc || !cc.length || !liveFixable(ctx)) { return Promise.resolve(false); }
        var picks = subPicks();
        return YTPlay.liveOpen(ctx.url, ctx._headers, true, { fix: !!(known && known.fix), cc: cc }).then(function (r) {
            if (S.ctx !== ctx || !S.active || subPicks() !== picks || !relayed(ctx, r, cc, !!(known && known.fix))) { return false; }
            var w = want || (subPickedHere() ? null : cc.filter(function (c) { return ccWanted(ctx, [c]); })[0]) || null;
            U.log('player', 'Live captions through StremioK\'s service (' + cc.map(function (c) { return c.ch; }).join(', ') + ')');
            reopen(message);
            if (w && P.wantEmbedded) { P.wantEmbedded({ nth: ccIndex(cc, w), lang: w.lang, picked: !!want }); }   // (after the reopen: on its tracks)
            return true;
        }, function () { return false; });
    }
    P.ccOn = function (want) { return S.ctx ? ccOn(S.ctx, U.t('Adding this channel’s captions…'), want) : Promise.resolve(false); };
    // The relay didn't start (StremioK's service gone): the channel as it is.
    function relayFailed() {
        if (S.playStarted || !S.ctx || !S.ctx._relay) { return false; }
        if (S.ctx._svcRetry) {   // (serviceRetry's: the stream as it is had failed already, so on as it would have)
            U.log('player', 'Didn’t start through StremioK’s service either');
            S.ctx._relay = null; S.ctx._relayFor = null;
            return false;
        }
        U.log('player', 'StremioK’s service relay didn’t start: playing the stream as it is');
        S.ctx._relay = null;
        svcGone(S.ctx);
        startAV(S.ctx.url);
        return true;
    }

    // ---------- stall recovery ----------
    // Time not moving while playing (not paused or buffering) for STALL_SECS, or buffering
    // that never finishes, reloads the stream in place: VOD at the same position, live at
    // the edge. A source that stalls STALL_MAX times within STALL_WINDOW_MS is given up on
    // (VOD lands back on its source list); one that never played a second gives way to the next
    // source sooner (see recoverStall). Checked from the 5 s ticker.
    // A live channel (not a trailer's or YouTube's) sooner: LIVE_STALL_SECS frozen, LIVE_BUFFER_SECS
    // loading (closing it and opening it again was quicker than waiting 30 s).
    var STALL_SECS = 12, BUFFER_STALL_SECS = 30, STALL_MAX = 3, STALL_WINDOW_MS = 5 * 60 * 1000, LIVE_STALL_SECS = 6, LIVE_BUFFER_SECS = 10;
    function stallSecs(buffering) { return liveReconnects() ? (buffering ? LIVE_BUFFER_SECS : LIVE_STALL_SECS) : (buffering ? BUFFER_STALL_SECS : STALL_SECS); }
    function checkStall() {
        if (!S.active || !S.playStarted || scrubbing() || relayPending() || _addrLook) { _stall.since = 0; _stall.bufSince = 0; return; }
        var now = Date.now();
        if (userPaused()) { _stall.bufSince = 0; _stall.t = S.cur; _stall.since = now; return; }   // (loading or not: a reload would play it, or lose it)
        if (S.buffering) {
            if (!_stall.bufSince) { _stall.bufSince = now; }
            else if (now - _stall.bufSince > stallSecs(true) * 1000) { recoverStall(U.t('Stream stopped loading')); }
            return;
        }
        _stall.bufSince = 0;
        if (isPaused() || S.cur !== _stall.t) { _stall.t = S.cur; _stall.since = now; checkLiveAV(now); return; }
        if (_stall.since && now - _stall.since > stallSecs(false) * 1000) { recoverStall(U.t('Playback stalled')); }
    }

    // ---------- a live channel without its sound or picture ----------
    // Playing (time moving), LIVE_AV_GRACE_MS after it settled, a live channel's link the TV plays
    // with a picture but no sound: its first audio track (where another was picked), then the
    // channel's next copy (nextSourceOnFail), then its sound repacked by StremioK's service, each
    // once. Sound but no picture, where the stream lists a video track (not a radio-like channel):
    // the next copy. ctx._av: what was tried, for this link (ctx.url) only.
    var LIVE_AV_GRACE_MS = 5000;
    function streamTracksSummary() {
        var out = { hasVideo: false, hasAudio: false, listsVideo: false };
        try {
            (avplay.getCurrentStreamInfo() || []).forEach(function (x) {
                var t = ('' + x.type).toUpperCase(), e = {};
                try { e = typeof x.extra_info === 'string' ? JSON.parse(x.extra_info) : (x.extra_info || {}); } catch (er) {}
                if (t === 'VIDEO' && (+(e.Width || e.width) > 0 || !!(e.fourCC || e.codec))) { out.hasVideo = true; }
                if (t === 'AUDIO') { out.hasAudio = true; }
            });
        } catch (er2) {}
        try { out.listsVideo = (avplay.getTotalTrackInfo() || []).some(function (x) { return ('' + x.type).toUpperCase() === 'VIDEO'; }); } catch (er3) {}
        return out;
    }
    function checkLiveAV(now) {
        var ctx = S.ctx;
        if (!S.active || !S.playStarted || !S.playing || !ctx || !S.isLive || !useAV || ctx.trailer || ctx.yt || ctx.type === 'radio' || isPaused() || S.buffering) { return; }
        now = now || Date.now();
        if (now - Math.max(_openedAt || 0, S.settleFrom || 0, S.avCheckFrom || 0) < LIVE_AV_GRACE_MS) { return; }
        if (!ctx._av || ctx._av.url !== ctx.url) { ctx._av = { url: ctx.url }; }
        var av = ctx._av, sum = streamTracksSummary();
        if (sum.hasVideo && !sum.hasAudio) {
            if (!av.firstAudio) {
                av.firstAudio = true;
                if (P.fallbackDefaultAudio && P.fallbackDefaultAudio()) { S.avCheckFrom = now; return; }
            }
            if (av.noAudio) { return; }
            av.noAudio = true;
            U.log('player', 'Live channel with a picture but no sound (' + where(ctx.url) + ')');
            if (nextSourceOnFail({ text: U.t('No sound on this copy') }, true)) { return; }
            if (!ctx._liveFixed && !ctx._relay && liveFixable(ctx)) {
                ctx._liveFixed = true;
                var known = liveKnown(ctx.url);
                YTPlay.liveOpen(ctx.url, ctx._headers, true, { fix: true, raw: !!(known && known.raw) }).then(function (r) {
                    if (S.ctx === ctx && S.active && relayed(ctx, r, null, true)) { reopen(U.t('No sound: repacking it through StremioK’s service…')); }
                }, function () {});
            }
        } else if (!sum.hasVideo && sum.hasAudio && sum.listsVideo && !av.noVideo) {
            av.noVideo = true;
            U.log('player', 'Live channel with sound but no picture (' + where(ctx.url) + ')');
            nextSourceOnFail({ text: U.t('No picture on this copy') }, true);
        }
    }
    P.checkLiveAV = checkLiveAV;
    P.streamTracksSummary = streamTracksSummary;
    function recoverStall(why) {
        if (S.pip) { pipEnd(true); return; }   // (a preview isn't reloaded: it stops)
        // (opened straight and not playing: the service before a reload; a torrent has its reloads)
        var c0 = S.ctx;
        if (c0 && !(c0.stream && c0.stream._torrent) && directRetry()) { return; }
        if (liveReconnects()) { liveDropped(why); return; }
        var now = Date.now();
        _stall.recoveries = _stall.recoveries.filter(function (t) { return now - t < STALL_WINDOW_MS; });
        // (never played, and still nothing after a reload: a start that failed, so the next source. A
        // torrent, given longer to start: only once its reloads are used up. One the service failed
        // too, straight again: no reload, its attempts are used up)
        var c = S.ctx, reloads = c && c.stream && c.stream._torrent ? STALL_MAX : c && c._svcOrderFailed && oldDirect(c.url) ? 0 : 1;
        if (c && !c._played && _stall.recoveries.length >= reloads && nextSourceOnFail()) { return; }
        if (_stall.recoveries.length >= STALL_MAX) {
            if (ran() && !S.playing && (convertOnFail() || nextSourceOnFail())) { return; }   // (opened again paused, no play time in it: gives way as a start that failed does)
            spinner(false);
            toast(U.t('This source keeps stalling — try another one'), 4000);
            exit();
            return;
        }
        _stall.recoveries.push(now);
        reopen(U.t('{why} — reloading…', { why: why }));
    }

    // ---------- a live channel that drops ----------
    // A live channel that stops (an error once it played, its connection lost; frozen, stuck
    // loading, or ended by its server) is opened again at the live edge, as Settings › Playback ›
    // Live TV › Reconnect live channels says: Off (the player closes), A few times
    // (STALL_MAX within STALL_WINDOW_MS, as any stall) or Keep trying (no limit). A try that
    // doesn't play is followed by another, each a little later (RECO_WAIT_S); BACK stops it, OK
    // tries at once (reconnectNow). Each try is a fresh open, as closing the channel and opening it
    // again is: its link asked for again (IPTV.relink: a Stalker portal's, which last a short while;
    // where a link leads now), the service's relay made again for a new link (startLive), and
    // RECO_START_MS to start before the next. Not for a trailer or YouTube (a stall there reloads
    // as a video's does).
    var RECO_WAIT_S = [0, 2, 5, 10, 20, 30], RECO_START_MS = 12000, RELINK_MS = 6000, _reco = { tries: 0, timer: null };
    function liveReconnects() { return S.isLive && !!S.ctx && !S.ctx.trailer && !S.ctx.yt; }
    function recoReset() {
        if (_reco.timer) { clearTimeout(_reco.timer); }
        _reco = { tries: 0, timer: null };
    }
    function liveDropped(why) {
        if (S.pip) { pipEnd(true); return; }
        if (_reco.timer) { return; }   // (a try already waiting)
        var mode = P.playerCfg().reconnect, now = Date.now();
        if (mode === 'off') {
            U.log('player', 'Live channel: ' + why + '; reconnecting is off');
            spinner(false); toast(U.t('{why}: the channel stopped (reconnecting is off)', { why: why }), 5000);
            exitLater();
            return;
        }
        _stall.recoveries = _stall.recoveries.filter(function (t) { return now - t < STALL_WINDOW_MS; });
        if ((_reco.tries >= 2 || _stall.recoveries.length >= STALL_MAX - 1) && S.ctx && S.ctx.liveFallbacks && nextSourceOnFail({ text: why }, true)) { _stall.recoveries = []; return; }   // (the channel's next copy, before more tries of this one)
        if (mode !== 'always' && _stall.recoveries.length >= STALL_MAX) {
            U.log('player', 'Live channel: ' + why + '; dropped ' + STALL_MAX + ' times in ' + (STALL_WINDOW_MS / 60000) + ' minutes, given up');
            spinner(false); toast(U.t('This channel keeps dropping — try it again later'), 5000);
            exit();
            return;
        }
        _stall.recoveries.push(now);
        var n = ++_reco.tries, wait = RECO_WAIT_S[Math.min(n - 1, RECO_WAIT_S.length - 1)] * 1000, ctx = S.ctx;
        var msg = n > 1 ? U.t('{why} — reconnecting (try {n})…', { why: why, n: n }) : U.t('{why} — reconnecting…', { why: why });
        U.log('player', 'Live channel: ' + why + ', reconnecting (try ' + n + (wait ? ', in ' + (wait / 1000) + ' s' : '') + ')');
        msg += '   ·   ' + U.t('OK: try now');
        _reco.msg = msg;
        if (!wait) { liveReopen(msg); return; }
        spinner(true, msg);
        function due() {
            _reco.timer = null;
            if (!S.active || S.ctx !== ctx) { return; }
            if (inBackground()) { _reco.timer = setTimeout(due, 5000); return; }   // (back first)
            liveReopen(msg);
        }
        _reco.timer = setTimeout(due, wait);
    }
    // OK while a live channel reconnects (a try waiting, or one not playing yet): the next try now.
    function reconnectNow() {
        if (!S.active || !_reco.tries || S.playing || !liveReconnects()) { return false; }
        if (_reco.timer) { clearTimeout(_reco.timer); _reco.timer = null; }
        U.log('player', 'Live channel: reconnecting now (OK)');
        liveReopen(_reco.msg || U.t('Reconnecting…'));
        return true;
    }
    P.reconnectNow = reconnectNow;
    // A reconnect's try: the channel's link asked for again (RELINK_MS at most: else the one it had),
    // then opened as it was first (a new link: through the relay again where it went that way).
    function liveReopen(msg) {
        var ctx = S.ctx, from = ctx && (ctx._linkOf || ctx.url);
        if (!ctx || typeof IPTV === 'undefined' || !IPTV.relink || !from) { reopen(msg); return; }
        ++_playToken;   // (the dropped session says nothing more meanwhile)
        spinner(true, msg);
        var done = false, timer = setTimeout(function () { finish(null); }, RELINK_MS);
        function finish(url) {
            if (done) { return; }
            done = true; clearTimeout(timer);
            if (S.ctx !== ctx || !S.active) { return; }
            if (url && url !== ctx.url) {
                U.log('player', 'Live channel: its link asked for again (' + where(url) + ')');
                ctx._linkOf = from; ctx.url = url; ctx._relay = null; ctx._relayFor = null;
                ++_playToken;
                _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
                ctx.resumeSec = 0; clearStartNote();
                spinner(true, msg);
                startLive(ctx);
                return;
            }
            reopen(msg);
        }
        IPTV.relink(from).then(finish, function () { finish(null); });
    }
    // The stream opened again in place: VOD at the same position, live at the edge.
    // ---------- playback speed (the menu's Speed: this title, kept through a reload or another source) ----------
    // AVPlay: setSpeed, whole speeds only (it takes an integer: 1.5 played as 1×, seen on the 2020 TV),
    // so 1×, 2× and 4×, both without sound (the TV mutes it off 1×); the web player (TizenBrew, a browser): playbackRate, 0.5× to 2×. A speed the TV
    // refuses: false, and it stays as it was. Not for live channels.
    var SPEEDS_AV = [1, 2, 4], SPEEDS_WEB = [0.5, 0.75, 1, 1.25, 1.5, 2];
    function speeds() { return useAV ? SPEEDS_AV : SPEEDS_WEB; }
    function speedName(n) { return n + '×'; }
    function applySpeed(quiet) {
        var n = S.speed || 1;
        if (useAV) {
            try { avplay.setSpeed(n); return true; } catch (e) { if (!quiet) { U.log('player', 'The TV\'s player refused speed ' + n + '×: ' + (e && (e.name || e.message) || e)); } return false; }
        }
        if (!S.videoEl) { return false; }
        try { S.videoEl.defaultPlaybackRate = n; S.videoEl.playbackRate = n; return true; } catch (e2) { return false; }
    }
    function setSpeed(n) {
        if (!S.active || S.isLive || speeds().indexOf(n) === -1) { return false; }
        var was = S.speed || 1;
        S.speed = n;
        if (!applySpeed()) { S.speed = was; applySpeed(true); return false; }
        _tick = null;   // (the jump watch starts over at the new pace: see checkJump)
        renderOSD();
        return true;
    }
    P.speedMuted = function (n) { return useAV && n !== 1; };   // (the TV's player: no sound off 1×)
    P.speeds = speeds; P.setSpeed = setSpeed; P.speedName = speedName; P.speed = function () { return S.speed || 1; };

    function reopen(message) {
        if (away()) { return; }
        // (the service not answered yet, or a direct open that failed: through the service, not
        // straight. That silences the session itself, unless it has played: see startFileRelay.
        // Never a YouTube video: its link, new below, makes no difference here)
        if (_addrLook && _addrLook.first) { spinner(true, message); return; }   // (its first opening still waits for its address: that one opens it)
        var ctx = S.ctx, relay = !ctx.localFile && !ctx._relay && (relayPending() || ((oldDirect(ctx.url) || ctx._relayTo) && fileViaService(ctx)));
        // (a relay that has played: opened again with the address asked for again)
        var anew = !!(ctx._relay && ctx._redirOld && ctx._relayTo && redirectable(ctx));
        // (the session being replaced says nothing more: its second error callback — the TV sends
        // onerror and prepare's failure for one refusal — came while the share's ticket was
        // asked again, before the new session's token, and took the PCM retry's refusal for
        // the conversion's own, #53)
        if (!relay) { ++_playToken; }
        _stall.t = -1; _stall.since = 0; _stall.bufSince = 0;
        S.ctx.resumeSec = S.isLive ? 0 : reopenPlace();
        if (S.ctx.yt && typeof YTPlay !== 'undefined') { S.ctx.url = YTPlay.resolverUrl(S.ctx.yt, qualityHeight(), true, S.ctx.ytLang); }
        clearStartNote();
        spinner(true, message);
        // (a share's file, through the service: its ticket asked again first — back from hours in
        // the background, the service may have let the old one go, and the link said "not found")
        if (anew) {
            ctx._relay = null; ctx._relayFor = null;
            S.playStarted = false; S.playing = false;
            if (useAV) { try { avplay.stop(); } catch (e0) {} }
        }
        if (relay || anew) { startFileRelay(ctx, false); return; }
        var prep = ctx.localFile && typeof LocalMedia !== 'undefined' && LocalMedia.prepare && !/^file:/i.test(ctx.url || '') ? LocalMedia.prepare(ctx.url, true) : null;
        var go = function () { if (S.ctx !== ctx || !S.active) { return; } if (useAV) { startAV(ctx.url); } else { startHTML5(ctx.url); } };
        if (prep) { prep.then(go, go); } else { go(); }
    }

    // ---------- back to live (hold OK on a live channel) ----------
    // A live channel paused, or held up buffering, plays on from where it stopped: behind what's
    // on now. _lag: about how far (ms paused or buffering since it opened; from: paused at,
    // bufFrom: buffering since). Hold OK (P.toLive): opened again at the live edge, playing. Under
    // LAG_MIN_MS behind, a held OK is OK (Play/Pause). Not a trailer's, YouTube's or a recording's.
    var LAG_MIN_MS = 5000, _lag = { ms: 0, from: 0, bufFrom: 0 };
    function lagReset() { _lag = { ms: 0, from: 0, bufFrom: 0 }; }
    function lagResume() { if (_lag.from) { _lag.ms += Date.now() - _lag.from; _lag.from = 0; } }
    function liveLagMs() { var now = Date.now(); return _lag.ms + (_lag.from ? now - _lag.from : 0) + (_lag.bufFrom ? now - _lag.bufFrom : 0); }
    function liveBehind() { return !!(S.isLive && S.ctx && !S.ctx.trailer && !S.ctx.yt && (_lag.from || liveLagMs() >= LAG_MIN_MS)); }
    function toLive() {
        if (!S.active || S.behind || !liveBehind() || liveLagMs() < LAG_MIN_MS) { return false; }
        U.log('player', 'Live channel: back to live (about ' + Math.round(liveLagMs() / 1000) + ' s behind)');
        lagReset();
        _hold = false; _pausedSince = 0;
        screenSaver(false);
        reopen(U.t('Back to live…'));
        updateHint();
        return true;
    }

    // ---------- live TV behind the menus (Settings › Playback › Live TV) ----------
    // BACK on a live channel opened from Home: it plays on behind the menus (seen through them),
    // where you were before it. ▶ full screen again, ■ (or BACK to it) stops it, CH+ / CH− the
    // next channel, still behind; opening anything else, or leaving Home, stops it.
    var _stayBehind = 0;
    function behindOk() { return !!(S.active && S.isLive && S.ctx && S.ctx.behindOk && typeof Stremio !== 'undefined' && Stremio.getPrefs().liveBehind); }
    function behindLook(on) {
        var b = document.body;
        if (b && b.classList) { b.classList[on ? 'add' : 'remove']('live-behind'); }
        var chip = U.byId('live-behind');
        if (!on) { if (chip) { chip.className = 'hidden'; } return; }
        if (!chip) { chip = U.el('div', 'hidden'); chip.id = 'live-behind'; b.appendChild(chip); }
        U.clear(chip);
        chip.appendChild(U.el('span', 'lb-live', '● ' + ((S.ctx && S.ctx.name) || U.t('Live'))));
        chip.appendChild(U.el('span', 'lb-keys', U.t('▶ full screen   ■ stop   CH+/− channel')));
        chip.className = '';
    }
    // ---------- a channel's preview (the IPTV tab's channel browser, js/view-iptv.js) ----------
    // Player.play(ctx with preview: { x, y, w, h }, the box on screen, in the screen's 1920×1080
    // pixels): played behind the menus in that box, the rest of the page drawn around it
    // (#pip-mask: a see-through box whose shadow is the page's background), silently (pipEnd).
    // Opened, the page's own player (TizenBrew, a browser) is moved and sized to it.
    function videoRect() { var r = S.pip; return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) } : { x: 0, y: 0, w: 1920, h: 1080 }; }
    function pipLook(on) {
        var b = document.body, z = U.zoom ? U.zoom() : 1, r = S.pip, mask = U.byId('pip-mask');
        function see(through) { if (b) { b.className = (' ' + (b.className || '') + ' ').replace(/ iptv-pip /g, ' ').replace(/^\s+|\s+$/g, '') + (through ? ' iptv-pip' : ''); } }
        see(!!(on && r));
        if (S.videoEl) { var vs = S.videoEl.style; vs.left = on && r ? Math.round(r.x / z) + 'px' : ''; vs.top = on && r ? Math.round(r.y / z) + 'px' : ''; vs.width = on && r ? Math.round(r.w / z) + 'px' : ''; vs.height = on && r ? Math.round(r.h / z) + 'px' : ''; }
        if (!on || !r) { if (mask) { mask.className = 'hidden'; } return; }
        if (!mask) { mask = U.el('div', 'hidden'); mask.id = 'pip-mask'; b.appendChild(mask); }
        var page = U.byId('screen-home'), bg = '';
        try { see(false); bg = window.getComputedStyle(page || b).backgroundColor; } catch (e) {}
        see(true);
        if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { try { bg = window.getComputedStyle(b).backgroundColor; } catch (e2) {} }
        var ms = mask.style;
        ms.left = Math.round(r.x / z) + 'px'; ms.top = Math.round(r.y / z) + 'px'; ms.width = Math.round(r.w / z) + 'px'; ms.height = Math.round(r.h / z) + 'px';
        ms.boxShadow = '0 0 0 4000px ' + (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg) ? bg : '#0e1117');
        mask.className = '';
    }
    // A preview ended, however (it stopped by itself: failed; closed, replaced: not): its box put
    // back, and its page told, once the player is done with it (ctx.onPreviewEnd(failed)).
    var _pipFailed = false;
    function pipClosed(failed) {
        var cb = S.ctx && S.ctx.onPreviewEnd;
        S.pip = null; pipLook(false);
        if (typeof cb === 'function') { setTimeout(function () { try { cb(!!failed); } catch (e) {} }, 0); }
        return cb;
    }
    // One that stopped by itself (didn't start, dropped): closed quietly.
    function pipEnd(failed) { _pipFailed = !!failed; exit(); }
    // In its box the TV's player scales with Fill, set before the box: with Letterbox the 2017 TV
    // drew a YouTube channel's picture as repeated strips, or copies with the last channel's frame
    // left around them (an Xtream one was fine either way). The box is 16:9, as the channels are.
    function pipFit() {
        if (!S.pip || !useAV) { return; }
        var vr = videoRect();
        try { avplay.setDisplayMethod('PLAYER_DISPLAY_MODE_FULL_SCREEN'); } catch (e) {}
        try { avplay.setDisplayRect(vr.x, vr.y, vr.w, vr.h); } catch (e2) {}
    }
    function isPreview() { return !!(S.active && S.pip); }

    function toBehind() {
        if (!behindOk() || S.behind) { return false; }
        S.behind = true;
        closeControls(); hideOSD(); spinner(false);
        U.byId('app').className = '';
        behindLook(true);
        var cb = _onExit; _onExit = null;   // (where it came from, once: later its way back is where you are)
        if (cb) { cb({ behind: true }); }
        if (typeof App !== 'undefined' && App.current && App.current() !== 'home') { exit(); return false; }   // (not to Home: stopped)
        return true;
    }
    function fromBehind() {
        if (!S.behind) { return; }
        S.behind = false; behindLook(false);
        U.byId('app').className = 'hidden';
        showOSD(false);   // (shown a moment, then gone, as after any key)
    }
    // A key while it plays behind the menus: true when it's the player's.
    function behindKey(action) {
        if (!S.behind) { return false; }
        if (S.pip) { if (action === 'STOP') { exit(); return true; } return false; }   // (a preview: its page's keys, ■ stops it)
        if (action === 'PLAY' || action === 'PLAYPAUSE') { fromBehind(); return true; }
        if (action === 'STOP') { exit(); return true; }
        if (action === 'PAUSE') { fromBehind(); P.handleKey('PAUSE'); return true; }
        if (action === 'CHUP' || action === 'CHDOWN') {
            if (S.ctx && S.ctx.zap) { _stayBehind = Date.now() + 20000; S.ctx.zap(action === 'CHUP' ? 1 : -1); }
            return true;
        }
        return false;
    }

    function exit() {
        if (!S.active) { return; }
        if (S.pip) { pipClosed(_pipFailed); }
        _pipFailed = false;
        if (typeof Second !== 'undefined') { Second.close(); }   // (the small picture's channel: with the big one; full screen or not)
        stopLiveLook(); stopFileLook(); stopAddrLook();
        if (U.crumb) { U.crumb('player closed'); }
        if (P.sleepClear) { P.sleepClear(); }   // (the sleep timer: this playback's)
        jumpPlace();
        saveProgress();
        jfTell('stop');
        // Record partial progress to Trakt (unfinished VOD) so it shows in Continue Watching. Past
        // 85% (Trakt connected): finished, Trakt's way (it marks it watched), and here as at the credits.
        if (!S.isLive && !_creditsHandled && S.ctx && !notStarted() && !S.ctx.trailer && !S.ctx.private && !isNotice() && S.cur > 60 && typeof Trakt !== 'undefined' && Trakt.onProgress) {
            if (S.dur > 0 && S.cur / S.dur >= FINISHED_SHARE && Trakt.onStopped && Trakt.isConnected && Trakt.isConnected()) {
                _creditsHandled = true;
                markFinished(true);
                Trakt.onStopped(S.ctx.type, S.ctx.id, S.cur, S.dur, S.ctx.name);
            } else {
                Trakt.onProgress(S.ctx.type, S.ctx.id, S.cur, S.dur, S.ctx.name);
            }
        }
        S.active = false;
        if (S.behind) { S.behind = false; behindLook(false); }
        _bg = null;
        closeControls();
        screenSaver(true);
        _playToken++;   // invalidate AVPlay/HTML5 callbacks before stop/close emits any
        recoReset();
        if (_ticker) { clearInterval(_ticker); _ticker = null; }
        if (_liveTicker) { clearInterval(_liveTicker); _liveTicker = null; }
        if (_osdTimer) { clearTimeout(_osdTimer); _osdTimer = null; }
        hideOSD(); loneClock(false);
        closeSubs();
        if (useAV) {
            try { avplay.stop(); } catch (e) {}
            try { avplay.close(); } catch (e2) {}
            objEl.className = '';
        } else {
            shakaStop();
            try { S.videoEl.pause(); } catch (e3) {}
            S.videoEl.removeAttribute('src');
            try { S.videoEl.load(); } catch (e4) {}   // (src removed alone doesn't release the file: it stayed loaded, playable behind the menus)
            S.videoEl.className = '';
        }
        useAV = hasAV; P.useAV = hasAV;   // (the next playback the TV's player's, unless it's ClearKey too)
        document.body.style.background = '';
        U.byId('app').className = '';
        spinner(false);
        // finished: this playback reached the credits/end (and so marked the item watched)
        var cb = _onExit, finished = _creditsHandled; _onExit = null; S.ctx = null;
        if (cb) { cb({ finished: finished }); }
    }

    // ----- for the other parts (and js/player.js) -----
    P.isPreview = isPreview; P.init = init; P.isActive = isActive; P.inUse = inUse; P.isBehind = isBehind; P.toBehind = toBehind; P.fromBehind = fromBehind; P.behindKey = behindKey; P.showOSD = showOSD; P.hideOSD = hideOSD; P.osdHidden = osdHidden; P.renderOSD = renderOSD; P.play = play; P.playLinked = playLinked; P.replaceSource = replaceSource;
    P.updateHint = updateHint; P.startAV = function (url, settle) { picked(); startAV(url, settle); }; P.startHTML5 = function (url) { picked(); startHTML5(url); };
    P.handleCredits = handleCredits; P.isPaused = isPaused; P.play_ = play_; P.pause_ = pause_; P.toLive = toLive; P.liveLagMs = liveLagMs;
    P.sponsorHighlight = sponsorHighlight;
    P.chapters = chapters; P.chapterAt = chapterAt; P.chapterLabel = chapterLabel;
    P.openingSkipped = openingSkipped; P.seekTo = seekTo; P.doAVSeek = doAVSeek; P.seekBy = seekBy; P.exit = exit; P.isNotice = isNotice;
    P.reload = function () { if (S.active && S.ctx) { _hold = false; reopen(S.isLive ? U.t('Reloading the channel…') : U.t('Reloading…')); } };   // (the menu's Reload)
})(PlayerParts);
