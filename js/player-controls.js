/* Player, part 7 of 7 — the remote and what's on screen: keys, scrubbing, the quick-action
   bar, the menu, the skip prompt, stream info and picture mode.
   Parts share one namespace, PlayerParts (P): see js/player-core.js. */
(function (P) {
    'use strict';
    var S = P.S;
    var avplay = P.avplay;   // (P.useAV: the TV's player's playback or the page's, as it is now: see player-core's engineFor)

    // ----- from the other parts -----
    function exit() { return P.exit.apply(null, arguments); }   // core
    function handleCredits() { return P.handleCredits.apply(null, arguments); }   // core
    function isPaused() { return P.isPaused.apply(null, arguments); }   // core
    function pause_() { return P.pause_.apply(null, arguments); }   // core
    function play_() { return P.play_.apply(null, arguments); }   // core
    function renderOSD() { return P.renderOSD.apply(null, arguments); }   // core
    function seekBy() { return P.seekBy.apply(null, arguments); }   // core
    function seekTo() { return P.seekTo.apply(null, arguments); }   // core
    function showOSD() { return P.showOSD.apply(null, arguments); }   // core
    function hideOSD() { return P.hideOSD.apply(null, arguments); }   // core
    function osdHidden() { return P.osdHidden.apply(null, arguments); }   // core
    function aspectDef() { return P.aspectDef.apply(null, arguments); }   // store
    function playerCfg() { return P.playerCfg.apply(null, arguments); }   // store
    function setPlayerCfg() { return P.setPlayerCfg.apply(null, arguments); }   // store
    function infoLang() { return P.infoLang.apply(null, arguments); }   // lang
    function trackInfo() { return P.trackInfo.apply(null, arguments); }   // lang
    function hasQualities() { return P.hasQualities.apply(null, arguments); }   // quality
    function qualityUnread() { return P.qualityUnread ? P.qualityUnread() : false; }   // quality
    function qualityCount() { return P.qualityCount.apply(null, arguments); }   // quality
    function qualityLabel() { return P.qualityLabel.apply(null, arguments); }   // quality
    function qualityMenu() { return P.qualityMenu.apply(null, arguments); }   // quality
    function switchSource() { return P.switchSource.apply(null, arguments); }   // quality
    function subConfigMenu() { return P.subConfigMenu.apply(null, arguments); }   // subs
    function langMenu() { return P.langMenu.apply(null, arguments); }   // subs
    function subtitleSummary() { return P.subtitleSummary.apply(null, arguments); }   // subs
    function audioMenu() { return P.audioMenu.apply(null, arguments); }   // audio
    function getAudioTracks() { return P.getAudioTracks.apply(null, arguments); }   // audio
    function hasYtLanguages() { return P.hasYtLanguages.apply(null, arguments); }   // quality
    function ytLanguageLabel() { return P.ytLanguageLabel.apply(null, arguments); }   // quality
    function ytLanguageMenu() { return P.ytLanguageMenu.apply(null, arguments); }   // quality
    function playLinked() { return P.playLinked.apply(null, arguments); }   // core
    function chapters() { return P.chapters.apply(null, arguments); }   // core
    function chapterAt() { return P.chapterAt.apply(null, arguments); }   // core
    function sponsorHighlight() { return P.sponsorHighlight.apply(null, arguments); }   // core

    // A list position moved past either end comes round to the other (the quick bar, the
    // menu, Cast & more).
    function wrap(i, n) { return n ? ((i % n) + n) % n : 0; }

    var _menuOpen = false;
    var _barOpen = false;
    var _barIdx = 0;
    var _skip = null;        // active skip prompt {type, buttons, idx, timer}
    var _segShown = {};      // which segment prompts already shown this playback

    function menuOpen() { return _menuOpen; }
    function scrubbing() { return !!_scrub; }
    function skipShown(type) { return !!_segShown[type]; }

    // A new playback: nothing open, no skip prompt shown yet.
    function resetControls() {
        _menuOpen = false; _barOpen = false; _segShown = {}; _backAt = 0;
        if (_barTimer) { clearTimeout(_barTimer); _barTimer = null; }
        closeCast(true);
        resetYtLinks();
        endScrub();
        hideSkip();
        closeChannels(true);
        S.subMenuEl.className = 'hidden';
        S.barEl.className = 'hidden';
    }
    // Playback stopped: everything closed (without bringing the progress bar back up).
    function closeControls() {
        closeCast(true);
        closeEpisodes(true);
        resetYtLinks();
        endScrub();
        streamInfoOff();
        S.subMenuEl.className = 'hidden'; _menuOpen = false; _menuStack = [];
        S.barEl.className = 'hidden'; _barOpen = false;
        if (_barTimer) { clearTimeout(_barTimer); _barTimer = null; }
        hideSkip();
        closeChannels(true);
    }

    // ---------- skip prompt ----------
    function showSkip(type, seg) {
        _segShown[type] = true;
        var buttons = [];
        if (type === 'sb') {   // (SponsorBlock: "Skip Sponsor")
            buttons.push({ label: seg.label + '  ▸', run: function () { seekTo(seg.end); hideSkip(); } });
        } else if (type === 'intro' || type === 'recap' || type === 'preview') {
            var base = type === 'intro' ? U.t('Skip Intro') : type === 'recap' ? U.t('Skip Recap') : U.t('Skip Preview');
            buttons.push({ label: base, run: function () { if (seg.end != null) { seekTo(seg.end); } hideSkip(); } });
            // Skipping on its own (Settings › Playback › Skipping): a countdown in video time (it
            // waits while paused), and Cancel; see skipTick.
            var auto = autoSkipSecs();
            if (auto && seg.end != null) {
                buttons[0].label = base + ' · ' + auto;
                buttons.push({ label: U.t('Cancel'), run: function () { hideSkip(); } });
                _skip = { type: type, buttons: buttons, idx: 0, timer: null, countdown: { secs: auto, from: S.cur, seg: seg, base: base } };
                renderSkip();
                return;
            }
        } else { // credits
            var goOn = function () {
                handleCredits();
                hideSkip();
                if (S.ctx.nextEpisode && S.ctx.playNext) { S.ctx.playNext(); } else { exit(); }
            };
            buttons.push({ label: S.ctx.nextEpisode ? U.t('Skip Credits → Next') : U.t('Skip Credits'), run: goOn });
            buttons.push({ label: U.t('Watch Credits'), run: function () { hideSkip(); } });
            // The next episode on its own (Settings › Playback › Skipping): a countdown in video
            // time, as the intro's; Watch Credits stays. Without a next episode: the prompt.
            var next = autoNextSecs();
            if (next && S.ctx.nextEpisode && S.ctx.playNext) {
                buttons[0].label = U.t('Next episode') + ' · ' + next;
                _skip = { type: type, buttons: buttons, idx: 0, timer: null, countdown: { secs: next, from: S.cur, base: U.t('Next episode'), run: goOn } };
                renderSkip();
                return;
            }
        }
        _skip = { type: type, buttons: buttons, idx: 0, timer: null };
        renderSkip();
        // auto-hide after a few seconds
        _skip.timer = setTimeout(hideSkip, 9000);
    }

    // Recaps and intros (player-core's openingSkip; from GingerJones' StremioK Fast, MIT):
    // [Skip Recap + Intro] [Skip Recap] — the first skips everything that follows on, the one
    // beside it just this part; one button when there's only this part. LEFT / RIGHT choose, OK
    // skips, BACK puts it away (back when you jump into a segment again). Skipping on its own
    // (Settings › Playback › Skipping) counts down on the first button.
    function showOpening(cur, end, both) {
        var here = cur.type === 'recap' ? U.t('Skip Recap') : U.t('Skip Intro');
        var buttons = [], target = end > cur.end + 0.5 ? end : cur.end;
        function jump(to) { return function () { hideSkip(); P.openingSkipped(to); seekTo(to); }; }
        if (target > cur.end) {
            buttons.push({ label: both ? U.t('Skip Recap + Intro') : U.t('Skip All'), run: jump(target) });
            buttons.push({ label: here, run: jump(cur.end) });
        } else {
            buttons.push({ label: here, run: jump(cur.end) });
        }
        hideSkip();
        _segShown[cur.type] = true;
        var auto = autoSkipSecs();
        if (auto) {
            var base = buttons[0].label;
            buttons[0].label = base + ' · ' + auto;
            if (buttons.length === 1) { buttons.push({ label: U.t('Cancel'), run: function () { hideSkip(); } }); }
            _skip = { type: 'opening', buttons: buttons, idx: 0, timer: null, countdown: { secs: auto, from: S.cur, seg: { end: target }, base: base } };
            renderSkip();
            return;
        }
        var me = _skip = { type: 'opening', buttons: buttons, idx: 0, timer: null };
        me.timer = setTimeout(function () { if (_skip === me) { hideSkip(); } }, 10000);
        renderSkip();
    }
    function hideOpening() { if (_skip && _skip.type === 'opening') { hideSkip(); } }

    function autoNextSecs() {
        try { return (typeof Stremio !== 'undefined' && Stremio.getPrefs) ? (+Stremio.getPrefs().autoNext || 0) : 0; } catch (e) { return 0; }
    }
    function autoSkipSecs() {
        try { return (typeof Stremio !== 'undefined' && Stremio.getPrefs) ? (+Stremio.getPrefs().autoSkip || 0) : 0; } catch (e) { return 0; }
    }
    // A skip counting down (each time update): at zero, to the segment's end; once the segment
    // is over (watched through, or a seek past it), nothing more to skip.
    function skipTick() {
        var cd = _skip && _skip.countdown;
        if (!cd) { return; }
        if (cd.seg && S.cur >= cd.seg.end) { hideSkip(); return; }
        var left = Math.ceil(cd.secs - (S.cur - cd.from) - 0.001);
        if (left <= 0) {
            if (cd.run) { cd.run(); return; }   // (the next episode)
            if (_skip.type === 'opening') { P.openingSkipped(cd.seg.end); } seekTo(cd.seg.end); hideSkip(); return;
        }
        var label = cd.base + ' · ' + left;
        if (_skip.buttons[0].label !== label) { _skip.buttons[0].label = label; renderSkip(); }
    }

    function renderSkip() {
        if (!_skip) { return; }
        U.clear(S.skipEl);
        _skip.buttons.forEach(function (b, i) {
            S.skipEl.appendChild(U.el('div', 'skip-btn' + (i === _skip.idx ? ' sel' : ''), b.label));
        });
        S.skipEl.className = '';
    }

    function hideSkip() {
        if (_skip && _skip.timer) { clearTimeout(_skip.timer); }
        _skip = null;
        if (S.skipEl) { S.skipEl.className = 'hidden'; U.clear(S.skipEl); }
    }

    function skipKey(action) {
        if (!_skip) { return; }
        if (action === 'OK') { var b = _skip.buttons[_skip.idx]; if (b && b.run) { b.run(); } return; }
        if (action === 'LEFT') { _skip.idx = Math.max(0, _skip.idx - 1); renderSkip(); return; }
        if (action === 'RIGHT') { _skip.idx = Math.min(_skip.buttons.length - 1, _skip.idx + 1); renderSkip(); return; }
        if (action === 'BACK') { hideSkip(); return; }
    }

    // ---------- play / pause ----------
    function togglePlay() {
        if (isPaused()) { play_(); } else { pause_(); }
        showOSD(false);
        if (_barOpen) { renderBar(); barIdle(); }
    }

    // ---------- scrubbing (LEFT/RIGHT, FF/REW) ----------
    // Presses move a landing marker on the progress bar instead of seeking right away;
    // playback continues until the presses stop for SCRUB_COMMIT_MS (or OK), then one
    // seek jumps there. BACK cancels. Holding a direction speeds up: the base step,
    // then 30 s steps after 10 presses, then 60 s after 30. Reversing starts over. A
    // YouTube video's chapter start within half a step (at most 15 s) is landed on instead:
    // scrubbing past one stops there (and the next press goes on from it).
    var SCRUB_COMMIT_MS = 800, SNAP_MAX = 15;
    function seekStep() { return playerCfg().seek; }   // (Settings › Playback › Seeking & buffering: 5 / 10 / 15 / 30 s)
    var _scrub = null;   // { target, from, dir, presses, timer }

    function scrub(delta) {
        if (S.isLive) { showOSD(false); U.toast(U.t('Live — seeking unavailable'), 1500); return; }
        if (!_scrub) { var at = P.reopenPlace(); _scrub = { target: at, from: at, dir: 0, presses: 0, timer: null }; }
        var dir = delta > 0 ? 1 : -1;
        if (dir !== _scrub.dir) { _scrub.dir = dir; _scrub.presses = 0; }
        _scrub.presses++;
        var step = Math.abs(delta);
        if (_scrub.presses > 30) { step = Math.max(step, 60); } else if (_scrub.presses > 10) { step = Math.max(step, 30); }
        var maxT = S.dur ? Math.max(0, S.dur - 2) : 1e9;
        _scrub.target = snapToChapter(Math.max(0, Math.min(maxT, _scrub.target + dir * step)), Math.min(step / 2, SNAP_MAX), maxT);
        renderScrub();
        showOSD(true);   // keep the bar up while scrubbing
        if (_scrub.timer) { clearTimeout(_scrub.timer); }
        _scrub.timer = setTimeout(commitScrub, SCRUB_COMMIT_MS);
    }
    function snapToChapter(t, within, maxT) {
        var best = t, gap = within + 1;
        chapters().forEach(function (c) {
            var g = Math.abs(c.t - t);
            if (g <= within && g < gap && c.t <= maxT) { best = c.t; gap = g; }
        });
        return best;
    }
    function endScrub() {
        if (!_scrub) { return null; }
        if (_scrub.timer) { clearTimeout(_scrub.timer); }
        var t = _scrub.target;
        _scrub = null;
        renderScrub();
        return t;
    }
    function commitScrub() {
        var t = endScrub();
        if (t !== null && S.active) { seekTo(t); }
    }
    function cancelScrub() {
        if (endScrub() === null) { return false; }
        renderOSD(); showOSD(false);
        return true;
    }
    function renderScrub() {
        var mark = U.byId('osd-scrub'), range = U.byId('osd-scrub-range'), tip = U.byId('osd-scrub-time');
        if (!mark || !range || !tip) { return; }
        if (!_scrub || !(S.dur > 0)) { mark.className = 'hidden'; range.className = 'hidden'; scrubPicture(null); return; }
        var pT = _scrub.target / S.dur * 100, pC = Math.min(100, P.placeNow() / S.dur * 100);
        mark.className = pT < 8 ? 'edge-l' : (pT > 92 ? 'edge-r' : '');
        mark.style.left = pT + '%';
        range.className = '';
        range.style.left = Math.min(pT, pC) + '%';
        range.style.width = Math.abs(pT - pC) + '%';
        var d = _scrub.target - _scrub.from;   // how far this scrub jumps
        var ci = chapterAt(_scrub.target), ch = ci >= 0 ? chapters()[ci].title : '';   // (the chapter it lands in)
        if (ch.length > 40) { ch = ch.slice(0, 39) + '…'; }
        tip.textContent = U.fmtTime(_scrub.target) + '   ' + (d < 0 ? '−' : '+') + U.fmtTime(Math.abs(d)) + (ch ? '   ·   ' + ch : '');
        scrubPicture(_scrub.target);
    }
    // A Jellyfin file's seek picture above the marker (its trickplay: a tile of 10 × 10, the one
    // under the marker shown by moving the tile behind a 320-wide window).
    var _picTile = '', _picAhead = [];
    function scrubPicture(sec) {
        var pic = U.byId('osd-scrub-pic'), jf = S.ctx && S.ctx.stream && S.ctx.stream._jf;
        var at = (sec != null && jf && jf.tp && typeof Jellyfin !== 'undefined' && Jellyfin.trickplayAt) ? Jellyfin.trickplayAt(jf.tp, sec) : null;
        if (!pic) { return; }
        if (!at) { pic.className = 'hidden'; return; }
        var scale = 320 / at.w;
        pic.className = '';
        pic.style.width = '320px';
        pic.style.height = Math.round(at.h * scale) + 'px';
        if (_picTile !== at.url) { _picTile = at.url; pic.style.backgroundImage = 'url("' + at.url + '")'; }
        // (the tiles either side read ahead: moving into one shows it at once, not black first)
        var span = jf.tp.cols * jf.tp.rows * jf.tp.every / 1000;
        [sec - span, sec + span].forEach(function (t) {
            var near = t >= 0 ? Jellyfin.trickplayAt(jf.tp, t) : null;
            if (!near || typeof Image === 'undefined' || _picAhead.some(function (im) { return im.__url === near.url; })) { return; }
            var im = new Image();
            im.__url = near.url;
            im.src = near.url;
            _picAhead.push(im);
            if (_picAhead.length > 4) { _picAhead.shift(); }   // (kept: the last few, so they stay decoded)
        });
        pic.style.backgroundSize = Math.round(at.cols * at.w * scale) + 'px ' + Math.round(at.rows * at.h * scale) + 'px';
        pic.style.backgroundPosition = '-' + Math.round(at.x * scale) + 'px -' + Math.round(at.y * scale) + 'px';
    }

    // ---------- in-player menu (stack of levels) ----------
    var _menuStack = [];

    function topMenu() { return _menuStack[_menuStack.length - 1]; }

    function openMenu(first) {   // (the menu, or one of its lists on its own: Chapters, from the bar)
        _menuOpen = true;
        _menuStack = [first || rootMenu()];
        renderMenu();
        S.subMenuEl.className = '';
        showOSD(true);
    }
    function closeMenu() {
        _menuOpen = false; _menuStack = [];
        S.subMenuEl.className = 'hidden';
        showOSD(false);
    }
    function pushMenu(desc) { _menuStack.push(desc); renderMenu(); }
    // Backing out to a level that depends on state (e.g. Subtitles, after picking a
    // track) rebuilds it, keeping the highlighted row.
    function popMenu() {
        _menuStack.pop();
        if (!_menuStack.length) { closeMenu(); return; }
        var top = topMenu();
        if (top.rebuild) {
            var fresh = top.rebuild();
            fresh.idx = Math.min(top.idx, fresh.items.length - 1);
            fresh.color = top.color;   // (opened by a colored key: still that one's)
            _menuStack[_menuStack.length - 1] = fresh;
        }
        renderMenu();
    }
    function replaceTop(desc) { _menuStack[_menuStack.length - 1] = desc; renderMenu(); }

    function renderMenu() {
        var m = topMenu();
        U.clear(S.subMenuEl);
        S.subMenuEl.style.width = m.wide ? '820px' : '';   // (sources: wider, each on three lines)
        S.subMenuEl.appendChild(U.el('div', 'sm-title', m.title));
        if (m.node) { S.subMenuEl.appendChild(m.node); }   // (Continue on phone: its QR)
        var list = U.el('div', 'sm-list');
        // (the one chosen: ✓ in a fixed space before its name, so a long name cut short still shows
        // it — in a menu with a choice in it, every name starts at the same place. Written after the
        // name, "Name  ✓" as before, and shown first by the style: sm-ticks)
        var ticks = m.items.some(function (it) { return it.sel; });
        m.items.forEach(function (it, i) {
            var node = U.el('div', 'sm-item' + (m.wide ? ' sm-tall' : '') + (ticks ? ' sm-ticked' : '') + (i === m.idx ? ' sel' : ''));   // (sm-ticked: its second line under the name, past the ✓'s space)
            if (!ticks) { node.appendChild(U.el('div', 'sm-main', it.label)); }
            else {
                var main = U.el('div', 'sm-main sm-ticks');
                main.appendChild(U.el('span', 'sm-name', it.label));
                main.appendChild(U.el('span', 'sm-tick', it.sel ? '  ✓' : ''));
                node.appendChild(main);
            }
            if (it.detail) { node.appendChild(U.el('div', 'sm-detail', it.detail)); }
            list.appendChild(node);
        });
        S.subMenuEl.appendChild(list);
        var sel = list.children[m.idx];
        if (sel && sel.scrollIntoView) { try { sel.scrollIntoView(false); } catch (e) {} }
    }

    // ---------- contextual quick-action bar (UP) ----------
    function barButtons() {
        // Glyphs kept to the old Geometric-Shapes/Arrows blocks — the media-control
        // symbols (⏵ ⏸ ⏮ ⏭ ⤶) don't render on Tizen 3.0's fonts.
        var b = [{ label: isPaused() ? U.t('▶ Play') : U.t('‖ Pause'), run: togglePlay }];
        if (!S.isLive) { b.push({ label: U.t('↺ Restart'), run: function () { seekTo(0); closeBar(); } }); }
        if (canChannels()) { b.push({ label: U.t('≡ Channels'), run: function () { closeBar(); openChannels(); } }); }
        if (chapters().length) { b.push({ label: U.t('≡ Chapters'), run: function () { closeBar(); openMenu(chaptersMenu()); } }); }
        var hl = sponsorHighlight();
        if (hl !== null && !S.isLive) { b.push({ label: U.t('◆ Highlight'), run: function () { closeBar(); seekTo(hl); } }); }
        if (S.ctx.hasPrev) { b.push({ label: U.t('◀◀ Previous'), run: function () { closeBar(); S.ctx.playPrev(); } }); }
        if (S.ctx.hasNext) { b.push({ label: U.t('▶▶ Next'), run: function () { closeBar(); S.ctx.playNext(); } }); }
        if (S.ctx.episodes) { b.push({ label: U.t('≡ Episodes'), run: function () { closeBar(); openEpisodes(); } }); }
        if (castTitle()) { b.push({ label: U.t('ⓘ Cast & more'), run: function () { closeBar(); openCast(); } }); }
        // continue on phone (its QR, in the menu's panel), and private viewing from now on
        if (phoneLink()) { b.push({ label: U.t('▣ Phone'), run: function () { closeBar(); openMenu(phoneMenu()); } }); }
        if (canDownload()) { b.push({ label: U.t('⬇ Download'), run: function () { closeBar(); downloadPlaying(); } }); }
        if (!S.ctx.trailer && !S.isLive) {
            var priv = !!S.ctx.private;
            b.push({ label: '◐ ' + U.t('Private:') + ' ' + (priv ? U.t('On') : U.t('Off')), run: function () {
                P.setPrivate(!priv);
                U.toast(!priv ? U.t('Private viewing: not tracked from now on') : U.t('Private viewing off: tracked again'), 2500);
                closeBar();
            } });
        }
        b.push({ label: U.t('← Back'), run: function () { exit(); } });   // stop playback, return to the previous page
        return b;
    }
    // The bar closes by itself after BAR_IDLE_MS without a key on it (Cast & more doesn't).
    var BAR_IDLE_MS = 5000, _barTimer = null;
    function barIdle() {
        if (_barTimer) { clearTimeout(_barTimer); }
        _barTimer = setTimeout(function () { _barTimer = null; if (_barOpen) { closeBar(); } }, BAR_IDLE_MS);
    }
    function openBar() {
        _barOpen = true; _barIdx = 0;
        renderBar();
        showOSD(true);
        barIdle();
    }
    function closeBar() {
        if (_barTimer) { clearTimeout(_barTimer); _barTimer = null; }
        _barOpen = false;
        S.barEl.className = 'hidden';
        showOSD(false);
    }
    function renderBar() {
        var b = barButtons();
        if (_barIdx >= b.length) { _barIdx = b.length - 1; }
        U.clear(S.barEl);
        b.forEach(function (it, i) {
            S.barEl.appendChild(U.el('div', 'pb-btn' + (i === _barIdx ? ' sel' : ''), it.label));
        });
        S.barEl.className = '';
        // (more buttons than fit, as under a zoom: the one picked kept in view, centered where it can be)
        var bar = S.barEl, sel = bar.children[_barIdx];
        if (sel && bar.scrollWidth > bar.clientWidth + 1) {
            bar.scrollLeft = Math.max(0, Math.min(bar.scrollWidth - bar.clientWidth, sel.offsetLeft - (bar.clientWidth - sel.offsetWidth) / 2));
        } else { bar.scrollLeft = 0; }
    }
    function barKey(action) {
        var b = barButtons();
        barIdle();   // (a key on it: another 5 s)
        if (action === 'LEFT' || action === 'RIGHT') { _barIdx = wrap(_barIdx + (action === 'LEFT' ? -1 : 1), b.length); renderBar(); return; }   // (past either end: round to the other)
        if (action === 'OK') { var it = b[_barIdx]; if (it && it.run) { it.run(); } return; }
        if (action === 'UP' || action === 'BACK') { closeBar(); return; }
        if (action === 'DOWN') { closeBar(); openMenu(); return; }
    }

    // ---------- cast & more (quick bar) ----------
    // Who's in what's playing (TMDB, with a key in Settings › Content › Integrations; for an
    // episode, that episode's), on a see-through strip over the video, which keeps playing. Levels, one at a time: a
    // title's cast & more -> OK on a person: their movies and series (best known first) -> OK on one: its cast
    // & crew -> … BACK goes up a level (from the first, closes it); UP / DOWN close it.
    // LEFT / RIGHT look through a level (round past either end); each level keeps its place.
    var _cast = null;        // { el, head, strip, levels: [level] } while it's open
    // level: { kind: 'cast' | 'works', name, load: fn -> Promise of items, items (null while
    // loading), note, idx }
    var CAST_W = 196;        // a card and the gap after it (px)
    var CAST_SIDES = 120;    // the strip's padding, both sides (#cast-strip in style.css)
    var CAST_DEPTH = 30;     // levels kept (the oldest go first)
    function castTitle() {
        var c = S.ctx, id = c && (c.parent || c.id);
        if (!c || S.isLive || (c.type !== 'movie' && c.type !== 'series') || !/^tt\d+$/.test('' + (id || ''))) { return null; }
        if (typeof Stremio === 'undefined' || !Stremio.hasTmdb || !Stremio.hasTmdb() || !Stremio.tmdbTitleExtras) { return null; }
        var ep = c.type === 'series' ? ('' + (c.id || '')).match(/^tt\d+:(\d+):(\d+)$/) : null;   // watching an episode
        return { type: c.type, id: id, season: ep ? +ep[1] : null, episode: ep ? +ep[2] : null };
    }
    function castLevel(name, load) { return { kind: 'cast', name: name, load: load, items: null, note: '', idx: 0 }; }
    function openCast() {
        var t = castTitle();
        if (!t) { return; }
        closeEpisodes(true);
        var el = U.byId('cast-strip');
        if (!el) { el = U.el('div', 'hidden'); el.id = 'cast-strip'; document.body.appendChild(el); }
        U.clear(el);
        var head = U.el('div', 'cs-head');
        var strip = U.el('div', 'cs-strip');
        el.appendChild(head);
        el.appendChild(strip);
        el.className = '';
        _cast = { el: el, head: head, strip: strip, levels: [] };
        // an episode: its own cast & more (guest stars, its director and writers); else the title's
        var name = '' + (S.ctx.name || '');
        pushCast(castLevel(name, t.episode !== null && Stremio.tmdbEpisodeCast
            ? function () { return Stremio.tmdbEpisodeCast(t.id, t.season, t.episode); }
            : function () { return Stremio.tmdbTitleExtras(t.type, t.id).then(castOf); }));
        showOSD(true);
    }
    function castOf(x) { return (x && x.cast) || []; }
    // A person's movies and series together, the most rated on TMDB first (what they're
    // known for; see Stremio.tmdbPerson).
    function worksOf(p) {
        var all = ((p && p.movies) || []).concat((p && p.series) || []);
        all.sort(function (a, b) { return ((b.votes || 0) - (a.votes || 0)) || ((b.popularity || 0) - (a.popularity || 0)) || ((b.year || '') > (a.year || '') ? 1 : (b.year || '') < (a.year || '') ? -1 : 0); });
        return all;
    }
    function pushCast(level) {
        var me = _cast;
        me.levels.push(level);
        if (me.levels.length > CAST_DEPTH) { me.levels.shift(); }
        drawCast();
        level.load().then(function (items) {
            level.items = items || [];
            if (!level.items.length) { level.note = level.kind === 'cast' ? U.t('TMDB has no cast for this title.') : U.t('TMDB has no movies or series for them.'); }
            if (_cast === me && topCast() === level) { drawCast(); }
        }, function () {
            level.items = []; level.note = U.t('Couldn\'t reach TMDB.');
            if (_cast === me && topCast() === level) { drawCast(); }
        });
    }
    function topCast() { return _cast ? _cast.levels[_cast.levels.length - 1] : null; }
    function castCard(level, it) {
        var card = U.el('div', 'cs-card');
        var pic = U.cardImage(level.kind === 'cast' ? it.photo : it.poster, level.kind === 'cast' ? 'cast' : 'poster');
        if (pic) {
            var img = U.el('img', 'cs-photo');
            img.onerror = function () { img.style.visibility = 'hidden'; };
            card.appendChild(img);
            U.deferImage(img, pic);
        } else {
            card.appendChild(U.el('div', 'cs-photo cs-none', (it.name || '?').charAt(0)));
        }
        card.appendChild(U.el('div', 'cs-name', it.name || ''));
        var sub = level.kind === 'cast' ? (it.character || '') : [it.kind === 'tv' ? U.t('Series') : U.t('Movie'), it.year].filter(Boolean).join(' · ');
        if (sub) {
            var role = U.el('div', 'cs-role', sub);
            if (level.kind !== 'cast' && it.role) { role.appendChild(U.el('div', 'cs-as', it.role)); }   // (the character they played, or their job)
            card.appendChild(role);
        }
        return card;
    }
    // The whole level: where you are (the path, its last three steps), what OK / BACK do, the strip.
    function drawCast() {
        var lv = topCast();
        if (!lv) { return; }
        U.clear(_cast.head);
        var path = _cast.levels.map(function (l) { return l.name + '  ·  ' + (l.kind === 'cast' ? U.t('cast & more') : U.t('movies & series')); });
        _cast.head.appendChild(U.el('div', 'cs-title', (path.length > 3 ? '…  ›  ' : '') + path.slice(-3).join('   ›   ')));
        var deeper = lv.kind === 'cast' ? U.t('OK: their movies & series') : U.t('OK: its cast & more     Hold OK: more');
        _cast.head.appendChild(U.el('div', 'cs-hint', deeper + '     ' + (_cast.levels.length > 1 ? U.t('BACK: up a level') : U.t('BACK: close'))));
        U.clear(_cast.strip);
        _cast.strip.style.marginLeft = '0px';
        if (!lv.items) { _cast.strip.appendChild(U.el('div', 'cs-note', U.t('Loading…'))); return; }
        if (!lv.items.length) { _cast.strip.appendChild(U.el('div', 'cs-note', lv.note)); return; }
        lv.items.forEach(function (it) { _cast.strip.appendChild(castCard(lv, it)); });
        renderCast();
    }
    function renderCast() {
        var lv = topCast();
        if (!lv || !lv.items) { return; }
        var cards = _cast.strip.children, n = lv.items.length;
        for (var i = 0; i < cards.length; i++) { cards[i].className = 'cs-card' + (i === lv.idx ? ' sel' : ''); }
        // keep the selected card in view: centered, not past either end. In the page's pixels: 1800
        // of room, less under a zoom (the page is 1920 / zoom wide, scaled up: see U.setZoom)
        var view = Math.ceil(1920 / U.zoom()) - CAST_SIDES, total = n * CAST_W;
        var off = Math.max(0, Math.min(total - view, lv.idx * CAST_W - (view - CAST_W) / 2));
        _cast.strip.style.marginLeft = (total > view ? -Math.round(off) : 0) + 'px';
    }
    // A movie or series in Cast & more, held OK: the poster menu (view-core's titleActions) in the
    // player's own menu, on the title by its IMDb id. Continue Watching and watched marks right
    // away (playing on); Details stops playing (its place kept) and opens its page.
    function castTitleMenu(it) {
        var V = typeof ViewParts !== 'undefined' ? ViewParts : null;
        if (!V || !V.titleActions || !Stremio.tmdbImdbId) { return; }
        var type = it.kind === 'tv' ? 'series' : 'movie', name = it.name || '', me = _cast;
        Stremio.tmdbImdbId(it.kind, it.tmdbId).then(function (imdb) {
            if (!imdb) { U.toast(U.t('“{name}” has no IMDb id, so the addons can\'t open it.', { name: name }), 3500); return null; }
            var meta = { id: imdb, type: type, name: name, poster: it.poster };
            return V.titleActions(meta, type).then(function (act) {
                if (_cast !== me || !S.active) { return; }   // (the strip closed, or playback ended, meanwhile)
                // (Details last: the one that stops what's playing)
                var opts = act.items.filter(function (o) { return o[0] !== 'details'; }).concat(act.items.filter(function (o) { return o[0] === 'details'; }));
                openMenu({ title: name, idx: 0, items: opts.map(function (o) {
                    return { label: o[0] === 'details' ? U.t('Details (stops playing)') : o[1], run: function () {
                        closeMenu();
                        if (o[0] === 'details') { exit(); App.openDetail(type, imdb, meta); return; }
                        act.run(o[0]);
                    } };
                }) });
            });
        }, function () { U.toast(U.t('Couldn\'t reach TMDB.')); });
    }
    // ---------- ≡ Episodes: the series' episodes over the video (quick bar) ----------
    // The season playing, its episodes as cards (picture, code and title, ✓ or how far in, when one
    // not out yet airs), opened on the one playing; LEFT / RIGHT the episode, UP / DOWN the season,
    // OK plays it where you left it (as Continue Watching), hold OK: from the start, or marked
    // watched / unwatched. In the Cast & more strip's place, moved the same way. Pictures only
    // for the cards near the one picked (EPS_NEAR), each the first of its choices that loads:
    // the addon's, TMDB's (with a key), Cinemeta's.
    var EPS_W = 312, EPS_NEAR = 6;   // a card and the gap after it (px); cards each side with their picture
    var _eps = null;   // { el, head, strip, src (ctx.episodes), seasons, s, idx, stills: { season: map } }
    function openEpisodes() {
        var src = S.ctx && S.ctx.episodes;
        if (!src) { return; }
        closeCast(true);
        var el = U.byId('cast-strip');
        if (!el) { el = U.el('div', 'hidden'); el.id = 'cast-strip'; document.body.appendChild(el); }
        U.clear(el);
        var head = U.el('div', 'cs-head'), strip = U.el('div', 'cs-strip eps-strip');
        el.appendChild(head); el.appendChild(strip);
        el.className = 'eps';
        var seasons = src.seasons(), s = 0, idx = 0;
        seasons.forEach(function (sn, i) { sn.eps.forEach(function (e, k) { if (e.id === src.current) { s = i; idx = k; } }); });
        _eps = { el: el, head: head, strip: strip, src: src, seasons: seasons, s: s, idx: idx, stills: {} };
        drawEpisodes();
        showOSD(true);
    }
    function epsSeason() { return _eps.seasons[_eps.s]; }
    function drawEpisodes() {
        var e = _eps, sn = epsSeason(), me = e;
        if (!sn) { return; }
        U.clear(e.head);
        e.head.appendChild(U.el('div', 'cs-title', (S.ctx.name || '').replace(/\s+S\d+E\d+\s*$/, '') + '  ·  ' + sn.name + (e.seasons.length > 1 ? '   (' + (e.s + 1) + ' / ' + e.seasons.length + ')' : '')));
        e.head.appendChild(U.el('div', 'cs-hint', U.t('◀ ▶ episode   ▲ ▼ season   OK: play   Hold OK: more   BACK: close')));
        U.clear(e.strip);
        e.strip.style.marginLeft = '0px';
        sn.eps.forEach(function (ep) { e.strip.appendChild(episodeCard(ep)); });
        renderEpisodes();
        // (TMDB's pictures, with a key, for this season: tried before Cinemeta's, as on the title page)
        if (e.stills[sn.n] === undefined && !e.src.stills) { e.stills[sn.n] = {}; renderEpisodes(); }
        if (e.stills[sn.n] === undefined && e.src.stills) {
            e.stills[sn.n] = null;
            e.src.stills(sn.n).then(function (map) {
                e.stills[sn.n] = map || {};
                if (_eps === me && epsSeason() === sn) { renderEpisodes(); }   // (the pictures, now: they waited for TMDB's answer)
            }, function () { e.stills[sn.n] = {}; if (_eps === me && epsSeason() === sn) { renderEpisodes(); } });
        }
    }
    function episodeCard(ep) {
        var card = U.el('div', 'cs-card eps-card' + (ep.airs ? ' eps-unaired' : ''));
        var pic = U.el('div', 'eps-pic' + (ep.blur ? ' spoiler' : ''));
        card.appendChild(pic);
        if (ep.watched) { pic.appendChild(U.el('div', 'eps-tick', '✓')); }
        if (ep.progress > 0) { var bar = U.el('div', 'eps-prog'); bar.style.width = Math.round(ep.progress * 100) + '%'; pic.appendChild(bar); }
        if (ep.id === _eps.src.current) { pic.appendChild(U.el('div', 'eps-now', U.t('▶ Playing'))); }
        card.appendChild(U.el('div', 'cs-name', ep.code + (ep.title ? '  ·  ' + ep.title : '')));
        if (ep.airs) { card.appendChild(U.el('div', 'cs-role', U.t('Airs {when}', { when: U.dayLabel(ep.airs) }))); }
        card.__ep = ep; card.__pic = pic;
        return card;
    }
    // A card's picture: the next of its choices, once it's near the one picked (and TMDB has
    // answered for its season: its still comes before Cinemeta's).
    function episodePicture(card) {
        var ep = card.__ep;
        if (card.__tried === undefined) {
            var tm = (_eps.stills[epsSeason().n] || {})[ep.episode];
            card.__tried = 0; card.__thumbs = [ep.own, tm, ep.cinemeta].filter(Boolean);
        }
        while (card.__tried < card.__thumbs.length) {
            var src = U.cardImage(card.__thumbs[card.__tried++], 'still');
            if (!src) { continue; }
            card.__pic.__bgFail = function () { episodePicture(card); };
            U.deferBg(card.__pic, src);
            return;
        }
    }
    function renderEpisodes() {
        var e = _eps, cards = e.strip.children, n = cards.length;
        for (var i = 0; i < n; i++) {
            cards[i].className = 'cs-card eps-card' + (cards[i].__ep.airs ? ' eps-unaired' : '') + (i === e.idx ? ' sel' : '');
            if (Math.abs(i - e.idx) <= EPS_NEAR && cards[i].__tried === undefined && e.stills[epsSeason().n]) { episodePicture(cards[i]); }
        }
        var view = Math.ceil(1920 / U.zoom()) - CAST_SIDES, total = n * EPS_W;
        var off = Math.max(0, Math.min(total - view, e.idx * EPS_W - (view - EPS_W) / 2));
        e.strip.style.marginLeft = (total > view ? -Math.round(off) : 0) + 'px';
    }
    function epsKey(action) {
        var e = _eps, sn = epsSeason(), n = sn ? sn.eps.length : 0;
        if (action === 'LEFT' || action === 'RIGHT') {
            var to = e.idx + (action === 'LEFT' ? -1 : 1);
            if (n && to >= n && e.s + 1 < e.seasons.length) { e.s++; e.idx = 0; drawEpisodes(); }   // (past a season's last: the next season's first, Nuvio's idea)
            else if (n && to < 0 && e.s > 0) { e.s--; e.idx = Math.max(0, epsSeason().eps.length - 1); drawEpisodes(); }   // (and back)
            else if (n) { e.idx = wrap(to, n); renderEpisodes(); }
            showOSD(true);
            return;
        }
        if (action === 'UP' || action === 'DOWN') {   // the season before / after, at the same place in it (as far as it goes)
            if (e.seasons.length > 1) { e.s = wrap(e.s + (action === 'UP' ? -1 : 1), e.seasons.length); e.idx = Math.min(e.idx, epsSeason().eps.length - 1); drawEpisodes(); }
            showOSD(true);
            return;
        }
        var ep = n ? sn.eps[e.idx] : null;
        if (action === 'OK') {
            if (!ep) { return; }
            if (ep.id === e.src.current) { closeEpisodes(); return; }   // (the one playing: back to it)
            var src = e.src;
            closeEpisodes(true);
            src.play(ep.id, false);
            return;
        }
        if (action === 'OK_LONG') {
            if (!ep) { return; }
            var items = [];
            if (ep.resumeAt > 5 && ep.id !== e.src.current) { items.push({ label: U.t('Resume at {at}', { at: U.fmtTime(ep.resumeAt) }), run: function () { var s0 = e.src; closeMenu(); closeEpisodes(true); s0.play(ep.id, false); } }); }
            items.push({ label: U.t('Play from the start'), run: function () { var s1 = e.src; closeMenu(); closeEpisodes(true); s1.play(ep.id, true); } });
            items.push({ label: ep.watched ? U.t('Mark unwatched') : U.t('Mark watched'), run: function () {
                Player.setWatched('series', ep.id, !ep.watched);
                ep.watched = !ep.watched; if (ep.watched) { ep.progress = 0; ep.resumeAt = 0; ep.blur = false; }
                closeMenu(); drawEpisodes();
            } });
            openMenu({ title: ep.code + (ep.title ? '  ·  ' + ep.title : ''), idx: 0, items: items });
            return;
        }
        closeEpisodes();
    }
    function closeEpisodes(quiet) {
        if (!_eps) { return; }
        _eps.el.className = 'hidden';
        U.clear(_eps.el);
        _eps = null;
        if (!quiet) { showOSD(false); }
    }

    function closeCast(quiet) {   // quiet: playback is stopping (the progress bar stays down)
        if (!_cast) { return; }
        _cast.el.className = 'hidden';
        U.clear(_cast.el);
        _cast = null;
        if (!quiet) { showOSD(false); }
    }
    function castKey(action) {
        var lv = topCast(), n = lv && lv.items ? lv.items.length : 0;
        if (action === 'LEFT' || action === 'RIGHT') {
            if (n) { lv.idx = wrap(lv.idx + (action === 'LEFT' ? -1 : 1), n); renderCast(); showOSD(true); }   // (round past either end)
            return;
        }
        if (action === 'OK_LONG') {   // a movie or series: the menu any poster has, over the video
            if (n && lv.kind !== 'cast') { castTitleMenu(lv.items[lv.idx]); }
            return;
        }
        if (action === 'OK') {
            if (!n) { return; }
            var it = lv.items[lv.idx];
            if (lv.kind === 'cast') {
                pushCast({ kind: 'works', name: it.name || '', items: null, note: '', idx: 0,
                    load: function () { return Stremio.tmdbPerson(it.id).then(worksOf); } });
            } else {
                pushCast(castLevel(it.name + (it.year ? ' (' + it.year + ')' : ''),
                    function () { return Stremio.tmdbExtrasById(it.kind, it.tmdbId).then(castOf); }));
            }
            showOSD(true);
            return;
        }
        if (action === 'BACK' && _cast.levels.length > 1) {   // up a level, where you were on it
            _cast.levels.pop();
            drawCast();
            showOSD(true);
            return;
        }
        closeCast();
    }

    // ---------- a YouTube video's links: end screen and cards ----------
    // From the service (S.ytInfo.links). At the end-screen time a strip shows the videos the
    // creator links to ("Up next on YouTube"), over the video, which keeps playing: UP to
    // choose (LEFT / RIGHT, OK plays it, BACK / UP / DOWN back), BACK hides it. A card is a
    // note in the corner for 8 s ("UP to watch"). A video opened from either plays in this
    // one's place (playLinked); stopping it goes back where this one was opened from.
    var _yl = null;          // the end-screen strip: { el, items, idx, active }
    var _ylHidden = false;   // hidden with BACK (this video)
    var _card = null;        // the card note: { el, link, timer }
    var _cardsShown = {};
    function resetYtLinks() {
        hideEnd(); hideCard();
        _ylHidden = false; _cardsShown = {};
    }
    function ytLinks(kind) { return ((S.ytInfo && S.ytInfo.links) || []).filter(function (l) { return l.kind === kind; }); }
    function ytLinksTick() {
        if (!S.active || S.isLive || !S.ytInfo) { return; }
        var ms = S.cur * 1000;
        ytLinks('card').forEach(function (l) {
            var k = l.id + '@' + l.startMs;
            if (!_cardsShown[k] && ms >= l.startMs && ms < l.startMs + 8000) { _cardsShown[k] = true; showCard(l); }
        });
        var ends = ytLinks('end');
        if (!ends.length) { return; }
        var from = Math.min.apply(null, ends.map(function (l) { return l.startMs; }));
        if (ms < from - 1000) { if (_yl && !_yl.active) { hideEnd(); } return; }   // (gone back before it: again when it comes)
        if (!_yl && !_ylHidden) { showEnd(ends); }
    }
    function linkCard(l) {
        var card = U.el('div', 'yl-card');
        var img = U.el('img', 'yl-thumb');
        img.onerror = function () { img.style.visibility = 'hidden'; };
        card.appendChild(img);
        U.deferImage(img, 'https://i.ytimg.com/vi/' + l.id + '/mqdefault.jpg');
        card.appendChild(U.el('div', 'yl-title', l.title || U.t('YouTube video')));
        return card;
    }
    function showEnd(items) {
        var el = U.byId('yt-links');
        if (!el) { el = U.el('div', 'hidden'); el.id = 'yt-links'; document.body.appendChild(el); }
        U.clear(el);
        var head = U.el('div', 'yl-head');
        head.appendChild(U.el('div', 'yl-heading', U.t('Up next on YouTube')));
        head.appendChild(U.el('div', 'yl-hint', U.t('UP: choose     BACK: hide')));
        el.appendChild(head);
        var row = U.el('div', 'yl-row');
        items.forEach(function (l) { row.appendChild(linkCard(l)); });
        el.appendChild(row);
        el.className = '';
        _yl = { el: el, row: row, head: head, items: items, idx: 0, active: false };
    }
    function renderEnd() {
        if (!_yl) { return; }
        var cards = _yl.row.children;
        for (var i = 0; i < cards.length; i++) { cards[i].className = 'yl-card' + (_yl.active && i === _yl.idx ? ' sel' : ''); }
        _yl.head.children[1].textContent = _yl.active ? U.t('OK: play     BACK: back') : U.t('UP: choose     BACK: hide');
    }
    function hideEnd() {
        if (!_yl) { return; }
        _yl.el.className = 'hidden';
        U.clear(_yl.el);
        _yl = null;
    }
    function showCard(l) {
        hideCard();
        var el = U.byId('yt-card');
        if (!el) { el = U.el('div', 'hidden'); el.id = 'yt-card'; document.body.appendChild(el); }
        U.clear(el);
        el.appendChild(U.el('div', 'yc-teaser', 'ⓘ  ' + (l.teaser || U.t('Watch'))));
        el.appendChild(U.el('div', 'yc-title', l.title || ''));
        el.appendChild(U.el('div', 'yc-hint', U.t('UP: watch')));
        el.className = '';
        var me = _card = { el: el, link: l, timer: setTimeout(function () { if (_card === me) { hideCard(); } }, 8000) };
    }
    function hideCard() {
        if (!_card) { return; }
        clearTimeout(_card.timer);
        _card.el.className = 'hidden';
        _card = null;
    }
    // Keys while one is up (none of the menus open). Returns true when it took the key.
    function ytLinksKey(action) {
        if (_yl && _yl.active) {
            var n = _yl.items.length;
            if (action === 'LEFT' || action === 'RIGHT') { _yl.idx = wrap(_yl.idx + (action === 'LEFT' ? -1 : 1), n); renderEnd(); return true; }
            if (action === 'OK') { var l = _yl.items[_yl.idx]; hideEnd(); playLinked(l); return true; }
            if (action === 'BACK' || action === 'UP' || action === 'DOWN') { _yl.active = false; renderEnd(); showOSD(false); return true; }
            return false;
        }
        if (_yl && action === 'UP') { _yl.active = true; _yl.idx = 0; renderEnd(); showOSD(true); return true; }
        if (_yl && action === 'BACK') { hideEnd(); _ylHidden = true; return true; }
        if (_card && action === 'UP') { var c = _card.link; hideCard(); playLinked(c); return true; }
        return false;
    }

    function rootMenu() {
        // Order per spec: Subtitles, Audio Track, Select Source, Playback
        var items = [];
        items.push({ label: U.t('Subtitles'), run: function () { pushMenu(subConfigMenu()); } });
        if (getAudioTracks().length > 1 || (S.mi && S.mi.audio && S.mi.audio.length > 1) || (P.liveSound && P.liveSound()) || (P.canDelay && P.canDelay()) || (P.dtsHidden && P.dtsHidden().length)) {   // (a live channel: its sound's choice too; one track: Audio delay; a DTS track the TV doesn't list; #53: the file's own tracks, while the TV hasn't listed them yet — opened again for another track, the Menu then left it out)
            items.push({ label: U.t('Audio track'), run: function () { pushMenu(audioMenu()); } });
        }
        if (hasYtLanguages()) {   // (a YouTube video with dubs: each is a stream of its own)
            items.push({ label: U.t('Audio language'), detail: ytLanguageLabel(), run: function () { pushMenu(ytLanguageMenu()); } });
        }
        if (S.ctx.streams && S.ctx.streams.length) {
            items.push({ label: U.t('Select source'), run: function () { pushMenu(sourceMenu()); } });
        }
        if (hasQualities()) {
            items.push({ label: U.t('Video quality'), detail: qualityLabel(), run: function () { pushMenu(qualityMenu()); } });
        } else if (qualityUnread()) {
            items.push({ label: U.t('Video quality'), detail: U.t('Auto: this stream’s qualities couldn’t be read'), run: function () { U.toast(U.t('This stream’s qualities couldn’t be read: it plays on Auto'), 4000); } });
        }
        if (chapters().length) {
            var ci = chapterAt(P.placeNow());
            items.push({ label: U.t('Chapters'), detail: ci >= 0 ? chapters()[ci].title : '', run: function () { pushMenu(chaptersMenu()); } });
        }
        if (!S.isLive) {
            items.push({ label: U.t('Playback'), run: function () { pushMenu(playbackMenu()); } });
            items.push({ label: U.t('Speed'), detail: P.speedName(P.speed()), run: function () { pushMenu(speedMenu()); } });
        }
        if (secondOk()) { items.push({ label: U.t('Second channel'), detail: Second.active() ? Second.name() : U.t('In a small picture'), run: function () { if (Second.active()) { pushMenu(secondMenu()); } else { closeMenu(); openChannels(true); } } }); }
        items.push({ label: U.t('Picture'), detail: pictureNow(), run: function () { pushMenu(pictureMenu()); } });
        if (P.liveFormat()) { items.push({ label: U.t('Format'), detail: P.liveFormat() === 'hls' ? 'HLS' : 'MPEG-TS', run: function () { pushMenu(formatMenu()); } }); }
        items.push({ label: streamInfoOn() ? U.t('Hide stream info') : U.t('Stream info'), run: function () { toggleStreamInfo(); closeMenu(); } });
        items.push({ label: U.t('Reload'), detail: S.isLive ? U.t('Open the channel again') : U.t('Open it again, where it is'), run: function () { closeMenu(); P.reload(); } });
        items.push({ label: U.t('Sleep timer'), detail: sleepLeft(), run: function () { pushMenu(sleepMenu()); } });
        return { title: U.t('Menu'), items: items, idx: 0 };
    }

    // ---- Sleep timer: playback stops after 30, 60 or 90 minutes (said, then the player closes);
    // for this playback session, cleared when the player closes ----
    var SLEEP_MINUTES = [30, 60, 90], _sleep = null;   // { at, timer }
    function sleepLeft() {
        if (!_sleep) { return U.t('Off'); }
        return U.t('{n} min left', { n: Math.max(1, Math.ceil((_sleep.at - Date.now()) / 60000)) });
    }
    function sleepClear() { if (_sleep) { clearTimeout(_sleep.timer); _sleep = null; } }
    function sleepSet(min) {
        sleepClear();
        if (!min) { return; }
        var at = Date.now() + min * 60000;
        _sleep = { at: at, timer: setTimeout(function () {
            _sleep = null;
            if (!S.active) { return; }
            U.toast(U.t('Sleep timer: playback stopped'), 5000);
            exit();
        }, min * 60000) };
    }
    function sleepMenu() {
        var items = [{ label: U.t('Off'), sel: !_sleep, run: function () { sleepSet(0); closeMenu(); U.toast(U.t('Sleep timer off'), 2000); } }];
        SLEEP_MINUTES.forEach(function (m) {
            items.push({ label: U.t('{n} minutes', { n: m }), run: function () { sleepSet(m); closeMenu(); U.toast(U.t('Sleep timer: playback stops in {n} minutes', { n: m }), 3000); } });
        });
        return { title: U.t('Sleep timer'), items: items, idx: 0 };
    }
    P.sleepClear = sleepClear;

    // Continue on phone: the link playing, or '' (a file on a USB drive: no link to give)…
    function streamLink() {
        var c = S.ctx;
        if (!c) { return ''; }
        if (c.yt) { return ('' + c.yt).replace(/[&?]t=\d+s?/, '') + (P.placeNow() > 5 ? '&t=' + Math.floor(P.placeNow()) + 's' : ''); }   // (its page, at the minute you're at)
        var u = '' + (c.url || '');
        return /^https?:\/\//i.test(u) ? u : '';
    }
    // …as the QR opens it: in VLC or Infuse (a phone's browser downloads a file it can't play,
    // an MKV, HEVC, surround sound), or the direct link; a YouTube video's page as it is (the
    // YouTube app opens it).
    var PHONE_APPS = [['vlc', 'VLC'], ['infuse', 'Infuse'], ['link', U.t('Direct link')]];
    function phoneLink() {
        var u = streamLink(), app = playerCfg().phone;
        if (!u || S.ctx.yt || app === 'link') { return u; }
        return app === 'infuse' ? 'infuse://x-callback-url/play?url=' + encodeURIComponent(u) : 'vlc://' + u;
    }
    // ...its QR, with what it gives away (anyone who scans it can play it; a debrid link carries
    // your account's access); the QR library is loaded the first time.
    function phoneMenu() {
        var link = phoneLink(), box = U.el('div', 'phone-qr'), spot = U.el('div', 'phone-qr-spot');
        box.appendChild(spot);
        var host = (streamLink().match(/^https?:\/\/([^\/?#]+)/i) || [])[1] || '';
        box.appendChild(U.el('div', 'sm-detail', S.ctx.yt || S.isLive ? U.t('Scan it with your phone to open the link there ({host}).', { host: host }) : U.t('Scan it with your phone to open the link there ({host}): it starts from the beginning; you\'re at {at}.', { host: host, at: U.fmtTime(S.cur) })));
        box.appendChild(U.el('div', 'sm-detail', U.t('Anyone who scans it can play it; a debrid link carries your account’s access.') + (S.ctx._headers ? U.t(' This channel needs its own player settings, so it may not open elsewhere.') : '')));
        (typeof qrcode !== 'undefined' ? Promise.resolve() : U.loadScript('js/qrcode.js')).then(function () {
            var cv = U.qrCanvas(link, 0, { level: 'L', quiet: 2, fit: 200 });   // (small: about 200 px)
            if (cv) { spot.appendChild(cv); } else { spot.appendChild(U.el('div', 'sm-detail', link)); }
        }, function () { spot.appendChild(U.el('div', 'sm-detail', link)); });
        var items = S.ctx.yt ? [] : PHONE_APPS.map(function (a) {
            return { label: a[1], sel: playerCfg().phone === a[0], run: function () { setPlayerCfg({ phone: a[0] }); replaceTop(phoneMenu()); } };
        });
        items.push({ label: U.t('Close'), run: function () { closeMenu(); } });
        var at = 0;
        items.forEach(function (it, i) { if (it.sel) { at = i; } });
        return { title: U.t('Continue on phone'), idx: at, wide: true, node: box, items: items };
    }

    // ⬇ Download: the source playing to a USB drive (js/downloads.js), with the subtitle that's
    // on; its questions (which drive, then what and where) in this menu, the video playing on.
    function canDownload() {
        var c = S.ctx, st = c && c.stream;
        return !!(st && c.downloadAs && !S.isLive && !c.trailer && !c.yt && !c.localFile && !st._localFile && !st._yt && /^https?:\/\//i.test(st.url || '') &&
            (typeof Downloads === 'undefined' || !Downloads.isFileLink || Downloads.isFileLink(st)) &&
            typeof Downloads !== 'undefined' && Downloads.available());
    }
    function downloadPlaying() {
        var t = {}, as = S.ctx.downloadAs, sub = P.activeSub ? P.activeSub() : null;
        Object.keys(as).forEach(function (k) { t[k] = as[k]; });
        t.sub = sub ? (sub.url ? { url: sub.url, lang: sub.lang, name: P.langName(sub.lang) } : sub) : null;
        function show(desc) { if (_menuOpen) { replaceTop(desc); } else { openMenu(desc); } }
        Downloads.start(S.ctx.stream, t, {
            pick: function (title, options, fn) {
                show({ title: title, idx: 0, items: options.map(function (o) { return { label: o[1], run: function () { fn(o[0]); } }; })
                    .concat([{ label: U.t('Cancel'), run: function () { closeMenu(); } }]) });
            },
            confirm: function (msg, ok, fn) {
                show({ title: U.t('Download to USB drive'), idx: 0, wide: true, node: U.el('div', 'sm-detail', msg),
                    items: [{ label: ok, run: function () { closeMenu(); fn(); } }, { label: U.t('Cancel'), run: function () { closeMenu(); } }] });
            }
        });
    }

    // A YouTube video's chapters: OK on one goes to its start.
    function chaptersMenu() {
        var cur = chapterAt(P.placeNow());
        var items = chapters().map(function (c, i) {
            return { label: c.title || U.t('Chapter {n}', { n: i + 1 }), detail: U.fmtTime(c.t), sel: i === cur,
                run: function () { closeMenu(); seekTo(c.t); } };
        });
        return { title: U.t('Chapters'), items: items, idx: Math.max(0, cur) };
    }

    // ---------- picture mode ----------
    // Apply the saved mode (a live channel's own, else the usual one: player-store's aspectNow); a
    // mode this TV rejects falls back to Fit (quiet = at stream start).
    var AUTO_NEAR = 0.1, _autoTries = 0;
    // The mode to use: Auto's, from the video's shape (null: not known yet)
    function aspectFor(id) {
        if (id !== 'auto') { return aspectDef(id); }
        var v = playingTracks().video, w = v ? +(v.Width || v.width) : 0, h = v ? +(v.Height || v.height) : 0;
        if (!(w > 0 && h > 0)) { return null; }
        var r = (w / h) / (16 / 9);
        return aspectDef(r >= 1 - AUTO_NEAR && r <= 1 + AUTO_NEAR ? 'stretch' : 'fit');
    }
    function pictureNow() {   // ("Auto · Stretch")
        var id = P.aspectNow(), name = aspectDef(id)[1].split(' (')[0], a = id === 'auto' ? aspectFor(id) : null;
        return a ? name + '  ·  ' + a[1].split(' (')[0] : name;
    }
    function applyAspect(quiet) {
        var id = P.aspectNow(), a = aspectFor(id);
        if (!a) {   // (Auto before the video's size is known: Fit meanwhile, and again shortly)
            a = aspectDef('fit');
            if (_autoTries++ < 10) { setTimeout(function () { if (S.active && P.aspectNow() === 'auto') { applyAspect(true); } }, 1500); }
        } else { _autoTries = 0; }
        if (!P.useAV) { if (S.videoEl) { S.videoEl.style.objectFit = a[3]; } return true; }
        try { avplay.setDisplayMethod(a[2]); return true; } catch (e) {
            try { avplay.setDisplayMethod(aspectDef('fit')[2]); } catch (e2) {}
            if (!quiet) { U.toast(U.t('{mode} isn\'t available on this TV', { mode: a[1].split(' (')[0] }), 2500); }
            return false;
        }
    }
    function pictureMenu() {
        var cur = P.aspectNow(), idx = 0;
        var items = P.ASPECTS.map(function (a, i) {
            if (a[0] === cur) { idx = i; }
            return { label: a[1], sel: a[0] === cur, detail: a[0] === 'auto' && cur === 'auto' ? pictureNow().split('  ·  ')[1] : undefined, run: function () {
                var prev = P.aspectNow();
                P.setAspectNow(a[0]);
                if (!applyAspect(false)) { P.setAspectNow(prev === a[0] ? 'fit' : prev); applyAspect(true); }
                replaceTop(pictureMenu());
            } };
        });
        return { title: S.isLive && S.ctx && S.ctx.id ? U.t('Picture (this channel)') : U.t('Picture'), items: items, idx: idx };
    }

    // An Xtream channel's format (player-core's setLiveFormat): it opens again the other way.
    function formatMenu() {
        var now = P.liveFormat();
        var items = [['ts', 'MPEG-TS'], ['hls', 'HLS']].map(function (f) {
            return { label: f[1], sel: f[0] === now, run: function () { closeMenu(); if (f[0] !== now) { P.setLiveFormat(f[0]); } } };
        });
        return { title: U.t('Format (this channel)'), items: items, idx: now === 'hls' ? 1 : 0 };
    }

    // ---------- stream info overlay ----------
    // Player menu → Stream info: what's actually playing, refreshed every 2 s.
    var _infoTimer = null;
    function streamInfoOn() { return !!_infoTimer; }
    function toggleStreamInfo() {
        var el = U.byId('stream-info');
        if (!el) { return; }
        if (_infoTimer) { clearInterval(_infoTimer); _infoTimer = null; el.className = 'hidden'; return; }
        el.className = '';
        renderStreamInfo();
        _infoTimer = setInterval(renderStreamInfo, 2000);
    }
    function streamInfoOff() {
        if (_infoTimer) { clearInterval(_infoTimer); _infoTimer = null; }
        var el = U.byId('stream-info');
        if (el) { el.className = 'hidden'; }
    }
    // The source playing (an addon's): its addon, name, file, size, the addon's description on one
    // line, and what it is in short (Stremio.formatTags, the player's own where it says).
    function sourceLines(lines) {
        var st = S.ctx.stream;
        if (st && typeof Stremio !== 'undefined') {
            var bh = st.behaviorHints || {}, path = ('' + (st.url || '')).split(/[?#]/)[0], file = bh.filename || '';
            if (!file && /\.(mkv|mp4|m4v|avi|ts|webm|mov)$/i.test(path)) { try { file = decodeURIComponent(path.split('/').pop()); } catch (e) { file = path.split('/').pop(); } }
            var name = (Stremio.streamName ? Stremio.streamName(st) : st.name || '').replace(/\s+/g, ' ').trim();
            lines.push([U.t('Source'), [st._addon, name].filter(Boolean).join('  ·  ') || '—']);
            if (file) { lines.push([U.t('File'), file]); }
            var size = Stremio.streamSize ? Stremio.streamSize(st) : '';
            if (size) { lines.push([U.t('Size'), size]); }
            var desc = (Stremio.streamDescription ? Stremio.streamDescription(st) : '').replace(/\s*\n\s*/g, '  ·  ').replace(/\s+/g, ' ').trim();
            if (desc) { lines.push([U.t('Details'), desc.length > 170 ? desc.slice(0, 167) + '…' : desc]); }
        }
        var info = S.ctx.formatInfo || (typeof Stremio !== 'undefined' && Stremio.streamInfo ? Stremio.streamInfo({ url: S.ctx.url, name: S.ctx.name }) : null);
        var tags = (info && Stremio.formatTags) ? Stremio.formatTags(info, S.actual) : '';
        if (tags) { lines.push([U.t('Format'), tags]); }
        var dts = (P.dtsLabel ? P.dtsLabel() : '') || (P.pcmLabel ? P.pcmLabel() : '');
        if (dts) { lines.push([U.t('Audio'), dts]); }
    }
    // What the file's header says (S.mi: player-core's startFileInfo): its container and video,
    // what its Dolby Vision does on this TV, and its audio and subtitle tracks, each with its
    // language, codec and own name (MI_SHOW of each, then how many more).
    var MI_SHOW = 6;
    var CODEC_NAMES = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg2: 'MPEG-2', mpeg4: 'MPEG-4', aac: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus',
        dts: 'DTS', truehd: 'Dolby TrueHD', flac: 'FLAC', opus: 'Opus', vorbis: 'Vorbis', mp3: 'MP3', mp2: 'MP2', pcm: 'PCM', alac: 'ALAC', srt: 'SRT', ass: 'ASS', ssa: 'SSA',
        vtt: 'WebVTT', pgs: 'PGS', vobsub: 'VobSub', dvb: 'DVB', mov_text: 'MP4 text', ttml: 'TTML', cc608: 'CEA-608', textst: 'TextST', usf: 'USF' };
    function codecName(c) { return CODEC_NAMES[c] || (c ? ('' + c).toUpperCase() : ''); }
    function channelsName(n) { return ({ 1: '1.0', 2: '2.0', 3: '2.1', 6: '5.1', 7: '6.1', 8: '7.1' })[n] || (n ? n + 'ch' : ''); }
    // Samsung TVs have no Dolby Vision: what's underneath plays (HDR10, HLG or SDR); a profile 5
    // file has nothing underneath, so its colors come out wrong (green and purple).
    function dvNote(dv) {
        var p = dv.profile || '';
        if (dv.compat === 1 || dv.compat === 6) { return U.t('Dolby Vision {p}: plays as HDR10', { p: p }); }
        if (dv.compat === 4) { return U.t('Dolby Vision {p}: plays as HLG', { p: p }); }
        if (dv.compat === 2) { return U.t('Dolby Vision {p}: plays as SDR', { p: p }); }
        if (p) { return U.t('Dolby Vision {p}: no HDR10 layer, its colors look wrong on this TV', { p: p }); }
        return U.t('Dolby Vision');
    }
    function trackLine(t) {
        var lang = t.lang && !/^(und|zxx|mis)$/i.test(t.lang) ? P.langName(t.lang) : '';
        var bits = [lang, codecName(t.codec), channelsName(t.channels)];
        if (t.name && t.name.toLowerCase() !== lang.toLowerCase()) { bits.push('“' + t.name + '”'); }
        if (t.forced && !/forced/i.test(t.name || '')) { bits.push(U.t('forced')); }
        if (t.commentary && !/commentary/i.test(t.name || '')) { bits.push(U.t('commentary')); }
        if (t.hi && !/\bSDH\b/i.test(t.name || '')) { bits.push('SDH'); }
        return bits.filter(Boolean).join(' ');
    }
    // A track's own name and marks, for the menus (no language: the menu says it): "“Signs &
    // songs”  ·  forced", a picture subtitle (PGS, VobSub) said not shown (the TV hands over none).
    function fileTrackNote(t) {
        if (!t) { return ''; }
        var bits = [];
        if (t.sidecar) { bits.push(U.t('Next to the file')); }   // (an audio file beside the video, played as its own track: #40)
        else if (t.name) { bits.push('“' + t.name + '”'); }
        if (t.forced && !/forced/i.test(t.name || '')) { bits.push(U.t('forced')); }
        if (t.commentary && !/commentary/i.test(t.name || '')) { bits.push(U.t('commentary')); }
        if (t.hi && !/\bSDH\b/i.test(t.name || '')) { bits.push('SDH'); }
        if (t.text === false && /^(pgs|vobsub|dvb)$/.test(t.codec || '')) { bits.push(U.t('{codec}: pictures, not shown', { codec: codecName(t.codec) })); }
        return bits.join('  ·  ');
    }
    P.fileTrackNote = fileTrackNote;
    function trackList(list) {
        var out = list.slice(0, MI_SHOW).map(trackLine);
        if (list.length > MI_SHOW) { out.push(U.t('{n} more', { n: list.length - MI_SHOW })); }
        return out.join('  ·  ');
    }
    // The file in short, for a start that failed (player-core's formatFailText): its video and
    // the audio that plays first. '' when the header said neither.
    function fileSummary(mi) {
        var v = mi.video, a = (mi.audio || []).filter(function (x) { return x.default; })[0] || (mi.audio || [])[0], out = [];
        if (v && v.codec) { out.push([codecName(v.codec), v.bitDepth > 8 ? U.t('{n}-bit', { n: v.bitDepth }) : '', v.hdr === 'hdr10' && !v.dv ? 'HDR10' : v.hdr === 'hlg' && !v.dv ? 'HLG' : ''].filter(Boolean).join(' ')); }
        if (v && v.dv) { out.push(v.dv.profile ? 'Dolby Vision ' + v.dv.profile : 'Dolby Vision'); }
        if (a && a.codec) { out.push([codecName(a.codec), channelsName(a.channels)].filter(Boolean).join(' ')); }
        return out.join(' · ');
    }
    P.fileSummary = fileSummary;
    function fileLines(lines) {
        var mi = S.mi;
        if (!mi || !mi.container) { return; }
        var v = mi.video, parts = [('' + mi.container).toUpperCase()];
        if (v) { parts.push([codecName(v.codec), v.bitDepth > 8 ? U.t('{n}-bit', { n: v.bitDepth }) : '', v.hdr === 'hdr10' ? 'HDR10' : v.hdr === 'hlg' ? 'HLG' : ''].filter(Boolean).join(' ')); }
        if (mi.duration > 0) { parts.push(U.fmtTime(mi.duration)); }
        lines.push([U.t('In the file'), parts.filter(Boolean).join('  ·  ')]);
        if (v && v.dv) { lines.push([U.t('Dolby Vision'), dvNote(v.dv)]); }
        var auds = mi.audio || [], ao = S.ctx && S.ctx._relay && S.ctx._blank && S.ctx._audioOrder;
        if (ao && ao.length) { auds = ao.map(function (i) { return auds[i]; }).filter(Boolean).concat(auds.filter(function (t, i) { return ao.indexOf(i) === -1; })); }   // (as the service put them: yours first)
        if (auds.length) { lines.push([U.t('Audio tracks'), trackList(auds)]); }
        var subs = mi.subs || [], bl = S.ctx && S.ctx._relay && S.ctx._blank;
        if (bl) { subs = bl.map(function (i) { return subs[i]; }).filter(Boolean); }   // (the others left out: "Plays" says how many; in the order the service put them in)
        if (subs.length) { lines.push([U.t('Subtitle tracks'), trackList(subs)]); }
    }
    // How it reaches the player (no link): straight from its server, or through StremioK's service.
    function howItPlays() {
        var c = S.ctx;
        if (c.yt) { return U.t('Through YouTube’s service (on the TV)'); }
        if (c._relay && c._blank) { return U.t('Through StremioK’s service: {n} subtitle tracks left out', { n: c._blankOf - c._blank.length }); }
        if (c._relay && c._relayFix) { return U.t('Through StremioK’s service: the sound repacked'); }
        if (c._relay) { return U.t('Through StremioK’s service'); }   // (as it is: its headers or captions, or asked for)
        if (c.localFile && c.localFile.dav) { return U.t('From your network folder'); }
        if (c.localFile) { return /^http:\/\/localhost/.test(typeof LocalMedia !== 'undefined' && LocalMedia.openUrl ? LocalMedia.openUrl(c.url, c.localFile.size) : '') ? (c.localFile.size > 2147483647 ? U.t('From the USB drive, through StremioK’s service (over 2 GB)') : U.t('Through StremioK’s service')) : U.t('From the USB drive'); }
        return U.t('Straight from the server');
    }
    // The bitrate: what the TV's player says of its video and audio tracks (Bit_rate, in bits a
    // second; some TVs give the audio's only). The video's, when not said: the HLS rung playing (its
    // BANDWIDTH, by the height playing), else the HLS quality picked, else the file's average from
    // its size and length. '' when none of them is known.
    function rate(bps) { return bps >= 1e6 ? (bps / 1e6).toFixed(1) + ' Mbps' : Math.round(bps / 1e3) + ' kbps'; }
    function bitOf(t) { return t ? +(t.Bit_rate || t.bit_rate || t.Bitrate || t.bitrate || t.BitRate) || 0 : 0; }
    function bitrateText(video, audio) {
        var vb = bitOf(video), ab = bitOf(audio), parts = [];
        var h = video ? +(video.Height || video.height) || 0 : 0;
        var rung = h && P.variantBwAt ? P.variantBwAt(h) : 0, q = P.qualityBw ? P.qualityBw() : 0;
        var info = S.ctx.formatInfo, size = (info && info.size) || (S.ctx.localFile && S.ctx.localFile.size) || 0;
        if (vb > 0) { parts.push(U.t('video {rate}', { rate: rate(vb) })); }
        else if (rung > 0) { parts.push(U.t('{rate} (this HLS quality)', { rate: rate(rung) })); }
        else if (q > 0) { parts.push(U.t('up to {rate} (the quality picked)', { rate: rate(q) })); }
        else if (size > 0 && S.dur > 60 && !S.isLive) { parts.push(U.t('{rate} on average (its size and length)', { rate: rate(size * 8 / S.dur) })); }
        if (ab > 0) { parts.push(U.t('audio {rate}', { rate: rate(ab) })); }
        return parts.join('  ·  ');
    }
    // The video and audio playing, as the TV's player (or the web player) says: { video, audio }
    function playingTracks() {
        var video = null, audio = null;
        if (P.useAV) {
            try {
                var now = avplay.getCurrentStreamInfo() || [];
                for (var i = 0; i < now.length; i++) {
                    var t = ('' + now[i].type).toUpperCase();
                    if (t === 'VIDEO') { video = trackInfo(now[i]); } else if (t === 'AUDIO') { audio = trackInfo(now[i]); }
                }
            } catch (e) {}
        } else if (S.videoEl && S.videoEl.videoWidth) {
            video = { Width: S.videoEl.videoWidth, Height: S.videoEl.videoHeight };
        }
        return { video: video, audio: audio };
    }
    function videoText(video) { var w = video.Width || video.width, h = video.Height || video.height; return [w && h ? w + '×' + h : '', video.fourCC || video.codec || ''].filter(Boolean).join('  ·  '); }
    function audioText(audio) { return [infoLang(audio), audio.channels ? audio.channels + 'ch' : '', audio.fourCC || audio.codec || ''].filter(function (x) { return x && x !== 'und'; }).join('  ·  '); }
    function bandwidthNow() { if (!P.useAV) { return 0; } try { return +avplay.getStreamingProperty('CURRENT_BANDWIDTH') || 0; } catch (e) { return 0; } }
    // The stream info (BLUE) for Home Assistant (js/homeassistant.js, through Player.nowPlaying):
    // the same facts, by name, on one line each ('' left out); bandwidth apart (it changes all the time).
    function streamFacts() {
        if (!S.ctx) { return null; }
        var lines = [], o = {}, names = {};
        names[U.t('Source')] = 'source'; names[U.t('File')] = 'file'; names[U.t('Size')] = 'size'; names[U.t('Details')] = 'details'; names[U.t('Format')] = 'format';
        names[U.t('Audio')] = 'audio_converted'; names[U.t('In the file')] = 'in_file'; names[U.t('Dolby Vision')] = 'dolby_vision'; names[U.t('Audio tracks')] = 'audio_tracks'; names[U.t('Subtitle tracks')] = 'subtitle_tracks';
        try { sourceLines(lines); fileLines(lines); } catch (e) {}
        lines.forEach(function (l) { if (names[l[0]] && l[1] && l[1] !== '—') { o[names[l[0]]] = String(l[1]).replace(/\s+/g, ' '); } });
        var tr = playingTracks();
        if (tr.video) { o.video = videoText(tr.video).replace(/\s+/g, ' '); }
        if (tr.audio) { o.audio = audioText(tr.audio).replace(/\s+/g, ' '); }
        o.subtitles = String(subtitleSummary() || '').replace(/\s+/g, ' ');
        if (hasQualities()) { o.quality = qualityLabel(); }
        var br = bitrateText(tr.video, tr.audio);
        if (br) { o.bitrate = br.replace(/\s+/g, ' '); }
        var host = (('' + (S.ctx.url || '')).match(/^https?:\/\/([^\/:?#]+)/) || [])[1];
        if (host && host !== 'localhost') { o.server = host; }
        o.plays = howItPlays();
        var bw = bandwidthNow();
        if (bw > 0) { o.bandwidth_mbps = Math.round(bw / 1e5) / 10; }
        for (var k in o) { if (o.hasOwnProperty(k) && (o[k] === '' || o[k] === undefined)) { delete o[k]; } }
        return o;
    }
    P.streamFacts = streamFacts;
    function renderStreamInfo() {
        var el = U.byId('stream-info');
        if (!el || !S.ctx) { return; }
        var lines = [], tr = playingTracks(), video = tr.video, audio = tr.audio;
        sourceLines(lines);
        fileLines(lines);
        if (video) { lines.push([U.t('Video'), videoText(video) || '—']); }
        if (audio) { lines.push([U.t('Audio'), audioText(audio) || '—']); }
        lines.push([U.t('Subtitles'), subtitleSummary()]);
        var sec = P.secondSummary ? P.secondSummary() : '';
        if (sec) { lines.push([U.t('Second subtitle'), sec]); }   // (at the top, while one shows: #37's built-in one too)
        if (hasQualities()) { lines.push([U.t('Quality'), qualityLabel() + '  ' + U.t('({n} available)', { n: qualityCount() })]); }
        else if (qualityUnread()) { lines.push([U.t('Quality'), U.t('Auto (this stream’s qualities couldn’t be read)')]); }
        var bw = bandwidthNow();
        if (bw > 0) { lines.push([U.t('Bandwidth'), (bw / 1e6).toFixed(1) + ' Mbps']); }
        var br = bitrateText(video, audio);
        if (br) { lines.push([U.t('Bitrate'), br]); }
        if (P.speed() !== 1) { lines.push([U.t('Speed'), P.speedName(P.speed())]); }
        var host = (('' + (S.ctx.url || '')).match(/^https?:\/\/([^\/:?#]+)/) || [])[1];
        if (host) { lines.push([U.t('Server'), host === 'localhost' ? U.t('YouTube (built-in service)') : host]); }
        lines.push([U.t('Plays'), howItPlays()]);
        var buf = playerCfg().buffer;
        if (buf && buf !== 'normal') { lines.push([U.t('Buffer'), { fastest: U.t('Fastest (1 s)'), fast: U.t('Fast (2 s)'), most: U.t('Most') }[buf] || U.t('More')]); }
        lines.push([U.t('Position'), S.isLive ? U.t('Live') : U.fmtTime(P.placeNow()) + ' / ' + U.fmtTime(S.dur)]);
        U.clear(el);
        lines.forEach(function (l) {
            var row = U.el('div', 'si-row');
            row.appendChild(U.el('span', 'si-k', l[0]));
            row.appendChild(U.el('span', 'si-v', l[1]));
            el.appendChild(row);
        });
    }

    // Speed: 1× / 2× / 4× on the TV's player, without sound (0.5× to 2× on the web player), this title (a reload or another source keeps it; the next title is 1×).
    function speedMenu() {
        var now = P.speed(), idx = 0;
        var items = P.speeds().map(function (n, i) {
            if (n === now) { idx = i; }
            return { label: n === 1 ? U.t('{speed} (normal)', { speed: P.speedName(n) }) : P.speedName(n), detail: P.speedMuted(n) ? U.t('No sound') : '', sel: n === now, run: function () {
                closeMenu();
                if (n === now) { return; }
                if (!P.setSpeed(n)) { U.toast(U.t('This TV’s player doesn’t play at {speed}', { speed: P.speedName(n) }), 3500); return; }
                showOSD(false);
            } };
        });
        return { title: U.t('Speed'), items: items, idx: idx };
    }

    function playbackMenu() {
        return { title: U.t('Playback'), idx: 0, items: [
            { label: U.t('Restart'), run: function () { seekTo(0); closeMenu(); } },
            { label: U.t('Rewind 10′'), run: function () { seekBy(-600); closeMenu(); } },
            { label: U.t('Rewind 5′'), run: function () { seekBy(-300); closeMenu(); } },
            { label: U.t('Forward 5′'), run: function () { seekBy(300); closeMenu(); } },
            { label: U.t('Forward 10′'), run: function () { seekBy(600); closeMenu(); } }
        ] };
    }

    function sourceMenu() {
        var idx = 0;
        var now = JSON.stringify(U.sanitizeHeaders(S.ctx._headers));
        var items = S.ctx.streams.map(function (s, i) {
            var sel = s.url === S.ctx.url && JSON.stringify(U.sanitizeHeaders(s.headers)) === now;
            if (sel) { idx = i; }
            return { label: s.label || U.t('Source'), detail: s.detail || '', sel: sel,
                run: function () { switchSource(s); closeMenu(); } };
        });
        return { title: U.t('Select source'), items: items, idx: idx, wide: true };
    }

    // ---------- the colored keys ----------
    // Red: the audio tracks (a YouTube video's: its audio languages); green: the subtitle
    // languages; yellow: the sources. Each on its own, BACK or the same key again closes it;
    // another color while one is open: that one instead. Nothing to choose: said so.
    function colorMenu(key) {
        if (_menuOpen && _menuStack[0] && _menuStack[0].color === key) { closeMenu(); return; }
        var m = null;
        if (key === 'RED') {
            if (getAudioTracks().length > 1 || (S.mi && S.mi.audio && S.mi.audio.length > 1) || (P.liveSound && P.liveSound()) || (P.canDelay && P.canDelay()) || (P.dtsHidden && P.dtsHidden().length)) { m = audioMenu(); }   // (one track, an MKV: its Audio delay)
            else if (hasYtLanguages()) { m = ytLanguageMenu(); }
            else { U.toast(U.t('Only one audio track'), 1800); return; }
        } else if (key === 'GREEN') {
            m = langMenu();
        } else {
            if (!(S.ctx && S.ctx.streams && S.ctx.streams.length)) { U.toast(U.t('No other source for this'), 1800); return; }
            m = sourceMenu();
        }
        if (_barOpen) { closeBar(); }
        if (_cast) { closeCast(true); }
        m.color = key;
        openMenu(m);
    }

    // ---------- keys ----------
    function menuKey(action) {
        var m = topMenu();
        if (action === 'UP' || action === 'DOWN') { m.idx = wrap(m.idx + (action === 'UP' ? -1 : 1), m.items.length); renderMenu(); return; }   // (round past either end)
        if (action === 'OK') { var it = m.items[m.idx]; if (it && it.run) { it.run(); } return; }
        // (a row that changes in place, ◀ ▶: Audio delay; LEFT anywhere else goes back)
        var cur = m.items[m.idx];
        if ((action === 'LEFT' || action === 'RIGHT') && cur && cur.lr) { cur.lr(action === 'RIGHT' ? 1 : -1); renderMenu(); return; }
        if (action === 'LEFT' || action === 'BACK') { popMenu(); return; }
        if (action === 'STOP') { closeMenu(); return; }
    }

    // ---------- a second channel in a small picture (#49: Second, second-channel.js) ----------
    // Menu › Second channel, on a TV whose Multiview test played 2 at once: over your playlists'
    // channel, or over anything not live (a film, an episode) while you have IPTV playlists. The
    // channel list picks it (OK: in the small picture); then its menu: another channel, swap
    // (over a channel: the big one tunes the small one's channel, the small one the big one's) or
    // watch it full screen (over a film: paused meanwhile), move it to the next corner, close it.
    function ownChannel(id) { return typeof IPTV !== 'undefined' && IPTV.channel && !!IPTV.channel(id); }
    function secondOk() {
        if (typeof Second === 'undefined' || !Second.can() || !S.ctx || (P.isPreview && P.isPreview())) { return false; }
        if (S.isLive) { return !!(S.ctx.zapList && ownChannel(S.ctx.id)); }
        return !S.ctx.trailer && secondGroups() !== null;
    }
    // The channel list's groups for picking it: over a channel, that channel's (liveGroups); over
    // anything else, the IPTV tab's (favorites first), your playlists' channels only.
    function secondGroups() {
        if (S.isLive) { return liveGroups(); }
        if (typeof IPTV === 'undefined' || !IPTV.browseGroups || !IPTV.isReady || !IPTV.isReady()) { return null; }
        var groups = IPTV.browseGroups('all').map(function (g) { return { name: g.name, list: g.list.filter(function (m) { return ownChannel(m.id); }) }; })
            .filter(function (g) { return g.list.length; });
        return groups.length ? { groups: groups, at: 0 } : null;
    }
    // Over a film: the channel full screen with its sound, the film paused (unless it was
    // already); OK / BACK / ▶: back to the film, which plays on; CH+ / CH−: the next / previous
    // channel of its group.
    var _secondPausedFilm = false, _secondHooked = false;
    function secondBig() {
        if (!_secondHooked) { _secondHooked = true; Second.onBigEnd(function () { if (S.active) { filmBack(); } }); }
        if (!Second.active() || S.isLive) { return; }
        closeControls();
        _secondPausedFilm = !isPaused();
        if (_secondPausedFilm) { pause_(); }
        try { if (P.useAV) { webapis.avplay.setDisplayRect(0, 0, 1, 1); } } catch (e) {}   // (the film's picture out of the way)
        Second.big(true);
        U.toast(U.t('{name}  ·  OK or BACK: back to what you were watching', { name: Second.name() }), 4000);
    }
    function filmBack() {   // (the film's picture back, and playing on if it was)
        try { if (P.useAV) { webapis.avplay.setDisplayRect(0, 0, 1920, 1080); } } catch (e) {}
        if (_secondPausedFilm) { _secondPausedFilm = false; play_(); }
        showOSD(false);
    }
    function secondBack() { Second.big(false); filmBack(); }
    function secondBigKey(action) {
        if (action === 'OK' || action === 'BACK' || action === 'PLAY' || action === 'PLAYPAUSE') { secondBack(); return true; }
        if (action === 'CHUP' || action === 'UP' || action === 'NEXT') { Second.step(1); return true; }
        if (action === 'CHDOWN' || action === 'DOWN' || action === 'PREV') { Second.step(-1); return true; }
        if (action === 'STOP') { exit(); return true; }
        return true;   // (nothing else while the channel is big)
    }
    // Swap: the big picture tunes the small one's channel while the small picture opens the big
    // one's at the same time, with the stream the big one was playing (no lookup); the small
    // one's connection freed first. How long each took is logged.
    function secondSwap() {
        var big = S.ctx && S.ctx.id, small = Second.id(), name = Second.name(), r = IPTV.rowOf(small, big), c = IPTV.channel(big);
        if (!r || !c) { U.toast(U.t('Can’t swap these two'), 2500); return; }
        var t0 = Date.now(), bigSt = S.ctx.stream || null;
        Second.close();
        tuneRow(r);
        Second.open({ id: big, name: c.name }, bigSt, t0);
        var tries = 0;
        (function wait() {   // (only to log when the big one plays: up to 20 s)
            if (!S.active) { return; }
            if (S.ctx && S.ctx.id === small && S.playing) { U.log('second', 'Swap: “' + name + '” playing big ' + (Date.now() - t0) + ' ms after it'); return; }
            if (++tries < 80) { setTimeout(wait, 250); }
        })();
        U.toast(name, 1600);
    }
    function secondMenu() {
        var items = [
            { label: U.t('Another channel'), run: function () { closeMenu(); openChannels(true); } },
            S.isLive ? { label: U.t('Swap with the big picture'), run: function () { closeMenu(); secondSwap(); } }
                : { label: U.t('Watch it full screen'), detail: U.t('Pauses what’s playing'), run: function () { closeMenu(); secondBig(); } },
            { label: U.t('Move it'), detail: Second.cornerName(), run: function () { Second.move(); closeMenu(); } },
            { label: U.t('Close it'), run: function () { Second.close(); closeMenu(); } }
        ];
        return { title: U.t('Second channel') + ': ' + Second.name(), items: items, idx: 0 };
    }

    // ---------- the channel list (a live IPTV channel: LEFT, or ≡ Channels on the bar) ----------
    // Your favorites, then each group in its order (IPTV.zapGroups), opened on the playing
    // channel's: ←/→ the group, ↑/↓ the channel (what's on now and next, from its guide), OK
    // tunes it (that group is the row CH+ / CH− go through from then on), BACK closes it.
    // Only CHL_ROWS rows are drawn at a time (a group can hold thousands).
    // As many as fit, though (d.rows: measured once drawn, at any zoom: from 120% up, 9 ran past
    // the screen's bottom, over its own hint).
    var CHL_ROWS = 9, _chl = null, _chlHooked = false;   // _chl: { el, groups, g, idx, top, rows }
    // (your playlists' channel: IPTV.zapGroups; an addon's, #43: the IPTV tab's groups holding it)
    function liveGroups() {
        if (!S.ctx || !S.ctx.zapList) { return null; }
        if (typeof IPTV !== 'undefined' && IPTV.zapGroups && IPTV.channel && IPTV.channel(S.ctx.id)) { return IPTV.zapGroups(S.ctx.id); }
        return typeof Views !== 'undefined' && Views.liveZapGroups ? Views.liveZapGroups(S.ctx.id, S.ctx.type) : null;
    }
    function canChannels() { var z = liveGroups(); return !!(z && z.groups && z.groups.length); }
    function chlEl() {
        var el = U.byId('channel-list');
        if (!el) { el = U.el('div', 'hidden'); el.id = 'channel-list'; var host = S.subMenuEl && S.subMenuEl.parentNode; (host || document.body).appendChild(el); }
        return el;
    }
    function chlAt(list) {
        var id = S.ctx && S.ctx.id;
        for (var i = 0; i < list.length; i++) { if (list[i].id === id) { return i; } }
        return 0;
    }
    function openChannels(second) {   // (second: picks the small picture's channel)
        var z = second ? secondGroups() : liveGroups();
        if (!z || !z.groups || !z.groups.length) { return; }
        if (_barOpen) { closeBar(); }
        _chl = { el: chlEl(), groups: z.groups, g: z.at, idx: chlAt(z.groups[z.at].list), top: 0, second: !!second };
        if (!_chlHooked && typeof EPG !== 'undefined' && EPG.onChange) {
            _chlHooked = true;
            EPG.onChange(function () { if (_chl && S.active) { renderChannels(); } });
        }
        renderChannels();
        showOSD(true);
    }
    function closeChannels(quiet) {
        if (!_chl) { return; }
        _chl.el.className = 'hidden'; U.clear(_chl.el);
        _chl = null;
        if (!quiet) { showOSD(false); }
    }
    function renderChannels() {
        var d = _chl, grp = d.groups[d.g], list = grp.list, n = list.length, R = d.rows || CHL_ROWS;
        if (d.idx >= n) { d.idx = Math.max(0, n - 1); }
        if (d.idx < d.top) { d.top = d.idx; } else if (d.idx >= d.top + R) { d.top = d.idx - R + 1; }
        d.top = Math.max(0, Math.min(d.top, n - R));
        var el = d.el, playing = S.ctx && S.ctx.id, small = typeof Second !== 'undefined' ? Second.id() : '';
        U.clear(el);
        var head = U.el('div', 'chl-head');
        head.appendChild(U.el('div', 'chl-group', (d.groups.length > 1 ? '◀  ' : '') + grp.name + (d.groups.length > 1 ? '  ▶' : '')));
        head.appendChild(U.el('div', 'chl-count', (d.idx + 1) + ' / ' + n + (d.groups.length > 1 ? '   ·   ' + U.t('group {n} of {max}', { n: d.g + 1, max: d.groups.length }) : '')));
        el.appendChild(head);
        var shown = list.slice(d.top, d.top + R);
        if (typeof EPG !== 'undefined' && EPG.want) { EPG.want(shown.map(function (m) { return m.id; })); }
        var rows = U.el('div', 'chl-rows');
        shown.forEach(function (m, k) {
            var i = d.top + k, row = U.el('div', 'chl-row' + (i === d.idx ? ' sel' : '') + (m.id === playing ? ' on' : ''));
            row.appendChild(U.el('div', 'chl-num', '' + (i + 1)));
            var logo = m.logo || (typeof EPG !== 'undefined' && EPG.logo ? EPG.logo(m.id) : '');
            if (logo) { var img = U.el('img', 'chl-logo'); img.onerror = function () { if (this.parentNode) { this.parentNode.removeChild(this); } }; img.src = logo; row.appendChild(img); }
            var info = U.el('div', 'chl-info');
            var star = typeof IPTV !== 'undefined' && IPTV.isFavorite && IPTV.isFavorite(m.id);
            info.appendChild(U.el('div', 'chl-name', (m.id === playing ? '●  ' : m.id === small ? '◳  ' : '') + (star ? '★ ' : '') + (m.name || '')));
            var ep = typeof EPG !== 'undefined' && EPG.now ? EPG.now(m.id) : null;
            if (ep && ep.now) { info.appendChild(U.el('div', 'chl-now', EPG.hhmm(ep.now.start) + '   ' + ep.now.title)); }
            if (ep && ep.next) { info.appendChild(U.el('div', 'chl-next', U.t('Next:') + '  ' + EPG.hhmm(ep.next.start) + '   ' + ep.next.title)); }
            row.appendChild(info);
            rows.appendChild(row);
        });
        el.appendChild(rows);
        el.appendChild(U.el('div', 'chl-hint', d.second ? U.t('←/→ group   ↑/↓ channel   OK: in the small picture   RETURN: close') : U.t('←/→ group   ↑/↓ channel   OK: watch   RETURN: close')));
        if (typeof IPTV !== 'undefined' && IPTV.setFavorite) { el.appendChild(U.el('div', 'chl-hint chl-hint2', U.t('Hold OK: ★ favorite'))); }   // (#45: a line of its own — the hint is one line, cut short past the box's width)
        el.className = '';
        // (drawn: how many rows the box has room for; fewer than drawn: drawn again with that many)
        var room = rows.clientHeight, first = rows.firstChild, rowH = first ? first.offsetHeight + 6 : 0;
        if (room > 0 && rowH > 0) {
            var fit = Math.max(3, Math.min(CHL_ROWS, Math.floor((room + 6) / rowH)));
            if (fit < R) { d.rows = fit; renderChannels(); }
        }
    }
    function channelsKey(action) {
        var d = _chl, list = d.groups[d.g].list;
        if (action === 'UP' || action === 'DOWN') { d.idx = wrap(d.idx + (action === 'UP' ? -1 : 1), list.length); renderChannels(); return; }
        if (action === 'LEFT' || action === 'RIGHT') {
            if (d.groups.length < 2) { return; }
            d.g = wrap(d.g + (action === 'LEFT' ? -1 : 1), d.groups.length);
            d.idx = chlAt(d.groups[d.g].list); d.top = 0;
            renderChannels(); return;
        }
        if (action === 'OK' && d.second) {
            var m2 = list[d.idx];
            closeChannels();
            if (m2 && S.ctx && m2.id === S.ctx.id) { U.toast(U.t('That one is playing in the big picture'), 2500); return; }
            if (m2) { Second.open({ id: m2.id, name: m2.name }, null, 0, { list: list, idx: d.idx }); }
            return;
        }
        if (action === 'OK') {
            var pick = d.idx, z = S.ctx && S.ctx.zapList, ctx = S.ctx;
            closeChannels();
            var keys = z ? z(list, pick) : null;
            if (keys && S.ctx === ctx) { ctx.zap = keys.zap; ctx.zapTo = keys.zapTo; }   // (the one playing picked: CH+ / CH− through this list now)
            return;
        }
        if (action === 'OK_LONG') {   // (#45: ★ on the channel you're on in the list, yours or an addon's)
            var m = list[d.idx];
            if (!m || typeof IPTV === 'undefined' || !IPTV.setFavorite) { return; }
            var on = !IPTV.isFavorite(m.id);
            IPTV.setFavorite(m.id, on, m);
            U.toast(on ? U.t('Added to favorites: ★ Favorites, first on the IPTV tab') : U.t('Removed from favorites'), 2500);
            renderChannels();
            return;
        }
        if (action === 'BACK') { closeChannels(); }
    }

    // Number keys: on an IPTV channel (full screen), a channel of its playlist by its number (the
    // playlist's own, else its place: IPTV.channelByNumber), up to 4 digits, in a box at the top
    // right with the channel's name as you type; 1.5 s after the last one, or OK at once; BACK
    // cancels. 0 first, or PRE-CH: back to the last channel (again: back to this one). Another live
    // channel (an addon's row): its place in the row, two digits, as before. Anything else, the
    // subtitles (1 / 2 / 3 timing earlier / as the file / later, 4 / 5 / 6 Lower / Bottom / Raised,
    // 7 / 8 / 9 Medium / Large / Extra Large).
    var _chDigits = '', _chTimer = null, CH_WAIT_MS = 1500, CH_MAX = 4, _chBox = null;
    function iptvNumbers() { return !!(S.isLive && S.ctx && S.ctx.zapList && typeof IPTV !== 'undefined' && IPTV.channelByNumber && IPTV.channel && IPTV.channel(S.ctx.id)); }
    function chBox(text) {
        if (!_chBox) { _chBox = U.el('div', null); _chBox.id = 'ch-entry'; document.body.appendChild(_chBox); }
        _chBox.textContent = text || '';
        _chBox.className = text ? '' : 'hidden';
    }
    function chReset() { _chDigits = ''; if (_chTimer) { clearTimeout(_chTimer); _chTimer = null; } chBox(''); }
    function tuneRow(r) {   // (a playlist's row at a channel: tuned, and CH+ / CH− through that row now)
        var ctx = S.ctx;
        if (!r || !ctx || !ctx.zapList) { return; }
        if (r.list[r.idx] && r.list[r.idx].id === ctx.id) { return; }   // (on it already)
        var keys = ctx.zapList(r.list, r.idx);
        if (keys && S.ctx === ctx) { ctx.zap = keys.zap; ctx.zapTo = keys.zapTo; }
    }
    function chGo() {
        var k = +_chDigits, id = S.ctx && S.ctx.id;
        chReset();
        if (!(k > 0) || !id) { return; }
        var r = IPTV.channelByNumber(k, id);
        if (!r) { U.toast(U.t('No channel {n}', { n: k }), 2000); return; }
        tuneRow(r);
    }
    function lastChannel() {
        var last = P.lastLive ? P.lastLive() : '';
        if (!last || !iptvNumbers()) { U.toast(U.t('No last channel yet'), 1800); return; }
        var r = IPTV.rowOf(last, S.ctx.id);
        if (!r) { U.toast(U.t('No last channel yet'), 1800); return; }
        U.toast(r.name, 1600);
        tuneRow(r);
    }
    function numberKey(n) {
        if (iptvNumbers()) {
            if (!_chDigits && n === 0) { lastChannel(); return; }
            _chDigits += n;
            if (_chTimer) { clearTimeout(_chTimer); _chTimer = null; }
            var r = IPTV.channelByNumber(+_chDigits, S.ctx.id);
            chBox(_chDigits + (_chDigits.length < CH_MAX ? '_' : '') + (r ? '  ·  ' + r.name : ''));
            if (_chDigits.length >= CH_MAX) { _chTimer = setTimeout(chGo, 400); return; }
            _chTimer = setTimeout(chGo, CH_WAIT_MS);
            return;
        }
        if (S.ctx && S.ctx.zapTo) {
            _chDigits += n;
            if (_chTimer) { clearTimeout(_chTimer); _chTimer = null; }
            var go = function () { var k = +_chDigits; _chDigits = ''; if (_chTimer) { clearTimeout(_chTimer); _chTimer = null; } if (k > 0 && S.ctx && S.ctx.zapTo) { S.ctx.zapTo(k); } };   // (a function expression: old WebKit refuses a declaration in a block)
            if (_chDigits.length >= 2) { go(); return; }
            U.toast(U.t('Channel {n}', { n: _chDigits + '_' }), CH_WAIT_MS);
            _chTimer = setTimeout(go, CH_WAIT_MS);
            return;
        }
        if (S.isLive) { return; }
        P.subsKey(n);
    }
    function handleKey(action) {
        if (!S.active) { return true; }
        if (typeof Second !== 'undefined' && Second.isBig()) { return secondBigKey(action); }   // (a second channel watched full screen)
        // A channel number being typed (IPTV, full screen): OK goes there now, BACK cancels.
        if (_chBox && _chDigits && iptvNumbers()) {
            if (action === 'OK') { chGo(); return true; }
            if (action === 'BACK') { chReset(); return true; }
        }
        // Dedicated transport keys ALWAYS control playback, even with an overlay open (#9).
        switch (action) {
            case 'PRECH': if (iptvNumbers()) { chReset(); lastChannel(); } return true;
            case 'PLAY': play_(); if (_barOpen) { renderBar(); barIdle(); } showOSD(false); return true;
            case 'PAUSE': pause_(); if (_barOpen) { renderBar(); barIdle(); } showOSD(false); return true;
            case 'PLAYPAUSE': togglePlay(); return true;
            case 'STOP': exit(); return true;
            case 'FF': scrub(seekStep() * 3); return true;   // (three steps: 30 s at the default 10)
            case 'REW': scrub(-seekStep() * 3); return true;
            case 'CHUP': case 'CHDOWN':   // live channels: next / previous in the row it came from
                if (S.ctx && S.ctx.zap) { S.ctx.zap(action === 'CHUP' ? 1 : -1); }
                return true;
            case 'RED': case 'GREEN': case 'YELLOW': colorMenu(action); return true;
            case 'BLUE': case 'INFO': toggleStreamInfo(); return true;   // the stream info, shown or hidden (blue, or the remote's INFO)
            case 'NUM0': case 'NUM1': case 'NUM2': case 'NUM3': case 'NUM4': case 'NUM5': case 'NUM6': case 'NUM7': case 'NUM8': case 'NUM9':
                numberKey(+action.slice(3)); return true;
            case 'NEXT': case 'PREV':   // ⏭ / ⏮: the next / previous episode (a live channel: the next / previous one)
                var fwd = action === 'NEXT';
                if (S.ctx && S.ctx.zap) { S.ctx.zap(fwd ? 1 : -1); return true; }
                if (S.ctx && (fwd ? S.ctx.hasNext : S.ctx.hasPrev)) { closeControls(); if (fwd) { S.ctx.playNext(); } else { S.ctx.playPrev(); } return true; }
                if (S.ctx && S.ctx.type === 'series') { U.toast(fwd ? U.t('No next episode') : U.t('No previous episode'), 1800); }
                return true;
        }
        // A held OK: a title's menu in Cast & more; anywhere else, OK.
        if (action === 'OK_LONG') {
            if (_eps && !_menuOpen) { epsKey('OK_LONG'); return true; }
            if (_cast && !_menuOpen) { castKey('OK_LONG'); return true; }
            if (_chl && !_menuOpen) { channelsKey('OK_LONG'); return true; }   // (#45: the channel list's ★)
            if (!_menuOpen && !_barOpen && !_scrub && P.toLive && P.toLive()) { showOSD(false); return true; }   // (a live channel that fell behind: back to live)
            action = 'OK';
        }
        // Route directional/OK/BACK to the active overlay (menu > cast > bar > skip prompt: the
        // menu over Cast & more is a title's, opened from it).
        if (_menuOpen) { menuKey(action); return true; }
        if (_chl) { channelsKey(action); return true; }
        if (_eps) { epsKey(action); return true; }
        if (_cast) { castKey(action); return true; }
        if (_barOpen) { barKey(action); return true; }
        if ((_yl || _card) && ytLinksKey(action)) { return true; }   // (UP chooses one; BACK hides the end screen)
        if (_skip) {
            if (action === 'OK' || action === 'BACK') { skipKey(action); return true; }
            if ((action === 'LEFT' || action === 'RIGHT') && _skip.buttons.length > 1) { skipKey(action); return true; }
        }
        // Scrubbing: OK jumps now, BACK cancels (instead of pausing / leaving the player).
        if (_scrub && action === 'OK') { commitScrub(); return true; }
        if (_scrub && action === 'BACK') { cancelScrub(); return true; }
        // No overlay: default transport on the D-pad. (Player screen › BACK while a video plays ›
        // Hide the progress bar, or leave: with the bar on screen, BACK only hides it)
        // (the spinner up — opening, buffering, reading the file's headers: no bar to use, so BACK leaves)
        var spin = U.byId('spinner'), busy = !!spin && spin.className !== 'hidden';
        var barUp = action === 'BACK' && playerCfg().back === 'osd' && !osdHidden() && !busy && !!S.ctx && !S.ctx.trailer;
        showOSD(false);
        switch (action) {
            case 'OK': if (P.reconnectNow && P.reconnectNow()) { return true; } togglePlay(); return true;   // (a live channel reconnecting: its next try now)
            case 'RIGHT': scrub(seekStep()); return true;
            case 'LEFT': if (S.isLive && canChannels()) { openChannels(); return true; } scrub(-seekStep()); return true;
            case 'UP': openBar(); return true;
            case 'DOWN': openMenu(); return true;
            case 'BACK': if (barUp) { hideOSD(); return true; } if (P.toBehind && P.toBehind()) { return true; } if (backAsks()) { return true; } exit(); return true;
        }
        return true;
    }
    // Settings › Playback › Player screen › BACK: twice: the first BACK only says so (the bar
    // shown), a second one within BACK_AGAIN_MS leaves. A trailer, a notice or a video that
    // didn't start leaves at once.
    var BACK_AGAIN_MS = 3000, _backAt = 0;
    function backAsks() {
        if (playerCfg().back !== 'twice' || !S.ctx || S.ctx.trailer || !S.playStarted || (P.isNotice && P.isNotice())) { return false; }
        if (_backAt && Date.now() - _backAt < BACK_AGAIN_MS) { _backAt = 0; return false; }
        _backAt = Date.now();
        showOSD(false);
        U.toast(U.t('Press BACK again to leave'), BACK_AGAIN_MS);
        return true;
    }

    // ----- for the other parts (and js/player.js) -----
    P.barShown = function () { return _barOpen; };
    P.menuOpen = menuOpen; P.scrubbing = scrubbing; P.skipShown = skipShown; P.resetControls = resetControls;
    P.rootMenu = rootMenu;
    P.showOpening = showOpening; P.hideOpening = hideOpening; P.closeControls = closeControls; P.showSkip = showSkip; P.skipTick = skipTick; P.renderScrub = renderScrub; P.topMenu = topMenu;
    P.closeMenu = closeMenu; P.pushMenu = pushMenu; P.popMenu = popMenu; P.replaceTop = replaceTop; P.applyAspect = applyAspect;
    P.openChannels = openChannels; P.canChannels = canChannels; P.closeChannels = closeChannels; P.channelsShown = function () { return !!_chl; };
    P.handleKey = handleKey; P.ytLinksTick = ytLinksTick; P.phoneLink = phoneLink;
})(PlayerParts);
