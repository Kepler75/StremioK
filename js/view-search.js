/* Views, part 4 of 6 — Search: catalogs that support it, people (TMDB), results, recent searches.
   Parts share one namespace, ViewParts (V): each part publishes the functions the
   others use, and borrows theirs through the small forwarders below (resolved when
   called, so load order only matters for js/views.js, which assembles Views). */
(function (V) {
    'use strict';

    // ----- from the other parts -----
    function buildTopMenu() { return V.buildTopMenu.apply(null, arguments); }   // core
    function confirm() { return V.confirm.apply(null, arguments); }   // core
    function buildRow() { return V.buildRow.apply(null, arguments); }   // home
    function posterCard() { return V.posterCard.apply(null, arguments); }   // core
    function peopleCard() { return V.peopleCard.apply(null, arguments); }   // detail
    function scr() { return V.scr.apply(null, arguments); }   // core

    // ================= SEARCH =================
    var SEARCH_HIST_KEY = 'stremiok.searchhist';
    var SEARCH_HIST_MAX = 5;
    var IME_DONE = 65376;   // Tizen on-screen keyboard "Done"
    var _search = null;     // { input, go, recent } of the rendered search screen
    // StremioK's own keyboard (js/osk.js, Settings › Appearance › Keyboard) searches by itself a
    // moment after the last key, from this many characters; what it searched is only remembered
    // (Recent searches) once a result is gone to, as Search remembers what it's asked.
    var TYPED_SEARCH_MS = 1000, TYPED_SEARCH_MIN = 2;
    var _typedTimer = null, _typedQuery = '';

    // A link to play: http(s) only (no name:password@), else what's wrong with it.
    function linkProblem(text) {
        var why = U.urlProblem ? U.urlProblem(text) : (U.parseUrl(text) ? null : U.t('Not a link'));
        return why ? why + ' ' + U.t('(a link starts with https:// or http://)') : null;
    }
    // A YouTube playlist's page (youtube.com/playlist?list=…, m. or music. too): its id, or ''.
    // (A video's page with a list= plays the video.)
    function ytPlaylistOf(url) {
        var m = ('' + url).match(/^https?:\/\/(?:www\.|m\.|music\.)?youtube\.com\/playlist\?(?:[^#]*&)?list=([A-Za-z0-9_-]{10,64})(?:[&#]|$)/);
        return m ? m[1] : '';
    }
    // A YouTube page, video's or playlist's (pasted into Search: opened, not searched for).
    function isYouTubeLink(text) {
        var t = ('' + text).trim();
        return /^https?:\/\/(?:(?:www\.|m\.)?youtube\.com\/watch\?(?:.*&)?v=[A-Za-z0-9_-]{11}|youtu\.be\/[A-Za-z0-9_-]{11})/.test(t) || !!ytPlaylistOf(t);
    }
    // Played as it is (nothing recorded): a YouTube video's page through StremioK's YouTube
    // service, a playlist's opened as its videos, anything else straight to the player.
    function playLink(text) {
        var p = U.parseUrl(text);
        if (!p) { U.toast(U.t('That isn’t a link StremioK can play')); return; }
        var url = p.href, back = function () { var s = scr('search'); Focus.setScope(s, s.querySelector('.play-link') || undefined); };
        var yt = url.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:.*&)?v=([A-Za-z0-9_-]{11})/) || url.match(/^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{11})/);
        if (yt) {
            var page = 'https://www.youtube.com/watch?v=' + yt[1], gen = _gen;
            YTPlay.ensureService().then(function () {
                if (gen !== _gen) { return; }   // (Search left, or another search, meanwhile)
                Player.play({ url: YTPlay.resolverUrl(page, 1080, false, ''), variantUrl: YTPlay.resolverUrl(page), initialQualityHeight: 1080, yt: page,
                    type: 'movie', id: 'link:yt:' + yt[1], name: U.t('YouTube video'), streams: [], link: true, private: true }, back);
            }, function () { if (gen === _gen) { U.toast(YTPlay.unavailableMessage('video'), 6000); } });
            return;
        }
        var list = ytPlaylistOf(url);
        if (list) { App.openDetail('YouTube', 'ytk:p:' + list, null); return; }   // (its videos as episodes, js/youtube.js)
        var name = '';
        try { name = decodeURIComponent((p.path || '').split('/').pop() || ''); } catch (e) { name = ''; }
        Player.play({ url: url, type: 'movie', id: 'link:' + url.length + ':' + url.slice(-40), name: (name || p.host || U.t('Link')).slice(0, 120), streams: [], link: true, private: true }, back);
    }
    function searchHistory() { return U.store.get(SEARCH_HIST_KEY, []) || []; }
    function rememberSearch(q) {
        var lq = q.toLowerCase();
        var list = searchHistory().filter(function (x) { return ('' + x).toLowerCase() !== lq; });
        list.unshift(q);
        U.store.set(SEARCH_HIST_KEY, list.slice(0, SEARCH_HIST_MAX));
    }
    function forgetSearch(q) {
        U.store.set(SEARCH_HIST_KEY, searchHistory().filter(function (x) { return x !== q; }));
    }

    function renderSearch() {
        var s = scr('search');
        U.clear(s);
        s.appendChild(buildTopMenu('search'));   // shared top menu (UP reaches it; no Back button)

        var wrap = U.el('div', 'search-wrap');
        var bar = U.el('div', 'search-bar');

        var input = document.createElement('input');
        input.id = 'search-input';
        input.type = 'text';
        input.className = 'focusable';
        input.setAttribute('dir', 'auto');   // (Hebrew and Arabic typed right to left)
        input.placeholder = hasPeople() ? U.t('Search movies, series & people…') : U.t('Search movies & series…');
        // OK: StremioK's keyboard under the field when it's picked (Settings › Appearance ›
        // Keyboard: the TV's has no Ukrainian, say, on older TVs), else the TV's
        input.__onselect = function () {
            if (typeof OSK === 'undefined' || !OSK.on()) { input.focus(); return; }
            OSK.open({ field: input, after: bar, host: wrap,
                onChange: typedSearch,
                onSubmit: function (q) { typedSearchStop(); runSearch(q); },
                down: function () { return results.querySelector('.card'); },
                onLeave: function (node) { typedSearchStop(); if (results.contains(node)) { rememberTyped(); } } });
        };
        var go = U.el('div', 'pill focusable search-go', U.t('Search'));
        go.__onselect = function () { runSearch(input.value); };

        // Enter runs the search. The keyboard's Done moves focus to Search, so one OK
        // searches. No onchange — it fires on blur when moving to a result and would
        // re-run the search and steal focus.
        input.onkeydown = function (ev) {
            if (ev.keyCode === 13) { if (ev.stopPropagation) { ev.stopPropagation(); } runSearch(input.value); }
            else if (ev.keyCode === IME_DONE) { if (ev.stopPropagation) { ev.stopPropagation(); } Focus.setFocus(go); }
        };
        // Fallback when the keyboard closes without a Done key event: if focus is still
        // on the field (not moved elsewhere by the D-pad) and there's text, go to Search.
        input.addEventListener('blur', function () {
            setTimeout(function () {
                if (Focus.current() === input && ('' + input.value).trim()) { Focus.setFocus(go); }
            }, 0);
        }, false);
        bar.appendChild(input);
        bar.appendChild(go);
        // Search words from the phone: searched as soon as they arrive (Type it: the field)
        var fromPhone = U.el('div', 'pill focusable search-go search-phone', U.t('▣  From phone'));
        fromPhone.__onselect = function () {
            V.phoneEntry({ title: U.t('Search from your phone'), what: 'search',
                onText: function (t) { input.value = t; runSearch(t); },
                onType: function () { Focus.setFocus(input); } });
        };
        bar.appendChild(fromPhone);
        // ▶ Play a link: typed, or sent from the phone (its QR)
        var link = U.el('div', 'pill focusable search-go play-link', U.t('▶  Play a link'));
        link.__onselect = function () {
            V.phoneEntry({ title: U.t('Play a link'), what: 'link', typeTitle: U.t('Play a link'), placeholder: 'https://…/film.mkv',
                hint: U.t('A video’s direct link (an MKV or MP4 file, an HLS .m3u8) or a YouTube video’s page. It plays as it is, and nothing about it is recorded.'),
                validate: linkProblem, onText: playLink });
        };
        bar.appendChild(link);
        wrap.appendChild(bar);

        var results = U.el('div', 'search-results');
        results.id = 'search-results';
        results.appendChild(U.el('div', 'search-empty', U.t('Type a title and press OK on Search. Results come from every addon catalog that supports search.')));
        wrap.appendChild(results);

        // Recent searches use the space to the right of the results grid.
        var recent = U.el('div', 'search-recent');
        wrap.appendChild(recent);
        _search = { input: input, go: go, recent: recent };
        renderRecent(-1);

        // DOWN from the field goes to the results (or recents); from Search, the
        // recents directly below it (or results).
        function firstOf(a, b) { return function () { var t = a() || b(); if (t) { Focus.setFocus(t); return true; } return false; }; }
        function firstCard() { return results.querySelector('.card'); }
        function firstRecent() { return recent.querySelector('.recent-item'); }
        input.__navDOWN = firstOf(firstCard, firstRecent);
        go.__navDOWN = firstOf(firstRecent, firstCard);

        s.appendChild(wrap);
        Focus.setScope(s, input);
    }

    // StremioK's keyboard typed: the search a moment after the last key (none for a link: it
    // plays as soon as it's searched for).
    function typedSearch(text) {
        typedSearchStop();
        var q = ('' + text).trim();
        if (q.length < TYPED_SEARCH_MIN || /^https?:/i.test(q)) { return; }
        _typedTimer = setTimeout(function () { _typedTimer = null; runSearch(q, true); }, TYPED_SEARCH_MS);
    }
    function typedSearchStop() { if (_typedTimer) { clearTimeout(_typedTimer); _typedTimer = null; } }
    // (a result of a typed search gone to: its words remembered, as Search's are)
    function rememberTyped() {
        if (!_typedQuery) { return; }
        rememberSearch(_typedQuery);
        _typedQuery = '';
        renderRecent(-1);
    }

    // Draw the recent-searches column. focusIdx >= 0 focuses that entry (or the
    // nearest remaining one, else the field) after a removal.
    function renderRecent(focusIdx) {
        if (!_search) { return; }
        var recent = _search.recent;
        U.clear(recent);
        var list = searchHistory();
        if (list.length) { recent.appendChild(U.el('div', 'recent-title', U.t('Recent searches'))); }
        list.forEach(function (q, i) {
            var it = U.el('div', 'recent-item focusable', q);
            it.__onselect = function () { _search.input.value = q; Focus.setFocus(_search.go); };
            it.__onlongpress = function () {
                confirm(U.t('Remove “{q}” from recent searches?', { q: q }), U.t('Remove'), function () {
                    forgetSearch(q);
                    renderRecent(i);
                });
            };
            recent.appendChild(it);
        });
        // (all of them at once, asked first; focus back on the field)
        if (list.length) {
            var clear = U.el('div', 'recent-item recent-clear focusable', U.t('Clear recent searches'));
            clear.__onselect = function () {
                confirm(U.t('Clear all recent searches?'), U.t('Clear'), function () {
                    U.store.set(SEARCH_HIST_KEY, []);
                    renderRecent(-1);
                    Focus.setFocus(_search.input);
                });
            };
            recent.appendChild(clear);
        }
        if (focusIdx >= 0) {
            var all = recent.querySelectorAll('.recent-item'), items = [];
            for (var k = 0; k < all.length; k++) { if (all[k].className.indexOf('recent-clear') === -1) { items.push(all[k]); } }
            Focus.setFocus(items[Math.min(focusIdx, items.length - 1)] || _search.input);
        }
    }

    // Results come as one row per search source (Stremio.searchSources): each searchable
    // catalog ("Series · Popular · Cinemeta"), IPTV's groups as one per type, in the order
    // and with the ones shown in Settings > Home > Search results; each row in its
    // addon's own order (its best match first). A row appears as its catalog answers, in its
    // place; one whose catalog pages loads more as focus nears its end.
    var LOAD_AHEAD = 6;
    var _gen = 0;
    // A search's requests: stopped when another search starts or Search is left.
    var _searchCancel = null;
    // (left: what's still to come for it — a row, the next page, a link's video — changes nothing)
    function leaveSearch() { typedSearchStop(); _gen++; if (_searchCancel) { _searchCancel.cancel(); _searchCancel = null; } }
    function fetchRow(def, query, skip) {
        var extra = { search: query }, cancel = _searchCancel;
        if (skip) { extra.skip = skip; }
        return Promise.all(def.cats.map(function (c) {
            return Stremio.getCatalog(c, extra, cancel).then(function (m) { return m || []; }, function (e) { if (def.cats.length === 1) { throw e; } return []; });
        })).then(function (lists) {
            var all = [].concat.apply([], lists);
            all.stale = lists.some(function (l) { return l && l.stale; });   // (an addon sent nothing: its titles from earlier)
            return all;
        });
    }
    // typed: run by StremioK's keyboard while typing (not remembered yet, and focus stays on its keys)
    function runSearch(query, typed) {
        query = ('' + query).trim();
        var results = U.byId('search-results');
        if (!query) { return; }
        if (isYouTubeLink(query)) { playLink(query); return; }   // (a YouTube page pasted in: opened, not searched for)
        if (typed) { _typedQuery = query; }
        else { _typedQuery = ''; rememberSearch(query); renderRecent(-1); }
        U.clear(results);
        results.scrollTop = 0;
        // While sources answer: a line above the rows ("Searching “fast”…  2 of 5 sources
        // answered"); the rows that are in can be browsed meanwhile. It goes when all have
        // answered, or names the ones that didn't.
        var status = U.el('div', 'search-status');
        status.appendChild(U.el('span', 'spin spin-small'));
        var statusText = U.el('span', 'search-status-text', U.t('Searching “{q}”…', { q: query }));
        status.appendChild(statusText);
        results.appendChild(status);
        leaveSearch();
        _searchCancel = U.cancelToken ? U.cancelToken() : null;
        var gen = ++_gen, focused = !!typed, found = 0, failed = 0, answered = 0, total = 0, silent = [];
        function progress() {
            if (gen !== _gen) { return; }
            statusText.textContent = U.t('Searching “{q}”…', { q: query }) + '   ' + U.tn(total, '{answered} of {n} source answered', '{answered} of {n} sources answered', { answered: answered });
        }
        Stremio.searchSourcesForSearch().then(function (defs) {
            if (gen !== _gen) { return; }
            var slots = defs.map(function () { var sl = U.el('div', 'search-slot'); results.appendChild(sl); return sl; });
            var people = hasPeople() ? U.el('div', 'search-slot') : null;
            if (people) { results.appendChild(people); }
            total = defs.length + (people ? 1 : 0);
            progress();
            function shown(cards) {   // the first row to arrive gets focus; the rest fall in around it
                found++;
                if (!focused) {
                    focused = true;
                    if (Focus.current() === _search.input || Focus.current() === _search.go || !Focus.current()) { Focus.setScope(scr('search'), cards[0]); }
                }
            }
            function done(ok, name) { answered++; if (!ok) { silent.push(name); } progress(); }
            var tasks = defs.map(function (def, i) {
                return function () {
                    if (gen !== _gen) { return null; }   // (waiting its turn when Search was left: not asked)
                    return fetchRow(def, query, 0).then(function (metas) {
                        if (gen !== _gen) { return; }
                        var st = { def: def, query: query, seen: {}, count: 0, loading: false, done: !def.pages };
                        var cards = addCards(st, metas);
                        done(true);
                        if (!cards.length) { return; }
                        var row = buildRow(def.title + (metas.stale ? '  ·  ' + U.t('from earlier: the addon sent nothing just now') : ''), cards);
                        row.__search = st;
                        slots[i].appendChild(row);
                        shown(cards);
                    }, function () { if (gen !== _gen) { return; } failed++; done(false, def.title); });
                };
            });
            // People (TMDB): first when the best match is called what you typed, else last
            if (people) {
                tasks.unshift(function () {
                    if (gen !== _gen) { return null; }
                    return Stremio.tmdbPeople(query, 1, _searchCancel).then(function (r) {
                        if (gen !== _gen) { return; }
                        done(true);
                        var st = { def: { people: true, title: U.t('People') }, query: query, seen: {}, count: 0, page: 1, loading: false, done: r.page >= r.pages };
                        var cards = addCards(st, r.people);
                        if (!cards.length) { return; }
                        var row = buildRow(U.t('People'), cards);
                        row.__search = st;
                        people.appendChild(row);
                        if (sameName(r.people[0].name, query)) { results.insertBefore(people, results.firstChild); }
                        shown(cards);
                    }, function () { if (gen === _gen) { done(false, 'People (TMDB)'); } });   // (no TMDB answer: the titles are still there)
                });
            }
            U.settleAll(tasks, 4).then(function () {
                if (gen !== _gen) { return; }
                if (silent.length && found) {   // some rows are in: say which sources didn't answer
                    status.className = 'search-status search-status-warn';
                    U.clear(status);
                    status.appendChild(U.el('span', 'search-status-text', U.t('No answer from: {who}   (try the search again)', { who: silent.join(',  ') })));
                } else if (status.parentNode) {
                    status.parentNode.removeChild(status);
                }
                if (!found) {
                    results.appendChild(U.el('div', 'search-empty', (failed && failed === defs.length) ? U.t('Search failed. Check your network.')
                        : (!defs.length && !people) ? U.t('Nothing to search: no addon can, or all are hidden (Settings › Home › Search results).')
                        : U.t('No results for “{q}”.', { q: query }) + (silent.length ? '  ' + U.t('No answer from: {who} (try again).', { who: silent.join(',  ') }) : '')));
                }
            });
        }, function () {
            if (gen !== _gen) { return; }
            if (status.parentNode) { status.parentNode.removeChild(status); }
            results.appendChild(U.el('div', 'search-empty', U.t('Search failed. Check your network.')));
        });
    }
    // Cards for the new titles of a row (a title twice in one row shows once); people for
    // the People row.
    function addCards(st, metas) {
        var out = [];
        (metas || []).forEach(function (m) {
            if (!m || !m.id || st.seen[m.id]) { return; }
            st.seen[m.id] = 1;
            if (!st.def.people && V.ageHidden && V.ageHidden(m, m.type || st.def.cats[0].type)) { return; }   // (a Kids profile: as Home's and Discover's rows)
            st.count++;
            out.push(st.def.people ? peopleCard(m) : posterCard(m, m.type || st.def.cats[0].type || 'movie'));
        });
        return out;
    }
    // People search: with a TMDB key (Settings › Content › Integrations).
    function hasPeople() { return !!(Stremio.hasTmdb && Stremio.hasTmdb() && Stremio.tmdbPeople) && Stremio.getPrefs().searchPeople !== false; }
    // Is this person called what was typed? Every word of it in their name, in any case,
    // with or without accents and dots ("michael j fox" = "Michael J. Fox"); one word only
    // when that's their whole name ("Zendaya"), so "Dune" isn't taken for "Dune Smith".
    function plain(t) {
        t = ('' + t).toLowerCase();
        try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
        return t.replace(/[^a-z0-9\u00c0-\uffff]+/g, ' ').trim();
    }
    function sameName(name, query) {
        var words = plain(name).split(' '), q = plain(query).split(' ');
        if (!q.length || q[0] === '' || (q.length === 1 && words.length > 1)) { return false; }
        return q.every(function (w) { return words.indexOf(w) !== -1; });
    }
    // The next page of a row, when focus gets near its end.
    function loadMore(row) {
        var st = row.__search;
        if (!st || st.loading || st.done) { return; }
        st.loading = true;
        var gen = _gen;
        if (st.def.people) {   // TMDB's next page of people
            Stremio.tmdbPeople(st.query, st.page + 1, _searchCancel).then(function (r) {
                st.loading = false;
                if (gen !== _gen) { return; }
                st.page = r.page;
                if (r.page >= r.pages) { st.done = true; }
                var cards = addCards(st, r.people), scroller = row.querySelector('.row-scroller');
                if (!cards.length) { st.done = true; return; }
                cards.forEach(function (k) { scroller.appendChild(k); });
            }, function () { st.loading = false; st.done = true; });
            return;
        }
        fetchRow(st.def, st.query, st.count).then(function (metas) {
            st.loading = false;
            if (gen !== _gen) { return; }
            var cards = addCards(st, metas), scroller = row.querySelector('.row-scroller');
            if (!cards.length) { st.done = true; return; }
            cards.forEach(function (k) { scroller.appendChild(k); });
        }, function () { st.loading = false; st.done = true; });
    }
    Focus.onFocus(function (node) {
        var s = scr('search');
        if (!node || !s || !s.contains(node) || (node.className || '').indexOf('card') === -1) { return; }
        var row = node.parentNode && node.parentNode.parentNode;
        if (!row || !row.__search) { return; }
        // (a NodeList: loop, no indexOf on Chromium 47)
        var cards = row.querySelectorAll('.card');
        for (var i = cards.length - 1; i >= 0 && i >= cards.length - LOAD_AHEAD; i--) {
            if (cards[i] === node) { loadMore(row); break; }
        }
    });

    // ----- published for the other parts (and js/views.js) -----
    V.renderSearch = renderSearch;
    V.leaveSearch = leaveSearch;
    // Search for these words, as if typed (a person named by an addon, from a title page).
    V.playLink = playLink;   // (Home Assistant's Open: a link, with Play links on)
    // BACK and the number keys on StremioK's keyboard: its own (false: not on it)
    V.backInSearch = function () { return typeof OSK !== 'undefined' && OSK.back(); };
    V.oskDigit = function (n) { return typeof OSK !== 'undefined' && OSK.digit(n); };
    V.searchFor = function (q) { var i = U.byId('search-input'); if (i) { i.value = q; } runSearch(q); };
})(ViewParts);
