/* Nuvio plugins (Settings › Content › Nuvio plugins; docs/PLUGINS.md): programs written for the
   Nuvio apps that look for a title's sources. A repository is a manifest.json the user adds by its
   address; it lists plugins, each one JavaScript file (CommonJS) exporting
   getStreams(tmdbId, mediaType, season, episode) -> a promise of sources.

   Each plugin runs in a fresh QuickJS context inside a Web Worker (js/vendor/quickjs/
   plugin-worker.js, built by plugin-runtime/): nothing of StremioK's inside, its requests through
   the service (/plug/fetch: the home network as Local-network links from internet addons says),
   64 MB, RUN_MS. Only where that can run: see supported() (2017 and newer TVs)
   and StremioK's own service (the sideloaded app); elsewhere the option isn't shown.

   The code is downloaded on Add and Refresh, kept in the TV's database (U.bigStore; downloaded
   again when it isn't there: codeOf). New
   plugins start off. Plugins are handed the user's TMDB key (they look titles up by TMDB number),
   which Settings says before they're turned on. Their sources come in as a synthetic addon's,
   "Nuvio plugins", placed and ranked like any addon's.
   Global namespace: Plugins */
var Plugins = (function () {
    'use strict';
    var KEY = 'stremiok.plugins';   // { on, repos: [{ id, url, name, at, plugins: [{ id, name, version, file, types, on, size, hash }] }] }
    var CODE = 'stremiok.plugins.code.';   // + repo id + '.' + plugin id (U.bigStore)
    var MAX_REPOS = 10, MAX_PLUGINS = 50, CODE_MAX = 1048576, MANIFEST_MAX = 262144, RUN_MS = 20000, RUN_MS_LEGACY = 30000, MAX_RESULTS = 100, AT_ONCE = 2, IDLE_MS = 120000;
    var WORKER = 'js/vendor/quickjs/plugin-worker.js', WORKER_LEGACY = 'js/vendor/quickjs/plugin-worker-legacy.js';

    // Can this TV run them? Two runtimes (js/vendor/quickjs/): WebAssembly for Chromium 76 and later
    // (Tizen 6 on: built for and tried there), and QuickJS as plain JavaScript (-legacy) for older
    // engines, down to Chromium 47 (Tizen 3: tried on a 2017 TV), one plugin at a time with more time.
    // Offered on both; experimental where not tried (Tizen 4, 5.0, 5.5: Chromium 56 to 69). Both
    // need Workers and the sideloaded app's own service (TizenBrew's is shared with other modules:
    // not there yet; a browser has none).
    var MIN_CHROMIUM = 76, MIN_LEGACY = 47, TRIED_LEGACY = 47;
    var TIZEN_CHROMIUM = { '3.0': 47, '4.0': 56, '5.0': 63, '5.5': 69, '6.0': 76, '6.5': 85 };
    function chromium() {   // (a Tizen TV says it without "Chrome/": "(KHTML, like Gecko) 76.0.3809.146/6.0 TV"; Tizen 3 not at all)
        var ua = '' + ((typeof navigator !== 'undefined' && navigator.userAgent) || '');
        var m = /Chrome\/(\d+)\./.exec(ua) || /\(KHTML, like Gecko\) (\d+)\.\d+\.\d+/.exec(ua), t = /Tizen (\d+\.\d+)/.exec(ua);
        return m ? +m[1] : t && TIZEN_CHROMIUM[t[1]] ? TIZEN_CHROMIUM[t[1]] : 0;
    }
    function legacy() { return !(chromium() >= MIN_CHROMIUM && typeof WebAssembly === 'object'); }
    function workerFile() { return legacy() ? WORKER_LEGACY : WORKER; }
    function supported() {
        return chromium() >= MIN_LEGACY && typeof Worker === 'function' && typeof YTPlay !== 'undefined' && !!YTPlay.pluginNet && YTPlay.installMode() === 'wgt';
    }
    function experimental() { var c = chromium(); return c > TRIED_LEGACY && c < MIN_CHROMIUM; }
    function runMs() { return legacy() ? RUN_MS_LEGACY : RUN_MS; }
    // How long one plugin may take, counted from when it starts (not from when the title's sources
    // were asked: run two at a time, the last ones in line were left out before they'd begun):
    // Wait for addons, at least runMs.
    function pluginMs() { return Math.max(waitMs(), runMs()); }
    function state() {
        var s = U.store.get(KEY, null);
        if (!s || typeof s !== 'object') { s = {}; }
        return { on: s.on === true, repos: (Array.isArray(s.repos) ? s.repos : []).filter(function (r) { return r && typeof r.url === 'string' && Array.isArray(r.plugins); }) };
    }
    function save(s) { U.store.set(KEY, { on: !!s.on, repos: s.repos }); }
    function isEnabled() { return supported() && state().on; }
    function setEnabled(on) { var s = state(); s.on = !!on; save(s); reloadAddons(); }
    function repos() { return state().repos; }
    function enabledPlugins() {
        var out = [];
        repos().forEach(function (r) { r.plugins.forEach(function (p) { if (p.on) { out.push({ repo: r, p: p }); } }); });
        return out;
    }
    // (the addon list rebuilt with, or without, the plugins' source addon; titles' sources asked again)
    function reloadAddons() {
        if (typeof Stremio === 'undefined') { return; }
        try { if (Stremio.addonsChanged) { Stremio.addonsChanged(); } if (Stremio.sourcesChanged) { Stremio.sourcesChanged(); } } catch (e) {}
    }

    // A repository's manifest address from what was typed: its manifest.json, or the folder it's in.
    function manifestUrl(input) {
        var u = ('' + (input || '')).trim();
        if (!/^https?:\/\/[^\s]+$/i.test(u)) { return ''; }
        if (!/\/manifest\.json(?:[?#]|$)/i.test(u)) { u = u.replace(/[?#].*$/, '').replace(/\/+$/, '') + '/manifest.json'; }
        return u;
    }
    function addressProblem(input) { return manifestUrl(input) ? null : U.t('A web address, like https://example.com/plugins/manifest.json'); }
    function resolve(base, rel) {
        rel = '' + rel;
        if (/^https?:\/\//i.test(rel)) { return rel; }
        var origin = /^(https?:\/\/[^\/]+)/i.exec(base)[1];
        if (rel.charAt(0) === '/') { return origin + rel; }
        return base.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + rel.replace(/^\.\//, '');
    }
    function hashOf(text) {   // (FNV-1a: to tell when a plugin's code changed)
        var h = 0x811c9dc5;
        for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
        return ('0000000' + h.toString(16)).slice(-8);
    }
    function str(v, max) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : ''; }
    function idOf(v) { return ('' + v).replace(/[^\w.\-]/g, '_').slice(0, 64); }

    // The kinds of title a plugin takes, as StremioK asks them ('movie', 'tv'): a repository says a
    // show "tv" (Nuvio's own word) or "series" (easystreams': read as films only before 2.5.2.5, so
    // its plugins were never asked for an episode). TYPES_V: repositories read this way.
    var TYPES_V = 2;
    function typesOf(x) {
        var t = Array.isArray(x.supportedTypes) ? x.supportedTypes : ['movie', 'tv'], out = [];
        if (t.indexOf('movie') !== -1) { out.push('movie'); }
        if (t.indexOf('tv') !== -1 || t.indexOf('series') !== -1) { out.push('tv'); }
        return out;
    }
    // A repository read (its manifest, then each plugin's code): { name, plugins: [{…, code}] }.
    function readRepo(url) {
        return U.getJSON(url, 20000, MANIFEST_MAX).then(function (m) {
            var list = m && (Array.isArray(m.scrapers) ? m.scrapers : Array.isArray(m.plugins) ? m.plugins : null);
            if (!list) { throw new Error(U.t('not a plugin repository (no list of plugins)')); }
            list = list.filter(function (x) { return x && x.id && typeof x.filename === 'string'; }).slice(0, MAX_PLUGINS);
            var seen = {};
            list = list.filter(function (x) { var k = idOf(x.id); if (seen[k]) { return false; } seen[k] = true; return true; });
            return Promise.all(list.map(function (x) {
                var types = typesOf(x);
                var anime = Array.isArray(x.supportedTypes) && x.supportedTypes.indexOf('anime') !== -1;   // (it takes an anime catalog's ids itself: "kitsu:48960:1")
                var p = { id: idOf(x.id), name: str(x.name, 80) || idOf(x.id), version: str(x.version, 20), file: resolve(url, x.filename), types: types, anime: anime, on: false, authorOff: x.enabled === false };
                return U.getText(p.file, 20000, CODE_MAX).then(function (code) { p.code = '' + code; p.size = p.code.length; p.hash = hashOf(p.code); return p; },
                    function (e) { p.error = U.problem(e); return p; });
            })).then(function (plugins) { return { name: str(m.name, 80) || url.replace(/^https?:\/\//, '').replace(/\/manifest\.json.*$/i, ''), plugins: plugins }; });
        });
    }
    // Add a repository (or read it again: refresh), keeping each plugin's on / off. Resolves to
    // { repo, added, changed, failed } (failed: plugins whose code didn't come; kept as they were).
    function saveRepo(url, id) {
        var s = state(), old = null;
        s.repos.forEach(function (r) { if (r.id === id || (!id && r.url === url)) { old = r; } });
        if (!old && s.repos.length >= MAX_REPOS) { return Promise.reject(new Error(U.t('up to {n} repositories', { n: MAX_REPOS }))); }
        return readRepo(url).then(function (got) {
            var rid = old ? old.id : 'r' + Date.now().toString(36);
            var before = {};
            if (old) { old.plugins.forEach(function (p) { before[p.id] = p; }); }
            var added = 0, changed = 0, failed = 0, unsaved = 0, writes = [];
            var plugins = got.plugins.map(function (p) {
                var was = before[p.id];
                if (p.error) { failed++; return was || null; }
                if (!was) { added++; } else if (was.hash !== p.hash) { changed++; }
                delete _fetched[CODE + rid + '.' + p.id];
                // only an on plugin's code kept on the TV (Tizen 3's database holds under 8 MB: three
                // repositories' worth of plugins filled it); an off one's read for its hash, then
                // dropped — downloaded again when it's turned on (setPlugin)
                if (was && was.on) { writes.push(U.bigStore.set(CODE + rid + '.' + p.id, p.code).then(function (ok) { if (!ok) { unsaved++; } })); }   // (not kept: downloaded again when it's needed)
                else { writes.push(U.bigStore.remove(CODE + rid + '.' + p.id)); }
                return { id: p.id, name: p.name, version: p.version, file: p.file, types: p.types, anime: !!p.anime, on: !!(was && was.on), size: p.size, hash: p.hash, authorOff: !!p.authorOff };   // (authorOff: its repository marks it off, often as broken)
            }).filter(Boolean);
            return Promise.all(writes).then(function () {
                if (old) { old.plugins.forEach(function (p) { if (!plugins.some(function (q) { return q.id === p.id; })) { U.bigStore.remove(CODE + rid + '.' + p.id); } }); }
                var repo = { id: rid, url: url, name: got.name, at: Date.now(), plugins: plugins, tv: TYPES_V };
                var s2 = state();
                s2.repos = s2.repos.filter(function (r) { return r.id !== rid; });
                s2.repos.push(repo);
                save(s2);
                reloadAddons();
                if (unsaved) { U.log('plugins', '“' + repo.name + '”: the TV’s database didn’t keep the code of ' + unsaved + ' of ' + plugins.filter(function (q) { return q.on; }).length + ' plugins turned on (downloaded again when needed)'); }
                return { repo: repo, added: added, changed: changed, failed: failed, unsaved: unsaved };
            });
        });
    }
    function addRepo(input) {
        var url = manifestUrl(input);
        if (!url) { return Promise.reject(new Error(addressProblem(input))); }
        return saveRepo(url, null);
    }
    function refreshRepo(id) {
        var r = repos().filter(function (x) { return x.id === id; })[0];
        return r ? saveRepo(r.url, r.id) : Promise.reject(new Error('gone'));
    }
    function removeRepo(id) {
        var s = state();
        s.repos.forEach(function (r) { if (r.id === id) { r.plugins.forEach(function (p) { delete _fetched[CODE + r.id + '.' + p.id]; U.bigStore.remove(CODE + r.id + '.' + p.id); }); } });
        s.repos = s.repos.filter(function (r) { return r.id !== id; });
        save(s);
        reloadAddons();
    }
    // On: its code downloaded and kept now (so it's ready for the first title); off: dropped.
    function setPlugin(repoId, pluginId, on) {
        var s = state(), hit = null;
        s.repos.forEach(function (r) { if (r.id === repoId) { r.plugins.forEach(function (p) { if (p.id === pluginId) { p.on = !!on; hit = { repo: r, p: p }; } }); } });
        save(s);
        reloadAddons();
        if (!hit) { return; }
        var key = CODE + repoId + '.' + pluginId;
        if (on) { codeOf(hit, true).then(null, function (e) { U.log('plugins', hit.p.name + ': ' + ((e && e.message) || 'its code didn’t come')); }); }   // (its code downloaded now: expected, not logged)
        else { delete _fetched[key]; U.bigStore.remove(key); }
    }
    // Plugin code the TV keeps for no plugin turned on (kept by versions before 2.4.15 for every
    // plugin in a repository, or a repository's since gone): cleared, once StremioK has started.
    function tidyCode() {
        if (!U.bigStore || !U.bigStore.keys) { return Promise.resolve(0); }
        var want = {};
        enabledPlugins().forEach(function (x) { want[CODE + x.repo.id + '.' + x.p.id] = true; });
        return U.bigStore.keys().then(function (ks) {
            var gone = (ks || []).filter(function (k) { return k.indexOf(CODE) === 0 && !want[k]; });
            return Promise.all(gone.map(function (k) { delete _fetched[k]; return U.bigStore.remove(k); })).then(function () {
                if (gone.length) { U.log('plugins', 'Cleared the code of ' + gone.length + ' plugins not turned on from the TV’s database (downloaded again if one is turned on)'); }
                return gone.length;
            });
        }, function () { return 0; });
    }
    if (typeof window !== 'undefined' && window.setTimeout) { window.setTimeout(function () { tidyCode(); }, 20000); }
    // A repository saved before 2.5.2.5: its manifest read again once (only that, not its plugins'
    // code), for each plugin's kinds of title (a "series" one asked for episodes too) and whether
    // it's made for anime. Not read (no answer): tried again next launch. Resolves to the number
    // of plugins whose kinds changed.
    function retypeOld() {
        var old = repos().filter(function (r) { return r.tv !== TYPES_V; });
        return old.reduce(function (chain, r) {
            return chain.then(function (n) {
                return U.getJSON(r.url, 20000, MANIFEST_MAX).then(function (m) {
                    var list = m && (Array.isArray(m.scrapers) ? m.scrapers : Array.isArray(m.plugins) ? m.plugins : null);
                    if (!list) { return n; }
                    var by = {}, changed = 0;
                    list.forEach(function (x) { if (x && x.id) { by[idOf(x.id)] = x; } });
                    var s = state(), mine = s.repos.filter(function (q) { return q.id === r.id; })[0];
                    if (!mine) { return n; }
                    mine.plugins.forEach(function (p) {
                        var x = by[p.id];
                        if (!x) { return; }
                        var t = typesOf(x);
                        if (t.join() !== (p.types || []).join()) { p.types = t; changed++; }
                        p.anime = Array.isArray(x.supportedTypes) && x.supportedTypes.indexOf('anime') !== -1;
                    });
                    mine.tv = TYPES_V;
                    save(s);
                    if (changed) { U.log('plugins', '“' + mine.name + '”: ' + changed + ' plugins take series too (its list read again)'); reloadAddons(); }
                    return n + changed;
                }, function () { return n; });
            });
        }, Promise.resolve(0));
    }
    if (typeof window !== 'undefined' && window.setTimeout) { window.setTimeout(function () { retypeOld(); }, 3000); }

    // ---- The Workers: AT_ONCE on a TV with the WebAssembly runtime (each runs one plugin at a
    // time: a slow plugin no longer holds up the next), one on older TVs (the plain-JavaScript
    // runtime: slower, more memory). Kept while in use; gone after IDLE_MS. One that asks to start
    // over (something was left inside its engine) is dropped once its answer is in.
    var _pool = [], _waiting = {}, _next = 1, _idle = null, _queue = [];
    // How many at once (Settings › Content › Nuvio plugins › Plugins at once, 2021 and newer TVs:
    // 2 unless picked; each runtime may take up to 64 MB, so more can make the TV close StremioK).
    // Older TVs: one.
    var AT_ONCE_KEY = 'stremiok.plugins.atOnce', AT_ONCE_CHOICES = [2, 3, 4, 6];
    function atOnce() { var n = +U.store.get(AT_ONCE_KEY, 0); return AT_ONCE_CHOICES.indexOf(n) !== -1 ? n : AT_ONCE; }
    function setAtOnce(n) { n = +n; if (AT_ONCE_CHOICES.indexOf(n) === -1) { return; } if (n === AT_ONCE) { U.store.remove(AT_ONCE_KEY); } else { U.store.set(AT_ONCE_KEY, n); } pump(); }
    function poolSize() { return legacy() ? 1 : atOnce(); }
    function spawn() {
        var slot = { w: new Worker(workerFile()), run: 0, retire: false };
        slot.w.onmessage = function (ev) {
            var m = ev.data || {};
            if (m.type === 'restart') { slot.retire = true; if (!slot.run) { letGo(slot); } return; }
            var w = _waiting[m.id];
            if (!w || w.slot !== slot) { return; }
            delete _waiting[m.id];
            clearTimeout(w.timer);
            slot.run = 0;
            if (slot.retire) { letGo(slot); }
            w.done(m);
            pump();
        };
        slot.w.onerror = function (e) { U.log('plugins', 'Plugin runtime error: ' + ((e && e.message) || 'unknown')); failSlot(slot, 'the plugin runtime stopped'); pump(); };
        _pool.push(slot);
        return slot;
    }
    function letGo(slot) { try { slot.w.terminate(); } catch (e) {} _pool = _pool.filter(function (x) { return x !== slot; }); }
    function idleLater() {
        if (_idle) { clearTimeout(_idle); _idle = null; }
        if (!Object.keys(_waiting).length && !_queue.length) { _idle = setTimeout(drop, IDLE_MS); }
    }
    function drop() { _pool.slice().forEach(letGo); _idle = null; }
    function failSlot(slot, why) {
        var id = slot.run;
        letGo(slot);
        var w = id && _waiting[id];
        if (w) { delete _waiting[id]; clearTimeout(w.timer); w.done({ type: 'failed', why: why, logs: [] }); }
    }
    // (every runtime started over: the ones running told why, the ones waiting too)
    function fail(why) {
        var w = _waiting, q = _queue; _waiting = {}; _queue = [];
        drop();
        Object.keys(w).forEach(function (k) { clearTimeout(w[k].timer); w[k].done({ type: 'failed', why: why, logs: [] }); });
        q.forEach(function (j) { j.done({ type: 'failed', why: why, logs: [] }); });
    }
    // The next waiting run on a free Worker (a new one while there are fewer than poolSize).
    function pump() {
        while (_queue.length) {
            var slot = _pool.filter(function (x) { return !x.run && !x.retire; })[0] || (_pool.length < poolSize() ? spawn() : null);
            if (!slot) { break; }
            start(slot, _queue.shift());
        }
        idleLater();
    }
    function start(slot, job) {
        var id = _next++;
        slot.run = id;
        var timer = setTimeout(function () { if (_waiting[id]) { failSlot(slot, 'took too long'); pump(); } }, pluginMs() + 5000);   // (a runtime that stopped answering: that one started over)
        _waiting[id] = { done: job.done, timer: timer, slot: slot };
        try { slot.w.postMessage({ type: 'run', id: id, code: job.code, scraperId: job.plugin.id, args: job.args, tmdbKey: job.tmdbKey, net: job.net, timeoutMs: pluginMs(), maxResults: MAX_RESULTS }); }
        catch (e) { delete _waiting[id]; clearTimeout(timer); slot.run = 0; job.done({ type: 'failed', why: (e && e.message) || 'couldn’t start', logs: [] }); }
    }
    function runOne(code, plugin, args, net) {
        return new Promise(function (resolve) {
            var tmdbKey = typeof Stremio !== 'undefined' && Stremio.getIntegrations ? (Stremio.getIntegrations().tmdb || '') : '';
            if (_idle) { clearTimeout(_idle); _idle = null; }
            _queue.push({ done: resolve, code: code, plugin: plugin, args: args, net: net, tmdbKey: tmdbKey });
            try { pump(); } catch (e) { _queue = _queue.filter(function (j) { return j.done !== resolve; }); resolve({ type: 'failed', why: (e && e.message) || 'couldn’t start', logs: [] }); }
        });
    }

    // ---- A title's sources
    function lanAllowed() { return typeof Stremio !== 'undefined' && Stremio.getPrefs ? !!Stremio.getPrefs().allowLocal : false; }
    // A plugin's source as an addon's: plain data, its headers as proxyHeaders (played as an addon's).
    function toSource(x, plugin, n) {
        if (!x || typeof x !== 'object') { return null; }
        var url = typeof x.url === 'string' ? x.url.trim() : '', hash = typeof x.infoHash === 'string' && /^[0-9a-f]{40}$/i.test(x.infoHash) ? x.infoHash.toLowerCase() : '';
        if (!hash && (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 4096)) { return null; }
        if (url && !lanAllowed() && U.urlIsPrivate && U.urlIsPrivate(url)) { return null; }
        var bits = [str(x.title, 300) || str(x.name, 120)];
        if (str(x.quality, 20)) { bits.push(str(x.quality, 20)); }
        if (str(x.size, 30)) { bits.push(str(x.size, 30)); }
        var s = { name: plugin.name + (str(x.name, 60) && str(x.name, 60) !== plugin.name ? '\n' + str(x.name, 60) : ''), title: bits.filter(Boolean).join('\n'), _plugin: plugin.id, _pluginPos: n };
        if (hash) { s.infoHash = hash; if (typeof x.fileIdx === 'number') { s.fileIdx = x.fileIdx; } } else { s.url = url; }
        var h = x.headers && typeof x.headers === 'object' ? x.headers : (x.behaviorHints && x.behaviorHints.proxyHeaders && x.behaviorHints.proxyHeaders.request);
        var clean = h ? U.sanitizeHeaders(h) : null;
        s.behaviorHints = { notWebReady: true };
        if (clean) {
            s.behaviorHints.proxyHeaders = { request: {} };
            if (clean.ua) { s.behaviorHints.proxyHeaders.request['User-Agent'] = clean.ua; }
            if (clean.ref) { s.behaviorHints.proxyHeaders.request.Referer = clean.ref; }
            if (clean.cookie) { s.behaviorHints.proxyHeaders.request.Cookie = clean.cookie; }
            if (clean.origin) { s.behaviorHints.proxyHeaders.request.Origin = clean.origin; }
            if (clean.accept) { s.behaviorHints.proxyHeaders.request.Accept = clean.accept; }
            if (clean.lang) { s.behaviorHints.proxyHeaders.request['Accept-Language'] = clean.lang; }
            s._headers = clean;
        }
        return s;
    }
    // The TMDB number plugins ask by: in the id (tmdb:…), the title's details, or looked up by its
    // IMDb id (in the id, or for an anime catalog's title, "kitsu:…", in its details' imdb_id).
    function tmdbOf(type, id, meta) {
        var m = /^tmdb:(\d+)/.exec(id);
        if (m) { return Promise.resolve(m[1]); }
        var known = meta && (meta.moviedb_id || meta.tmdb_id || (meta.behaviorHints && meta.behaviorHints.tmdbId));
        if (known && /^\d+$/.test('' + known)) { return Promise.resolve('' + known); }
        var imdb = /^(tt\d+)/.exec(id) || (meta && /^(tt\d+)$/.exec('' + (meta.imdb_id || '')));
        if (!imdb || typeof Stremio === 'undefined' || !Stremio.tmdbFind) { return Promise.resolve(null); }
        return Stremio.tmdbFind(imdb[1], type === 'series' ? 'tv' : 'movie').then(function (n) { return n ? '' + n : null; });
    }
    // The season and episode plugins ask by: [season, episode], null (a film, a show's own id), or
    // false (an anime catalog's episode its details don't map). "tt…:3:5" and "tmdb:…:3:5" say so
    // themselves; an anime catalog's "kitsu:48960:1" is the show's own numbering, so its details'
    // IMDb season and episode for it (the Kitsu addon gives them: Tokyo Revengers' 4th part,
    // episode 1, is imdbSeason 4, imdbEpisode 1), which TMDB mostly shares.
    var ANIME_ID = /^(?:kitsu|mal|anilist|anidb):\d+/;
    function episodeOf(kind, id, meta) {
        if (ANIME_ID.test(id)) {
            if (kind !== 'tv') { return null; }
            var vids = (meta && Array.isArray(meta.videos)) ? meta.videos : [];
            for (var i = 0; i < vids.length; i++) {
                var v = vids[i];
                if (v && v.id === id) { return (+v.imdbSeason >= 0 && +v.imdbEpisode > 0 && Math.floor(+v.imdbSeason) === +v.imdbSeason && Math.floor(+v.imdbEpisode) === +v.imdbEpisode) ? [+v.imdbSeason, +v.imdbEpisode] : false; }
            }
            return /^(?:kitsu|mal|anilist|anidb):\d+$/.test(id) ? null : false;
        }
        var ep = /:(\d+):(\d+)$/.exec(id);
        return ep ? [+ep[1], +ep[2]] : null;
    }
    // A plugin made for anime (its repository lists "anime" among its types; one added before
    // 2.5.2.3, by its code naming Kitsu): it takes an anime catalog's ids itself.
    function takesAnimeIds(p, code) { return p.anime === true || (p.anime === undefined && /kitsu/i.test(code || '')); }
    // A title's sources from the plugins that are on, each within the time addons get, counted from
    // when it starts (Settings › Content › Addons › Wait for addons, at least runMs: pluginMs; a
    // slower one is left out, its runtime started over). The list carries _notes: [{ plugin, why }] for each
    // that gave nothing (failed, too slow, no TMDB number), shown on No sources found.
    function waitMs() {
        var w = typeof Stremio !== 'undefined' && Stremio.getPrefs ? (+Stremio.getPrefs().addonWait || 0) * 1000 : 0;
        return Math.max(w, 15000);
    }
    // A plugin's code: as kept on the TV, or (not there: the TV's database refused to keep it, or
    // lost it tidying up; #31) downloaded again from its address, used, and saved once more. Kept
    // in memory for the session too, so a TV that won't keep it doesn't download it for each title.
    var _fetched = {};
    // quiet: downloaded as it's turned on (an off plugin's code isn't kept), not noted in the log —
    // which lists problems; one that was on and lost it is (#31).
    function codeOf(x, quiet) {
        var key = CODE + x.repo.id + '.' + x.p.id;
        if (_fetched[key]) { return Promise.resolve(_fetched[key]); }
        return U.bigStore.get(key).then(function (code) {
            if (typeof code === 'string' && code) { return code; }
            if (!x.p.file) { throw new Error('its code isn’t on the TV: refresh its repository'); }
            return U.getText(x.p.file, 20000, CODE_MAX).then(function (got) {
                got = '' + (got || '');
                if (!got) { throw new Error('empty'); }
                _fetched[key] = got;
                U.bigStore.set(key, got).then(function (ok) {
                    if (ok) { delete _fetched[key]; }
                    if (quiet && ok) { return; }
                    U.log('plugins', x.p.name + ': ' + (quiet ? 'the TV’s database won’t keep its code: downloaded again next launch' : 'its code wasn’t on the TV: downloaded it again' + (ok ? '' : ' (the TV’s database still won’t keep it: downloaded again next launch)')));
                });
                return got;
            }, function (e) { throw new Error('its code isn’t on the TV, and downloading it again failed: ' + U.problem(e)); });
        });
    }
    // onPart (optional): the sources so far, each time a plugin finishes with some (the list
    // shows them while the others still run).
    function streams(type, id, meta, onPart) {
        if (!isEnabled()) { return Promise.resolve([]); }
        var kind = type === 'series' ? 'tv' : type === 'movie' ? 'movie' : '';
        var todo = enabledPlugins().filter(function (x) { return kind && x.p.types.indexOf(kind) !== -1; });
        if (!todo.length) { return Promise.resolve([]); }
        // An anime catalog's title (kitsu:…): a plugin made for anime gets its own id ("kitsu:48960:1",
        // as Nuvio gives it), and maps it itself; the others its TMDB number and IMDb season and
        // episode, when its details give them (the Kitsu addon's do; Easy Catalogs' don't).
        var anime = ANIME_ID.test(id || ''), se = episodeOf(kind, id || '', meta);
        function noted(list, notes) { list._notes = notes; return list; }
        var noSe = kind === 'tv' && se === false;
        return (noSe ? Promise.resolve(null) : tmdbOf(type, id || '', meta)).then(function (tmdb) {
            var whyNot = noSe ? U.t('this episode’s season and number aren’t known') : U.t('no TMDB number for this title (a TMDB key is needed: Settings › Content › Integrations)');
            if (!tmdb) {
                U.log('plugins', noSe ? 'No IMDb season and episode for ' + id + ' in its details: only plugins made for anime asked'
                    : 'No TMDB number for ' + id + (anime ? ': only plugins made for anime asked' : ' (a TMDB key is needed: Settings › Content › Integrations)'));
                if (!anime) { return noted([], todo.map(function (x) { return { plugin: x.p.name, why: whyNot }; })); }
            }
            var args = tmdb ? [tmdb, kind, se ? se[0] : null, se ? se[1] : null] : null;
            function argsFor(x, code) { return anime && takesAnimeIds(x.p, code) ? ['' + id, kind, null, null] : args; }
            return YTPlay.pluginNet(lanAllowed()).then(function (net) {
                var out = [], notes = [], over = false, state = {}, seen = {};
                // (the same source from two plugins (the same plugin in two repositories, say):
                // listed once, the first one's; by its link or torrent and its description)
                function fresh(s) {
                    var k = (s.url ? 'u|' + s.url : 'h|' + s.infoHash + '|' + (s.fileIdx || 0)) + '|' + s.title;
                    if (seen[k]) { return false; }
                    seen[k] = true; return true;
                }
                var all = U.settleAll(todo.map(function (x) {
                    return function () {
                        if (over) { return Promise.resolve(); }
                        state[x.p.id] = 'running';
                        return codeOf(x).then(function (code) {
                            var a = argsFor(x, code);
                            x.args = a;
                            return a ? runOne(code, x.p, a, net) : { skip: true };
                        }).then(function (r) {
                            if (over) { return; }
                            if (r.skip) { state[x.p.id] = 'done'; notes.push({ plugin: x.p.name, why: whyNot }); return; }
                            (r.logs || []).slice(0, 20).forEach(function (l) { U.log('plugins', x.p.name + ': ' + l); });
                            if (r.type !== 'done') { throw new Error(r.why || 'failed'); }
                            var list = (Array.isArray(r.streams) ? r.streams : []).slice(0, MAX_RESULTS).map(function (s, n) { return toSource(s, x.p, n); }).filter(Boolean);
                            state[x.p.id] = 'done';
                            if (!list.length) { notes.push({ plugin: x.p.name, why: U.t('no sources for this') }); }
                            var got = list.length;
                            list = list.filter(fresh);
                            if (got && !list.length) { U.log('plugins', x.p.name + ': its ' + got + ' sources were the same as another plugin\'s'); }
                            out = out.concat(list);
                            if (list.length && onPart) { try { onPart(out.slice()); } catch (e2) {} }
                        }).then(null, function (e) {
                            if (over) { return; }
                            var why = '' + ((e && e.message) || e), slow = /^took (longer than|too long)/.test(why), secs = Math.round(pluginMs() / 1000);
                            state[x.p.id] = 'failed';
                            U.log('plugins', x.p.name + ' (' + (x.args || args || [id]).slice(0, 2).join(' ') + '): ' + (slow ? 'too slow, left out after ' + secs + ' s' : why));
                            notes.push({ plugin: x.p.name, why: slow ? U.t('too slow: left out after {n} s (Wait for addons)', { n: secs }) : why });
                        });
                    };
                }), poolSize());
                // (each plugin has its own time, from when it starts: this one only ends a run whose
                // runtime stopped answering altogether — all of them in line, one after another, plus a margin)
                var batchMs = pluginMs() * Math.ceil(todo.length / poolSize()) + 10000;
                return new Promise(function (resolve) {
                    var timer = setTimeout(function () {
                        over = true;
                        var late = todo.filter(function (x) { return state[x.p.id] !== 'done' && state[x.p.id] !== 'failed'; });
                        late.forEach(function (x) {
                            U.log('plugins', x.p.name + ' (' + (x.args || args || [id]).slice(0, 2).join(' ') + '): too slow, left out after ' + Math.round(batchMs / 1000) + ' s in all');
                            notes.push({ plugin: x.p.name, why: U.t('too slow: left out after {n} s (Wait for addons)', { n: Math.round(batchMs / 1000) }) });
                        });
                        if (late.length) { fail('too slow'); }   // (the runtime started over: the next title doesn't wait behind them)
                        resolve(noted(out, notes));
                    }, batchMs);
                    all.then(function () { if (over) { return; } over = true; clearTimeout(timer); resolve(noted(out, notes)); });
                });
            }, function () { return []; });
        });
    }

    // The synthetic addon its sources come in as ("Nuvio plugins": a source addon, no catalogs)
    var _addon = null;
    function synthAddon() {
        if (!_addon) {
            _addon = { __local: true, __sources: true, __impl: { streams: streams, partial: true }, url: 'local:plugins', base: 'local:plugins',
                manifest: { id: 'org.stremiok.plugins', name: 'Nuvio plugins', version: '1.0.0', types: ['movie', 'series'], catalogs: [],
                    resources: [{ name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt', 'tmdb:', 'kitsu:'] }] } };   // (kitsu: as its own id, or by its details' IMDb id and episode)
        }
        return _addon;
    }
    function hasSources() { return isEnabled() && enabledPlugins().length > 0; }

    return { supported: supported, isEnabled: isEnabled, setEnabled: setEnabled, repos: repos, addRepo: addRepo, refreshRepo: refreshRepo, removeRepo: removeRepo,
        setPlugin: setPlugin, atOnce: atOnce, setAtOnce: setAtOnce, AT_ONCE_CHOICES: AT_ONCE_CHOICES, addressProblem: addressProblem, manifestUrl: manifestUrl, streams: streams, synthAddon: synthAddon, hasSources: hasSources,
        toSource: toSource, tidyCode: tidyCode, retypeOld: retypeOld, workerFile: workerFile, experimental: experimental, slower: legacy, MAX_REPOS: MAX_REPOS };
})();
