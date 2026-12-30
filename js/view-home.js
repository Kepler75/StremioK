/* Views, part 2 of 6 — Home: tabs, catalog rows (loading, saved copy, refresh), the details strip, Continue Watching (one card per show, NEW badges).
   Parts share one namespace, ViewParts (V): each part publishes the functions the
   others use, and borrows theirs through the small forwarders below (resolved when
   called, so load order only matters for js/views.js, which assembles Views). */
(function (V) {
    'use strict';

    // ----- from the other parts -----
    function _current() { return V._current.apply(null, arguments); }   // core
    function buildTopMenu() { return V.buildTopMenu.apply(null, arguments); }   // core
    function closeModal() { return V.closeModal.apply(null, arguments); }   // core
    function isModalOpen() { return V.isModalOpen.apply(null, arguments); }   // core
    function confirm() { return V.confirm.apply(null, arguments); }   // core
    function pickList() { return V.pickList.apply(null, arguments); }   // core
    function posterCard() { return V.posterCard.apply(null, arguments); }   // core
    function scr() { return V.scr.apply(null, arguments); }   // core
    function showModal() { return V.showModal.apply(null, arguments); }   // core

    // ================= HOME =================
    // Home is split into tabs (pills at the top). Continue Watching is local; the
    // other three are the catalog rows of that Stremio type, in the user's
    // Home-Feeds order/visibility. A tab only appears when it has content.
    var HOME_TABS = [
        { key: 'continue', icon: '▶', label: U.t('Watching') },   // (Continue Watching: short, the menu is full)
        { key: 'calendar', icon: '📅', label: U.t('Calendar') },   // (coming up, and what you watched: see calendarRows)
        { key: 'movie', icon: '🎬', label: U.t('Movies') },
        { key: 'series', icon: '📺', label: U.t('Series') },
        { key: 'tv', icon: '📡', label: 'IPTV' },
        { key: 'guide', icon: '☰', label: U.t('Guide') },   // (the IPTV channels' TV guide as a grid, once one is read: see js/view-guide.js)
        { key: 'radio', icon: '📻', label: U.t('Radio') },
        { key: 'sport', icon: '⚽', label: U.t('Sports') },
        { key: 'youtube', icon: '📹', label: 'YouTube' },   // (StremioK's YouTube catalogs, an addon's YouTube / channel ones: see isYouTubeCat)
        { key: 'local', icon: '💾', label: U.t('Local') }   // (a USB drive plugged in: see LocalMedia)
    ];
    function hasLocal() { return typeof LocalMedia !== 'undefined' && LocalMedia.present(); }
    function hasGuide() { return typeof EPG !== 'undefined' && !!EPG.hasAny && EPG.hasAny(); }
    // IPTV channels read (the IPTV tab shows then, its rows coming: they're read after your
    // addons, and Home builds them only when it's drawn)
    function hasIptvTv() {
        var l = typeof IPTV !== 'undefined' && IPTV.channels ? IPTV.channels() : [];
        var any = Stremio.getPrefs().liveTabs === 'iptv';   // (Sports and Radio inside IPTV: theirs count)
        for (var i = 0; i < l.length; i++) { if (!l[i].guideOnly && (l[i].type === 'tv' || any)) { return true; } }
        return false;
    }

    // The top menu's order (Settings › Home › Menu): Watching first and Settings last, the
    // rest (the tabs, Discover, Search) in yours. A saved order is kept as far as it goes: an
    // item it doesn't have (one added since) goes after the one it usually follows, and one
    // that no longer exists is dropped.
    var MENU_ITEMS = HOME_TABS.filter(function (t) { return t.key !== 'continue'; }).map(function (t) { return t.key; }).concat(['discover', 'search']);
    function menuOrder() {
        var out = [];
        (Stremio.getPrefs().menuOrder || []).forEach(function (k) { if (MENU_ITEMS.indexOf(k) !== -1 && out.indexOf(k) === -1) { out.push(k); } });
        MENU_ITEMS.forEach(function (k, i) {
            if (out.indexOf(k) !== -1) { return; }
            var at = 0;
            for (var j = i - 1; j >= 0; j--) { var p = out.indexOf(MENU_ITEMS[j]); if (p !== -1) { at = p + 1; break; } }
            out.splice(at, 0, k);
        });
        return out;
    }
    function moveMenuItem(key, dir) {
        var o = menuOrder();
        if (!U.moveIn(o, o.indexOf(key), dir)) { return false; }
        Stremio.setPref('menuOrder', o);
        return true;
    }
    // What the top menu shows, left to right, before Settings: Watching, then in your order the
    // tabs showing (availableTabs), Discover and Search. [{ key, tab }] (tab: a Home tab's entry).
    function menuItems() {
        var tabs = availableTabs(), byKey = {}, out = [];
        tabs.forEach(function (t) { byKey[t.key] = t; });
        if (byKey['continue']) { out.push({ key: 'continue', tab: byKey['continue'] }); }
        menuOrder().forEach(function (k) {
            if (k === 'discover' || k === 'search') { out.push({ key: k }); }
            else if (byKey[k]) { out.push({ key: k, tab: byKey[k] }); }
        });
        return out;
    }

    // Which tabs to show in the top menu (needs the home catalogs). Before they've loaded: the
    // tabs the last launch ended with (LAST_TABS_KEY), and any whose catalogs are already coming;
    // none saved yet (a new install): Movies and Series. So a tab with nothing in it (Sports,
    // YouTube) doesn't show for a moment and then go (2.4.10.1). Tabs you hid (Settings › Home ›
    // Menu) aren't shown; Watching always is.
    var LAST_TABS_KEY = 'stremiok.lasttabs';
    var _lastTabs = (function () { var l = U.store.get(LAST_TABS_KEY, null); return Object.prototype.toString.call(l) === '[object Array]' ? l : null; })();   // (read once, as StremioK starts)
    function lastTabs() { return _lastTabs; }
    function availableTabs() {
        var hidden = Stremio.getPrefs().hiddenTabs || [];
        function shown(t) { return t.key === 'continue' || (hidden.indexOf(t.key) === -1 && (t.key !== 'guide' || hasGuide())); }
        function filled(t) { return catsForTab(t.key).length > 0 || (t.key === 'tv' && hasIptvTv()); }
        if (_homeCatalogs === null || _homeFirstLoad) {   // first load still running
            var last = lastTabs();
            return HOME_TABS.filter(function (t) {
                if (!shown(t)) { return false; }
                if (t.key === 'continue' || t.key === 'calendar' || t.key === 'guide') { return true; }
                if (t.key === 'local') { return hasLocal(); }
                return (last ? last.indexOf(t.key) !== -1 : (t.key === 'movie' || t.key === 'series')) || filled(t);
            });
        }
        var tabs = HOME_TABS.filter(function (t) {
            return shown(t) && (t.key === 'continue' || t.key === 'calendar' || t.key === 'guide' || (t.key === 'local' ? hasLocal() : filled(t)));
        });
        var keys = tabs.map(function (t) { return t.key; }).filter(function (k) { return k !== 'continue' && k !== 'calendar' && k !== 'guide' && k !== 'local'; });
        // (for the next launch's first moments: written once a session, then when it changes; not
        // read here, a page's storage reads being few)
        if (!_lastTabs || _lastTabs.join(',') !== keys.join(',')) { _lastTabs = keys; U.store.set(LAST_TABS_KEY, keys); }
        return tabs;
    }

    // YouTube's tab: StremioK's own YouTube catalogs (whatever type you gave one: "Podcasts"),
    // and another addon's YouTube or channel catalogs (YouTubio's "YouTube", Stremio's "channel").
    // (Home's copies of a catalog, and the ones saved for the next launch, keep only its name,
    // type and titles: a YouTube one carries yt, as its addon isn't kept with them)
    function isYouTubeCat(c) {
        var m = c.addon && c.addon.manifest;
        return !!c.yt || !!(m && m.id === 'org.stremiok.youtube') || /^(youtube|channel)$/i.test('' + c.type);
    }
    function copyCat(c, metas, more) {   // (name, type, titles: and yt when it's one; src: its catalog, See all)
        var o = { name: c.name, type: c.type, metas: metas };
        if (c.yt) { o.yt = true; }
        if (c.src) { o.src = c.src; }
        if (more) { Object.keys(more).forEach(function (k) { o[k] = more[k]; }); }
        return o;
    }
    // Which cached catalogs belong to a tab (tabOf). Movies, series, sports, radio and YouTube go
    // to their own tabs, live TV (LIVE_TYPES, IPTV playlists) to IPTV. Another type (a debrid
    // library's "RealDebrid", "other") goes by what it lists (byItems); anything still unclear
    // isn't on Home ('': Discover has it). ("anime" never gets here: see Stremio's discoverOnly.)
    var LIVE_TYPES = { tv: 1, events: 1, event: 1, live: 1, livetv: 1, iptv: 1 };
    var TITLE_IDS = /^(tt\d+|tmdb:|tvdb:|kitsu:|mal:|anilist:|anidb:)/i;
    function tabOf(c) {
        var n = (c.metas || []).length;
        if (c._tab !== undefined && c._tabN === n) { return c._tab; }   // (worked out again once it has titles)
        var t = ('' + (c.type || '')).toLowerCase(), tab;
        if (isYouTubeCat(c)) { tab = 'youtube'; }
        else if (t === 'movie' || t === 'series' || t === 'radio') { tab = t; }
        else if (t === 'sport' || t === 'sports') { tab = 'sport'; }
        else if (LIVE_TYPES[t]) { tab = 'tv'; }
        else { tab = byItems(c); }
        c._tab = tab; c._tabN = n;
        return tab;
    }
    // Mostly films or series (60% of its first 50 titles): that tab. Title ids, and "anime",
    // "series" or "show" in its name or type: Series ("movie" / "film": Movies). Else ''.
    function byItems(c) {
        var ms = (c.metas || []).slice(0, 50), mv = 0, sr = 0, ids = 0;
        if (!ms.length) { return ''; }
        ms.forEach(function (m) {
            var mt = ('' + ((m && m.type) || '')).toLowerCase();
            if (mt === 'movie') { mv++; } else if (mt === 'series') { sr++; }
            if (TITLE_IDS.test('' + ((m && m.id) || ''))) { ids++; }
        });
        if (mv + sr >= ms.length * 0.6) { return mv > sr ? 'movie' : 'series'; }
        if (ids >= ms.length * 0.6) {
            var hint = (c.type + ' ' + (c.name || '') + ' ' + ((c.def && c.def.name) || '')).toLowerCase();
            if (/movie|film|pel[ií]cula/.test(hint)) { return 'movie'; }
            if (/anime|series|show|serie/.test(hint)) { return 'series'; }
        }
        return '';
    }
    // Settings › Home › Sports and Radio: inside IPTV — their catalogs on the IPTV tab, after TV's
    // (TV, then Sports, then Radio), and no Sports or Radio tab.
    var LIVE_ORDER = { tv: 0, sport: 1, radio: 2 };
    function liveInIptv() { return Stremio.getPrefs().liveTabs === 'iptv'; }
    function catsForTab(key) {
        if (liveInIptv() && (key === 'sport' || key === 'radio')) { return []; }
        var out;
        if (liveInIptv() && key === 'tv') {
            var all = (_homeCatalogs || []).filter(function (c) { return LIVE_ORDER[tabOf(c)] !== undefined; });
            out = all.map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) { return (LIVE_ORDER[tabOf(a.c)] - LIVE_ORDER[tabOf(b.c)]) || (a.i - b.i); }).map(function (x) { return x.c; });
        } else {
            out = (_homeCatalogs || []).filter(function (c) { return tabOf(c) === key; });
        }
        return LIVE_ORDER[key] === undefined ? out : liveExtras(key, out);
    }
    // (#43) Your addons' channels as your playlists' are: Hide channels with these words leaves
    // theirs out too, and your favorite ones are a ★ Favorites row first when no playlist gives one.
    function liveExtras(key, cats) {
        if (typeof IPTV === 'undefined') { return cats; }
        var hide = IPTV.hiddenLive ? IPTV.hiddenLive() : null;
        if (hide) {
            cats = cats.map(function (c) {
                if (!c.metas || !c.metas.length || IPTV.owns(c.metas[0] && c.metas[0].id)) { return c; }
                var keep = c.metas.filter(function (m) { return !hide(m); });
                return keep.length === c.metas.length ? c : Object.assign({}, c, { metas: keep });
            });
        }
        var kinds = key === 'tv' && liveInIptv() ? ['tv', 'sport', 'radio'] : [key];
        var favs = IPTV.liveFavMetas ? IPTV.liveFavMetas(kinds) : [];
        var hasRow = cats.some(function (c) { return c.src && c.src.def && c.src.def._favs; });   // (your playlists' ★ Favorites row: it lists these too)
        if (favs.length && !hasRow && !IPTV.getPlaylists().some(function (p) { return !p.off; })) {
            cats = [{ id: 'live_favs', type: key, name: U.t('★ Favorites'), metas: favs, _liveFavs: true }].concat(cats);
        }
        return cats;
    }
    // The tab the channel browser draws: 'all' for IPTV with Sports and Radio inside it.
    function browserKind(tab) { return tab === 'tv' && liveInIptv() ? 'all' : tab; }
    function browserTab(tab) { return (tab === 'tv' || tab === 'sport' || tab === 'radio') && !!V.iptvBrowserOn && V.iptvBrowserOn(tab); }
    // The IPTV tab's catalogs from your addons (not your playlists': their channels are iptv:…),
    // for the channel browser (js/view-iptv.js), which lists them after your playlists' groups.
    V.addonLiveCatalogs = function (kind) {
        return catsForTab(kind === 'all' || !kind ? 'tv' : kind).filter(function (c) { return !c._liveFavs && c.metas && c.metas.length && !(typeof IPTV !== 'undefined' && IPTV.owns(c.metas[0] && c.metas[0].id)); });   // (your favorites: the browser's own ★ group)
    };
    var _homeCatalogs = null;   // [{name,type,metas}] — fetched once per session, filtered per tab
    // (#43) Your addons' live channels Home lists (the IPTV, Sports and Radio tabs' rows, and your
    // favorite ones) told to the TV guide, which matches them in your Extra TV guides (js/epg.js).
    // The TV guide gets every channel of your addons' live catalogs, not only the cards a Home
    // row shows (#48): the catalog as it came, kept here by row (type|name), and one that pages
    // asked for its next pages after its row is in, in the background (up to GUIDE_CHANNELS,
    // HOME_PAGES pages more), so Home isn't slower. Not in Home's saved copy.
    var GUIDE_CHANNELS = 500;
    var _guideLists = {};
    function keepForGuide(cat, metas) {
        var key = cat.type + '|' + cat.name;
        if ((cat.addon && cat.addon.__local) || metas.pending || !metas.length
            || LIVE_ORDER[tabOf({ type: cat.type, name: cat.name, addon: cat.addon, def: cat.def, metas: metas })] === undefined) { delete _guideLists[key]; return; }
        _guideLists[key] = metas;
        // (fewer than a row asked for: the catalog ran out; Unlimited: every page asked already)
        if (metas.length < rowCards() || metas.length >= GUIDE_CHANNELS || !catalogPages(cat)) { return; }
        pageOn(cat, metas.slice(), GUIDE_CHANNELS, HOME_PAGES).then(function (all) {
            if (_guideLists[key] !== metas || all.length <= metas.length) { return; }   // (read again meanwhile, or nothing more)
            _guideLists[key] = all;
            guideAddonChannels();
        });
    }
    function guideAddonChannels() {
        if (typeof EPG === 'undefined' || !EPG.setAddonChannels || typeof IPTV === 'undefined') { return; }
        var out = [];
        (_homeCatalogs || []).forEach(function (c) {
            if (LIVE_ORDER[tabOf(c)] === undefined || !c.metas || !c.metas.length || IPTV.owns(c.metas[0] && c.metas[0].id)) { return; }
            (_guideLists[c.type + '|' + c.name] || c.metas).forEach(function (m) { if (m && m.id && !IPTV.owns(m.id)) { out.push(Object.assign({}, m, { _group: c.name })); } });
        });
        (IPTV.liveFavMetas ? IPTV.liveFavMetas(['tv', 'sport', 'radio']) : []).forEach(function (m) { if (m && m.id && !IPTV.owns(m.id)) { out.push(m); } });
        EPG.setAddonChannels(out);
    }
    var _homeTab = null;        // active tab key
    var _homeDirty = false;     // set when Continue Watching / poster / addons changed
    // Picking a tab (or opening the app) puts focus on the tab's first title. 'new' for the
    // render right after the pick; 'pending' while that tab's rows are still loading, kept
    // only as long as focus stays on the tab's pill, so it never pulls focus from elsewhere.
    var _focusFirstCard = 'new';
    var _tabRows = {};          // tab key -> built .rows element, re-attached on tab switches until Home is dirty
    var ROW_BATCH = 6;          // catalog rows rendered up front; more are added as focus nears the bottom

    // Home rows are reloaded when Home is (re)entered and they're older than this, so
    // catalogs that change on the addon side (a library, a watchlist) stay current even
    // though the TV keeps the app running for days.
    var HOME_MAX_AGE = 15 * 60 * 1000;
    var _homeLoadedAt = 0;
    var _homeLoading = false;

    function markHomeDirty() { _homeDirty = true; }
    function homeStale() {
        return _homeCatalogs !== null && !_homeLoading && Date.now() - _homeLoadedAt > HOME_MAX_AGE;
    }
    function homeDirty() { return _homeDirty || homeStale(); }
    function clearCatalogCache() { _homeCatalogs = null; _guideLists = {}; _homeDirty = true; _reloadOnly = null; U.store.remove(HOME_SNAP_KEY); if (U.bigStore) { U.bigStore.remove(HOME_CACHE_KEY); } }
    // One addon added, refreshed or removed (or an IPTV playlist changed, or the feeds
    // reordered): reload just its rows; every other row keeps what it has, with no request.
    // url: the addon ('local:iptv' for IPTV); none: nothing to fetch (only the set / order
    // of rows changed). Calls before the reload runs add up.
    // An addon Home had no rows from (IPTV read after your addons, a first playlist) is one too:
    // its rows asked for, its tabs added to the menu when they come.
    var _reloadOnly = null;   // { addon url: 1 } for the next reload, else a full one
    function refreshAddonRows(url) {
        if (_homeCatalogs === null) { clearCatalogCache(); return; }   // nothing loaded yet: a full load anyway
        _reloadOnly = _reloadOnly || {};
        if (url) { _reloadOnly[url] = 1; }
        _homeDirty = true;
        // (on Home; or the IPTV rows, none yet, read whatever's on screen, so the tab has them)
        if (!Player.isActive() && ((_current() === scr('home') && !isModalOpen()) || (url === 'local:iptv' && !catsForTab('tv').length))) { loadHomeCatalogs(); }
    }

    // Auto-refresh (Settings › Content › IPTV): every minute, whether the playlists are due —
    // their oldest download (a saved copy's own date) and the last try both that long ago — then
    // all of them and their guides read again, as Reload does, and their rows with them. Not
    // while something plays or StremioK is in the background: at the next minute after.
    var _iptvTriedAt = 0, _iptvReading = false;
    function iptvRefreshTick() {
        var h = Stremio.iptvRefreshEvery ? Stremio.iptvRefreshEvery() : 0;
        if (!h || _iptvReading || document.hidden || Player.isActive()) { return; }
        var due = h * 3600000, now = Date.now(), at = Stremio.iptvReadAt();
        if (at === Infinity || now - at < due || now - _iptvTriedAt < due) { return; }
        _iptvTriedAt = now; _iptvReading = true;
        Stremio.iptvReload().then(function () { _iptvReading = false; refreshAddonRows('local:iptv'); }, function () { _iptvReading = false; });
    }
    setInterval(iptvRefreshTick, 60000);

    // The Home rows are also saved on the TV, trimmed to what a card and the details strip
    // use, so a launch shows the last rows at once and refreshes them in the background
    // (as the 15-minute refresh does). Saved rows are only used with the same addons.
    // Two copies: a small snapshot for the launch (SNAP_ROWS rows of SNAP_CARDS cards, just
    // what a card shows) in the settings storage, read at once; and the whole (HOME_ROWS_MAX
    // rows, about HOME_BYTES_MAX) in the TV's database, written without holding up the remote,
    // which takes the snapshot's place a moment later if nothing fresh has come yet.
    var HOME_CACHE_KEY = 'stremiok.homecache', HOME_SNAP_KEY = 'stremiok.homesnap';
    var HOME_ROWS_MAX = 60, HOME_BYTES_MAX = 1500000, SNAP_ROWS = 40, SNAP_CARDS = 20;
    var SNAP_FIELDS = ['poster', 'background', 'posterShape', 'imdbRating'];   // (a rating: Ratings on posters)
    var CACHE_FIELDS = ['poster', 'background', 'thumbnail', 'logo', 'posterShape', 'releaseInfo', 'year', 'runtime', 'imdbRating'];
    function trimMeta(m) {
        var o = { id: m.id, type: m.type, name: m.name || m.title || '' };
        CACHE_FIELDS.forEach(function (k) { if (m[k] != null && m[k] !== '') { o[k] = m[k]; } });
        if (m.genres && m.genres.length) { o.genres = m.genres.slice(0, 3); }
        if (m.description) { o.description = ('' + m.description).slice(0, 320); }
        return o;
    }
    // (Home's saved rows are the TV's, kept once: the profile they're for in it, so another's are never shown: js/profiles.js)
    function addonsSig() { return (typeof Profiles !== 'undefined' && Profiles.count() > 1 ? 'profile:' + Profiles.slot() + '|' : '') + Stremio.getAddonUrls().join('|'); }
    function sizeOf(o) {   // (about how many bytes a trimmed card takes saved)
        var n = 40;
        for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) { n += k.length + ('' + o[k]).length + 6; } }
        return n;
    }
    // (written only when the rows changed; after a failed write, not again until the next launch:
    // copying ~1.5 MB into a database that refuses it, on every refresh, is wasted work)
    var _savedHomeSig = '', _homeSaveFailed = false;
    // A TV with little room (it gives an app a share of its free storage): a smaller copy.
    var SMALL_QUOTA = 50 * 1048576, HOME_BYTES_SMALL = 300000, _homeBytesMax = HOME_BYTES_MAX;
    if (U.bigStore && U.bigStore.quota) { U.bigStore.quota().then(function (q) { if (q && q.quota && q.quota < SMALL_QUOTA) { _homeBytesMax = HOME_BYTES_SMALL; } }); }
    function saveHomeCache() {
        var sig = addonsSig(), bytes = 0, cats = [];
        var what = sig + '#' + (_homeCatalogs || []).map(function (c) {
            var n = c.metas.length;
            return c.name + ':' + n + ':' + (n ? c.metas[0].id + ':' + c.metas[n - 1].id + ':' + (c.metas[0].poster || '') : '');
        }).join('|');
        if (what === _savedHomeSig) { return; }
        _savedHomeSig = what;
        (_homeCatalogs || []).slice(0, HOME_ROWS_MAX).forEach(function (c) {
            if (bytes > _homeBytesMax || c.loading) { return; }
            var metas = c.metas.map(trimMeta);
            metas.forEach(function (m) { bytes += sizeOf(m); });
            if (bytes <= _homeBytesMax) { cats.push(copyCat(c, metas)); }
        });
        if (U.bigStore && !_homeSaveFailed) {
            U.bigStore.set(HOME_CACHE_KEY, { sig: sig, cats: cats }).then(function (ok) { if (ok === false) { _homeSaveFailed = true; } });
        }
        U.store.set(HOME_SNAP_KEY, { sig: sig, cats: cats.slice(0, SNAP_ROWS).map(function (c) {
            return copyCat(c, c.metas.slice(0, SNAP_CARDS).map(function (m) {
                var o = { id: m.id, type: m.type, name: m.name };
                SNAP_FIELDS.forEach(function (k) { if (m[k] != null) { o[k] = m[k]; } });
                return o;
            }));
        }) });
    }
    function useHomeCache() {
        var c = U.store.get(HOME_SNAP_KEY, null, true), sig = addonsSig();
        if (!c || c.sig !== sig || !c.cats || !c.cats.length) { return false; }
        var snap = c.cats;
        _homeCatalogs = snap;
        guideAddonChannels();
        _homeLoadedAt = 0;   // shown now, refreshed right away in the background
        if (U.bigStore) {
            U.bigStore.get(HOME_CACHE_KEY).then(function (full) {   // (the whole, unless fresh rows came first)
                if (!full || full.sig !== sig || !full.cats || !full.cats.length || _homeCatalogs !== snap) { return; }
                _homeCatalogs = full.cats;
                guideAddonChannels();
                _homeDirty = true;   // (the rows built from the snapshot: rebuilt)
                if (_current() === scr('home') && !isModalOpen() && !_moving && !Player.isActive()) { renderHome(); } else { _homeDirty = true; }
            });
        }
        return true;
    }
    // StremioK back in the foreground: reload stale rows in the background.
    function refreshHomeIfStale() { if (homeStale()) { loadHomeCatalogs(); } }

    function menuItem(s, text) {
        var items = s.querySelectorAll('.home-header .focusable');
        for (var i = 0; i < items.length; i++) { if (items[i].textContent === text) { return items[i]; } }
        return null;
    }

    // Focus the tab's first title, or (none yet / tab empty, or preferPill) its pill.
    function focusHome(s, preferPill) {
        var firstCard = preferPill ? null : s.querySelector('.rows .card.focusable');
        Focus.setScope(s, firstCard || s.querySelector('.tab-pill.active') || undefined);
        return !!firstCard;
    }

    // The artwork the Home rows show for each title (the first row it's in, in your feed
    // order): id -> { poster, background }. Continue Watching uses it, so a show looks the
    // same there as in its row; what was saved at play time comes from the title's page
    // (often Cinemeta's plainer poster) and is only the fallback.
    var _art = null, _artFor = null;   // (kept until the rows change: they're replaced, never edited)
    function homeArt() {
        if (_art && _artFor === _homeCatalogs) { return _art; }
        var art = {};
        (_homeCatalogs || []).forEach(function (cat) {
            if (cat.type !== 'movie' && cat.type !== 'series') { return; }
            (cat.metas || []).forEach(function (m) {
                if (m && m.id && !art[m.id] && (m.poster || m.background)) { art[m.id] = { poster: m.poster, background: m.background }; }
            });
        });
        _art = art; _artFor = _homeCatalogs;
        return art;
    }

    // ----- Local: a USB drive's (or a network folder's) folders and videos (see LocalMedia) -----
    // One folder at a time, as a grid: its folders, then its videos (posters once matched to a
    // title). OK on a folder opens it, BACK goes up (then to the top menu as on any tab); OK on
    // a video plays it (a matched one through its title's page); long-press: match it by hand.
    var _local = { root: null, rel: '', listing: null, key: '', loading: '', error: '', focusRel: null };
    function localDrive() {
        var ds = LocalMedia.knownDrives();
        for (var i = 0; i < ds.length; i++) { if (ds[i].root === _local.root) { return ds[i]; } }
        return null;
    }
    function localTitle(d) {
        var name = d.dav ? '🌐  ' + d.label : LocalMedia.knownDrives().length > 1 ? 'USB · ' + d.label.replace(/^removable_/, '') : U.t('USB drive');
        return [name].concat(_local.rel ? _local.rel.split('/') : []).join('  ›  ');
    }
    function localRows(rows) {
        if (!LocalMedia.isRead()) {   // (read when the tab opens, not at launch)
            rows.appendChild(U.el('div', 'row-empty', U.t('Reading your drives and folders…')));
            LocalMedia.ensure().then(redrawLocal);
            return;
        }
        var ds = LocalMedia.knownDrives();
        if (LocalMedia.recheck && !_local.rel && !_local.rechecked) { _local.rechecked = true; LocalMedia.recheck().then(function () { _local.rechecked = false; }); }   // (a drive plugged in that the TV didn't tell about: 'drives' redraws)
        if (!ds.length) { rows.appendChild(U.el('div', 'row-empty', U.t('No USB drive. Plug one into the TV.'))); return; }
        downloadsList(rows);
        if (!localDrive()) { _local.root = ds.length === 1 ? ds[0].root : null; _local.rel = ''; _local.listing = null; _local.key = ''; }
        var d = localDrive();
        if (!d) {   // several drives: one card each
            rows.appendChild(buildGrid(ds.some(function (x) { return x.dav; }) ? U.t('Drives and network folders') : U.t('USB drives'), ds.map(function (x) {
                var c = posterCard({ id: 'drive:' + x.root, name: (x.dav ? '🌐  ' + x.label : '💾  ' + x.label.replace(/^removable_/, '')) }, 'local');
                c.className += ' local-folder';
                c.__onselect = function () { _local.root = x.root; _local.rel = ''; _local.listing = null; _local.key = ''; _local.focusRel = '__first'; renderHome(); };
                c.__onlongpress = null;
                c.__meta = { name: x.label, description: x.dav ? U.t('Network folder') + '   ·   ' + x.dav.url : x.root };
                return c;
            })));
            return;
        }
        var key = d.root + '|' + _local.rel;
        if (_local.key !== key || !_local.listing) {
            if (_local.loading !== key) {
                _local.loading = key; _local.error = '';
                LocalMedia.list(d, _local.rel).then(function (r) {
                    if (_local.loading !== key) { return; }
                    _local.loading = ''; _local.key = key; _local.listing = r;
                    if (r.via === 'service') { U.log('local', localTitle(d) + ': listed through StremioK’s service (' + r.why + ')'); }
                    redrawLocal();
                    if (!LocalMedia.matchingAsked() && LocalMedia.wouldMatch(r.entries)) { askMatching(d, r.entries); }
                    else { LocalMedia.matchFolder(d, r.entries).then(function (n) { if (n) { redrawLocal(); } }); }
                }, function (e) {
                    if (_local.loading !== key) { return; }
                    _local.loading = ''; _local.key = key; _local.listing = { entries: [] }; _local.error = (e && e.message) || '' + e;
                    U.log('local', localTitle(d) + ': ' + _local.error);
                    redrawLocal();
                });
            }
            rows.appendChild(U.el('div', 'row-empty', U.t('Reading {name}…', { name: localTitle(d) })));
            return;
        }
        var all = _local.listing.entries;
        var hidden = LocalMedia.showHidden(), entries = all.filter(function (x) {
            return (hidden || !LocalMedia.isHidden(x.name)) && (x.dir || LocalMedia.isVideo(x.name) || (LocalMedia.isStandaloneSub && LocalMedia.isStandaloneSub(all, x)));
        });
        var cards = entries.map(function (x) { return x.dir ? localFolderCard(d, x) : LocalMedia.isVideo(x.name) ? localVideoCard(d, x) : localSubCard(d, x); });
        if (!_local.rel) { cards.unshift(indexCard(d)); }   // (the drive's top: index it, when you ask)
        var up = (_local.rel || LocalMedia.knownDrives().length > 1) ? localBackCard(d) : null;
        if (up) { cards.unshift(up); }   // (a card for BACK: easier with the arrows alone)
        if (cards.length) { rows.appendChild(buildGrid(localTitle(d), cards)); }
        if (!entries.length) {
            rows.appendChild(U.el('div', 'row-empty', (cards.length ? '' : localTitle(d) + ':  ') + (_local.error ? U.t('Couldn’t read this folder ({why}).', { why: _local.error }) : U.t('No videos or folders here.'))));
        }
        if (_local.focusRel) { setTimeout(localFocus, 0); }   // (after Home's own focusing)
    }
    // Back up a folder, or back from playing: focus on that card; a folder just opened: on its
    // first item (not ⬆ Back or indexing). Looked up when it applies (the rows may have been
    // drawn again meanwhile: matches arriving), and tried again at the next drawing if absent.
    function localFocus() {
        var want = _local.focusRel;
        if (!want || _homeTab !== 'local' || _current() !== scr('home') || isModalOpen()) { return; }
        var all = scr('home').querySelectorAll('.rows .card'), hit = null;
        for (var i = 0; i < all.length && !hit; i++) {
            var id = all[i].getAttribute('data-id') || '';
            if (want === '__first' ? (id !== '..' && id.indexOf('index:') !== 0) : id === want) { hit = all[i]; }
        }
        if (!hit && want === '__first' && all.length) { hit = all[0]; }
        if (hit) { _local.focusRel = null; Focus.setScope(scr('home'), hit); }
    }
    // Stop indexing: said as it is — while it's listing the drive nothing new is kept yet (the
    // drive stays as it was indexed before, if it was); while matching, the listing and the
    // matches so far stay.
    // (d: a USB drive, or a network folder (d.dav): each said in its own words, a drive or a folder)
    function confirmStopIndexing(d, st, after) {
        var f = !!d.dav;
        confirm(st.phase === 'matching' ? (f ? U.t('Stop matching this folder’s videos? The listing and what’s been matched so far are kept; the rest can be matched later (Continue matching).')
                : U.t('Stop matching this drive’s videos? The listing and what’s been matched so far are kept; the rest can be matched later (Continue matching).'))
            : (f ? U.t('Stop indexing this folder? It hasn’t been listed yet, so nothing new is kept: it stays as it was indexed before (if it was).')
                : U.t('Stop indexing this drive? It hasn’t been listed yet, so nothing new is kept: it stays as it was indexed before (if it was).')),
            U.t('Stop'), function () { LocalMedia.stopScan(d); after(); }, { noLabel: U.t('Keep going'), plain: true });
    }
    V.confirmStopIndexing = confirmStopIndexing;
    // The drive's index (so title pages know what's on it): read only when asked.
    function indexCard(d) {
        var st = LocalMedia.status(d), busy = st.state === 'scanning', f = !!d.dav;
        var indexThis = f ? U.t('Index this folder') : U.t('Index this drive');
        var busyName = st.phase === 'matching' ? '⏳  ' + U.t('Matching {done} / {total}', { done: st.done, total: st.total }) : '⏳  ' + (f ? U.t('Listing the folder…') : U.t('Listing the drive…'));
        var c = posterCard({ id: 'index:' + d.root, name: busy ? busyName : st.state === 'none' ? '🔍  ' + indexThis : st.left ? '🔍  ' + U.t('Continue matching ({n} left)', { n: st.left }) : '🔍  ' + U.t('Index again') }, 'local');
        c.className += ' local-folder';
        c.__onlongpress = null;
        c.__meta = { name: indexThis, description: (st.state === 'none' ? U.t('Not indexed yet.') + ' ' : st.state === 'failed' ? U.t('Indexing failed: {why}.', { why: st.error }) + ' ' :
            busy ? U.t('Indexing… (OK: stop)') + ' ' : U.t('{videos} videos, {matched} matched to titles, indexed {when}.', { videos: st.videos, matched: st.matched, when: U.dayLabel(st.at) }) + ' ') +
            (LocalMedia.matchingAllowed() ? (f ? U.t('Indexing lists the folder’s videos and matches them to titles, so their title pages offer them (“On your network folder”).')
                    : U.t('Indexing lists the drive’s videos and matches them to titles, so their title pages offer them (“On your USB drive”).'))
                : (f ? U.t('Indexing lists the folder’s videos (matching them to titles is off: Settings › Content › USB drive).')
                    : U.t('Indexing lists the drive’s videos (matching them to titles is off: Settings › Content › USB drive).'))) };
        c.__onselect = function () {
            if (busy) { confirmStopIndexing(d, st, function () { renderHome(); }); return; }
            if (st.left) {
                pickList(indexThis, [['more', U.t('Continue matching ({n} titles left)', { n: st.left })], ['again', f ? U.t('Index again (list the folder afresh)') : U.t('Index again (list the drive afresh)')]], 'more', function (k) {
                    _local.focusRel = 'index:' + d.root;
                    if (k === 'more') { LocalMedia.continueMatching(d); } else { LocalMedia.scan(d); }
                    renderHome();
                });
                return;
            }
            _local.focusRel = 'index:' + d.root;
            LocalMedia.scan(d).then(function () { var s2 = LocalMedia.status(d); U.toast(s2.state === 'failed' ? (s2.error ? U.t('Indexing failed: {why}', { why: s2.error }) : U.t('Indexing failed')) : U.t('Indexed: {videos} videos, {matched} matched', { videos: s2.videos, matched: s2.matched }), 5000); });
            renderHome();
        };
        return c;
    }
    // Matching sends the titles worked out from the videos' names to your search addons: asked
    // once (until answered: again next launch), before anything is sent.
    var _askedMatching = false;
    function askMatching(d, entries) {
        if (_askedMatching || _homeTab !== 'local' || _current() !== scr('home') || isModalOpen() || Player.isActive()) { return; }
        _askedMatching = true;
        confirm(U.t('Match your videos to movies and series? Each one’s title is worked out from its name and looked up with your search addons, so they see those titles. Matched videos get posters and play as that title; without it, Local just browses. Settings › Content › USB drive changes this.'),
            U.t('Match'), function () {
                LocalMedia.setMatching(true);
                LocalMedia.matchFolder(d, entries).then(function (n) { if (n) { redrawLocal(); } });
            }, { noLabel: U.t('Don’t match'), plain: true, onNo: function () { LocalMedia.setMatching(false); } });
    }
    // ----- Downloads (js/downloads.js): at the top of the Local tab while it has any -----
    // Each: what it is, how far it's got, its speed and time left (or done, or what went wrong);
    // OK: Cancel / Retry / Remove from the list. Updated in place every few seconds (the tab is
    // drawn again only when one is added, removed or finishes).
    var _dlWatching = null, _dlShown = '', _dlRows = {};   // (key -> its status line, updated in place)
    function dlLine(x) {
        var pct = x.size ? Math.min(100, Math.floor(x.got / x.size * 100)) : 0;
        if (x.state === 'done') { return U.t('Done') + '   ·   ' + (LocalMedia.humanSize(x.size || x.got) || '') + '   ·   ' + U.t('in {folder}', { folder: x.dir.replace(/^\/opt\/media\//, '') }); }
        if (x.state === 'failed') { return U.t('Didn’t finish: {why}', { why: x.err || U.t('unknown') }) + '   ·   ' + U.t('OK to retry'); }
        if (x.state === 'queued') { return U.t('Waiting for the one before it'); }
        if (x.state === 'waiting') { return U.t('Paused ({why}), picked up again shortly', { why: x.err || U.t('connection') }) + '   ·   ' + (pct ? pct + '%' : LocalMedia.humanSize(x.got)); }
        var left = x.speed > 0 && x.size ? Math.round((x.size - x.got) / x.speed / 60) : null;
        return (x.size ? U.t('{pct}%  of  {size}', { pct: pct, size: LocalMedia.humanSize(x.size) }) : U.t('{size} so far', { size: LocalMedia.humanSize(x.got) })) +
            (x.speed > 0 ? '   ·   ' + (x.speed / 1048576).toFixed(1) + ' MB/s' : '') + (left != null ? '   ·   ' + (left < 1 ? U.t('about a minute left') : U.t('about {n} min left', { n: left })) : '');
    }
    function dlSig(list) { return list.map(function (x) { return x.key + ':' + (x.state === 'done' || x.state === 'failed' ? x.state : 'on'); }).join('|'); }
    function downloadsList(rows) {
        if (typeof Downloads === 'undefined' || !Downloads.available()) { return; }
        if (!_dlWatching) {
            _dlWatching = Downloads.onChange(function () {
                if (_homeTab !== 'local' || _current() !== scr('home')) { if (_dlWatching) { _dlWatching(); _dlWatching = null; } return; }
                var list = Downloads.items(), box = scr('home').querySelector('.dl-list');
                if (dlSig(list) !== _dlShown) {   // (added, removed, finished: the tab drawn again)
                    var finished = list.some(function (x) { return x.state === 'done' && _dlShown.indexOf(x.key + ':on') !== -1 && x.kind === 'video'; });
                    if (finished) { _local.listing = null; _local.key = ''; }   // (the new file in its folder)
                    redrawLocal();
                    return;
                }
                if (!box) { return; }
                list.forEach(function (x) { var n = _dlRows[x.key]; if (n) { n.textContent = dlLine(x); } });
            });
            Downloads.watch();
            Downloads.sync();   // (now, not at its next turn)
        }
        var list = Downloads.items();
        _dlShown = dlSig(list); _dlRows = {};
        if (!list.length) { return; }
        var box = U.el('div', 'dl-list');
        box.appendChild(U.el('div', 'row-title', U.t('Downloads   ·   OK on one: cancel, retry or remove it')));
        list.slice().reverse().forEach(function (x) {
            var r = U.el('div', 'addon-item focusable dl-item ' + x.state);
            r.setAttribute('data-dl', x.key.replace(/"/g, ''));
            r.appendChild(U.el('div', 'a-name', (x.state === 'done' ? '✓  ' : x.state === 'failed' ? '⚠  ' : '⬇  ') + (x.kind === 'sub' ? x.name : (x.title || x.name))));
            var line = U.el('div', 'a-url', dlLine(x));
            _dlRows[x.key] = line;
            r.appendChild(line);
            // (focused: the file in the strip above — its name, size, where it goes, how it's going)
            r.__meta = { name: x.title || x.name, releaseInfo: (x.size ? LocalMedia.humanSize(x.size) : '') ,
                description: x.name + '   ·   ' + x.dir.replace(/^\/opt\/media\//, '') + '   ·   ' + dlLine(x) };
            r.__onselect = function () {
                var now = Downloads.items().filter(function (y) { return y.key === x.key; })[0] || x, opts = [];
                if (now.state === 'failed') { opts.push(['retry', U.t('Retry')]); }
                if (now.state === 'queued' || now.state === 'downloading' || now.state === 'waiting') { opts.push(['cancel', U.t('Cancel (its partial file deleted)')]); }
                // (no Delete while it's on the list: removed from it, its folder offers that)
                opts.push(['clear', now.state === 'done' ? U.t('Remove from the list (the file stays)') : U.t('Remove from the list')]);
                pickList(now.title || now.name, opts, null, function (k) {
                    if (k === 'retry') { Downloads.retry(now); }
                    else if (k === 'cancel') { confirm(U.t('Cancel “{name}”? What’s been downloaded is deleted.', { name: now.title || now.name }), U.t('Cancel it'), function () { Downloads.cancel(now); }, { noLabel: U.t('Keep going') }); }
                    else { Downloads.clear(now); }
                });
            };
            box.appendChild(r);
        });
        rows.appendChild(box);
    }
    function redrawLocal() {
        if (_homeTab === 'local' && _current() === scr('home') && !isModalOpen() && !Player.isActive()) { renderHome(); }
    }
    function localFolderCard(d, x) {
        var c = posterCard({ id: x.rel, name: '📁  ' + x.name }, 'local');
        c.className += ' local-folder';
        c.__onlongpress = null;
        c.__meta = { name: x.name, description: U.t('Folder') + (x.bad ? '   ·   ' + U.t('the TV can’t read its details') : '') };
        c.__onselect = function () { _local.rel = x.rel; _local.listing = null; _local.key = ''; _local.focusRel = '__first'; renderHome(); };
        return c;
    }
    // ⬆ Back: up a folder (from a drive's top, to the drives), as BACK does.
    function localBackCard(d) {
        var parent = _local.rel ? (_local.rel.indexOf('/') === -1 ? U.t('the drive’s top') : '“' + _local.rel.split('/').slice(-2, -1)[0] + '”') : U.t('your USB drives');
        var c = posterCard({ id: '..', name: U.t('⬆  Back') }, 'local');
        c.className += ' local-folder';
        c.__onlongpress = null;
        c.__meta = { name: U.t('Back'), description: U.t('Up to {place} (or press BACK)', { place: parent }) };
        c.__onselect = function () { backInLocal(); };
        return c;
    }
    function localVideoCard(d, x) {
        var m = LocalMedia.matchOf(x.rel, x.size);
        var label = m ? (m.type === 'series' ? m.name + '  ·  S' + m.parsed.season + 'E' + m.parsed.episode : m.name) : x.name.replace(/\.[^.]+$/, '');
        var c = posterCard({ id: x.rel, name: label, poster: m ? m.poster : '' }, 'local');
        c.className += ' local-video';
        var pType = m ? m.type : 'movie', pId = m ? m.vid : LocalMedia.plainId(x.rel, x.size);
        var prog = Player.progressFor(pType, pId);
        if (prog && prog.duration) { var bar = U.el('div', 'prog'); bar.style.width = Math.min(100, prog.position / prog.duration * 100) + '%'; c.appendChild(bar); }
        if (Player.isWatched(pType, pId)) { c.appendChild(U.el('div', 'card-watched', '✓')); }
        c.__meta = { name: label, description: x.name + (x.size ? '   ·   ' + LocalMedia.humanSize(x.size) : '') + '   ·   ' +
            (m ? (m.fixed ? U.t('Matched by you: {name}', { name: m.name }) : U.t('Matched: {name}', { name: m.name })) : U.t('Not matched to a title  ·  long-press to match it')) };
        c.__onselect = function () {
            _local.focusRel = x.rel;
            LocalMedia.play(d, x, _local.listing.entries, function () { renderHome(); });
        };
        c.__onlongpress = function () { localActions(d, x, m, pType, pId); };
        return c;
    }
    // A subtitle file of its own (no video with it): what it's matched to; hold OK (or OK) to
    // match it, or say it's no title's. Matched by its path alone (size 0: its index has no size).
    function localSubCard(d, x) {
        var m = LocalMedia.matchOf(x.rel, 0), sx = { name: x.name, rel: x.rel, size: 0 };
        var label = m ? (m.type === 'series' ? m.name + '  ·  S' + m.parsed.season + 'E' + m.parsed.episode : m.name) : x.name.replace(/\.[^.]+$/, '');
        var c = posterCard({ id: x.rel, name: label, poster: m ? m.poster : '' }, 'local');
        c.className += ' local-sub';
        c.appendChild(U.el('div', 'card-new card-code', U.t('Subtitles')));
        c.__meta = { name: label, description: x.name + '   ·   ' + U.t('subtitles') + '   ·   ' +
            (m ? (m.fixed ? U.t('Matched by you: {name} (offered for its sources)', { name: m.name }) : U.t('Matched: {name} (offered for its sources)', { name: m.name })) : U.t('Not matched to a title  ·  OK to match it')) };
        function actions() {
            var opts = [];
            if (m) { opts.push(['page', U.t('Title page: {name}', { name: m.name })]); }
            opts.push(['match', m ? U.t('Match to another title…') : U.t('Match to a title…')]);
            if (m) { opts.push(['none', U.t('Not a movie or episode')]); }
            if (m && m.fixed) { opts.push(['auto', U.t('Back to the automatic match')]); }
            pickList(x.name, opts, null, function (k) {
                _local.focusRel = x.rel;
                if (k === 'page') { App.openDetail(m.type, m.id, { id: m.id, type: m.type, name: m.name, poster: m.poster }, m.type === 'series' ? m.vid : null); }
                else if (k === 'none') { LocalMedia.setMatch(x.rel, 0, { none: true }); U.toast(U.t('“{name}”: no title’s', { name: x.name })); renderHome(); }
                else if (k === 'auto') { LocalMedia.setMatch(x.rel, 0, null); LocalMedia.matchFolder(d, [sx]).then(function () { renderHome(); }); }
                else if (k === 'match') { matchByHand(d, sx); }
            });
        }
        c.__onselect = actions;
        c.__onlongpress = actions;
        return c;
    }
    function localActions(d, x, m, pType, pId) {
        var watched = Player.isWatched(pType, pId), opts = [['play', U.t('▶  Play')]];
        if (m) { opts.push(['page', U.t('Title page: {name}', { name: m.name })]); }
        opts.push(['watched', watched ? U.t('Mark not watched') : U.t('Mark watched')]);
        opts.push(['match', m ? U.t('Match to another title…') : U.t('Match to a title…')]);
        if (m) { opts.push(['none', U.t('Not a movie or episode (a plain file)')]); }
        if (m && m.fixed) { opts.push(['auto', U.t('Back to the automatic match')]); }
        var listed = onDownloadList(d, x);
        if (listed) { opts.push(['unlist', U.t('Remove from the downloads list')]); }
        else if (LocalMedia.canDelete(d)) { opts.push(['delete', U.t('🗑  Delete from the USB drive…')]); }
        pickList(x.name, opts, null, function (k) {
            _local.focusRel = x.rel;
            if (k === 'delete') { confirmDelete(d, x); return; }
            if (k === 'unlist') { Downloads.clear(listed); U.toast(U.t('Removed from the downloads list: the file stays')); return; }
            if (k === 'play') { LocalMedia.play(d, x, _local.listing.entries, function () { renderHome(); }); }
            else if (k === 'page') { App.openDetail(m.type, m.id, { id: m.id, type: m.type, name: m.name, poster: m.poster }, m.type === 'series' ? m.vid : null); }
            else if (k === 'watched') { Player.setWatched(pType, pId, !watched); renderHome(); }
            else if (k === 'none') { LocalMedia.setMatch(x.rel, x.size, { none: true }); U.toast(U.t('“{name}”: a plain file', { name: x.name })); renderHome(); }
            else if (k === 'auto') { LocalMedia.setMatch(x.rel, x.size, null); LocalMedia.matchFolder(d, [x]).then(function () { renderHome(); }); }
            else if (k === 'match') { matchByHand(d, x); }
        });
    }
    // The Downloads list's entry for a file in a folder (the same drive, folder and name), or null: while
    // it's there, the file isn't offered for deleting — only taken off the list.
    function onDownloadList(d, x) {
        if (typeof Downloads === 'undefined' || !Downloads.items) { return null; }
        var full = d.root + '/' + x.rel;
        return Downloads.items().filter(function (y) { return y.kind === 'video' && y.dir + '/' + y.name === full; })[0] || null;
    }
    // Delete a video from the USB drive (#44): asked first, naming it, its size and the subtitle /
    // audio files beside it that go with it; BACK or No keeps it. Then the folder's listing without them.
    function confirmDelete(d, x, after) {
        var sides = _local.listing ? LocalMedia.sidesOf(_local.listing.entries, x) : [];
        var msg = U.t('Delete “{name}” from the USB drive? It can’t be undone.', { name: x.name }) + (x.size ? '  (' + LocalMedia.humanSize(x.size) + ')' : '') +
            (sides.length ? '  ' + U.tn(sides.length, 'Its subtitle or audio file beside it goes too.', 'Its {n} subtitle and audio files beside it go too.') : '');
        confirm(msg, U.t('Delete'), function () {
            U.spinner(true, U.t('Deleting…'));
            LocalMedia.removeFile(d, x).then(function () {
                U.spinner(false);
                _local.listing = null; _local.key = ''; _local.focusRel = '__first';   // (the folder read again, as it is now)
                U.toast(U.t('Deleted: {name}', { name: x.name }));
                if (after) { after(); }
                redrawLocal();
            }, function (e) {
                U.spinner(false);
                U.toast(U.t('Not deleted: {why}', { why: String((e && e.message) || e).replace(/^HTTP \d+ for [^:]*:\s*/, '').replace(/^failed:\s*/, '') }), 6000);
            });
        }, { noLabel: U.t('Keep it') });
    }
    // Match by hand: movie or series, the name to search for, then one of the results.
    function matchByHand(d, x) {
        var p = LocalMedia.parsedOf(x.rel);
        function ask(type) {
            App.openEntry({
                title: type === 'series' ? U.t('Search for a series') : U.t('Search for a movie'), words: true, value: p ? p.title : x.name.replace(/\.[^.]+$/, ''),
                hint: type === 'series' && p && p.kind === 'series' ? U.t('“{name}”: every episode of the show follows.', { name: x.name }) : '“' + x.name + '”',
                validate: function (v) { return v ? null : U.t('Type a name'); },
                onConfirm: function (q) {
                    App.back();
                    U.spinner(true, U.t('Searching…'));
                    LocalMedia.searchTitles(type, q).then(function (metas) {
                        U.spinner(false);
                        if (!metas.length) { U.toast(U.t('Nothing found for “{q}”', { q: q })); return; }
                        pickList(U.t('Which one is “{name}”?', { name: x.name }), metas.slice(0, 20).map(function (mm) {
                            return [mm.id, (mm.name || mm.id) + (mm.releaseInfo ? '  (' + mm.releaseInfo + ')' : '')];
                        }), null, function (id) {
                            var mm = metas.filter(function (y) { return y.id === id; })[0];
                            LocalMedia.setMatch(x.rel, x.size, { id: mm.id, type: type, name: mm.name, poster: mm.poster, releaseInfo: mm.releaseInfo });
                            U.toast(U.t('Matched: {name}', { name: mm.name }));
                            renderHome();
                        });
                    }, function () { U.spinner(false); U.toast(U.t('Search failed')); });
                }
            });
        }
        if (p && p.kind === 'series') { ask('series'); return; }
        pickList(U.t('“{name}” is…', { name: x.name }), [['movie', U.t('A movie')], ['series', U.t('An episode of a series')]], p ? p.kind : 'movie', ask);
    }
    // BACK on the Local tab: up a folder (then to the drives, with several), wherever focus is —
    // an empty folder has nothing to focus but the top menu — and only then the top menu.
    function backInLocal() {
        if (_homeTab !== 'local' || _current() !== scr('home') || typeof LocalMedia === 'undefined') { return false; }
        if (_local.rel) {
            _local.focusRel = _local.rel;
            _local.rel = _local.rel.indexOf('/') === -1 ? '' : _local.rel.slice(0, _local.rel.lastIndexOf('/'));
            _local.listing = null; _local.key = '';
            renderHome();
            return true;
        }
        if (_local.root && LocalMedia.knownDrives().length > 1) { _local.focusRel = 'drive:' + _local.root; _local.root = null; renderHome(); return true; }
        return false;
    }
    if (typeof LocalMedia !== 'undefined') {
        LocalMedia.onChange(function (what) {
            if (what === 'drives') {
                if (!localDrive()) { _local.root = null; _local.rel = ''; _local.listing = null; _local.key = ''; }
                if (_current() === scr('home') && !isModalOpen() && !Player.isActive()) { renderHome(); }
            } else if (what === 'matches' || what === 'index') { redrawLocal(); }
            else if (what === 'status' && !_local.rel) { redrawLocal(); }   // (indexing progress: on the drive's top, where its card is)
        });
    }

    function continueCard(e, art) {
        if (typeof LocalMedia !== 'undefined' && LocalMedia.isPlainId(e.id)) { return plainContinueCard(e); }
        // The title to open: the recorded parent (a series, or the download a file came
        // from), else the id's first part ("tt123:1:2" -> "tt123"): Trakt entries and
        // next episodes queued at the credits don't record one.
        var base = e.parent || e.id.split(':')[0];
        var a = (art && art[base]) || {};
        var stock = calPoster(base);   // (a title's usual poster: for an entry saved without one, or whose link no longer loads)
        var c = posterCard({ id: base, type: e.type, name: e.name, poster: a.poster || e.poster || stock, background: a.background || e.background || calBackground(base), _posterAlt: stock }, e.type);
        // Keep the full episode/file id so detail opens on it. With a saved stream the
        // card resumes it directly; long-press offers the Details page instead.
        var preview = { name: e.name, poster: e.poster, type: e.type };
        var target = e.id !== base ? e.id : null;
        c.__onselect = function () {
            App.openDetail(e.type, base, preview, target, e.url ? { resume: e } : null);
        };
        c.__onplay = function () {   // (a saved stream resumes, as OK; none: the top source)
            App.openDetail(e.type, base, preview, target, e.url ? { resume: e } : { playBest: true });
        };
        c.__onlongpress = function () { continueActions(e, base, preview, target, c); };
        c.__cwKey = showKey(e);
        c.__meta = { _id: base, _bg: a.background || e.background || '', _ep: e.type === 'series' && target ? codeOfId(target) : '', name: e.name, description: e.position
            ? (e.duration ? U.t('Resume at {at}  of  {length}', { at: U.fmtTime(e.position), length: U.fmtTime(e.duration) }) : U.t('Resume at {at}', { at: U.fmtTime(e.position) }))
            : e.upNext !== undefined ? (e.upNext ? U.t('Next episode: “{title}”', { title: e.upNext }) : U.t('Next episode')) + '   ·   ' + U.t('from Trakt')
            : U.t('Added, not started yet') };
        var fresh = e.type === 'series' ? newEpisodeFor(e) : null, soon = notOutYet(e);
        if (soon) {   // (a next episode that hasn't aired: when it does)
            c.appendChild(U.el('div', 'card-new card-code', soon === true ? U.t('Not out yet') : U.t('Airs {when}', { when: U.dayLabel(soon) })));
            c.__meta.description = (e.upNext ? U.t('Next episode: “{title}”', { title: e.upNext }) : U.t('Next episode')) + '   ·   ' + (soon === true ? U.t('not out yet') : U.t('airs {when}', { when: U.dayLabel(soon) })) + (e._trakt ? '   ·   ' + U.t('from Trakt') : '');
        }
        if (fresh) {   // an episode came out since you last watched
            c.appendChild(U.el('div', 'card-new', 'NEW'));
            c.__meta.description = U.t('New episode: {code}', { code: fresh.code + (fresh.title ? '  “' + fresh.title + '”' : '') }) +
                '  ·  ' + (fresh.r > Date.now() ? U.t('out {when}', { when: U.dayLabel(fresh.r) }) : U.t('came out {when}', { when: U.dayLabel(fresh.r) })) + '.   ' + c.__meta.description;
        }
        if (e.duration) {
            var p = U.el('div', 'prog');
            p.style.width = Math.min(100, (e.position / e.duration * 100)) + '%';
            c.appendChild(p);
        }
        return c;
    }

    // A plain file from a USB drive (not matched to a title): plays from where you stopped.
    function plainContinueCard(e) {
        var c = posterCard({ id: e.id, name: e.name || ('' + e.id).split('/').pop() }, 'local');
        c.className += ' local-video';
        c.__cwKey = showKey(e);
        c.__meta = { name: e.name, description: (e.position ? (e.duration ? U.t('Resume at {at}  of  {length}', { at: U.fmtTime(e.position), length: U.fmtTime(e.duration) }) : U.t('Resume at {at}', { at: U.fmtTime(e.position) })) : U.t('Added, not started yet')) + '   ·   ' + (/^local:\d+:@dav:/.test(e.id) ? U.t('in your network folder') : U.t('on your USB drive')) };
        c.__onselect = function () { LocalMedia.resumePlain(e, function () { renderHome(); }); };
        c.__onlongpress = function () { continueActions(e, null, null, null, c); };
        if (e.duration) { var p = U.el('div', 'prog'); p.style.width = Math.min(100, (e.position / e.duration * 100)) + '%'; c.appendChild(p); }
        return c;
    }

    // ----- followed shows: "NEW" badges (Continue Watching tab) -----
    // For the series in Continue Watching, the episodes released recently or coming soon
    // are kept on the TV (refreshed every 12 hours in the background from their details).
    var SHOWINFO_KEY = 'stremiok.showinfo', SHOWINFO_TTL = 12 * 3600 * 1000, SHOWS_MAX = 25, RECENT_DAYS = 60;
    var DAY = 24 * 3600 * 1000;
    var _showRefreshing = false;
    function showIdOf(e) { return e.parent || ('' + e.id).split(':')[0]; }
    function showInfoAll() { return U.store.get(SHOWINFO_KEY, {}) || {}; }
    // done (optional): called once what's kept is current (at once when nothing was stale).
    // The shows with an episode watched in the last RECENT_DAYS (here, or on Trakt when connected), the
    // latest first: followed too (Calendar's Coming up, as the Apple apps'), after those in Watching
    function recentShows(now) {
        var since = now - RECENT_DAYS * DAY, at = {};
        var marks = Player.watchedSince(since);
        if (typeof Trakt !== 'undefined' && Trakt.isConnected() && Trakt.watchedSince) { marks = marks.concat(Trakt.watchedSince(since)); }
        marks.forEach(function (w) {
            var m = w.type === 'series' && /^(tt\d+):\d+:\d+$/.exec(w.id || '');
            if (m && !(at[m[1]] >= w.at)) { at[m[1]] = w.at; }
        });
        return Object.keys(at).sort(function (a, b) { return at[b] - at[a]; });
    }
    // What's kept of a show (its details: m): its recent and coming episodes (the year ahead too: a
    // next season's, for the home bar's tiles), the ones with no date yet (not out: see playableNow),
    // and its last listed one — a next one past it (Trakt's or Stremio's S3E1 when the addon ends at
    // S2) isn't out either (see notOutYet).
    function showInfoOf(m, now) {
        var all = (m.videos || []).map(function (v) {
            var r = Date.parse(v.released || v.firstAired || '');
            return { id: v.id, s: v.season === undefined ? 1 : v.season, e: v.episode || v.number || 0,
                     t: v.title || v.name || '', r: r };
        });
        var eps = all.filter(function (x) { return x.r && x.s > 0 && x.r > now - 60 * DAY && x.r < now + 400 * DAY; });
        var tba = all.filter(function (x) { return !x.r && x.s > 0 && x.id; }).map(function (x) { return x.id; }).slice(0, 200);
        var last = null;
        all.forEach(function (x) { if (x.s > 0 && (!last || x.s > last[0] || (x.s === last[0] && x.e > last[1]))) { last = [x.s, x.e]; } });
        return { at: Date.now(), name: m.name || '', poster: m.poster || '', eps: eps, tba: tba, last: last };
    }
    // A show just put in Continue Watching (its details at hand): kept at once, so a next episode
    // that isn't out goes straight to Upcoming rather than waiting for the next refresh.
    function noteShowInfo(m) {
        if (!m || !/^tt\d+$/.test(m.id || '') || !(m.videos || []).length) { return; }
        var all = showInfoAll();
        all[m.id] = showInfoOf(m, Date.now());
        U.store.set(SHOWINFO_KEY, all);
    }
    V.noteShowInfo = noteShowInfo;
    function refreshShowInfo(entries, done) {
        if (_showRefreshing) { if (done) { setTimeout(function () { refreshShowInfo(entries, done); }, 2000); } return; }
        var info = showInfoAll(), now = Date.now(), seen = {};
        var ids = entries.filter(function (e) { return e.type === 'series'; }).map(showIdOf).concat(recentShows(now))
            .filter(function (id) { if (seen[id] || !/^tt\d+$/.test(id)) { return false; } seen[id] = 1; return true; })
            .slice(0, SHOWS_MAX);
        var stale = ids.filter(function (id) { return !info[id] || now - info[id].at > SHOWINFO_TTL; });
        if (!stale.length) { if (done) { done(); } return; }
        _showRefreshing = true;
        var badges = badgeSig(entries), got = {};
        U.settleAll(stale.map(function (id) {
            return function () {
                return Stremio.getMeta('series', id).then(function (m) {
                    got[id] = showInfoOf(m, now);
                }, function () {   // try again at the next refresh, not on every redraw
                    var was = info[id] || {};
                    got[id] = { at: Date.now(), name: was.name || '', poster: was.poster || '', eps: was.eps || [], tba: was.tba || [], last: was.last || null };
                });
            };
        }), 2).then(function () {
            _showRefreshing = false;
            // what came, and the followed shows kept: one write (not one per show)
            var all = showInfoAll(), keep = {};
            Object.keys(all).forEach(function (k) { if (seen[k]) { keep[k] = all[k]; } });
            Object.keys(got).forEach(function (k) { keep[k] = got[k]; });
            U.store.set(SHOWINFO_KEY, keep);
            // redraw only if a NEW badge changed (a redraw reloads every card's artwork: flicker)
            if (_homeTab === 'continue' && _current() === scr('home') && !isModalOpen() && !_moving && !Player.isActive() && badgeSig(entries) !== badges) { renderHome(); }
            if (done) { done(); }
        });
    }

    // ----- Calendar (a Home tab): what's coming up for the shows you're watching, and what you
    // watched — on this TV, and on Trakt when you're connected (any device) — a row a day. -----
    var CAL_AHEAD = 60, CAL_BACK = 30, _calCancel = null, _calWatched = false;   // (Watched shown: for the session)
    function dayStart(ms) { var d = U.localDate(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - U.clockShiftMs(); }   // (Clock correction: the corrected day's start, as a real moment)
    function dayTitle(ms) { var l = U.dayLabel(ms); return l.charAt(0).toUpperCase() + l.slice(1); }
    function calPoster(id) { return /^tt\d+$/.test(id) ? 'https://images.metahub.space/poster/small/' + id + '/img' : ''; }
    // (a title's usual wide picture: a landscape tile whose entry saved none and isn't in a Home row,
    // e.g. Trakt's next episode, shows it rather than its poster cropped)
    function calBackground(id) { return /^tt\d+$/.test(id) ? 'https://images.metahub.space/background/medium/' + id + '/img' : ''; }
    function codeOfId(id) { var p = ('' + id).split(':'); return p.length >= 3 ? 'S' + p[p.length - 2] + 'E' + p[p.length - 1] : ''; }
    function calendarRows(rows) {
        if (_calCancel) { _calCancel.cancel(); }
        _calCancel = U.cancelToken();
        var entries = continueEntries(), now = Date.now();
        var sig = upcomingSig();
        appendUpcoming(rows, now);
        appendWatchedToggle(rows, now);
        // (the shows' episodes kept on the TV, refreshed every 12 hours: drawn again if that changed them)
        refreshShowInfo(entries, function () {
            if (_homeTab === 'calendar' && _current() === scr('home') && !isModalOpen() && !Player.isActive() && upcomingSig() !== sig) { renderHome(); }
        });
    }
    // Coming up: the episodes of the shows in Watching airing from today, CAL_AHEAD days ahead
    // (from the details kept for the NEW badges: refreshShowInfo).
    function upcomingByDay(now) {
        var info = showInfoAll(), today = dayStart(now), by = {};
        Object.keys(info).forEach(function (sid) {
            var sh = info[sid] || {};
            (sh.eps || []).forEach(function (x) {
                if (!(x.r >= today && x.r < today + CAL_AHEAD * DAY)) { return; }
                var d = dayStart(x.r);
                (by[d] = by[d] || []).push({ show: sid, name: sh.name || '', poster: sh.poster || '', ep: x });
            });
        });
        return by;
    }
    function upcomingSig() {
        var by = upcomingByDay(Date.now());
        return Object.keys(by).sort().map(function (d) { return d + ':' + by[d].map(function (u) { return u.ep.id; }).join(','); }).join('|');
    }
    function appendUpcoming(rows, now) {
        var by = upcomingByDay(now), days = Object.keys(by).map(Number).sort(function (a, b) { return a - b; });
        if (!days.length) {
            var any = continueEntries().some(function (e) { return e.type === 'series'; });
            rows.appendChild(U.el('div', 'row-empty', any ? U.t('Coming up: nothing in the next {n} days for the shows you’re watching.', { n: CAL_AHEAD })
                : U.t('Coming up: the new episodes of the shows in Watching show here, by day.')));
            return;
        }
        days.forEach(function (d) {
            // (the same day: by time, then by show, a show's episodes in their order)
            var list = by[d].sort(function (a, b) { return a.ep.r - b.ep.r || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.ep.s - b.ep.s || a.ep.e - b.ep.e; });
            rows.appendChild(buildRow(U.t('Coming up') + '   ·   ' + dayTitle(d), list.map(function (u) {
                var c = posterCard({ id: u.show, type: 'series', name: u.name, poster: u.poster || calPoster(u.show) }, 'series');
                var code = epCodeOf(u.ep);
                c.appendChild(U.el('div', 'card-new card-code', code));
                c.__meta = { _id: u.show, name: u.name, description: code + (u.ep.t ? '  “' + u.ep.t + '”' : '') + '   ·   ' + (u.ep.r > now ? U.t('out {when}', { when: U.dayLabel(u.ep.r) }) : U.t('came out {when}', { when: U.dayLabel(u.ep.r) })) };
                c.__onselect = function () { App.openDetail('series', u.show, { name: u.name, poster: u.poster, type: 'series' }, u.ep.id); };
                c.__onplay = function () { App.openDetail('series', u.show, { name: u.name, poster: u.poster, type: 'series' }, u.ep.id, { playBest: true }); };
                return c;
            })));
        });
    }
    // What you watched in the last CAL_BACK days: marked watched here (played to the credits, or
    // by hand), on Trakt (connected: any device), and what you stopped part-way (Watching). A
    // row a day, the latest first; a show's episodes that day on one card.
    function historyItems(since) {
        var all = {}, parent = {}, names = {}, posters = {};
        function add(type, id, at, how, pct) {
            if (!(at >= since) || !id) { return; }
            var k = type + ':' + id, x = all[k];
            if (x && x.how !== 'partial' && how === 'partial') { return; }   // (watched beats stopped part-way)
            if (!x || at > x.at || (x.how === 'partial' && how !== 'partial')) { all[k] = { type: type, id: id, at: Math.max(at, x ? x.at : 0), how: how, pct: pct }; }
            else if (x.how === 'trakt' && how === 'here') { x.how = 'here'; }
        }
        Player.continueList().forEach(function (e) {
            if (!e || !e.id) { return; }
            if (e.parent) { parent[e.type + ':' + e.id] = e.parent; }
            if (e.name) { names[e.parent || e.id] = ('' + e.name).replace(/\s+S\d+E\d+$/, ''); }
            if (e.poster) { posters[e.parent || e.id] = e.poster; }
            if (e.position > 0) { add(e.type, e.id, e.updated || 0, 'partial', e.duration ? Math.round(e.position / e.duration * 100) : 0); }
        });
        Player.watchedSince(since).forEach(function (w) { add(w.type, w.id, w.at, 'here'); });
        if (typeof Trakt !== 'undefined' && Trakt.isConnected() && Trakt.watchedSince) { Trakt.watchedSince(since).forEach(function (w) { add(w.type, w.id, w.at, 'trakt'); }); }
        var info = showInfoAll();
        return Object.keys(all).map(function (k) {
            var x = all[k];
            x.base = parent[k] || (/^tt\d+(:|$)/.test(x.id) ? x.id.split(':')[0] : (x.type === 'movie' ? x.id : ''));
            x.name = names[x.base] || (info[x.base] && info[x.base].name) || '';
            x.poster = posters[x.base] || (info[x.base] && info[x.base].poster) || calPoster(x.base);
            return x;
        }).filter(function (x) { return x.base && !/^(trailer|link):/.test(x.id); });
    }
    // Watched waits behind a row of its own (OK shows it, OK again hides it): scrolling down the
    // coming days doesn't run on into past ones.
    function appendWatchedToggle(rows, now) {
        var t = U.el('div', 'addon-item focusable cal-watched' + (_calWatched ? ' open' : ''));
        t.setAttribute('data-id', 'cal-watched');
        t.appendChild(U.el('div', 'a-name', (_calWatched ? '▾' : '▸') + '  ' + U.t('Watched: the last {n} days', { n: CAL_BACK })));
        t.appendChild(U.el('div', 'a-url', _calWatched ? U.t('OK to hide them') : (typeof Trakt !== 'undefined' && Trakt.isConnected() ? U.t('OK to show what you watched, here and on Trakt') : U.t('OK to show what you watched, here'))));
        t.__onselect = function () {
            _calWatched = !_calWatched;
            renderHome();
            var again = scr('home').querySelector('.cal-watched');
            if (again) { Focus.setScope(scr('home'), again); }
        };
        rows.appendChild(t);
        if (_calWatched) { appendHistory(rows, now); }
    }
    function appendHistory(rows, now) {
        var items = historyItems(dayStart(now) - (CAL_BACK - 1) * DAY), byDay = {};
        items.forEach(function (x) {
            var d = dayStart(x.at), day = byDay[d] = byDay[d] || {}, t = day[x.type + ':' + x.base];
            if (!t) { t = day[x.type + ':' + x.base] = { type: x.type, base: x.base, name: x.name, poster: x.poster, at: 0, eps: [] }; }
            t.at = Math.max(t.at, x.at);
            t.eps.push(x);
        });
        var days = Object.keys(byDay).map(Number).sort(function (a, b) { return b - a; });
        if (!days.length) {
            rows.appendChild(U.el('div', 'row-empty', typeof Trakt !== 'undefined' && Trakt.isConnected() ? U.t('Watched: nothing in the last {n} days, here or on Trakt.', { n: CAL_BACK }) : U.t('Watched: nothing in the last {n} days.', { n: CAL_BACK })));
            return;
        }
        var unnamed = [];
        days.forEach(function (d) {
            var titles = Object.keys(byDay[d]).map(function (k) { return byDay[d][k]; }).sort(function (a, b) { return b.at - a.at; });
            rows.appendChild(buildRow(U.t('Watched') + '   ·   ' + dayTitle(d), titles.map(function (t) {
                t.eps.sort(function (a, b) { return b.at - a.at; });
                var c = posterCard({ id: t.base, type: t.type, name: t.name, poster: t.poster }, t.type);
                var latest = t.eps[0], codes = t.eps.map(function (x) { return codeOfId(x.id); }).filter(Boolean);
                var partial = t.eps.length === 1 && latest.how === 'partial';
                var tag = partial ? (latest.pct ? latest.pct + '%' : '…') : codes.length ? codes[0] + (codes.length > 1 ? ' +' + (codes.length - 1) : '') : '';   // (the latest, and how many more)
                if (tag) { c.appendChild(U.el('div', 'card-new card-code', tag)); }
                var what = partial ? U.t('Stopped part-way') + (latest.pct ? ' (' + latest.pct + '%)' : '') + (codes.length ? ': ' + codes[0] : '')
                    : U.t('Watched') + (codes.length ? ' ' + codes.slice().reverse().join(', ') : '');
                var where = t.eps.every(function (x) { return x.how === 'trakt'; }) ? '   ·   ' + U.t('on Trakt') : '';
                c.__meta = { name: t.name, description: what + where };
                c.__onselect = function () { App.openDetail(t.type, t.base, { name: c.__meta.name, poster: t.poster, type: t.type }, t.type === 'series' && latest.id !== t.base ? latest.id : null); };
                if (!t.name) { unnamed.push({ t: t, c: c }); }
                return c;
            })));
        });
        nameLater(unnamed);
    }
    // Titles known only by id (Trakt's history, a mark made here): named from their details,
    // two at a time, once the tab is drawn (the cards show their poster meanwhile).
    function nameLater(list) {
        if (!list.length) { return; }
        var tok = _calCancel, byBase = {};
        list.forEach(function (u) { (byBase[u.t.type + ':' + u.t.base] = byBase[u.t.type + ':' + u.t.base] || []).push(u); });
        U.settleAll(Object.keys(byBase).map(function (k) {
            return function () {
                if (tok && tok.cancelled) { return null; }
                var u0 = byBase[k][0];
                return Stremio.getMeta(u0.t.type, u0.t.base, tok).then(function (m) {
                    if ((tok && tok.cancelled) || !m) { return; }
                    byBase[k].forEach(function (u) {
                        u.c.__meta.name = m.name || '';
                        var fb = u.c.querySelector('.fallback');
                        if (fb && m.name) { fb.textContent = m.name; }
                        if (Focus.current() === u.c) { fillHomeInfo(u.c.__meta); }
                    });
                });
            };
        }), 2);
    }

    // ----- the TV's home bar (Smart Hub preview, js/hubpreview.js) -----
    // Continue Watching as tiles, only what can be played now: a movie or an episode stopped
    // part-way, or one not started that's out — not a next episode that hasn't aired (a show
    // waiting for it), nor one with no date yet. Movies and series only (not YouTube, IPTV,
    // sports or radio, nor a file on a USB drive). Up to PREVIEW_MAX, each with a small 16:9
    // picture (a large one isn't shown).
    var PREVIEW_MAX = 8;
    function playableNow(e) {
        if (!e || typeof e.id !== 'string' || (e.type !== 'movie' && e.type !== 'series') || e.localFile) { return false; }
        if (!/^tt\d+$/.test(e.parent || e.id.split(':')[0])) { return false; }   // (IMDb titles only: YouTube's, IPTV's, a USB file's aren't)
        if (e.position > 0) { return true; }
        if (e.type === 'movie') { return true; }
        var info = showInfoAll()[showIdOf(e)];
        if (!info) { return false; }   // (its episodes not known yet: not until they are)
        if ((info.tba || []).indexOf(e.id) !== -1 || pastLast(info, e.id)) { return false; }
        var ep = null;
        (info.eps || []).forEach(function (x) { if (x.id === e.id) { ep = x; } });
        return ep ? ep.r <= Date.now() : true;   // (not among the recent or coming ones: out long ago)
    }
    // An episode past the show's last listed one (its addon ends at S2, the next one is S3E1)
    function pastLast(info, id) {
        var m = /:(\d+):(\d+)$/.exec('' + id), l = info && info.last;
        if (!m || !l || !l.length) { return false; }
        var s = +m[1], n = +m[2];
        return s > l[0] || (s === l[0] && n > l[1]);
    }
    // A next episode (not started) that hasn't aired: when it does (ms), true (no date yet: also
    // one the show's addon doesn't list yet), or false (out, or not known).
    function notOutYet(e) {
        if (!e || e.type !== 'series' || e.position > 0) { return false; }
        var info = showInfoAll()[showIdOf(e)];
        if (!info) { return false; }
        if ((info.tba || []).indexOf(e.id) !== -1 || pastLast(info, e.id)) { return true; }
        var ep = null;
        (info.eps || []).forEach(function (x) { if (x.id === e.id) { ep = x; } });
        return ep && ep.r > Date.now() ? ep.r : false;
    }
    function previewTiles() {
        var out = [];
        var recent = Stremio.getPrefs().homePreviewOrder !== 'watching';   // (Settings › Home › Home bar preview)
        continueEntries(recent).forEach(function (e) {   // (the latest first: what you're bingeing leads; or Watching's order)
            if (out.length >= PREVIEW_MAX || !playableNow(e)) { return; }
            var base = e.parent || e.id.split(':')[0], code = e.type === 'series' ? codeOfId(e.id) : '';
            var name = ('' + (e.name || (showInfoAll()[base] || {}).name || '')).replace(/\s+S\d+E\d+$/, '') || 'StremioK';
            out.push({ title: name.slice(0, 60),
                subtitle: (code ? code + '   ·   ' : '') + (e.position > 0 ? U.t('Resume at {at}', { at: e._trakt ? Math.round(e.position) + '%' : U.fmtTime(e.position) }) : e.type === 'series' ? U.t('Next episode') : U.t('Start watching')),
                image_ratio: '16by9', image_url: 'https://images.metahub.space/background/small/' + base + '/img',
                action_data: JSON.stringify({ type: e.type, id: e.id, parent: base }), is_playable: false });
        });
        return out;
    }
    // The shows in Watching with their episodes current (refreshShowInfo), then fn.
    function withShowInfo(fn) { refreshShowInfo(continueEntries(), fn); }

    // New-episode alerts (TVs have no notifications): once after launch (App), a note naming the
    // shows in Watching with a new episode out since you last watched them, each episode once.
    // Off per show (Watching's hold-OK menu). { off: { showId: 1 }, told: { showId: episode id } }
    var ALERTS_KEY = 'stremiok.epalerts';
    function epAlerts() { var a = U.store.get(ALERTS_KEY, {}) || {}; return { off: a.off || {}, told: a.told || {} }; }
    function alertsOn(showId) { return !epAlerts().off[showId]; }
    function setAlerts(showId, on) {
        var a = epAlerts();
        if (on) { delete a.off[showId]; } else { a.off[showId] = 1; }
        U.store.set(ALERTS_KEY, a);
    }
    function alertNewEpisodes() {
        var entries = continueEntries().filter(function (e) { return e.type === 'series'; });
        if (!entries.length) { return; }
        refreshShowInfo(entries, function () {
            var a = epAlerts(), info = showInfoAll(), news = [];
            entries.forEach(function (e) {
                var id = showIdOf(e), n = newEpisodeFor(e);
                if (!n || a.off[id] || a.told[id] === id + ':' + n.code) { return; }
                a.told[id] = id + ':' + n.code;
                news.push(((info[id] && info[id].name) || ('' + (e.name || '')).replace(/\s+S\d+E\d+$/, '')) + ' ' + n.code);
            });
            if (!news.length) { return; }
            U.store.set(ALERTS_KEY, a);
            var shown = news.slice(0, 3).join('  ·  ') + (news.length > 3 ? '  ·  ' + U.t('and {n} more', { n: news.length - 3 }) : '');
            U.toast(U.tn(news.length, 'New episode: {list}', 'New episodes: {list}', { list: shown }), 8000);
        });
    }
    function epCodeOf(x) { return 'S' + x.s + 'E' + x.e; }
    function badgeSig(entries) {
        return entries.map(function (e) { var n = newEpisodeFor(e); return e.id + (n ? ':' + n.code : ''); }).join('|');
    }
    // The first episode after where you are that came out since your last activity on
    // the show (the queued episode itself counts while it's not started).
    function newEpisodeFor(e) {
        var info = showInfoAll()[showIdOf(e)];
        if (!info) { return null; }
        var p = ('' + e.id).split(':'), s = parseInt(p[1], 10) || 0, n = parseInt(p[2], 10) || 0;
        var started = e.position > 0, now = Date.now(), best = null;
        info.eps.forEach(function (x) {
            var after = x.s > s || (x.s === s && (started ? x.e > n : x.e >= n));
            if (!after || x.r > now || x.r <= (e.updated || 0)) { return; }
            if (Player.isWatched('series', x.id)) { return; }
            if (!best || x.s < best.s || (x.s === best.s && x.e < best.e)) { best = x; }
        });
        return best ? { code: epCodeOf(best), title: best.t, r: best.r } : null;
    }

    // Long-press on a Continue Watching card: open its page, move it, or drop it from the row.
    function continueActions(e, base, preview, target, card) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box actions-box');   // (as wide as its buttons)
        box.appendChild(U.el('div', 'modal-msg', e.name || U.t('Continue Watching')));
        var row = U.el('div', 'modal-row');
        var cancel = U.el('div', 'pill focusable modal-btn', U.t('Cancel'));
        var details = U.el('div', 'pill focusable modal-btn', U.t('Details'));
        var remove = U.el('div', 'pill focusable modal-btn danger', U.t('Remove'));
        var move = U.el('div', 'pill focusable modal-btn', U.t('Move'));
        // a show: its new-episode alerts off (or on again)
        var showId = e.type === 'series' && base ? showIdOf(e) : '', alerts = null;
        if (showId) {
            var on = alertsOn(showId), showName = ((showInfoAll()[showId] || {}).name) || ('' + (e.name || '')).replace(/\s+S\d+E\d+$/, '');
            alerts = U.el('div', 'pill focusable modal-btn', on ? U.t('Alerts off') : U.t('Alerts on'));
            alerts.__onselect = function () {
                closeModal();
                setAlerts(showId, !on);
                U.toast(on ? U.t('No new-episode alerts for {show}', { show: showName }) : U.t('New-episode alerts for {show} again', { show: showName }));
            };
        }
        var watched = U.el('div', 'pill focusable modal-btn', U.t('Mark watched'));
        // Play from start: the same source, from 0:00 (a card with a source saved and a place to resume)
        var restart = (e.url && e.position > 0) ? U.el('div', 'pill focusable modal-btn', U.t('Play from start')) : null;
        if (restart) {
            restart.__onselect = function () {
                closeModal();
                if (!base) { LocalMedia.resumePlain(e, function () { renderHome(); }, true); return; }
                App.openDetail(e.type, base, preview, target, { resume: Object.assign({}, e, { fromStart: true }) });
            };
        }
        var recent = cwOrder() ? U.el('div', 'pill focusable modal-btn', U.t('Recent first')) : null;
        move.__onselect = function () { closeModal(); startMove(card); };
        if (recent) { recent.__onselect = function () { closeModal(); U.store.remove(CW_ORDER_KEY); U.toast(U.t('Continue Watching: most recent first')); renderHome(); }; }
        cancel.__onselect = function () { closeModal(); };
        details.__onselect = function () { closeModal(); App.openDetail(e.type, base, preview, target); };
        if (!base) { details = null; }   // (a plain file from a USB drive: no title page)
        // Off the row: its progress here, and Trakt's paused one (kept off until Trakt has newer)
        function dropCard() {
            [e].concat(e._dupes || []).forEach(function (d) {   // (the show's other episodes too)
                Player.removeProgress(d.type, d.id);
                if (typeof Trakt !== 'undefined' && Trakt.dismiss) { Trakt.dismiss(d.type, d.id); }
                if (typeof StremioSync !== 'undefined' && StremioSync.dismiss) { StremioSync.dismiss(d.type, d.id); }   // (off your Stremio account's too)
            });
        }
        remove.__onselect = function () {
            closeModal();
            dropCard();
            U.toast(U.t('Removed from Continue Watching'));
            renderHome();
        };
        // Watched (not just off the row): marked watched (Trakt too, when connected), then off
        watched.__onselect = function () {
            closeModal();
            Player.setWatched(e.type, e.id, true);
            dropCard();
            U.toast('Marked watched' + (e.type === 'series' && /:\d+:\d+$/.test(e.id) ? ': ' + e.id.replace(/^.*:(\d+):(\d+)$/, 'S$1E$2') : ''));
            renderHome();
        };
        row.appendChild(cancel);
        if (details) { row.appendChild(details); }
        if (restart) { row.appendChild(restart); }
        if (card && !card.__upcoming && card.parentNode && card.parentNode.children.length > 1) { row.appendChild(move); }   // (Upcoming: in date order)
        if (recent) { row.appendChild(recent); }
        if (alerts) { row.appendChild(alerts); }
        row.appendChild(watched);
        row.appendChild(remove);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, details || watched);
    }

    // Local progress merged with Trakt playback and your Stremio account's Continue Watching (when
    // connected), deduped, newest first; a place kept here that Trakt or the account has you
    // watching past since (another device) left out. A title both here and in the account: its
    // place from whichever is newer (the stream to resume it, this TV's).
    // One card per show: its furthest episode (highest season, then episode), placed by
    // the show's most recent activity. The others ride along as _dupes so Remove clears
    // the whole show.
    // byActivity: the most recent activity first, whatever order you gave the row (Move): the
    // home bar's tiles (previewTiles).
    // An entry with no title id (one kept that way, from wherever: #20, the whole tab came up
    // blank): left out, and said so once in Diagnostics › Logs, with what it is.
    var _unsound = {};
    function sound(e) {
        if (e && typeof e.id === 'string' && e.id && typeof e.type === 'string') { return true; }
        var what = e ? (e.type + ' “' + (e.name || '') + '”' + (e._trakt ? ' (Trakt)' : e._stremio ? ' (Stremio account)' : '')) : String(e);
        if (!_unsound[what]) { _unsound[what] = 1; U.log('home', 'Continue Watching: left out an entry with no title id: ' + what); }
        return false;
    }
    function continueEntries(byActivity) {
        var local = Player.continueList().filter(sound), traktOn = typeof Trakt !== 'undefined' && Trakt.isConnected();
        // (an entry an account says was watched after it: removed here for good, not just hidden — hidden,
        // it showed at the next start until that account's watched list had loaded, its backdrop with it)
        function stale(e) {
            if (!(traktOn && Trakt.watchedPast && Trakt.watchedPast(e)) && !(stremioOn && StremioSync.watchedPast(e))) { return false; }
            Player.removeProgress(e.type, e.id);   // (one added by hand later than its watch isn't "watched since")
            U.log('home', 'Continue Watching: ' + e.id + ' watched since (your account): removed');
            return true;
        }
        var stremioOn = typeof StremioSync !== 'undefined' && StremioSync.isConnected();
        local = local.filter(function (e) { return !stale(e); });
        if (stremioOn) {
            var here = {};
            local.forEach(function (e, i) { here[e.type + ':' + e.id] = i; });
            StremioSync.continueList().forEach(function (s) {
                var i = here[s.type + ':' + s.id];
                if (i === undefined) { return; }
                if ((s.updated || 0) > (local[i].updated || 0) && s.position) { local[i] = Object.assign({}, local[i], { position: s.position, duration: s.duration || local[i].duration, updated: s.updated }); }
            });
        }
        var merged = local.slice();
        if (traktOn) {
            var seen = {};
            local.forEach(function (e) { seen[e.type + ':' + e.id] = 1; });
            Trakt.continueList().forEach(function (e) {
                var k = e.type + ':' + e.id;
                if (!seen[k]) { seen[k] = 1; merged.push(e); }
            });
        }
        if (stremioOn) {
            var had = {};
            merged.forEach(function (e) { had[e.type + ':' + e.id] = 1; });
            StremioSync.continueList().forEach(function (e) {
                var k = e.type + ':' + e.id;
                if (!had[k]) { had[k] = 1; merged.push(e); }
            });
        }
        merged = merged.filter(sound);
        var list = onePerShow(merged);   // (the most recent activity first)
        return byActivity ? list : inYourOrder(list);
    }

    // ----- your own order (Move) -----
    // Once you've moved a card, the row keeps your order: a title new to the row comes
    // first (the newest first), the rest where you put them, watched or not since.
    // "Recent first" goes back to the most recent activity first.
    var CW_ORDER_KEY = 'stremiok.cworder', CW_ORDER_MAX = 500;
    function cwOrder() { var o = U.store.get(CW_ORDER_KEY, null); return Array.isArray(o) && o.length ? o : null; }
    function inYourOrder(list) {
        var o = cwOrder();
        if (!o) { return list; }
        var at = {};
        o.forEach(function (k, i) { at['k' + k] = i + 1; });
        var fresh = list.filter(function (e) { return !at['k' + showKey(e)]; });
        var placed = list.filter(function (e) { return !!at['k' + showKey(e)]; });
        placed.sort(function (a, b) { return at['k' + showKey(a)] - at['k' + showKey(b)]; });
        return fresh.concat(placed);
    }
    // Moving a card: the arrows carry it through the row (UP / DOWN a line), OK leaves it
    // there (saved), BACK puts it back. Other keys wait until then.
    var _moving = null;   // { card, grid, before: [cards as they were] }
    function cardsOf(grid) { return Array.prototype.slice.call(grid.children); }
    function moveTitle(on) {
        var t = _moving && _moving.grid.parentNode && _moving.grid.parentNode.querySelector('.row-title');
        if (t) { t.textContent = on ? U.t('Continue Watching   ·   arrows: move it   ·   OK: leave it there   ·   BACK: cancel') : CW_TITLE; }
    }
    function startMove(card) {
        if (!card || !card.parentNode) { return; }
        _moving = { card: card, grid: card.parentNode, before: cardsOf(card.parentNode) };
        card.classList.add('moving');
        moveTitle(true);
        Focus.setScope(scr('home'), card);
    }
    function endMove(keep) {
        var m = _moving;
        if (!m) { return; }
        moveTitle(false);
        _moving = null;
        m.card.classList.remove('moving');
        if (keep) {
            // (this row's order, then Upcoming's titles where they were: they come back up in it)
            var mine = cardsOf(m.grid).map(function (c) { return c.__cwKey; }).filter(Boolean);
            var rest = (cwOrder() || []).filter(function (k) { return mine.indexOf(k) === -1; });
            U.store.set(CW_ORDER_KEY, mine.concat(rest).slice(0, CW_ORDER_MAX));
        } else {
            m.before.forEach(function (c) { m.grid.appendChild(c); });
        }
        Focus.setScope(scr('home'), m.card);
    }
    function perLine(cards) {   // cards on the first line of the grid
        var top = cards[0].offsetTop, n = 0;
        while (n < cards.length && cards[n].offsetTop === top) { n++; }
        return n;
    }
    function moveKey(action) {
        if (!_moving) { return false; }
        if (!_moving.grid.parentNode || _current() !== scr('home')) { _moving = null; return false; }
        var m = _moving, cards = cardsOf(m.grid), i = cards.indexOf(m.card), n = cards.length;
        var by = { LEFT: -1, RIGHT: 1 }[action];
        if (action === 'UP' || action === 'DOWN') {
            var line = perLine(cards);
            by = line < n ? (action === 'UP' ? -line : line) : 0;
        }
        if (by !== undefined) {
            var j = Math.max(0, Math.min(n - 1, i + by));
            if (j !== i) {
                var rest = cards.filter(function (c) { return c !== m.card; });
                m.grid.insertBefore(m.card, rest[j] || null);
            }
            Focus.setScope(scr('home'), m.card);
            return true;
        }
        if (action === 'OK' || action === 'OK_LONG') { endMove(true); return true; }
        if (action === 'BACK') { endMove(false); return true; }
        return true;
    }
    function showKey(e) {
        return e.type === 'series' ? 'series:' + (e.parent || ('' + e.id).split(':')[0]) : e.type + ':' + e.id;
    }
    // [season, episode] from "tt123:2:5"; specials (season 0) and unknowns rank lowest
    function epOrder(e) {
        var p = ('' + e.id).split(':'), sn = parseInt(p[1], 10), ep = parseInt(p[2], 10);
        return [isNaN(sn) ? -1 : (sn === 0 ? -0.5 : sn), isNaN(ep) ? -1 : ep];
    }
    function furtherThan(a, b) {
        var x = epOrder(a), y = epOrder(b);
        if (x[0] !== y[0]) { return x[0] > y[0]; }
        if (x[1] !== y[1]) { return x[1] > y[1]; }
        return (a.updated || 0) > (b.updated || 0);
    }
    function onePerShow(list) {
        var groups = {}, order = [];
        list.forEach(function (e) {
            var k = showKey(e), g = groups[k];
            if (!g) { groups[k] = { keep: e, all: [e], updated: e.updated || 0 }; order.push(k); return; }
            g.all.push(e);
            if (furtherThan(e, g.keep)) { g.keep = e; }
            if ((e.updated || 0) > g.updated) { g.updated = e.updated || 0; }
        });
        var out = order.map(function (k) {
            var g = groups[k];
            if (g.all.length === 1) { return { e: g.keep, updated: g.updated }; }
            // a copy: the entries themselves are the stored progress objects
            var c = Object.assign({}, g.keep);
            c._dupes = g.all.filter(function (x) { return x !== g.keep; });
            return { e: c, updated: g.updated };
        });
        out.sort(function (a, b) { return b.updated - a.updated; });
        return out.map(function (x) { return x.e; });
    }

    // Switch the active home tab (from the shared top menu) and show it.
    V.homeTab = function () { return _homeTab; };   // (the tab shown: Home Assistant's Screen, js/homeassistant.js)
    function setHomeTab(key) { _homeTab = key || _homeTab; _focusFirstCard = 'new'; _wantTab = null; _wantGuide = null; }
    // A tab asked for whose rows are still coming (a first playlist's IPTV tab): shown when they
    // come, if Home is still on the tab it showed instead. { key, instead }
    var _wantTab = null;
    // Start on the Guide (Settings › Home › Start on): at a launch its guides aren't read yet,
    // so Home opens on Watching and switches once they are, if it's still there (a tab you picked:
    // not). The tab shown instead, or null.
    var _wantGuide = null;

    // prevFocus: a Home card to put focus back on after the rebuild (the card a title
    // was opened from). Otherwise the card currently focused on Home is kept, so rows
    // refreshed in the background don't move focus.
    // Watching › Library (Settings › Home › Library under Continue Watching, on by default): your
    // Stremio and Nuvio Libraries (their addons' catalogs: js/stremio-sync.js, js/nuvio-sync.js),
    // films and series in one row, each title once; added when read (the tab doesn't wait for it),
    // right under Continue Watching. None of those addons, or nothing in them: no row.
    var LIBRARY_ADDONS = /^org\.stremiok\.(stremio|nuvio)-library$/, LIBRARY_TITLE = U.t('Library');
    // (a title added to or removed from a Library: Watching drawn again if it's on screen — its
    // Library row read anew — not only next time you come to it)
    V.libraryChanged = function () {
        if (_homeTab !== 'continue' || _current() !== scr('home')) { return; }
        function again() { setTimeout(function () { if (_homeTab === 'continue' && _current() === scr('home') && !isModalOpen()) { renderHome(); } }, 30); }
        if (isModalOpen() && V.alsoOnModalClose) { V.alsoOnModalClose(again); } else { again(); }   // (toggled from a title's menu: once it's closed)
    };
    function libraryRow(rows) {
        if (!Stremio.getPrefs().homeLibrary) { return; }
        var mark = U.el('div', 'library-slot'), cats = [];
        rows.insertBefore(mark, rows.children[1] || null);   // (its place: after Continue Watching's grid)
        Stremio.listCatalogs().then(function (all) {
            cats = all.filter(function (c) { return c.addon && c.addon.manifest && LIBRARY_ADDONS.test(c.addon.manifest.id || ''); });
            if (!cats.length) { return []; }
            return Promise.all(cats.map(function (c) { return Stremio.getCatalog(c).then(function (l) { return (l || []).map(function (m) { return { m: m, type: c.type, cat: c }; }); }, function () { return []; }); }));
        }).then(function (lists) {
            if (!mark.parentNode || !lists || !lists.length) { return; }
            var seen = {}, items = [];
            [].concat.apply([], lists).forEach(function (x) { if (x.m && x.m.id && !seen[x.m.id]) { seen[x.m.id] = 1; items.push(x); } });
            if (!items.length) { if (mark.parentNode) { mark.parentNode.removeChild(mark); } return; }
            var row = buildRow(LIBRARY_TITLE, items.slice(0, rowCards()).map(function (x) { return posterCard(x.m, x.type); }));
            // See all: Discover on the Library's catalog of the first title (every one of it, page
            // by page; Movies / Series and the other Library in its Type and Catalog pickers)
            seeAllCard(row, { src: items[0].cat });
            var par = mark.parentNode; par.insertBefore(row, mark); par.removeChild(mark);
        }, function () {});
    }
    var CW_TITLE = U.t('Continue Watching');   // (holding OK: the corner's "Hold OK for more" says so)
    var UPCOMING_TITLE = U.t('Upcoming');
    function renderHome(prevFocus) {
        _moving = null;   // (a move not left yet: as it was)
        var s = scr('home');
        var cur = Focus.current();
        var inMenu = !!(cur && s.contains(cur) && /\b(tab-pill|hchip)\b/.test(cur.className));
        // a tab picked while its rows were loading: still wanted if focus hasn't left its pill
        if (_focusFirstCard === 'pending' && !(inMenu && /\btab-pill\b/.test(cur.className) && /\bactive\b/.test(cur.className))) {
            _focusFirstCard = false;
        }
        var firstCard = !!_focusFirstCard;
        // otherwise a rebuild keeps focus where it is: a menu item, or a card
        var keep = (firstCard || inMenu) ? null : cardKey(prevFocus || cur);
        if (_homeDirty) { _tabRows = {}; }   // feeds / addons / poster shape / progress changed
        _homeDirty = false;
        U.clear(s);

        if (_homeCatalogs === null) { useHomeCache(); }
        var launch = _homeTab === null;
        if (launch) { _homeTab = Stremio.getPrefs().startTab; if (_homeTab === 'lastch') { _homeTab = 'tv'; } else if (_homeTab === 'lastguide') { _homeTab = 'guide'; } }   // (a launch: Settings › Home › Start on; the last channel: the IPTV tab or the Guide under it, App.started)
        // Keep the active tab valid for what's actually available.
        var avail = availableTabs();
        if (!_homeTab || !avail.some(function (t) { return t.key === _homeTab; })) {
            var asked = _homeTab;
            _homeTab = avail.length ? avail[0].key : 'movie';
            if (asked && (_homeLoading || _reloadOnly)) { _wantTab = { key: asked, instead: _homeTab }; }
            if (launch && asked === 'guide' && (Stremio.getPrefs().hiddenTabs || []).indexOf('guide') === -1) { _wantGuide = _homeTab; }   // (see EPG.onChange below)
        }

        var hero = U.modernLook() && !NO_HERO[_homeTab];   // (Modern: the focused title's backdrop, behind it all)
        if (hero) { s.appendChild(homeBackdrop(_homeTab)); }
        s.appendChild(buildTopMenu(_homeTab));
        // The focused title's details, between the top menu and the rows (#home-info); Modern's
        // title tabs: large, over the backdrop (hero).
        var info = U.el('div', 'home-info' + (hero ? ' hero' : '') + (/^(tv|radio|sport)$/.test(_homeTab) ? ' live-info' : ''));   // (live-info: Stage leaves it out, its panel says it)
        info.appendChild(U.el('div', 'home-info-title'));
        info.appendChild(U.el('div', 'home-info-meta'));
        info.appendChild(U.el('div', 'home-info-desc'));
        s.appendChild(info);

        // Rows for the active tab, from the once-per-session catalog cache. Catalog tabs
        // keep their built rows, so switching back doesn't rebuild every card; Continue
        // Watching is small and changes after every playback, so it's always rebuilt.
        var rows = (_homeTab !== 'continue' && _homeTab !== 'local' && _homeTab !== 'calendar' && _homeTab !== 'guide' && !browserTab(_homeTab)) ? _tabRows[_homeTab] : null;
        if (_homeTab !== 'calendar' && _calCancel) { _calCancel.cancel(); _calCancel = null; }   // (its titles' details still coming: not wanted)
        if (rows) {
            s.appendChild(rows);
            U.requeueImages(rows);
        } else {
            rows = U.el('div', 'rows');
            s.appendChild(rows);
            if (_homeTab === 'local') {
                localRows(rows);
            } else if (_homeTab === 'calendar') {
                calendarRows(rows);
            } else if (_homeTab === 'guide') {
                V.guideGrid(rows);
            } else if (browserTab(_homeTab)) {
                V.iptvBrowser(rows, browserKind(_homeTab));   // (Settings › Home › IPTV tab: the channel browser, js/view-iptv.js; not kept: drawn each time)
            } else if (_homeTab === 'continue') {
                var entries = continueEntries();
                if (entries.length) {
                    // two rows: what can be played now (your order), and Upcoming (a show's next
                    // episode not out yet: the soonest first, one with no date last); an empty
                    // row isn't shown
                    var art = homeArt(), now = [], soon = [];
                    entries.forEach(function (e) { var w = notOutYet(e); if (w) { soon.push({ e: e, w: w === true ? Infinity : w }); } else { now.push(e); } });
                    soon.sort(function (x, y) { return x.w - y.w; });
                    if (now.length) { rows.appendChild(buildGrid(CW_TITLE, now.map(function (e) { return continueCard(e, art); }))); }
                    libraryRow(rows);   // (your Library, under it: added once read)
                    if (soon.length) {
                        rows.appendChild(buildGrid(UPCOMING_TITLE, soon.map(function (x) { var c = continueCard(x.e, art); c.__upcoming = true; return c; })));
                    }
                    refreshShowInfo(entries);
                } else {
                    rows.appendChild(U.el('div', 'row-empty', U.t('Nothing in Continue Watching yet.')));
                    libraryRow(rows);
                }
            } else {
                var cats = catsForTab(_homeTab);
                if (!cats.length) { rows.appendChild(U.el('div', 'row-empty', _homeLoading ? U.t('Loading…') : U.t('Nothing here yet.'))); }
                else {
                    // render at least down to the row focus is going back to
                    var need = 0;
                    for (var ci = 0; keep && ci < cats.length; ci++) { if (cats[ci].name === keep.row) { need = ci + 1; break; } }
                    appendRows(rows, cats, 0, need);
                }
                _tabRows[_homeTab] = rows;
            }
        }
        var again = keep ? findCard(s, keep) : null;
        var landed = false;
        var sameItem = (!firstCard && inMenu) ? menuItem(s, cur.textContent) : null;   // the menu item focus was on
        var rowsEl = s.querySelector('.rows'), fc = Focus.current();
        if ((_homeTab === 'guide' || browserTab(_homeTab)) && fc && rowsEl && rowsEl.contains(fc)) { landed = true; }   // (the Guide drawn from what it had put focus back on its program; the channel browser on its channel)
        else if (again || sameItem) { Focus.setScope(s, again || sameItem); } else { landed = focusHome(s, !firstCard && inMenu); }
        if (_homeCatalogs === null || homeStale() || _reloadOnly) { loadHomeCatalogs(); }
        // No title to focus yet: try again when the rows arrive (Continue Watching and a
        // tab with no catalogs have nothing coming, so focus simply stays on the pill).
        _focusFirstCard = (firstCard && !landed && _homeLoading && _homeTab !== 'continue' && _homeTab !== 'calendar' && _homeTab !== 'guide') ? 'pending' : false;
        _renderedSig = tabSig();
        _renderedMenu = menuSig();
        if (s.querySelector('.rows .card')) { U.mark('firstCard'); }
        // the strip describes the focused title only (empty while focus is in the menu)
        clearTimeout(_homeInfoTimer); _homeInfoTimer = null;
        fillHomeInfo(Focus.current() && Focus.current().__meta);
    }

    // Details strip: updated when focus settles on a Home card (debounced, so holding a
    // direction doesn't redo it for every card passed).
    var _homeInfoTimer = null;
    function fillHomeInfo(m) { fillInfoBox(scr('home').querySelector('.home-info'), m); fillBackdrop(scr('home').querySelector('.home-bg'), m); }
    // Modern look: the focused title's backdrop behind Home, two layers taking turns, so the
    // new one fades in over the last (Effects: Full) once it has loaded; a picture that doesn't
    // load gives way to the next of its choices (U.heroImages). A title without one: black; the
    // menu (no title): the last kept. Not on the live tabs and Local (their pictures are
    // logos and program stills: the details strip shows those).
    var NO_HERO = { tv: 1, guide: 1, radio: 1, sport: 1, local: 1 };
    var _homeBg = { tab: '', src: '' };   // (the last one, for when Home draws that tab again)
    // (Look › Glass, a TV that can't blur: the rows' shelf frosted with the backdrop, U.glassFrost)
    function homeFrost(bg, src) {
        if (!U.glassFrost || !U.lookName || U.lookName() !== 'glass') { return; }
        var info = bg.parentNode && bg.parentNode.querySelector('.home-info.hero'), rows = info && info.nextElementSibling;
        U.glassFrost(bg, src, rows && /(^|\s)rows(\s|$)/.test(rows.className || '') ? rows : null, true);
    }
    function homeBackdrop(tab) {
        var bg = U.el('div', 'home-bg');
        bg.appendChild(U.el('div', 'hb'));
        bg.appendChild(U.el('div', 'hb'));
        bg.appendChild(U.el('div', 'hb-shade'));
        if (_homeBg.src && _homeBg.tab === tab) { bg.children[0].style.backgroundImage = 'url("' + _homeBg.src + '")'; bg.children[0].className = 'hb on'; bg.__src = _homeBg.src; }
        bg.__tab = tab;
        if (_homeBg.src && _homeBg.tab === tab) { setTimeout(function () { homeFrost(bg, _homeBg.src); }, 0); }   // (once the rows are in)
        return bg;
    }
    // Continue Watching and the Calendar keep only a little of a title: for an IMDb one, its logo
    // is Cinemeta's for that id (one that doesn't load: its name, as for any logo).
    function ttLogo(m) {
        var tt = m && m._id && /^(tt\d{5,10})(?::|$)/.exec(m._id);
        return tt ? 'https://images.metahub.space/logo/medium/' + tt[1] + '/img' : '';
    }
    // A title's backdrop: its own; else, for an IMDb title (Continue Watching, the Calendar keep
    // only a little of it), Cinemeta's picture for that id.
    function backdropOf(m) {
        if (!m) { return null; }
        var b = m.background || m._bg || '', tt = !b && /^(tt\d{5,10})(?::|$)/.exec(m.id || m._id || '');
        if (tt) { b = 'https://images.metahub.space/background/medium/' + tt[1] + '/img'; }
        return U.heroImages(b);
    }
    function fillBackdrop(bg, m) {
        if (!bg || !m || !(m.name || m.title)) { return; }   // (the menu: the last one stays)
        var list = backdropOf(m) || [], key = list.join(' ');
        if (bg.__src === key) { return; }
        bg.__src = key;
        function show(src) {
            var on = bg.querySelector('.hb.on'), next = on === bg.children[0] ? bg.children[1] : bg.children[0];
            if (src) { next.style.backgroundImage = 'url("' + src + '")'; next.className = 'hb on'; }
            if (on) { on.className = 'hb'; }
            _homeBg = { tab: bg.__tab, src: src || '' };
            homeFrost(bg, src);
        }
        if (!list.length) { show(''); return; }
        (function next(i) {
            if (i >= list.length) { if (bg.__src === key) { show(''); } return; }
            var img = new Image();
            img.onload = function () {
                if (bg.__src !== key) { return; }   // (focus moved on before it came)
                if (img.naturalWidth && img.naturalWidth < 200) { next(i + 1); return; }   // (a stand-in, not the picture)
                show(list[i]);
            };
            img.onerror = function () { if (bg.__src === key) { next(i + 1); } };
            img.src = list[i];
        })(0);
    }
    // Fill a details strip (Home, Discover) with a title's logo / name, facts and synopsis.
    function fillInfoBox(box, m) {
        if (!box) { return; }
        m = m || {};
        // (Settings › Integrations › Details language: TMDB's text where it's kept; not yet: asked
        // once focus rests on the title, and drawn again if it's still the one shown)
        var raw = m;
        box.__m = raw;
        if (Stremio.localized && m.id) {
            m = Stremio.localized(m);
            if (Stremio.localWanted(raw.type, raw.id)) {
                setTimeout(function () {
                    if (box.__m !== raw) { return; }
                    Stremio.localDetails(raw.type, raw.id).then(function (x) { if (x && box.__m === raw) { fillInfoBox(box, raw); } });
                }, 400);
            }
        }
        if (!m.logo && typeof EPG !== 'undefined' && (EPG.knows ? EPG.knows(m.id) : /^iptv:/.test(m.id || '')) && EPG.logo && EPG.logo(m.id)) { m = Object.assign({}, m, { logo: EPG.logo(m.id) }); }   // (a channel: its guide's logo)
        var bits = [];
        if (m.releaseInfo) { bits.push(m.releaseInfo); } else if (m.year) { bits.push('' + m.year); }
        if (m.runtime) { bits.push(m.runtime); }
        var badge = !!(m.imdbRating && U.lookName && /^(cinema|stage|glass)$/.test(U.lookName()));   // (Cinema, Stage: an IMDb badge instead of the ★)
        if (m.imdbRating && !badge) { bits.push('★ ' + m.imdbRating); }
        if (m.genres && m.genres.length) { bits.push(m.genres.slice(0, 3).join(', ')); }
        if (m.name || m.title) { box.classList.add('on'); } else { box.classList.remove('on'); }   // shaded only while describing a title
        var t = box.children[0], name = m.name || m.title || '';
        U.clear(t);
        var logoSrc = U.cardImage(m.logo || ttLogo(m), 'logo');
        // an episode in Continue Watching: its name says which (Breaking Bad S1E1), its logo
        // doesn't, so the facts begin with it then
        var ep = logoSrc && m._ep ? m._ep : '';
        if (logoSrc) {   // the title's logo when it has one; its name if that fails to load
            var img = U.el('img', 'home-info-logo');
            img.onerror = function () {
                if (img.parentNode !== t) { return; }
                U.clear(t); t.textContent = name;
                if (ep && box.children[1].textContent.indexOf(ep) === 0) { box.children[1].textContent = box.children[1].textContent.slice(ep.length).replace(/^\s*·\s*/, ''); }
            };
            t.appendChild(img);
            U.deferImage(img, logoSrc, true);   // (through the queue, ahead of the rest)
        } else {
            t.textContent = name;
        }
        var desc = m.description || '';
        var g = typeof EPG !== 'undefined' && (EPG.knows ? EPG.knows(m.id) : /^iptv:/.test(m.id || '')) ? EPG.now(m.id) : null;   // a channel: what's on, from its TV guide
        if (g && g.now) {
            bits = [U.t('Now') + '  ' + EPG.hhmm(g.now.start) + '–' + EPG.hhmm(g.now.stop) + '   ' + g.now.title];
            desc = (g.now.desc ? g.now.desc + '   ' : '') + (g.next ? U.t('Next') + '  ' + EPG.hhmm(g.next.start) + '   ' + g.next.title : '');
        }
        if (ep) { bits.unshift(ep); }
        box.children[1].textContent = bits.join('   ·   ');
        if (badge && !(g && g.now)) {
            var bd = U.el('span', 'imdb-badge');
            bd.appendChild(U.el('span', 'imdb-mark', 'IMDb')); bd.appendChild(U.el('span', 'imdb-val', '' + m.imdbRating));
            box.children[1].appendChild(bd);
        }
        box.children[2].textContent = desc;
        // a program's picture from the TV guide (the Guide tab's focused one, a channel's now)
        var picSrc = m.picture || (g && g.now && g.now.picture) || '', pic = box.querySelector('.home-info-pic');
        if (!picSrc) { if (pic) { pic.className = 'home-info-pic hidden'; } box.classList.remove('has-pic'); return; }
        if (!pic) { pic = U.el('img', 'home-info-pic'); pic.onerror = function () { pic.className = 'home-info-pic hidden'; box.classList.remove('has-pic'); }; box.appendChild(pic); }
        pic.className = 'home-info-pic';
        box.classList.add('has-pic');
        if (pic.__src !== picSrc) { pic.__src = picSrc; U.deferImage(pic, U.cardImage(picSrc, 'still'), true); }
    }
    if (typeof EPG !== 'undefined') {   // (the focused channel's: drawn again when its guide arrives)
        var _hadGuide = false;
        EPG.onChange(function () {
            var n = Focus.current();
            if (n && n.__meta && (EPG.knows ? EPG.knows(n.__meta.id) : /^iptv:/.test(n.__meta.id || '')) && scr('home').contains(n)) { fillHomeInfo(n.__meta); }
            // a guide read (or gone): the Guide tab comes (or goes) in the menu, at once
            var has = hasGuide();
            if (has !== _hadGuide) {
                _hadGuide = has;
                var want = has && _wantGuide;   // (started on the Guide: it's here now)
                if (has) { _wantGuide = null; }
                if (_current() === scr('home') && !isModalOpen() && !Player.isActive()) {
                    if (want && _homeTab === want) { setHomeTab('guide'); }
                    renderHome();
                }
            }
        });
    }
    Focus.onFocus(function (node) {
        if (!node || !scr('home').contains(node)) { return; }
        if (_homeInfoTimer) { clearTimeout(_homeInfoTimer); }
        _homeInfoTimer = setTimeout(function () { _homeInfoTimer = null; fillHomeInfo(node.__meta); }, 120);
        var row = node.parentNode && node.parentNode.parentNode;
        if (row && row.__more) {   // (a long row: its next cards, as focus nears the end)
            var left = 0, n = node;
            while (left < ROW_NEAR && n.nextElementSibling && !n.nextElementSibling.__seeAll) { n = n.nextElementSibling; left++; }   // (titles only: not See all)
            if (left < ROW_NEAR) { row.__more(); }
        }
    });

    // Looks › Cinema and Stage: "4 / 10" on the focused poster's row. Stage: the poster's details
    // (name, year · genres · IMDb · length, synopsis, cast) in a panel right after it in its row —
    // not a .card, not focusable (rows count cards as titles) — gone when focus moves on, the row
    // scrolled so poster and panel both show. Only sideways rows: not Watching's grid.
    function rowOfCard(node) {
        var sc = node && node.parentNode;
        if (!sc || !/row-scroller/.test(sc.className || '') || !(scr('home').contains(sc) || scr('search').contains(sc))) { return null; }   // (Search's rows too)
        return { sc: sc, row: sc.parentNode };
    }
    function rowCount(row, node, sc) {
        var cards = sc.querySelectorAll('.card'), at = Array.prototype.indexOf.call(cards, node), n = row.__total || cards.length;
        var el = row.__count;
        if (!el) { el = row.__count = U.el('div', 'row-count'); row.appendChild(el); }
        el.textContent = (at + 1) + ' / ' + n;
        return at;
    }
    var _stage = null;
    function stageGone() { if (_stage && _stage.parentNode) { _stage.parentNode.removeChild(_stage); } _stage = null; }
    // The panel's contents (also Discover's, floating beside the focused poster: view-discover.js)
    // A Continue Watching card's __meta is its status (_id, _ep, the "Resume at…" line as its
    // description): that line first, the title's own details from its page's lookup.
    function stagePanelEl(node, extra) {
        var m = node.__meta || {}, cw = !!m._id && !m.id;
        var p = U.el('div', 'stage-panel' + (/landscape/.test(node.className) ? ' landscape' : '') + (extra ? ' ' + extra : ''));
        var status = cw ? [m._ep && (m.name || '').indexOf(m._ep) === -1 ? m._ep : '', m.description].filter(Boolean).join('   ·   ') : '';   // (the code once: a series' entry is often named with it)
        drawStagePanel(p, cw ? { name: m.name } : m, status);
        // (thin details — a search's, Continue Watching's, the Library's: the rest from the title's
        // details, cached, once focus rests on it; moved on meanwhile: nothing)
        var type = node.__kind, id = cw ? m._id : m.id;
        // (an addon's channel saved as a favorite keeps only its name and logo: the rest from its
        // addon, as its page has it — a playlist's own channels have theirs from the guide)
        var addonLive = /^(tv|channel|radio|events?|sport)$/i.test(type || '') && typeof IPTV !== 'undefined' && IPTV.owns && !IPTV.owns(id || '');
        if ((type === 'movie' || type === 'series' || addonLive) && id && (cw || !m.description)) {
            setTimeout(function () {
                if (!p.parentNode || Focus.current() !== node) { return; }
                Stremio.getMeta(type, id).then(function (full) {
                    if (!full || !p.parentNode || Focus.current() !== node) { return; }
                    var both = Object.assign({}, full);
                    if (!cw) { Object.keys(m).forEach(function (k) { var v = m[k]; if (v && !(v.length === 0)) { both[k] = v; } }); }   // (the catalog's own where it has them)
                    else if (m.name) { both.name = m.name; }
                    drawStagePanel(p, both, status);
                }, function () {});
            }, 300);
        }
        return p;
    }
    function drawStagePanel(p, m, status) {
        U.clear(p);
        var raw = m;
        p.__drawn = raw;
        if (Stremio.localized && m && m.id) {   // (Details language: as in fillInfoBox)
            m = Stremio.localized(m);
            if (Stremio.localWanted(raw.type, raw.id)) {
                setTimeout(function () {
                    if (!p.parentNode || p.__drawn !== raw) { return; }
                    Stremio.localDetails(raw.type, raw.id).then(function (x) { if (x && p.parentNode && p.__drawn === raw) { drawStagePanel(p, raw, status); } });
                }, 400);
            }
        }
        p.appendChild(U.el('div', 'sp-title', m.name || m.title || ''));
        if (status) { p.appendChild(U.el('div', 'sp-status', status)); }
        var genres = m.genres || m.genre || [];
        var line = U.el('div', 'sp-meta', [m.releaseInfo || m.year || '', genres.slice ? genres.slice(0, 3).join(', ') : '', m.runtime || ''].filter(Boolean).join('   ·   '));
        if (m.imdbRating) {
            var bd = U.el('span', 'imdb-badge');
            bd.appendChild(U.el('span', 'imdb-mark', 'IMDb')); bd.appendChild(U.el('span', 'imdb-val', '' + m.imdbRating));
            line.appendChild(bd);
        }
        p.appendChild(line);
        if (m.description) { p.appendChild(U.el('div', 'sp-desc', String(m.description))); }
        var cast = (m.cast || []).slice ? (m.cast || []).slice(0, 4).map(function (x) { return typeof x === 'string' ? x : (x && x.name) || ''; }).filter(Boolean) : [];
        if (cast.length) { p.appendChild(U.el('div', 'sp-cast', cast.join(', '))); }
    }
    V.stagePanelEl = stagePanelEl;
    function stagePanel(node, sc) {
        stageGone();
        var p = stagePanelEl(node);
        var kids = sc.children, at = Array.prototype.indexOf.call(kids, node);
        sc.insertBefore(p, kids[at + 1] || null);
        _stage = p;
        // (after Focus has scrolled: the row moved on as far as the panel reaches past the right
        // edge, never so far the poster leaves the left one — each zoom measured, not assumed)
        setTimeout(function () {
            if (_stage !== p || !p.parentNode) { return; }
            try {
                var z = U.zoom ? U.zoom() : 1, sr = sc.getBoundingClientRect(), pr = p.getBoundingClientRect(), nr = node.getBoundingClientRect();
                var over = pr.right - (sr.right - 40 * z), room = nr.left - (sr.left + 40 * z);
                if (over > 0) { sc.scrollLeft += Math.min(over, Math.max(0, room)) / z; }
                else if (room < 0) { sc.scrollLeft += room / z; }
            } catch (e) {}
        }, 0);
    }
    // A grid (Discover's) can't make room in line: the panel floats over the
    // next cards, right of the focused one, or left of it where it would pass the right edge.
    function stageFloat(node, grid) {
        var p = stagePanelEl(node, 'sp-float');
        grid.appendChild(p);
        var gap = 18, x = node.offsetLeft + node.offsetWidth + gap;
        if (x + p.offsetWidth > grid.clientWidth - 20) { x = Math.max(0, node.offsetLeft - gap - p.offsetWidth); }
        p.style.left = x + 'px';
        p.style.top = node.offsetTop + 'px';
        return p;
    }
    V.stageFloat = stageFloat;
    function stageFocus(node) {
        var look = U.lookName ? U.lookName() : '';
        var isCard = node && node.__meta && /(^|\s)card(\s|$)/.test(node.className || ''), r = isCard ? rowOfCard(node) : null;
        if (!r) { stageGone(); return; }
        rowCount(r.row, node, r.sc);
        if (look === 'stage') { stagePanel(node, r.sc); } else { stageGone(); }
    }
    Focus.onFocus(function (node) { var lk = U.lookName ? U.lookName() : ''; if (lk === 'stage' || lk === 'cinema' || lk === 'glass') { stageFocus(node); } else if (_stage) { stageGone(); } });

    // Identify a Home card by its row title + content id, to find it again after a rebuild.
    function cardKey(node) {
        if (!node || !node.getAttribute || !node.getAttribute('data-id') || !scr('home').contains(node)) { return null; }
        var row = node.parentNode && node.parentNode.parentNode;   // card -> row-scroller -> row
        var title = row && row.querySelector ? row.querySelector('.row-title') : null;
        return title ? { row: title.textContent, id: node.getAttribute('data-id') } : null;
    }
    function findCard(s, key) {
        var rows = s.querySelectorAll('.rows .row');
        for (var i = 0; i < rows.length; i++) {
            var title = rows[i].querySelector('.row-title');
            if (!title || title.textContent !== key.row) { continue; }
            var cards = rows[i].querySelectorAll('.card');
            for (var j = 0; j < cards.length; j++) { if (cards[j].getAttribute('data-id') === key.id) { return cards[j]; } }
            if (rows[i].__more) {   // (a long row: it may be among those not built yet)
                while (rows[i].__more) { rows[i].__more(); }
                i--;
            }
        }
        return null;
    }

    // What the current tab's rows are built from (row names and sizes), to tell whether
    // newly arrived catalogs change what's on screen.
    // Everything the tab on screen shows from the catalogs (which titles, in which rows),
    // to tell whether a refresh changed it. Continue Watching shows none of it.
    function shownSig() {
        if (_homeTab === 'continue' || _homeTab === 'calendar' || _homeTab === 'guide') { return _homeTab; }
        return _homeTab + '#' + catsForTab(_homeTab).map(function (c) {
            return c.name + ':' + c.metas.map(function (m) { return m.id + '/' + (m.poster || ''); }).join(',');
        }).join('|');
    }
    var _renderedSig = '', _renderedMenu = '';
    // The tabs that aren't drawn from catalogs (Watching, Calendar, Guide, Local): catalogs that
    // arrive don't change them, only the top menu might (a tab coming). Redrawing one rebuilds it
    // whole (the Guide asks for its programs again): a flicker, so not unless the menu changed.
    function ownTab(t) { return t === 'continue' || t === 'calendar' || t === 'guide' || t === 'local'; }
    function menuSig() { return availableTabs().map(function (t) { return t.key; }).join(','); }
    function ownTabStill() { return ownTab(_homeTab) && menuSig() === _renderedMenu; }
    function tabSig() {
        return _homeTab + '#' + catsForTab(_homeTab).map(function (c) { return c.name + ':' + c.metas.length; }).join('|');
    }

    // Fetch every Home catalog's metas. The first load starts from nothing (spinner) and
    // shows rows in order as they arrive, so one slow addon doesn't hold back the rest.
    // A refresh keeps the current rows on screen, keeps a row's old items if its addon
    // fails this time, and swaps the new rows in when they all arrive.
    var _homeFirstLoad = false;
    // A big IPTV playlist takes a while to read: say how far along it is under the spinner.
    function channelsText(n) { return U.t('Reading IPTV playlists…  {n} channels', { n: ('' + n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') }); }
    if (typeof IPTV !== 'undefined' && IPTV.onProgress) {
        IPTV.onProgress(function (n) { if (_homeFirstLoad) { U.spinner(true, channelsText(n)); } });
    }
    // The IPTV playlists read after your addons loaded (they aren't waited for): their rows join.
    if (typeof Stremio !== 'undefined' && Stremio.onIptvReady) { Stremio.onIptvReady(function () { refreshAddonRows('local:iptv'); }); }
    if (typeof XtVod !== 'undefined' && XtVod.onChange) { XtVod.onChange(function () { refreshAddonRows('local:xtvod'); }); }   // (an Xtream account's films and series, once its categories came)
    if (typeof StVod !== 'undefined' && StVod.onChange) { StVod.onChange(function () { refreshAddonRows('local:stvod'); }); }   // (a Stalker portal's, the same)
    if (typeof Jellyfin !== 'undefined' && Jellyfin.onChange) { Jellyfin.onChange(function () { refreshAddonRows('local:jellyfin'); refreshAddonRows('local:emby'); }); }   // (a Jellyfin or Emby server's libraries)
    if (typeof Plex !== 'undefined' && Plex.onChange) { Plex.onChange(function () { refreshAddonRows('local:plex'); }); }   // (a Plex server's)
    var PARTIAL_DELAY = 150;   // coalesces catalogs that arrive together into one redraw
    function loadHomeCatalogs() {
        if (_homeLoading) { return; }
        _homeLoading = true;
        var first = (_homeCatalogs === null);
        var only = first ? null : _reloadOnly;   // a partial reload: just these addons' rows
        _reloadOnly = null;
        _homeFirstLoad = first;
        var old = {}, oldLoading = {};
        (_homeCatalogs || []).forEach(function (c) { old[c.type + '|' + c.name] = c.metas; if (c.loading) { oldLoading[c.type + '|' + c.name] = true; } });
        function oldFor(cat) {
            return cat.type === 'other'
                ? (old['movie|' + otherRowName(U.t('Movies'), cat.name)] || []).concat(old['series|' + otherRowName(U.t('Series'), cat.name)] || [])
                : (old[cat.type + '|' + cat.name] || []);
        }
        var before = first ? null : shownSig();
        if (first) { _homeCatalogs = []; U.spinner(true); }
        var s = scr('home');
        function done() {
            _homeLoadedAt = Date.now();
            _homeLoading = false;
            _homeFirstLoad = false;
            if (first) { U.spinner(false); }
            // (rows asked for meanwhile: the IPTV ones, read after the addons; unless the redraw
            // that follows has asked for them already)
            if (_reloadOnly && onHome()) { setTimeout(function () { if (_reloadOnly) { loadHomeCatalogs(); } }, 0); }
        }
        function onHome() { return _current() === s && !isModalOpen() && !Player.isActive(); }
        Stremio.catalogsForHome().then(function (cats) {
            var acc = cats.map(function (cat) { return copyCat({ name: cat.name, type: cat.type, yt: isYouTubeCat(cat), src: cat }, [], cat.def && cat.def._favs ? { all: true } : null); });   // (all: IPTV's ★ Favorites, every one)
            var arrived = cats.map(function () { return false; }), shown = 0, partialTimer = null;
            // First load: publish each row as soon as it arrives, in its own place (a slower one above
            // it held by a "Loading…" placeholder, so nothing jumps when it comes), and redraw when
            // that changes the tab on screen.
            function partial() {
                var n = arrived.filter(Boolean).length, last = arrived.lastIndexOf(true);
                if (!first || n <= shown) { return; }
                shown = n;
                var now = acc.slice(0, last + 1).map(function (c, i) { return arrived[i] ? c : copyCat(c, [], { loading: true }); });
                _homeCatalogs = splitOtherCatalogs(now).filter(function (c) { return c.loading || (c.metas && c.metas.length); });
                if (partialTimer) { return; }
                partialTimer = setTimeout(function () {
                    partialTimer = null;
                    if (!_homeFirstLoad) { return; }   // everything arrived meanwhile: drawn below
                    if (ownTabStill()) { _tabRows = {}; return; }   // (Watching, the Guide…: as they are)
                    var keep = {};
                    if (tabSig() === _renderedSig) { keep[_homeTab] = _tabRows[_homeTab]; }
                    _tabRows = keep;   // other tabs rebuild from the new rows when opened
                    if (!keep[_homeTab] && onHome()) { renderHome(); }
                }, PARTIAL_DELAY);
            }
            var tasks = cats.map(function (cat, i) {
                return function () {
                    if (only && !only[cat.addon.url]) {   // not the addon that changed: keep its rows
                        acc[i].metas = oldFor(cat); arrived[i] = true;
                        if (oldLoading[cat.type + '|' + cat.name]) { acc[i].loading = true; }   // (its Loading… stays: an Xtream list still being read)
                        return Promise.resolve();
                    }
                    return catalogUpTo(cat, rowCards()).then(function (metas) { acc[i].metas = metas; keepForGuide(cat, metas); if (metas.pending) { acc[i].loading = true; } }, function () {
                        acc[i].metas = oldFor(cat);
                    }).then(function () { arrived[i] = true; partial(); });
                };
            });
            U.settleAll(tasks, 3).then(function () {
                _homeCatalogs = splitOtherCatalogs(acc).filter(function (c) { return c.loading || (c.metas && c.metas.length); });
                guideAddonChannels();
                done();
                var want = _wantTab;
                _wantTab = null;
                if (want && _homeTab === want.instead && onHome() && availableTabs().some(function (t) { return t.key === want.key; })) {
                    setHomeTab(want.key);
                }
                saveHomeCache();
                // The tab on screen is redrawn only if what it shows changed: redrawing rebuilds
                // every card (and reloads its artwork), which shows as a flicker. Continue
                // Watching doesn't come from catalogs at all. Other tabs rebuild when opened.
                var same = (before !== null && shownSig() === before && menuSig() === _renderedMenu) || ownTabStill();
                var keep = {};
                if (same && _tabRows[_homeTab]) { keep[_homeTab] = _tabRows[_homeTab]; }
                _tabRows = keep;
                if (same) { return; }
                // Swap in now if Home is what's on screen; otherwise on the next visit.
                if (onHome()) { renderHome(); }
                else { _homeDirty = true; }
            });
        }, function () {
            done();
            _wantTab = null;
            if (first) { U.toast(U.t('Failed to load addons. Check network / Settings.')); }
        });
    }

    // Catalogs of type "other" (e.g. Torrentio's RealDebrid downloads) aren't live TV:
    // their items go to a Movies row and a Series row, split by the release name.
    // Everything is capped to the cards a Home row shows (Settings › Home › Titles in a Home
    // row), but for IPTV's ★ Favorites (all: every one you picked, up to the 300 kept).
    var ROW_CARDS = 30;
    function rowCards() { var n = Stremio.getPrefs().rowCards; return n === 'all' ? Infinity : n || ROW_CARDS; }
    // A row's titles, up to n: a catalog that pages (skip) is asked for its next pages (skip =
    // titles so far, as Discover does) until there are n, a page brings nothing new or fails (what
    // came is kept), or HOME_PAGES pages (Unlimited: HOME_PAGES_ALL, for an addon that never runs
    // out). IPTV's and YouTube's own: as they come.
    var HOME_PAGES = 10, HOME_PAGES_ALL = 200;
    function catalogPages(cat) {
        var def = cat.def || {};
        return (def.extra || []).some(function (e) { return e && e.name === 'skip'; }) || (def.extraSupported || []).indexOf('skip') !== -1;
    }
    function catalogUpTo(cat, n) {
        return Stremio.getCatalog(cat).then(function (first) {
            if ((cat.addon && cat.addon.__local) || first.stale || !first.length || first.length >= n || !catalogPages(cat)) { return first; }
            return pageOn(cat, first.slice(), n, (n === Infinity ? HOME_PAGES_ALL : HOME_PAGES) - 1, first.hiddenTitles || 0);
        });
    }
    // out (titles so far, added to) taken on to n titles, asking at most pages more pages. hidden:
    // titles left out so far (Settings › Home › Hide titles with these words), counted in skip.
    function pageOn(cat, out, n, pages, hidden) {
        var seen = {};
        hidden = hidden || 0;
        out.forEach(function (m) { seen[m.id] = 1; });
        function next(k) {
            if (out.length >= n || k > pages) { return Promise.resolve(out); }
            return Stremio.getCatalog(cat, { skip: out.length + hidden }).then(function (more) {
                var added = 0;
                hidden += more.hiddenTitles || 0;
                more.forEach(function (m) { if (!seen[m.id]) { seen[m.id] = 1; out.push(m); added++; } });
                return (added || more.hiddenTitles) ? next(k + 1) : out;
            }, function () { return out; });
        }
        return next(1);
    }
    var SERIES_NAME = /(^|[^a-z0-9])(s\d{1,2}(e\d{1,3})?|\d{1,2}x\d{2}|season[\s._-]*\d+|temporada[\s._-]*\d+|complete[\s._-]*series)([^a-z0-9]|$)/i;
    function otherRowName(kind, name) { return kind + ' · ' + ('' + name).replace(/^Other · /, ''); }
    function splitOtherCatalogs(list) {
        var out = [];
        list.forEach(function (c) {
            if (c.loading) { if (c.type !== 'other' || c.yt) { out.push(copyCat(c, [], { loading: true })); } return; }   // (a placeholder: still loading)
            if (c.type !== 'other' || c.yt) { out.push(copyCat(c, c.all ? c.metas.slice() : c.metas.slice(0, rowCards()))); return; }   // (a YouTube one as it is, whatever its type)
            var movies = [], series = [];
            c.metas.forEach(function (m) { (SERIES_NAME.test(m.name || '') ? series : movies).push(m); });
            out.push({ name: otherRowName(U.t('Movies'), c.name), type: 'movie', metas: movies.slice(0, rowCards()) });
            out.push({ name: otherRowName(U.t('Series'), c.name), type: 'series', metas: series.slice(0, rowCards()) });
        });
        return out;
    }

    // A long row (Titles in a Home row, ★ Favorites up to 300) builds ROW_FIRST cards, not all of them
    // in one go with the remote waiting, then ROW_MORE at a time when focus is within ROW_NEAR of
    // the end (Home's Focus.onFocus). row.__rest(): the titles not built yet (CH+ / CH− go through
    // them); row.__cardOf(meta): its card, built if it wasn't.
    var ROW_FIRST = 30, ROW_MORE = 30, ROW_NEAR = 8;
    function lateCards(row, c) {
        var at = ROW_FIRST, scroller = row.querySelector('.row-scroller');
        function add(n) {
            var end = Math.min(c.metas.length, at + n), first = scroller.firstChild, nav = first && first.__navDOWN;
            for (; at < end; at++) {
                var card = posterCard(c.metas[at], c.type);
                if (nav) { card.__navDOWN = nav; }   // (the rows below it, as its neighbors)
                var kids = scroller.children, last = kids[kids.length - 1];
                if (last && last.__seeAll) { scroller.insertBefore(card, last); } else { scroller.appendChild(card); }   // (See all stays last)
            }
            if (at >= c.metas.length) { row.__more = null; }
        }
        row.__more = function () { add(ROW_MORE); };
        row.__rest = function () { return c.metas.slice(at); };
        row.__cardOf = function (m) {
            var want = c.metas.indexOf(m);
            if (want === -1) { return null; }
            add(want + 1 - at);
            return scroller.querySelectorAll('.card')[want] || null;   // (titles only: not Stage's panel or See all; read once they're built)
        };
    }

    // Render cats[from .. from+ROW_BATCH) into `rows`. A large IPTV list can have 50+
    // groups x rowCards() cards; building them all up front bloats the DOM, the poster queue
    // and every D-pad scan. While more remain, DOWN on either of the last two rendered
    // rows renders the next batch first, then the normal DOWN move continues into it.
    function appendRows(rows, cats, from, atLeast) {
        var to = Math.min(cats.length, from + Math.max(ROW_BATCH, atLeast || 0));
        var built = [];
        for (var i = from; i < to; i++) {
            var c = cats[i];
            if ((Stremio.getPrefs().watchedCards === 'hide' || (typeof Profiles !== 'undefined' && Profiles.kids && Profiles.kids())) && !c.loading) {   // (Settings › Appearance › Watched titles: Hide; a Kids profile's limit)
                c = copyCat(c, c.metas.filter(function (m) { return !V.watchedHidden(m, c.type) && !V.ageHidden(m, c.type); }));
                if (!c.metas.length) { continue; }
            }
            var row = buildRow(c.name, c.metas.slice(0, ROW_FIRST).map(function (m) { return posterCard(m, c.type); }));
            row.__total = c.metas.length;   // (its titles, for Cinema's and Stage's "4 / 10")
            if (c.src && !c.loading && c.metas.length) { seeAllCard(row, c); }
            if (c.metas.length > ROW_FIRST) { lateCards(row, c); }
            if (c.loading) { row.className += ' row-loading'; placeholders(row); }   // (its place kept: grey cards, nothing to focus)
            rows.appendChild(row);
            built.push(row);
        }
        if (to >= cats.length) { return; }
        var done = false;
        function more() {
            if (!done) { done = true; appendRows(rows, cats, to); }
            return false;   // not handled: App still runs Focus.move('DOWN')
        }
        built.slice(-2).forEach(function (row) {
            var cards = row.querySelectorAll('.card');
            for (var k = 0; k < cards.length; k++) { cards[k].__navDOWN = more; }
        });
    }

    // See all (an addon catalog's row): a card at its end that opens it in Discover, every title,
    // page by page (V.openCatalog); one Discover can't show (a catalog it leaves out): a toast.
    function seeAllCard(row, c) {
        var land = Stremio.getPrefs().posterShape === 'landscape';
        var card = U.el('div', 'seeall-card focusable' + (land ? ' landscape' : ''));   // (not a .card: rows count those as titles)
        card.appendChild(U.el('div', 'seeall-text', U.t('See all') + '  ›'));
        card.__seeAll = true;
        card.__onselect = function () { if (!(V.openCatalog && V.openCatalog(c.src))) { U.toast(U.t('This row can’t be opened in Discover'), 2500); } };
        row.querySelector('.row-scroller').appendChild(card);
    }

    // Continue Watching: a grid like Discover's (it can hold a lot), scrolling down.
    // Still a .row with a .row-title (the card's grandparent), so cardKey / findCard find
    // a card again after a rebuild.
    function buildGrid(title, cards) {
        // (Look › Stage: a sideways row, as every other, so the focused card's details fit in line
        // beside it and the next cards move along — over a grid they'd hide them)
        var side = !!(U.lookName && U.lookName() === 'stage');
        var row = U.el('div', side ? 'row' : 'row grid-row');
        row.appendChild(U.el('div', 'row-title', title));
        var grid = U.el('div', side ? 'row-scroller' : 'card-grid');
        cards.forEach(function (c) {
            grid.appendChild(c);
            // RIGHT on a row's last card: the next row's first (the next card in the grid), not DOWN and LEFT
            if (!side && !c.__goRIGHT) {
                c.__goRIGHT = function () {
                    var n = c.nextElementSibling;
                    while (n && !/(^|\s)focusable(\s|$)/.test(n.className || '')) { n = n.nextElementSibling; }
                    return n || undefined;   // (the grid's last: as before)
                };
            }
        });
        row.appendChild(grid);
        return row;
    }

    // A row still loading: grey cards the shape of its posters (as many as fit), "Loading…" on the
    // first; not focusable, nor .card (nothing counts them as titles). Its own cards replace them.
    var PH_CARDS = { portrait: 8, landscape: 5 };
    function placeholders(row) {
        var land = Stremio.getPrefs().posterShape === 'landscape', sc = row.querySelector('.row-scroller');
        for (var i = 0; i < PH_CARDS[land ? 'landscape' : 'portrait']; i++) {
            sc.appendChild(U.el('div', 'card-ph' + (land ? ' landscape' : ''), i ? '' : U.t('Loading…')));
        }
    }
    function buildRow(title, cards) {
        var row = U.el('div', 'row');
        row.appendChild(U.el('div', 'row-title', title));
        var scroller = U.el('div', 'row-scroller');
        cards.forEach(function (c) { scroller.appendChild(c); });
        row.appendChild(scroller);
        return row;
    }

    // ----- published for the other parts (and js/views.js) -----
    V.fillInfoBox = fillInfoBox;
    V.availableTabs = availableTabs;
    V.menuOrder = menuOrder;
    V.moveMenuItem = moveMenuItem;
    V.menuItems = menuItems;
    V.MENU_ITEMS = MENU_ITEMS;
    V.HOME_TABS = HOME_TABS;
    V.buildRow = buildRow;
    V.clearCatalogCache = clearCatalogCache;
    V.refreshAddonRows = refreshAddonRows;
    V.homeDirty = homeDirty;
    V.markHomeDirty = markHomeDirty;
    V.refreshHomeIfStale = refreshHomeIfStale;
    V.renderHome = renderHome;
    V.alertNewEpisodes = alertNewEpisodes;
    V.previewTiles = previewTiles;
    V.withShowInfo = withShowInfo;
    V.backInLocal = backInLocal;
    V.moveKey = moveKey;
    V.setHomeTab = setHomeTab;
    V.trimMeta = trimMeta;
})(ViewParts);
