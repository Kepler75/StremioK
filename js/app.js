/* Bootstrap + navigation router. Global namespace: App */
var App = (function () {
    'use strict';

    var _current = 'home';
    var _stack = [];   // frames: { screen, focus }
    var _lastBackAt = 0;   // debounce BACK across keydown + tizenhwkey

    function screenEl(name) { return U.byId('screen-' + name); }

    function showScreen(name) {
        if (name !== _current) { U.crumb(name); }
        if (name !== 'home' && Player.isBehind && Player.isBehind()) { Player.exit(); }   // (live TV behind the menus: Home's only)
        ['home', 'discover', 'detail', 'search', 'settings', 'addaddon'].forEach(function (n) {
            var el = screenEl(n);
            if (el) { el.className = 'screen' + (n === name ? '' : ' hidden'); }
        });
        _current = name;
    }

    // Title / person pages kept whole behind the current one; further back, only what to open.
    var DETAIL_KEPT = 6;
    function pushFrame() {
        var f = { screen: _current, focus: Focus.current() };
        // Leaving a title / person page for another one: keep it to redraw on Back.
        if (_current === 'detail') { f.detail = Views.detailSnapshot(); }
        _stack.push(f);
        for (var i = _stack.length - 1, kept = 0; i >= 0; i--) {
            var d = _stack[i].detail;
            if (d && !d.light && ++kept > DETAIL_KEPT && Views.lightSnapshot) { _stack[i].detail = Views.lightSnapshot(d); }
        }
    }

    function openDetail(type, id, preview, target, opts) {
        if (!id) { return; }
        U.crumb('title ' + type + ' ' + ('' + id).slice(0, 40));
        pushFrame();
        showScreen('detail');
        Views.renderDetail(type, id, preview, target, opts);
    }

    // Go to a Home tab from the shared top menu (works from any screen).
    // A screen left for good (BACK out of it, or Home from the menu: not one kept to come back
    // to): what it was still downloading is stopped.
    function abandon(name) { if (Views.leaveScreen) { Views.leaveScreen(name); } }

    function goHome(tab) {
        U.crumb('home: ' + tab);
        Views.setHomeTab(tab);
        ['detail', 'discover', 'search'].forEach(abandon);   // (the stack cleared: none of them is coming back)
        _stack = [];           // Home is the root
        showScreen('home');
        Views.renderHome();
        focusOn('home');
    }

    // Live TV: skip the info page — load sources and (if a single one) play immediately.
    // channels: { list: [{ meta, card }], idx } — the row it was picked from, for CH+/CH−
    function openLive(type, id, preview, channels, opts) {
        if (!id) { return; }
        pushFrame();
        showScreen('detail');
        Views.renderLive(type, id, preview, channels, opts);
    }

    // A person's page (from a title's cast row): TMDB's, or ('name:<name>') Wikipedia's.
    function openPerson(personId, name, opts) {
        pushFrame();
        showScreen('detail');
        Views.renderPerson(personId, name, opts);
    }

    // Close a live player directly back to the screen/card that launched it. The
    // originating screen stays mounted while the player is open, so restoring its
    // saved focus node also preserves the grid's horizontal and vertical scroll.
    // focusNode: the card to land on instead (the channel you switched to with CH+/CH−); liveId:
    // that channel, for the Guide tab, which lands on it at the time now (Views.guideBackOn: its
    // cells from when it was played may be gone, or show hours long past).
    function returnFromLive(focusNode, liveId) {
        var f = _stack.pop();
        if (!f) { goHome(); return; }
        if (f.screen !== _current) { abandon(_current); }
        showScreen(f.screen);
        var guide = liveId && f.screen === 'home' && Views.guideBackOn ? Views.guideBackOn(liveId) : null;
        var alt = focusNode && document.documentElement.contains(focusNode) ? focusNode : null;
        Focus.setScope(screenEl(f.screen), guide || alt || f.focus);
    }

    // After a screen is drawn, focus must be on it. A drawing path that doesn't put it there
    // leaves it on the screen just hidden, where the remote seems frozen until BACK.
    function focusOn(name) {
        var el = screenEl(name), cur = Focus.current();
        if (el && !(cur && el.contains(cur))) { Focus.setScope(el); }
    }

    // A Kids profile's Settings: the parental PIN first, each time they're opened (Settings ›
    // Profiles: a Kids profile needs one). pinGiven: just asked.
    function openSettings(pinGiven) {
        if (pinGiven !== true && typeof Profiles !== 'undefined' && Profiles.kids && Profiles.kids() && Profiles.hasParental() && Views.askPin) {   // (none set — a Kids profile from before: open, to set one)
            Views.askPin({ title: U.t('Parental PIN'), note: U.t('Settings are locked in a Kids profile.'), check: function (pin) { return Profiles.checkParental(pin); },
                ok: function () { openSettings(true); } });
            return;
        }
        pushFrame();
        showScreen('settings');
        Views.settingsRoot();
        focusOn('settings');
    }

    function openSearch() {
        pushFrame();
        showScreen('search');
        Views.renderSearch();
        focusOn('search');
    }

    function openDiscover() {
        pushFrame();
        showScreen('discover');
        Views.renderDiscover();
        focusOn('discover');
    }

    function openEntry(cfg) {
        pushFrame();
        showScreen('addaddon');
        Views.renderEntry(cfg);
    }

    // On a main page (Home's tabs, Discover, Search, Settings), BACK goes to the top menu first
    // (its current item; DOWN comes back), and from there to the page before, or (nothing
    // before: Home) asks "Exit StremioK?". Also a way out if focus is ever lost on a page.
    var MAIN_SCREENS = { home: 1, discover: 1, search: 1, settings: 1 };
    function toTopMenu() {
        if (!MAIN_SCREENS[_current]) { return false; }
        var scr = screenEl(_current), head = scr && scr.querySelector('.home-header');
        if (!head) { return false; }
        var cur = Focus.current();
        if (cur && head.contains(cur) && scr.contains(cur)) { return false; }   // (there already)
        var item = head.querySelector('.tab-pill.active, .hchip.active') || head.querySelector('.focusable');
        if (!item) { return false; }
        head.__lastContent = (cur && scr.contains(cur)) ? cur : null;
        Focus.setScope(scr, item);
        return true;
    }

    function back() {
        if (Player.isActive()) { Player.exit(); return; }
        if (Views.isModalOpen()) { Views.closeModal(); return; }
        if (_current === 'detail' && Views.backInDetail()) { return; }
        if (_current === 'settings' && Views.backInSettings()) { return; }
        if (Views.backInSearch && Views.backInSearch()) { return; }   // (StremioK's keyboard, in Search, Discover or a setting's words: closed, the text kept)
        if (_current === 'home' && Views.backInLocal && Views.backInLocal()) { return; }   // (the Local tab: up a folder)
        if (toTopMenu()) { return; }
        var f = _stack.pop();
        if (!f) { askExit(); return; }
        if (f.screen !== _current) { abandon(_current); }
        showScreen(f.screen);
        if (f.detail) { Views.restoreDetail(f.detail); return; }   // the previous title / person page
        // Refresh home when returning if Continue Watching / poster / addons changed, or
        // its rows are stale; focus goes back to the card the user left from.
        if (f.screen === 'home' && Views.homeDirty()) {
            Views.renderHome(f.focus);
        } else {
            Focus.setScope(screenEl(f.screen), f.focus);
        }
    }

    // Asked, so a stray BACK (one left over from closing the player) never closes the app; focus
    // starts on Exit, so BACK, OK leaves.
    function askExit() { Views.confirm(U.t('Exit StremioK?'), U.t('Exit'), exitApp, { plain: true, focusYes: true }); }
    // The TV's own exit where StremioK has it (the sideloaded app). A TizenBrew module's page
    // doesn't get it: the window closed instead, and if it's still open, the TV's way said.
    function exitApp() {
        U.sessionState('exit');
        try {
            if (window.tizen && tizen.application) { tizen.application.getCurrentApplication().exit(); return; }
        } catch (e) { U.log('app', 'Exit: the TV\'s exit failed (' + e.message + ')'); }
        try { window.close(); } catch (e2) {}
        setTimeout(function () {
            U.log('app', 'Exit: still open after closing the window (' + (typeof YTPlay !== 'undefined' && YTPlay.installMode ? YTPlay.installMode() : '?') + ')');
            U.toast(U.t('Hold BACK to close StremioK'), 4000);
        }, 500);
    }

    function onKey(action) {
        // Debounce BACK globally (before any routing): keydown(10009) and tizenhwkey both
        // fire for one press, and during playback the first goes to the player — without
        // this, the duplicate leaks through after exit and can close the app.
        if (action === 'BACK') {
            var nowb = Date.now();
            if (nowb - _lastBackAt < 500) { return true; }
            _lastBackAt = nowb;
        }
        if (action === 'GUIDE') { guideKey(); return true; }
        if (Player.isBehind && Player.isBehind() && Player.behindKey(action)) { return true; }   // (▶ ■ CH+/−: live TV behind the menus)
        if (Player.isActive()) { return Player.handleKey(action); }   // (a held OK too: the player's Cast & more has a menu behind it)
        if (action === 'INFO') { action = 'OK_LONG'; }   // (away from the player INFO is a held OK: the same menus, for a remote whose held OK doesn't reach the TV as one, #45)
        if (Views.moveKey && Views.moveKey(action)) { return true; }   // (a Continue Watching card being moved)
        switch (action) {
            case 'LEFT': Focus.move('LEFT'); return true;
            case 'RIGHT': Focus.move('RIGHT'); return true;
            case 'UP': {
                // an item can decide where UP goes (e.g. Discover's first row -> its pickers)
                var cu = Focus.current();
                if (cu && cu.__navUP && cu.__navUP() !== false) { return true; }
                Focus.move('UP');
                return true;
            }
            case 'DOWN': {
                var c = Focus.current();
                if (c && c.__navDOWN && c.__navDOWN() !== false) { return true; }
                Focus.move('DOWN');
                return true;
            }
            case 'OK': Focus.clickCurrent(); return true;
            case 'OK_LONG': {
                var cur = Focus.current();
                if (cur && cur.__onlongpress) { cur.__onlongpress(cur); }
                else { Focus.clickCurrent(); }
                return true;
            }
            case 'BACK': back(); return true;
            case 'PLAY':
            case 'PLAYPAUSE': {   // (a movie, an episode or a channel: its top source, as with Skip the source list on)
                var cp = Focus.current();
                if (cp && cp.__onplay) { cp.__onplay(cp); }
                else if (_current === 'detail' && !Views.isModalOpen()) { Views.playKey(); }
                return true;
            }
            default:
                if (/^NUM\d$/.test(action)) { numberKey(+action.slice(3)); }
                return true;
        }
    }

    // The remote's GUIDE key: the Guide tab (once a TV guide is read: it's in the top menu), the
    // player closed first. Not over a popup, nor while an addon's link is typed.
    function guideKey() {
        var on = (Views.menuItems ? Views.menuItems() : []).some(function (m) { return m.key === 'guide'; });
        if (!on) { U.toast(U.t('No TV guide yet (Settings › Content › IPTV › Guide link)'), 3000); return; }
        if (Player.isActive()) { Player.exit(); }
        else if (Views.isModalOpen() || _current === 'addaddon') { return; }
        goHome('guide');
    }

    // Number keys away from the player: 0 Settings, 1–9 the top menu's items as they show (1:
    // Watching, the rest in your order: Views.menuItems). Not over a popup, nor on a page where
    // something's being typed.
    function numberKey(n) {
        if (Views.modalDigit && Views.modalDigit(n)) { return; }   // (a PIN being typed)
        if (Views.oskDigit && Views.oskDigit(n)) { return; }   // (typed on StremioK's keyboard: only with focus on its keys)
        if (Views.isModalOpen() || _current === 'addaddon') { return; }
        if (n === 0) { if (_current !== 'settings') { openSettings(); } return; }
        var m = (Views.menuItems ? Views.menuItems() : [])[n - 1];
        if (!m) { return; }
        if (m.key === 'discover') { if (_current !== 'discover') { openDiscover(); } }
        else if (m.key === 'search') { if (_current !== 'search') { openSearch(); } }
        else { goHome(m.key); }
    }

    function actualStart() {
        Player.init();
        Keys.init();
        Keys.setHandler(onKey);
        Views.applyAppearance();   // background / accent color from Settings
        // A 2016 TV (Tizen 2.x): its service takes about two minutes to start, so it is
        // started here, while you browse, not at the first play that needs it (YTPlay.ensureService).
        if (/Tizen 2\./.test((typeof navigator !== 'undefined' && navigator.userAgent) || '') && typeof YTPlay !== 'undefined' && YTPlay.ensureService && YTPlay.installMode() === 'wgt') {
            setTimeout(function () { YTPlay.ensureService().then(function () { U.log('player', 'StremioK’s service is up (started at launch)'); }, function () {}); }, 8000);
        }
        // Who's watching (two or more profiles, unless you turned the question off; not when opened
        // from a home bar tile): asked before anything else starts, so nothing is sent to Trakt,
        // a Stremio account or a media server for the wrong person (js/profiles.js).
        var fromTile = typeof HubPreview !== 'undefined' && HubPreview.fromTile && HubPreview.fromTile();
        var switched = typeof Profiles !== 'undefined' && Profiles.justSwitched && Profiles.justSwitched();   // (just picked: not asked again)
        if (typeof Profiles !== 'undefined' && Profiles.ask() && !fromTile && !switched && Views.profilePicker) { Views.profilePicker(started, null, true); return; }
        // opened straight into a profile with a PIN (not just picked: asked then): asked first;
        // BACK: who's watching (two or more), else asked again
        var me = typeof Profiles !== 'undefined' && Profiles.active ? Profiles.active() : null;
        if (me && me.pin && !switched && Views.askPin) {
            (function askMine() {
                Views.askPin({ title: U.t('PIN for “{name}”', { name: me.name }), check: function (pin) { return Profiles.checkPin(me.id, pin); }, ok: started,
                    cancel: function () { if (Profiles.count() > 1 && Views.profilePicker) { Views.profilePicker(started, null, true); } else { setTimeout(askMine, 0); } } });
            })();
            return;
        }
        started();
    }
    // Settings › Home › Start on › Last IPTV channel / Last Guide channel: the channel last watched
    // played at launch (its group the row CH+ / CH− go through; BACK: the IPTV tab, or the Guide
    // on it), once the playlists are read; not if it's gone from them, nor from a home bar tile.
    function lastChannel() {
        if (typeof Stremio === 'undefined' || typeof IPTV === 'undefined' || (Stremio.getPrefs().startTab !== 'lastch' && Stremio.getPrefs().startTab !== 'lastguide') || (typeof HubPreview !== 'undefined' && HubPreview.fromTile && HubPreview.fromTile())) { return; }
        var last = U.store.get('stremiok.iptv.last', null);
        if (!last || typeof last.id !== 'string') { return; }
        if (last.addon && !IPTV.owns(last.id)) {   // (an addon's channel: its sources asked of your addons; its IPTV-tab group the row CH+ / CH− go through, when the tab's rows are in)
            var t = last.type || 'tv';
            setTimeout(function () {
                if (Player.inUse() || _current !== 'home' || Views.isModalOpen()) { return; }
                var z = Views.liveZapGroups ? Views.liveZapGroups(last.id, t) : null, list = z ? z.groups[z.at].list : [], at = -1;
                list.forEach(function (m, i) { if (m.id === last.id) { at = i; } });
                var row = at !== -1 ? { list: list.map(function (m) { return { meta: m }; }), idx: at } : null;
                openLive(t, last.id, { id: last.id, type: t, name: last.name || '', poster: last.poster || last.logo || '', logo: last.logo || '' }, row, { playBest: true });
            }, 2500);
            return;
        }
        if (!/^iptv:/.test(last.id)) { return; }
        Stremio.iptvLoad().then(function () {
            var c = IPTV.channel(last.id);
            if (!c || Player.inUse() || _current !== 'home' || Views.isModalOpen()) { return; }
            var z = IPTV.zapGroups ? IPTV.zapGroups(c.id) : null, list = z ? z.groups[z.at].list : [], at = -1;
            list.forEach(function (m, i) { if (m.id === c.id) { at = i; } });
            var row = at !== -1 ? { list: list.map(function (m) { return { meta: m }; }), idx: at } : null;
            openLive(c.type || 'tv', c.id, { id: c.id, type: c.type || 'tv', name: c.name, poster: c.logo || '' }, row, { playBest: true });
        }, function () {});
    }
    function started() {
        // The TV's database filled with old versions of what was saved: tidied up, once started
        setTimeout(function () { if (U.bigStore && U.bigStore.tidyIfNeeded) { U.bigStore.tidyIfNeeded(); } }, 30000);
        // New episodes out for the shows in Watching: said once, half a minute in (Home's ready)
        setTimeout(function () { if (Views.alertNewEpisodes && !Player.isActive()) { Views.alertNewEpisodes(); } }, 30000);
        // A newer StremioK on npm (Settings › About): said once a version, on opening only, as the episodes are
        setTimeout(function () { if (Views.checkVersion) { Views.checkVersion(true); } }, 35000);
        showScreen('home');
        Views.renderHome();
        U.mark('firstScreen');
        if (Views.updateStarted) { Views.updateStarted(); }   // (in-place updates: Home reached; see view-settings)
        lastChannel();
        if (typeof LocalMedia !== 'undefined') { LocalMedia.watch(); }   // (a USB drive plugged in? the Local tab; nothing read from it)
        document.addEventListener('visibilitychange', function () { U.sessionState(document.hidden ? 'hidden' : 'running'); }, false);
        // The TV keeps the app running in the background for days: when it comes back
        // to the foreground on Home, reload rows older than 15 minutes.
        document.addEventListener('visibilitychange', function () {
            if (document.hidden || _current !== 'home' || Player.isActive() || Views.isModalOpen()) { return; }
            Views.refreshHomeIfStale();
        }, false);
        // Pull Trakt watched + playback in the background, then refresh Home if still there.
        if (typeof Trakt !== 'undefined' && Trakt.isConnected()) {
            Trakt.refreshCaches().then(function () { if (_current === 'home') { Views.renderHome(); } });
        }
        // ...and your Stremio account, both ways (js/stremio-sync.js).
        if (typeof StremioSync !== 'undefined' && StremioSync.isConnected()) {
            StremioSync.sync().then(function () { if (_current === 'home' && !Player.isActive()) { Views.renderHome(); } });
        }
        serverMarks();
        // ...and a Nuvio account's profile, both ways (js/nuvio-sync.js; at launch, every 15 minutes).
        if (typeof NuvioSync !== 'undefined' && NuvioSync.isConnected()) { NuvioSync.start(function () { if (_current === 'home' && !Player.isActive()) { Views.renderHome(); } }); }
        if (typeof HubPreview !== 'undefined') { HubPreview.start(); }   // (the home bar's tiles: the profile in use's)
        if (typeof HomeAssistant !== 'undefined') { HomeAssistant.start(); }   // (what's on, for Home Assistant: when it's set up)
        // A configuration file imported as this new profile (Settings › Import): listed to tick now.
        var pending = U.store.get('stremiok.importpending', null);
        if (typeof pending === 'string' && pending) { U.store.remove('stremiok.importpending'); if (Views.importText) { setTimeout(function () { Views.importText(pending); }, 500); } }
    }
    // Your media servers' watched marks: read at launch, when a server is added, reloaded or
    // removed, on coming back to the foreground and every MARKS_EVERY (each one again once it's
    // 30 minutes old, js/jellyfin.js); when they changed, the cards on screen ticked again (Hide:
    // Home redrawn, if it's there).
    var MARKS_EVERY = 10 * 60000, _marksHooked = false;
    function serverMarks() {
        if (typeof Jellyfin === 'undefined' || !Jellyfin.refreshMarks) { return; }
        if (!_marksHooked) {
            _marksHooked = true;
            Jellyfin.onChange(serverMarks);
            if (typeof Plex !== 'undefined' && Plex.onChange) { Plex.onChange(serverMarks); }
            document.addEventListener('visibilitychange', function () { if (!document.hidden) { serverMarks(); } }, false);
            setInterval(serverMarks, MARKS_EVERY);
        }
        Jellyfin.refreshMarks().then(function (changed) {
            if (!changed || !Views.watchedChanged) { return; }
            Views.watchedChanged();
            if (Stremio.getPrefs().watchedCards === 'hide' && _current === 'home' && !Player.isActive() && !Views.isModalOpen()) { Views.renderHome(); }
        });
    }

    // On a cold launch the stylesheet fetch can race/fail, leaving the app unstyled.
    // Confirm the CSS applied (sentinel width) before rendering; re-request it if not.
    function start() {
        U.sessionStart();   // (did the last one close without exiting? Settings > Diagnostics)
        // Script errors nothing caught: into Settings > Diagnostics instead of vanishing
        try {
            window.addEventListener('error', function (ev) {
                U.log('script', (ev && ev.message ? ev.message : 'error') + (ev && ev.filename ? ' (' + ('' + ev.filename).split('/').pop().split('?')[0] + ':' + ev.lineno + ')' : ''));
            }, false);
            // A failure nothing waited for (newer TVs report these; Tizen 3 doesn't): one a
            // download already noted, or a stopped one, isn't noted twice.
            window.addEventListener('unhandledrejection', function (ev) {
                var r = ev && ev.reason;
                if (r && (r.logged || r.cancelled)) { return; }
                U.log('script', 'Unhandled failure: ' + ((r && (r.message || r.name)) || ('' + r)).slice(0, 300));
            }, false);
        } catch (e) {}
        // The TV's app list, for opening "where to watch" links in them (TVApps.appForService)
        if (typeof TVApps !== 'undefined' && TVApps.available()) { TVApps.installed().then(null, function () {}); }
        function styled() {
            var s = document.getElementById('css-sentinel');
            return s && s.offsetWidth === 11;
        }
        // Not applied (a failed read on a cold start): asked again through one extra
        // stylesheet node (its address changed each time, never a new node), at once and after
        // 1, 2, 4 and 8 s; started as soon as it applies (its load event, or a check every
        // 250 ms where the TV doesn't report that), else after the last wait anyway (logged).
        var started = false, poll = null, timer = null, attempt = 0, retryLink = null;
        function go(why) {
            if (started) { return; }
            started = true;
            if (poll) { clearInterval(poll); }
            if (timer) { clearTimeout(timer); }
            if (styled()) { U.mark('css'); } else if (why) { U.log('display', why); }
            actualStart();
        }
        function check() { if (styled()) { go(); } }
        if (styled()) { go(); return; }
        function retry() {
            if (started) { return; }
            if (attempt >= CSS_RETRY_MS.length) { go('The stylesheet didn’t load: started without it'); return; }
            if (!retryLink) {
                retryLink = document.createElement('link');
                retryLink.rel = 'stylesheet';
                retryLink.onload = check;
                document.head.appendChild(retryLink);
            }
            retryLink.href = 'css/style.css?rl=' + Date.now();
            timer = setTimeout(retry, CSS_RETRY_MS[attempt++]);
        }
        poll = setInterval(check, 250);
        retry();
    }
    var CSS_RETRY_MS = [1000, 2000, 4000, 8000];

    return {
        start: start, back: back,
        openDetail: openDetail, openLive: openLive, openPerson: openPerson, openDiscover: openDiscover, returnFromLive: returnFromLive, goHome: goHome,
        openSettings: openSettings, openSearch: openSearch, openEntry: openEntry, current: function () { return _current; }
    };
})();

window.onload = function () { App.start(); };   // (the home bar preview starts once StremioK has: see started())
