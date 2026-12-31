/* Views, part 1 of 6 — shared pieces: dialogs (confirm, pick lists, addon / playlist actions), the top menu, poster cards, Add to Continue Watching and poster long-press actions.
   Parts share one namespace, ViewParts (V): each part publishes the functions the
   others use, and borrows theirs through the small forwarders below (resolved when
   called, so load order only matters for js/views.js, which assembles Views). */
var ViewParts = {};
(function (V) {
    'use strict';

    // ----- from the other parts -----
    function availableTabs() { return V.availableTabs.apply(null, arguments); }   // home
    function menuItems() { return V.menuItems.apply(null, arguments); }   // home
    function clearCatalogCache() { return V.clearCatalogCache.apply(null, arguments); }   // home
    function refreshAddonRows() { return V.refreshAddonRows.apply(null, arguments); }   // home
    function epCode() { return V.epCode.apply(null, arguments); }   // detail
    function episodeWatched() { return V.episodeWatched.apply(null, arguments); }   // detail
    function markHomeDirty() { return V.markHomeDirty.apply(null, arguments); }   // home
    function nextUp() { return V.nextUp.apply(null, arguments); }   // detail
    function renderSettings() { return V.renderSettings.apply(null, arguments); }   // settings

    function scr(name) { return U.byId('screen-' + name); }

    // ---------- confirm modal (D-pad friendly) ----------
    var _modalOpen = false;
    var _modalPrevFocus = null;
    var _modalScope = null;

    // opts (optional): { noLabel, onNo, plain, focusYes } — another label and an action for the
    // other button; plain: the confirm button not marked as destructive; focusYes: focus starts on
    // it (not on Cancel).
    function confirm(message, confirmLabel, onYes, opts) {
        opts = opts || {};
        // defensive: never stack modals
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box');
        box.appendChild(U.el('div', 'modal-msg', message));
        var row = U.el('div', 'modal-row');
        var no = U.el('div', 'pill focusable modal-btn', opts.noLabel || U.t('Cancel'));
        var yes = U.el('div', 'pill focusable modal-btn' + (opts.plain ? '' : ' danger'), confirmLabel || U.t('Confirm'));
        no.__onselect = function () { closeModal(); if (opts.onNo) { opts.onNo(); } };
        yes.__onselect = function () { closeModal(); onYes(); };
        row.appendChild(no);
        row.appendChild(yes);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        showModal(overlay, opts.focusYes ? yes : no);   // default to Cancel (safe)
    }

    // A QR code for the phone (an addon's link or setup page): the code holds the whole link;
    // what's written under it is masked (keys, tokens: as everywhere on screen). lines: notes.
    // (the QR not drawn — its script not loaded, no canvas, or it threw: said so in its place, and
    // logged, so the address under it is still there to type)
    function qrSpot(text) {
        var spot = U.el('div', 'qr-spot');
        function notDrawn(why) {
            U.log('qr', 'QR not drawn: ' + why);
            spot.appendChild(U.el('div', 'qr-note', U.t('The QR couldn’t be drawn: type the address below on your phone.')));
        }
        (typeof qrcode !== 'undefined' ? Promise.resolve() : U.loadScript('js/qrcode.js')).then(function () {
            var cv = U.qrCanvas(text, 0, { level: 'L', quiet: 2, fit: 260 });
            if (cv) { spot.appendChild(cv); } else { notDrawn('no canvas'); }
        }).then(null, function (e) { notDrawn((e && e.message) || String(e)); });
        return spot;
    }
    // A one-time phone page opened (url): its address and what to do shown first, then the QR,
    // so a QR that fails still leaves both.
    function qrShow(spot, link, how, url, text) {
        link.textContent = url;
        how.textContent = text;
        try { spot.appendChild(qrSpotCanvas(url)); } catch (e) { U.log('qr', 'QR not drawn: ' + ((e && e.message) || e)); }
    }
    // The page not opened (the service's answer, or something after it, failed): logged, and said.
    function pageFailed(what, how, text) {
        return function (e) { U.log('qr', what + ': the phone page didn’t open (' + ((e && e.message) || e) + ')'); how.textContent = text; };
    }
    function qrModal(title, text, lines) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay'), box = U.el('div', 'modal-box qr-box');
        box.appendChild(U.el('div', 'modal-msg', title));
        box.appendChild(qrSpot(text));
        box.appendChild(U.el('div', 'qr-link', U.redactUrl ? U.redactUrl(text) : text));
        (lines || []).forEach(function (l) { box.appendChild(U.el('div', 'qr-note', l)); });
        var row = U.el('div', 'modal-row'), done = U.el('div', 'pill focusable modal-btn', U.t('Done'));
        done.__onselect = function () { closeModal(); };
        row.appendChild(done);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, done);
    }
    // Text from the phone, or typed: a QR to the service's one-time page on the home network
    // (YTPlay.entryOpen; what's sent there arrives here), and Type it (the TV's keyboard).
    // o: { title, what ('link' | …), typeTitle, placeholder, hint, validate(text) -> problem or
    // null, onText(text), onType (optional: Type it does this instead of opening the TV's keyboard
    // screen, e.g. back to a field already on screen) }
    var ENTRY_POLL_MS = 900;
    function phoneEntry(o) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay'), box = U.el('div', 'modal-box qr-box');
        box.appendChild(U.el('div', 'modal-msg', o.title));
        var spot = U.el('div', 'qr-spot'), how = U.el('div', 'qr-note', U.t('Opening the page for your phone…')), link = U.el('div', 'qr-link', '');
        box.appendChild(spot); box.appendChild(link); box.appendChild(how);
        var row = U.el('div', 'modal-row');
        var cancel = U.el('div', 'pill focusable modal-btn', U.t('Cancel')), type = U.el('div', 'pill focusable modal-btn', U.t('Type it'));
        var token = null, timer = null, over = false;
        function stop() {
            over = true;
            if (timer) { clearTimeout(timer); timer = null; }
            if (token && YTPlay.entryClose) { YTPlay.entryClose(token); token = null; }
            try { document.removeEventListener('visibilitychange', hidden, false); } catch (e) {}
        }
        // (StremioK in the background: the page closes; the service also closes it once the TV
        // stops asking)
        function hidden() { if (U.isHidden && U.isHidden() && !over) { closeModal(); } }
        try { document.addEventListener('visibilitychange', hidden, false); } catch (e) {}
        cancel.__onselect = function () { closeModal(); };
        type.__onselect = function () {
            closeModal();
            if (o.onType) { o.onType(); return; }
            App.openEntry({ title: o.typeTitle || o.title, placeholder: o.placeholder || '', hint: o.hint || '', validate: o.validate || function () { return null; },
                onConfirm: function (v) { App.back(); o.onText(('' + v).trim()); } });
        };
        row.appendChild(cancel); row.appendChild(type);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, type);
        onModalClose(stop);
        function poll() {
            timer = setTimeout(function () {
                timer = null;
                if (over) { return; }
                YTPlay.entryPoll(token).then(function (text) {
                    if (over) { return; }
                    if (text === null) { poll(); return; }
                    token = null;   // (collected: the service closed it)
                    closeModal();
                    var bad = o.validate ? o.validate(text) : null;
                    if (bad) { U.toast(bad, 5000); return; }
                    o.onText(text);
                }, function () { if (!over) { how.textContent = U.t('The phone page closed. Type it instead, or try again.'); token = null; } });
            }, ENTRY_POLL_MS);
        }
        if (typeof YTPlay === 'undefined' || !YTPlay.entryOpen) { how.textContent = U.t('Type it with the TV’s keyboard.'); return; }
        YTPlay.ensureService().then(function () { return YTPlay.entryOpen(o.what); }).then(function (r) {
            if (over) { if (r && r.token) { YTPlay.entryClose(r.token); } return; }
            if (!r || !r.url) { throw new Error('no page'); }
            token = r.token;
            qrShow(spot, link, how, r.url, U.t('Scan it with your phone (on the same Wi-Fi as the TV), then type or paste it there. Only for the next 5 minutes, and once. It travels unencrypted over your home network: use it only on a network you trust.'));
            poll();
        }).then(null, function (e) { if (!over) { pageFailed('Text from the phone', how, U.t('Your phone can’t reach the TV just now (no home network, or StremioK’s service isn’t running): type it instead.'))(e); } });
    }
    function qrSpotCanvas(text) { var s = qrSpot(text); s.className = ''; return s; }
    // A file given to the phone (an export: YTPlay.entryGive): a QR to the service's one-time page
    // that shows it to copy or download; kept open while the QR is on screen (asked every
    // GIVE_POLL_MS, which also says once the phone has it), closed with Done.
    var GIVE_POLL_MS = 3000;
    function phoneGive(title, text, note, kind) {   // (kind: 'logs' for the logs' own page; else a configuration)
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay'), box = U.el('div', 'modal-box qr-box');
        box.appendChild(U.el('div', 'modal-msg', title));
        var spot = U.el('div', 'qr-spot'), how = U.el('div', 'qr-note', U.t('Opening the page for your phone…')), link = U.el('div', 'qr-link', '');
        box.appendChild(spot); box.appendChild(link); box.appendChild(how);
        if (note) { box.appendChild(U.el('div', 'qr-note', note)); }
        var row = U.el('div', 'modal-row'), done = U.el('div', 'pill focusable modal-btn', U.t('Done'));
        var token = null, timer = null, over = false;
        done.__onselect = function () { closeModal(); };
        row.appendChild(done); box.appendChild(row); overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, done);
        onModalClose(function () { over = true; if (timer) { clearTimeout(timer); } if (token && YTPlay.entryClose) { YTPlay.entryClose(token); } token = null; });
        function poll() {
            timer = setTimeout(function () {
                timer = null;
                if (over || !token) { return; }
                YTPlay.entrySeen(token).then(function (seen) {
                    if (over) { return; }
                    if (seen) { how.textContent = U.t('Your phone has it: copy or download it there, then Done.'); }
                    poll();
                }, function () { if (!over) { how.textContent = U.t('The phone page closed. Export again to open another.'); token = null; } });
            }, GIVE_POLL_MS);
        }
        if (typeof YTPlay === 'undefined' || !YTPlay.entryGive) { how.textContent = U.t('It needs StremioK’s service on the TV (not in a desktop browser).'); return; }
        YTPlay.entryGive(text, kind).then(function (r) {
            if (over) { if (r && r.token) { YTPlay.entryClose(r.token); } return; }
            if (!r || !r.url) { throw new Error('no page'); }
            token = r.token;
            qrShow(spot, link, how, r.url, U.t('Scan it with your phone (on the same Wi-Fi as the TV): the page shows the file to copy or download. For the next 5 minutes, unencrypted over your home network: only on a network you trust.'));
            poll();
        }).then(null, function (e) { if (!over) { pageFailed(title, how, U.t('Your phone can’t reach the TV just now (no home network, or StremioK’s service isn’t running).'))(e); } });
    }

    // Show `overlay` (already in the page) as the modal: focus moves into it, and
    // closeModal() returns focus to where it was on the screen underneath.
    function showModal(overlay, focusNode) {
        _modalPrevFocus = Focus.current();
        _modalScope = _current();          // remember which screen is under the modal
        _modalOpen = true;
        Focus.setScope(overlay, focusNode);
    }
    function isModalOpen() { return _modalOpen; }
    // fn runs when the modal closes (e.g. to stop polling); null clears it
    function onModalClose(fn) { _modalOnClose = fn; }
    // ...as well as what the popup itself runs then (a page under it waiting for it to close)
    function alsoOnModalClose(fn) { var before = _modalOnClose; _modalOnClose = function () { if (before) { before(); } fn(); }; }

    var _modalOnClose = null;
    // Where focus goes back to: the node it was on, or, drawn again meanwhile (the IPTV tab's
    // channel browser redraws as a guide arrives), the one for the same title or channel.
    function stillThere(scope, node) {
        if (!node || !scope || scope.contains(node) || !node.__meta || !node.__meta.id) { return node; }
        var all = scope.querySelectorAll('.focusable');
        for (var i = 0; i < all.length; i++) { if (all[i].__meta && all[i].__meta.id === node.__meta.id && all[i].className === node.className.replace(/ ?focused/, '')) { return all[i]; } }
        for (var k = 0; k < all.length; k++) { if (all[k].__meta && all[k].__meta.id === node.__meta.id) { return all[k]; } }
        return node;
    }
    function closeModal() {
        var o = document.querySelector('.modal-overlay');
        if (o) { document.body.removeChild(o); }
        _modalOpen = false;
        if (_modalOnClose) { var f = _modalOnClose; _modalOnClose = null; try { f(); } catch (e) {} }
        if (_modalScope) { Focus.setScope(_modalScope, stillThere(_modalScope, _modalPrevFocus)); }
        _modalScope = null; _modalPrevFocus = null;
    }

    // A 4-digit PIN asked (Settings › Profiles › PIN): typed on the remote's number keys, or each
    // digit set with ▲ ▼ and ◀ ▶ to the next (a remote with no numbers). o: { title, note,
    // check(pin) → true when right, ok(pin), cancel() (BACK) }. Wrong: said, cleared, asked again.
    // check missing: whatever's typed (setting a new PIN).
    var _pinDigit = null, _pinShow = null, _pinWatch = false;
    function askPin(o) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay'), box = U.el('div', 'modal-box pin-box');
        box.appendChild(U.el('div', 'modal-msg', o.title || U.t('PIN')));
        if (o.note) { box.appendChild(U.el('div', 'pin-note', o.note)); }
        var row = U.el('div', 'pin-row'), digits = [null, null, null, null], cells = [], msg = U.el('div', 'pin-msg', ''), done = false;
        function show() {
            var cur = Focus.current();
            cells.forEach(function (c, i) { c.textContent = digits[i] === null ? '–' : (c === cur ? '' + digits[i] : '•'); });
        }
        function at(i) { Focus.setFocus(cells[Math.max(0, Math.min(3, i))]); show(); }
        function submit() {
            if (digits.some(function (d) { return d === null; })) { at(digits.indexOf(null)); return; }
            var pin = digits.join('');
            if (o.check && !o.check(pin)) {
                msg.textContent = U.t('Wrong PIN');
                digits = [null, null, null, null]; at(0);
                return;
            }
            done = true; _pinDigit = null;
            onModalClose(null); closeModal();
            if (o.ok) { o.ok(pin); }
        }
        function put(n) { var i = cells.indexOf(Focus.current()); if (i < 0) { i = 0; } digits[i] = n; msg.textContent = ''; if (i === 3) { show(); submit(); } else { at(i + 1); } }
        for (var i = 0; i < 4; i++) {
            (function (i) {
                var c = U.el('div', 'pin-cell focusable', '–');
                c.__navUP = function () { digits[i] = digits[i] === null ? 0 : (digits[i] + 1) % 10; msg.textContent = ''; show(); return true; };
                c.__navDOWN = function () { digits[i] = digits[i] === null ? 9 : (digits[i] + 9) % 10; msg.textContent = ''; show(); return true; };
                c.__onselect = function () { if (i < 3 && digits[i] !== null && digits.slice(i + 1).some(function (d) { return d === null; })) { at(i + 1); return; } submit(); };
                cells.push(c); row.appendChild(c);
            })(i);
        }
        box.appendChild(row);
        box.appendChild(msg);
        box.appendChild(U.el('div', 'pin-hint', U.t('Number keys, or ▲ ▼ to pick each digit')));
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        _pinDigit = put;
        showModal(overlay, cells[0]);
        show();
        _pinShow = show;
        if (!_pinWatch && Focus.onFocus) { _pinWatch = true; Focus.onFocus(function () { if (_pinShow && _pinDigit) { _pinShow(); } }); }   // (◀ ▶: the digit shown where focus is)
        onModalClose(function () { _pinDigit = null; if (!done && o.cancel) { o.cancel(); } });
    }
    // A number key while a PIN is asked (app.js numberKey): its digit.
    function modalDigit(n) { if (!_pinDigit || !isModalOpen()) { return false; } _pinDigit(n); return true; }

    // ----- profiles: who's watching (js/profiles.js) -----
    var PROFILE_COLORS = { indigo: '#5c6bc0', teal: '#26a69a', orange: '#fb8c00', pink: '#ec407a', green: '#43a047', red: '#e53935', purple: '#8e24aa', amber: '#ffb300' };
    // A profile's round badge: its color, the first character of its name.
    function profileBadge(p, cls) {
        var b = U.el('span', 'pf-badge' + (cls ? ' ' + cls : ''));
        b.style.backgroundColor = PROFILE_COLORS[p.color] || PROFILE_COLORS.indigo;
        if (p.pic) {   // (its picture: Settings › Profiles › Picture; filling the badge, its middle in view)
            b.className += ' pf-pic';
            b.style.backgroundImage = 'url("' + p.pic + '")'; b.style.backgroundSize = 'cover'; b.style.backgroundPosition = 'center center'; b.style.backgroundRepeat = 'no-repeat';
            return b;
        }
        var m = /^[\uD800-\uDBFF][\uDC00-\uDFFF]|^[\s\S]/.exec(('' + (p.name || '?')).trim() || '?');
        b.textContent = (m ? m[0] : '?').toUpperCase();
        return b;
    }
    // "Who's watching?": every profile, the one in use focused. OK on it: then(); on another:
    // StremioK starts again in it (switchProfile). BACK: as you were (then()). A profile with a PIN:
    // asked first (the one in use too, as StremioK opens: atStart).
    function profilePicker(then, title, atStart) {
        var list = (typeof Profiles !== 'undefined') ? Profiles.list() : [], now = Profiles.active();
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay pf-overlay'), box = U.el('div', 'pf-box'), row = U.el('div', 'pf-row'), focus = null, done = false;
        box.appendChild(U.el('div', 'pf-title', title || U.t('Who’s watching?')));
        function finish() { if (done) { return; } done = true; if (then) { then(); } }
        list.forEach(function (p) {
            var c = U.el('div', 'pf-card focusable');
            c.appendChild(profileBadge(p, 'big'));
            c.appendChild(U.el('div', 'pf-name', p.name));
            c.__onselect = function () {
                var same = now && p.id === now.id;
                function go() { if (same) { onModalClose(null); closeModal(); finish(); return; } done = true; onModalClose(null); switchProfile(p.id); }
                if (p.pin && (!same || atStart)) {
                    done = true; onModalClose(null);
                    askPin({ title: U.t('PIN for “{name}”', { name: p.name }), check: function (pin) { return Profiles.checkPin(p.id, pin); },
                        ok: function () { if (same) { if (then) { then(); } } else { switchProfile(p.id, true); } },
                        cancel: function () { done = false; profilePicker(then, title, atStart); } });
                    return;
                }
                go();
            };
            if (now && p.id === now.id) { focus = c; }
            row.appendChild(c);
        });
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, focus || row.firstChild);
        // BACK: as you were — but not into a profile with a PIN as StremioK opens (BACK isn't its key):
        // who's watching, asked again
        onModalClose(function () {
            if (atStart && now && now.pin && !done) { setTimeout(function () { profilePicker(then, title, atStart); }, 0); return; }
            finish();
        });
    }
    // Another profile: what's waiting to go to Trakt or your Stremio account given a moment
    // (SWITCH_WAIT at most: what doesn't go is kept, and sent when that profile is in use again),
    // then StremioK starts again in it (each profile's settings, language and syncs are read as
    // StremioK starts).
    var SWITCH_WAIT = 3000;
    // (a profile with a PIN: asked first, whichever way it's switched to — the picker, Settings ›
    // Profiles, anywhere else; pinGiven: just asked by the caller)
    function switchProfile(id, pinGiven) {
        if (typeof Profiles === 'undefined') { return; }
        if (!pinGiven && Profiles.hasPin(id)) {
            var p = Profiles.list().filter(function (x) { return x.id === id; })[0] || { name: '?' };
            askPin({ title: U.t('PIN for “{name}”', { name: p.name }), check: function (pin) { return Profiles.checkPin(id, pin); }, ok: function () { switchProfile(id, true); } });
            return;
        }
        U.spinner(true, U.t('Switching profile…'));
        var waits = [];
        try { if (typeof Trakt !== 'undefined' && Trakt.isConnected() && Trakt.flush) { waits.push(Trakt.flush()); } } catch (e) {}
        try { if (typeof StremioSync !== 'undefined' && StremioSync.isConnected() && StremioSync.sync) { waits.push(StremioSync.sync()); } } catch (e2) {}
        try { if (typeof NuvioSync !== 'undefined' && NuvioSync.isConnected()) { waits.push(NuvioSync.sync()); } } catch (e4) {}
        var gone = false;
        function go() { if (gone) { return; } gone = true; Profiles.setActive(id, true); try { window.location.reload(); } catch (e3) {} }
        setTimeout(go, SWITCH_WAIT);
        Promise.all(waits.map(function (w) { return Promise.resolve(w).then(null, function () {}); })).then(go);
    }

    // A YouTube channel or playlist (StremioK's own, or YouTubio's): its source for your
    // YouTube catalogs (Settings › Content › YouTube), or '' when it isn't one.
    function youTubeList(id) {
        var m = ('' + (id || '')).match(/^(?:ytk:[cp]:|yt_id:)((?:UC[A-Za-z0-9_-]{22})|(?:(?:PL|UU|OL|FL)[A-Za-z0-9_-]{10,64}))$/);
        return (m && typeof YouTube !== 'undefined') ? m[1] : '';
    }
    function addYouTubeCatalog(meta) {
        var src = youTubeList(meta.id), name = meta.name || meta.title || src;
        if (YouTube.catalogFor(src)) { U.toast(U.t('“{name}” is already one of your YouTube catalogs', { name: name })); return; }
        confirm(U.t('Add “{name}” to your YouTube catalogs? It becomes a row on Home and a catalog in Discover (Settings › Content › YouTube).', { name: name }), U.t('Add'), function () {
            if (!YouTube.add({ src: src, name: name })) { U.toast(U.t('Couldn\'t add it (40 catalogs at most)')); return; }
            refreshAddonRows('local:youtube');
            U.toast(U.t('Added “{name}” to your YouTube catalogs', { name: name }), 3000);
        });
    }

    // An addon's manifest asked for again (its row's ↻ in Settings › Content › Addons): just this
    // one; the others keep theirs.
    function addonRefresh(url) {
        U.spinner(true);
        return Stremio.refreshAddon(url).then(function () {
            refreshAddonRows(url);
            U.spinner(false);
            U.toast(U.t('Addon refreshed'));
            renderSettings();
        }, function () {
            U.spinner(false);
            var why = Stremio.manifestProblem ? Stremio.manifestProblem(url) : '', said = Stremio.manifestDetail ? Stremio.manifestDetail(url) : '';
            U.toast(U.t('Could not refresh addon') + (why ? ' (' + why + ')' : '') + (said ? ': ' + said : ''), said ? 8000 : 3000);
            renderSettings();   // (its row shows the reason)
        });
    }

    function addonActions(name, url) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }

        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box actions-box');   // (as wide as its buttons)

        box.appendChild(U.el('div', 'modal-msg', U.t('Update “{name}”', { name: name })));

        var row = U.el('div', 'modal-row');

        var cancel = U.el('div', 'pill focusable modal-btn', U.t('Cancel'));
        var remove = U.el('div', 'pill focusable modal-btn danger', U.t('Remove'));
        // Turn off / on: kept in your list, not asked for anything while it's off (a backup)
        var isOff = !!(Stremio.isAddonOff && Stremio.isAddonOff(url));
        var onoff = U.el('div', 'pill focusable modal-btn', isOff ? U.t('Turn on') : U.t('Turn off'));
        onoff.__onselect = function () {
            closeModal();
            Stremio.setAddonOff(url, !isOff);
            refreshAddonRows();   // (its rows come or go; nothing else is fetched)
            U.toast(isOff ? U.t('“{name}” is on', { name: name }) : U.t('“{name}” is off: not asked for anything until you turn it on', { name: name }), 4000);
            renderSettings();
        };

        cancel.__onselect = function () {
            closeModal();
        };


        remove.__onselect = function () {
            closeModal();
            Stremio.removeAddon(url);
            refreshAddonRows();   // its rows go; nothing else is fetched
            U.toast(U.t('Removed'));
            setTimeout(renderSettings, 300);
        };

        // Share: a QR of its link (to add it elsewhere); Configure: of its setup page (its
        // manifest says it has one), to change its settings on the phone
        var base = ('' + url).replace(/\/manifest\.json(\?.*)?$/, '');
        var share = U.el('div', 'pill focusable modal-btn', U.t('Share'));
        share.__onselect = function () {
            qrModal(U.t('Share “{name}”', { name: name }), url, [U.t('Scan it to add this addon on another device. It carries the personal parts of its link (your tokens and settings): show it only to your own devices.')]);
        };
        var m = Stremio.savedManifest ? Stremio.savedManifest(url) : null, bh = (m && m.behaviorHints) || {};
        var configure = (bh.configurable || bh.configurationRequired) ? U.el('div', 'pill focusable modal-btn', U.t('Configure')) : null;
        if (configure) {
            configure.__onselect = function () {
                qrModal(U.t('Configure “{name}”', { name: name }), base + '/configure', [U.t('Scan it to change this addon’s settings on your phone. Then add the new link it gives you (Settings › Content › Addons): it replaces this one.')]);
            };
        }
        row.appendChild(cancel);
        row.appendChild(onoff);
        if (configure) { row.appendChild(configure); }
        row.appendChild(share);
        row.appendChild(remove);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        showModal(overlay, cancel);
        }

    // A playlist downloaded again (its row's ↻ in Settings › Content › IPTV); an Xtream account's
    // or a Stalker portal's films and series too. One that's off: turned on first, said so.
    function playlistReload(playlist) {
        if (playlist.off) { U.toast(U.t('It’s off: OK on it, then Turn on'), 3000); return Promise.resolve(); }
        U.toast(U.t('Reloading playlist…'), 4000);
        if (typeof XtVod !== 'undefined' && XtVod.reload) { XtVod.reload(playlist.id); }   // (an Xtream account: its films and series too)
        if (typeof StVod !== 'undefined' && StVod.reload) { StVod.reload(playlist.id); }   // (a Stalker portal: the same)
        return Stremio.iptvReload(playlist.id).then(function () {
            refreshAddonRows('local:iptv');
            var st = Stremio.iptvStatus(playlist.id);
            U.toast(st.error ? U.t('Reload failed: {why}', { why: st.error }) : U.t('Loaded {n} channels', { n: st.count }), 4000);
            renderSettings();
        });
    }

    // (#50) Every playlist that's on downloaded again, with its TV guide, as each playlist's ↻
    // and Auto-refresh do (an Xtream account's or a Stalker portal's films and series too): from a
    // playlist channel's menu (hold OK on the IPTV tab, the channel browser, the Guide) and the
    // channel browser's ↻ Reload playlists. One at a time: asked again meanwhile, said so.
    var _reloadingAll = false;
    function reloadAllPlaylists() {
        var on = typeof IPTV === 'undefined' ? [] : IPTV.getPlaylists().filter(function (p) { return !p.off; });
        if (!on.length) { U.toast(U.t('No playlist is on (Settings › Content › IPTV)'), 4000); return Promise.resolve(); }
        if (_reloadingAll) { U.toast(U.t('Already reloading the playlists…'), 3000); return Promise.resolve(); }
        _reloadingAll = true;
        U.toast(U.tn(on.length, 'Reloading the playlist…', 'Reloading {n} playlists…'), 4000);
        on.forEach(function (p) {
            if (typeof XtVod !== 'undefined' && XtVod.reload) { XtVod.reload(p.id); }
            if (typeof StVod !== 'undefined' && StVod.reload) { StVod.reload(p.id); }
        });
        return Stremio.iptvReload().then(null, function () { return null; }).then(function () {
            _reloadingAll = false;
            refreshAddonRows('local:iptv');
            var n = 0, bad = [];
            on.forEach(function (p) { var st = Stremio.iptvStatus(p.id); n += st.count || 0; if (st.error) { bad.push(Stremio.iptvLabel(p.id) + ': ' + st.error); } });
            U.toast(bad.length ? U.t('Reload failed: {why}', { why: bad.join('   ·   ') }) + (n ? '   ·   ' + U.t('Loaded {n} channels', { n: n }) : '') : U.t('Loaded {n} channels', { n: n }), bad.length ? 7000 : 4000);
        });
    }

    function playlistActions(playlist, label) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }

        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box actions-box');   // (as wide as its buttons)
        box.appendChild(U.el('div', 'modal-msg', U.t('Update “{name}”', { name: label })));

        var row = U.el('div', 'modal-row');
        var cancel = U.el('div', 'pill focusable modal-btn', U.t('Cancel'));
        var rename = U.el('div', 'pill focusable modal-btn', U.t('Rename'));
        var onoff = U.el('div', 'pill focusable modal-btn', playlist.off ? U.t('Turn on') : U.t('Turn off'));
        var edit = U.el('div', 'pill focusable modal-btn', U.t('Edit link'));
        var guide = U.el('div', 'pill focusable modal-btn', U.t('Guide link'));
        var fmt = IPTV.xtreamFormat ? IPTV.xtreamFormat(playlist.id) : '';   // (an Xtream account: MPEG-TS or HLS)
        var format = U.el('div', 'pill focusable modal-btn', U.t('Format: {format}', { format: fmt === 'hls' ? 'HLS' : 'MPEG-TS' }));
        format.__onselect = function () {
            closeModal();
            Stremio.iptvSetXtreamFormat(playlist.id, fmt === 'hls' ? 'ts' : 'hls');
            refreshAddonRows('local:iptv');
            U.toast(U.t('Its channels now play as {format} (reading the account again…)', { format: fmt === 'hls' ? 'MPEG-TS' : 'HLS' }), 4000);
            renderSettings();
        };
        // Channel groups: the ones to read (a Stalker portal's genres; since 2.4.5 an M3U's or an
        // Xtream account's too, read by StremioK's service: see IPTV.playlistGroups)
        var portal = IPTV.isStalker(playlist);
        var groups = U.el('div', 'pill focusable modal-btn', U.t('Channel groups'));
        groups.__onselect = function () {
            closeModal();
            U.toast(portal ? U.t('Asking the portal for its groups…') : U.t('Reading the playlist’s groups…'), portal ? 4000 : 8000);
            IPTV.playlistGroups(playlist.id).then(function (list) {
                if (!list.length) { U.toast(portal ? U.t('The portal lists no groups') : U.t('The playlist lists no groups'), 4000); return; }
                if (IPTV.groupOrder) {   // (Countries first, as on the IPTV page: your countries' groups at the top)
                    list = IPTV.groupOrder(list.map(function (g) { return { name: g.title, g: g }; })).map(function (x) { return x.g; });
                }
                pickMany(U.t('Groups to read from “{name}”', { name: label }), list.map(function (g) { return { key: g.id, label: g.title, n: g.n, note: g.n ? U.tn(g.n, '{n} channel', '{n} channels') : '' }; }), {
                    on: playlist.genres, none: true, phone: true,
                    button: function (n) { return n ? U.tn(n, 'Read {n} group', 'Read {n} groups') : portal ? U.t('Read as Stalker channels says') : U.t('Read every group'); }
                }, function (keys) {
                    IPTV.setPlaylistGroups(playlist.id, keys);
                    refreshAddonRows('local:iptv');
                    U.toast(portal ? U.t('Reading the portal…') : U.t('Reloading playlist…'), 4000);
                    renderSettings();
                    (Stremio.iptvRegroup ? Stremio.iptvRegroup() : Stremio.iptvReload(playlist.id)).then(function () {   // (not downloaded again: only the groups asked)
                        refreshAddonRows('local:iptv');
                        var st = Stremio.iptvStatus(playlist.id);
                        U.toast(st.error ? U.t('Reload failed: {why}', { why: st.error }) : U.t('Loaded {n} channels', { n: st.count }), 4000);
                        renderSettings();
                    });
                });
            }, function (e) { U.toast(U.problem(e), 5000); });
        };
        // Catch-up time (an Xtream account with catch-up): its server's own, as it says, or yours
        var cuTime = U.el('div', 'pill focusable modal-btn', U.t('Catch-up time'));
        cuTime.__onselect = function () {
            closeModal();
            var now = IPTV.catchupTz(playlist.id), opts = [['auto', U.t('As the server says (default)')]];
            for (var h = -12; h <= 14; h++) { opts.push([String(h * 60), 'UTC' + (h < 0 ? '−' + (-h) : '+' + h)]); }
            pickList(U.t('Catch-up time for “{name}”', { name: label }), opts, now === null ? 'auto' : String(now), function (v) {
                IPTV.setCatchupTz(playlist.id, v === 'auto' ? null : +v);
                U.toast(v === 'auto' ? U.t('Catch-up: the server’s own time') : U.t('Catch-up: its programs asked for in {tz}', { tz: 'UTC' + (+v < 0 ? '−' + (-v / 60) : '+' + (+v / 60)) }), 4000);
            });
        };
        // Guide time: its TV guide's programs moved, for a guide an hour or more off
        var gTime = U.el('div', 'pill focusable modal-btn', U.t('Guide time'));
        gTime.__onselect = function () {
            closeModal();
            var now = IPTV.guideShift ? IPTV.guideShift(playlist.id) : 0, opts = [['0', U.t('As the guide says (default)')]];
            for (var m = -720; m <= 720; m += 30) {
                if (!m) { continue; }
                var hh = Math.floor(Math.abs(m) / 60), mm = Math.abs(m) % 60;
                opts.push([String(m), (m < 0 ? '−' : '+') + hh + ':' + (mm < 10 ? '0' : '') + mm]);
            }
            pickList(U.t('Guide time for “{name}”', { name: label }), opts, String(now), function (v) {
                IPTV.setGuideShift(playlist.id, +v);
                if (typeof EPG !== 'undefined' && EPG.reprogram) { EPG.reprogram(); }
                U.toast(+v ? U.t('Its TV guide moved {time}', { time: (+v < 0 ? '−' : '+') + Math.floor(Math.abs(+v) / 60) + ':' + (Math.abs(+v) % 60 < 10 ? '0' : '') + (Math.abs(+v) % 60) }) : U.t('Its TV guide as it says'), 4000);
            });
        };
        // One stream at a time: an account that allows one stream (switching channels: a wait first)
        var one = !!(IPTV.oneConn && IPTV.oneConn(playlist.id));
        var oneBtn = U.el('div', 'pill focusable modal-btn', one ? U.t('Any number of streams') : U.t('One stream at a time'));
        oneBtn.__onselect = function () {
            closeModal();
            IPTV.setOneConn(playlist.id, !one);
            U.toast(one ? U.t('Channels change at once') : U.t('Changing channels: a 2-second wait, so the provider lets the last one go'), 5000);
            renderSettings();
        };
        // User agent: the one its channels play with (for providers that play only to the apps
        // they know): Automatic, a known app's, or your own (see IPTV.setPlaylistUa)
        var uaNow = IPTV.playlistUa ? IPTV.playlistUa(playlist.id) : { kind: 'auto', text: '' };
        var uaNames = { auto: U.t('Automatic'), vlc: 'VLC', smarters: 'IPTV Smarters', okhttp: 'Android (okhttp)', kodi: 'Kodi', own: U.t('Your own') };
        var uaBtn = U.el('div', 'pill focusable modal-btn', U.t('User agent: {name}', { name: uaNames[uaNow.kind] || uaNames.auto }));
        uaBtn.__onselect = function () {
            closeModal();
            var opts = ['auto', 'vlc', 'smarters', 'okhttp', 'kodi', 'own'].map(function (k) { return [k, k === 'auto' ? U.t('Automatic (default)') : k === 'own' ? U.t('Your own…') : uaNames[k]]; });
            pickList(U.t('User agent for “{name}”', { name: label }), opts, uaNow.kind, function (v) {
                function done(kind, own) {
                    IPTV.setPlaylistUa(playlist.id, kind, own);
                    var now = IPTV.playlistUa(playlist.id);
                    U.toast(now.kind === 'auto' ? U.t('Its channels play as the playlist says') : U.t('Its channels play as {name}', { name: now.kind === 'own' ? now.text : uaNames[now.kind] }), 4000);
                }
                if (v !== 'own') { done(v); return; }
                App.openEntry({
                    title: U.t('Your own user agent'),
                    hint: U.t('The User-Agent its channels play with (up to 300 characters), then Confirm. Empty goes back to Automatic. RETURN cancels.'),
                    value: uaNow.kind === 'own' ? uaNow.text : '', placeholder: 'TiviMate/5.1.6 (Android 12)',
                    validate: function (t) { t = ('' + t).trim(); return t.length > 300 ? U.t('Up to 300 characters') : null; },
                    onConfirm: function (t) { done(('' + t).trim() ? 'own' : 'auto', t); App.back(); }
                });
            });
        };
        var noVod = IPTV.liveOnly ? IPTV.liveOnly(playlist.id) : false;   // (an Xtream account: its Movies and Series, or Live TV only)
        var vod = U.el('div', 'pill focusable modal-btn', noVod ? U.t('Show its movies & series') : U.t('Live TV only'));
        vod.__onselect = function () {
            closeModal();
            Stremio.iptvSetLiveOnly(playlist.id, !noVod);
            refreshAddonRows('local:iptv');
            U.toast(noVod ? U.t('Its movies and series are back') : U.t('Live TV only: its movies and series are hidden'), 4000);
            renderSettings();
        };
        var remove = U.el('div', 'pill focusable modal-btn danger', U.t('Remove'));

        cancel.__onselect = function () { closeModal(); };
        rename.__onselect = function () {
            closeModal();
            App.openEntry({
                title: U.t('Rename IPTV playlist'), words: true,
                hint: U.t('Type a name (up to 60 characters), then Confirm. Empty uses the playlist’s own name, or its server’s. RETURN cancels.'),
                value: playlist.name || '', placeholder: label,
                validate: function (v) { return ('' + v).trim().length > 60 ? U.t('Up to 60 characters') : null; },
                onConfirm: function (v) {
                    Stremio.iptvRenamePlaylist(playlist.id, v);
                    refreshAddonRows('local:iptv');   // (channels show the playlist they're from)
                    U.toast(('' + v).trim() ? U.t('Playlist renamed') : U.t('Playlist name cleared'));
                    App.back(); renderSettings();
                }
            });
        };
        onoff.__onselect = function () {
            closeModal();
            Stremio.iptvSetPlaylistOff(playlist.id, !playlist.off);
            refreshAddonRows('local:iptv');
            U.toast(playlist.off ? U.t('Playlist on: its channels are back') : U.t('Playlist off: its channels are hidden (nothing is deleted)'), 3000);
            renderSettings();
        };
        edit.__onselect = function () {
            closeModal();
            App.openEntry({
                title: U.t('Edit IPTV playlist'), phone: 'playlist',
                hint: U.t('Update the M3U/M3U8 playlist URL, then Confirm. RETURN cancels.'),
                value: playlist.url, placeholder: 'https://example.com/playlist.m3u',
                validate: function (v) { return U.urlProblem(v) || null; },   // (U.parseUrl: http(s), a real host, no user:password@)
                onConfirm: function (v) {
                    Stremio.iptvUpdatePlaylist(playlist.id, v);
                    refreshAddonRows('local:iptv');   // just the IPTV rows
                    U.toast(U.t('Playlist updated'));
                    App.back(); renderSettings();
                }
            });
        };
        guide.__onselect = function () {   // its TV guide: yours, or the playlist's own (empty)
            closeModal();
            App.openEntry({
                title: U.t('TV guide link'), phone: 'playlist',
                hint: U.t('An XMLTV guide (.xml or .xml.gz), then Confirm. Empty uses the playlist’s own (the one it names, or an Xtream playlist’s). RETURN cancels.'),
                value: playlist.guide || '', placeholder: 'https://example.com/guide.xml.gz',
                validate: function (v) { return ('' + v).trim() ? (U.urlProblem(v) || null) : null; },
                onConfirm: function (v) {
                    Stremio.iptvSetPlaylistGuide(playlist.id, v);
                    U.toast(('' + v).trim() ? U.t('Guide link set: reading it…') : U.t('Back to the playlist’s own guide'), 3000);
                    App.back(); renderSettings();
                }
            });
        };
        remove.__onselect = function () {
            closeModal();
            Stremio.iptvRemovePlaylist(playlist.id);
            refreshAddonRows('local:iptv');
            U.toast(U.t('Playlist removed'));
            setTimeout(renderSettings, 300);
        };

        row.appendChild(cancel);
        row.appendChild(rename);
        row.appendChild(onoff);
        row.appendChild(edit);
        if (!playlist.off && typeof EPG !== 'undefined' && EPG.available && EPG.available()) { row.appendChild(guide); }
        if (!playlist.off && typeof EPG !== 'undefined' && EPG.available && EPG.available()) { row.appendChild(gTime); }
        if (!playlist.off) { row.appendChild(oneBtn); }
        if (!playlist.off && !portal && IPTV.playlistUa) { row.appendChild(uaBtn); }
        if (!playlist.off && fmt) { row.appendChild(format); }
        if (!playlist.off && fmt) { row.appendChild(vod); }
        if (!playlist.off && fmt && IPTV.hasCatchup && IPTV.hasCatchup(playlist.id)) { row.appendChild(cuTime); }
        if (!playlist.off && (IPTV.canGroup ? IPTV.canGroup(playlist) : portal)) { row.appendChild(groups); }
        row.appendChild(remove);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        showModal(overlay, cancel);
    }

    // A scrollable single-choice list overlay (D-pad). options = [[value,label],...]; an
    // optional third entry is a CSS font-family to preview the option in (subtitle fonts).
    function pickList(title, options, current, onPick) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box pick-box');
        box.appendChild(U.el('div', 'modal-msg', title));
        var listEl = U.el('div', 'pick-list');
        var pref = null;
        options.forEach(function (opt) {
            var it = U.el('div', 'pick-item focusable' + (opt[0] === current ? ' sel' : ''));
            if (opt[3]) {   // optional color swatch (Appearance)
                var sw = U.el('span', 'swatch');
                sw.style.background = opt[3];
                it.appendChild(sw);
            }
            it.appendChild(document.createTextNode(opt[1]));
            if (opt[2]) { it.style.fontFamily = opt[2]; }
            it.__onselect = function () { closeModal(); onPick(opt[0]); };
            it.__val = opt[0];
            if (opt[0] === current) { pref = it; }
            listEl.appendChild(it);
        });
        box.appendChild(listEl);
        overlay.appendChild(box);
        overlay.__pick = { list: listEl, current: current, onPick: onPick };
        document.body.appendChild(overlay);

        showModal(overlay, pref);
    }
    // The open pickList's choices replaced (more came in meanwhile: a title's sources as addons
    // answer), focus kept on the same choice; false when no pickList is open.
    function pickListUpdate(options) {
        var overlay = document.querySelector('.modal-overlay'), pk = overlay && overlay.__pick;
        if (!pk) { return false; }
        var cur = Focus.current(), keep = cur && overlay.contains(cur) ? cur.__val : pk.current, again = null;
        while (pk.list.firstChild) { pk.list.removeChild(pk.list.firstChild); }
        options.forEach(function (opt) {
            var it = U.el('div', 'pick-item focusable' + (opt[0] === pk.current ? ' sel' : ''), opt[1]);
            it.__val = opt[0];
            it.__onselect = function () { closeModal(); pk.onPick(opt[0]); };
            if (opt[0] === keep) { again = it; }
            pk.list.appendChild(it);
        });
        Focus.setScope(overlay, again || pk.list.querySelector('.focusable') || undefined);
        return true;
    }

    // Ticks in a popup (what to import): nothing ticked at first; OK on one ticks or unticks it,
    // Select all ticks every one that can be (again: none); the button counts what's ticked.
    // The buttons above the list (a long one: no scrolling to its end for them), reached by UP
    // from its first line and left by DOWN to it; Cancel under it, by DOWN from its last line
    // (said, not measured: the lines scrolled out of the list still report places under and over
    // it, so a measured move skipped the buttons). The remote's PLAY does what the button does, BACK what Cancel does.
    // items: [{ key, label, have (already yours: shown as such, can't be ticked), note }];
    // opts: { button(n) -> its label, haveText, on (keys ticked at first), none (the button works
    // with nothing ticked), phone (a From your phone button: phonePick's list, ticked there) };
    // onDone(keys) on the button with something ticked (Cancel / BACK: nothing).
    function pickMany(title, items, opts, onDone) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box pick-box');
        box.appendChild(U.el('div', 'modal-msg', title));
        var listEl = U.el('div', 'pick-list'), on = {}, nodes = [];
        (opts.on || []).forEach(function (k) { on[k] = true; });
        var can = items.filter(function (it) { return !it.have; });
        var go = U.el('div', 'pill focusable modal-btn');
        function ticked() { return items.filter(function (it) { return on[it.key]; }).map(function (it) { return it.key; }); }
        function drawGo() { go.textContent = '▶  ' + opts.button(ticked().length); }   // (▶: PLAY does it too, wherever focus is)
        var all = U.el('div', 'pick-item focusable', can.length && can.every(function (it) { return on[it.key]; }) ? U.t('Select none') : U.t('Select all'));   // (all ticked at first: an export's)
        all.__onselect = function () {
            var every = can.every(function (it) { return on[it.key]; });
            can.forEach(function (it) { on[it.key] = !every; });
            nodes.forEach(function (n) { n.__draw(); });
            all.textContent = every ? U.t('Select all') : U.t('Select none');
            drawGo();
        };
        if (can.length > 1) { listEl.appendChild(all); }
        items.forEach(function (it) {
            var n = U.el('div', 'pick-item focusable');
            n.__draw = function () {
                n.textContent = (on[it.key] ? '✓  ' : '') + it.label +
                    (it.have ? '   (' + (opts.haveText || U.t('already added')) + ')' : it.note ? '   (' + it.note + ')' : '');
                if (on[it.key]) { n.classList.add('sel'); } else { n.classList.remove('sel'); }
            };
            n.__onselect = function () {
                if (it.have) { U.toast(opts.haveText ? U.t('That one is {what}', { what: opts.haveText }) : U.t('You already have that one'), 2000); return; }
                on[it.key] = !on[it.key]; n.__draw(); drawGo();
            };
            n.__draw();
            nodes.push(n);
            listEl.appendChild(n);
        });
        var row = U.el('div', 'modal-row pick-top');
        go.__onselect = function () {
            var keys = ticked();
            if (!keys.length && !opts.none) { U.toast(U.t('Nothing ticked: OK on one ticks it'), 2500); return; }
            closeModal();
            onDone(keys);
        };
        drawGo();
        var cancel = U.el('div', 'pill focusable modal-btn', U.t('Cancel'));
        cancel.__onselect = function () { closeModal(); };
        row.appendChild(go);
        if (opts.phone && typeof YTPlay !== 'undefined' && YTPlay.entryGive && (!YTPlay.installMode || YTPlay.installMode() !== 'browser')) {
            var phone = U.el('div', 'pill focusable modal-btn', U.t('▣  From phone'));
            phone.__onselect = function () { var t = ticked(); closeModal(); phonePick(title, items.filter(function (it) { return !it.have; }), t, opts, onDone); };   // (closed first: focus back on the screen, as phonePick's own close expects)
            row.appendChild(phone);
        }
        var under = U.el('div', 'modal-row pick-under');   // (Cancel under the list: the row above stays one line)
        var first = listEl.firstChild, end = listEl.children[listEl.children.length - 1];
        if (opts.below) {   // (a short list, an export's: its button under it, next to Cancel)
            box.appendChild(listEl);
            while (row.firstChild) { under.appendChild(row.firstChild); }
            under.appendChild(cancel);
            box.appendChild(under);
            if (first) { first.__goUP = function () { return false; }; }
            if (end) { end.__goDOWN = function () { return go; }; }
            Array.prototype.forEach.call(under.children, function (b) { b.__goUP = function () { return end || false; }; b.__goDOWN = function () { return false; }; });
        } else {
            box.appendChild(row);
            box.appendChild(listEl);
            under.appendChild(cancel);
            box.appendChild(under);
            if (first) { first.__goUP = function () { return go; }; }
            Array.prototype.forEach.call(row.children, function (b) { b.__goUP = function () { return false; }; b.__goDOWN = function () { return first || cancel; }; });
            if (end) { end.__goDOWN = function () { return cancel; }; }
            cancel.__goUP = function () { return end || go; };
            cancel.__goDOWN = function () { return false; };
        }
        Array.prototype.forEach.call(box.querySelectorAll('.focusable'), function (n) { n.__onplay = function () { go.__onselect(); }; });   // (PLAY: as the button, wherever focus is; BACK: as Cancel)
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, first || cancel);
    }

    // pickMany's list ticked on the phone: a QR to the service's one-time page (YTPlay.entryGive,
    // kind 'groups') with a tick per item, as ticked on the TV; what's sent there (the keys, polled
    // as an entry's text) does what the TV's button would. Back: to the TV's list, as it was.
    function phonePick(title, items, on, opts, onDone) {
        var was = {}; on.forEach(function (k) { was[k] = true; });
        var list = JSON.stringify({ title: title, items: items.map(function (it) { return { k: it.key, name: it.label, n: it.n || 0, on: !!was[it.key] }; }) });
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay'), box = U.el('div', 'modal-box qr-box');
        box.appendChild(U.el('div', 'modal-msg', title));
        var spot = U.el('div', 'qr-spot'), how = U.el('div', 'qr-note', U.t('Opening the page for your phone…')), link = U.el('div', 'qr-link', '');
        box.appendChild(spot); box.appendChild(link); box.appendChild(how);
        var row = U.el('div', 'modal-row'), back = U.el('div', 'pill focusable modal-btn', U.t('Tick them on the TV'));
        var token = null, timer = null, over = false;
        back.__onselect = function () { closeModal(); pickMany(title, items, { button: opts.button, haveText: opts.haveText, on: on, none: opts.none, phone: opts.phone, below: opts.below }, onDone); };
        row.appendChild(back); box.appendChild(row); overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, back);
        onModalClose(function () { over = true; if (timer) { clearTimeout(timer); } if (token && YTPlay.entryClose) { YTPlay.entryClose(token); } token = null; });
        function poll() {
            timer = setTimeout(function () {
                timer = null;
                if (over || !token) { return; }
                YTPlay.entryPoll(token).then(function (text) {
                    if (over) { return; }
                    if (text === null) { poll(); return; }
                    token = null;   // (collected: the service closed it)
                    var known = {}; items.forEach(function (it) { known[it.key] = true; });
                    var keys = text === '-' ? [] : text.split(',').filter(function (k) { return known[k]; });
                    closeModal();
                    if (!keys.length && !opts.none) { U.toast(U.t('Nothing ticked: OK on one ticks it'), 2500); return; }
                    onDone(keys);
                }, function () { if (!over) { how.textContent = U.t('The phone page closed. Tick them on the TV, or try again.'); token = null; } });
            }, ENTRY_POLL_MS);
        }
        YTPlay.entryGive(list, 'groups').then(function (r) {
            if (over) { if (r && r.token) { YTPlay.entryClose(r.token); } return; }
            if (!r || !r.url) { throw new Error('no page'); }
            token = r.token;
            qrShow(spot, link, how, r.url, U.t('Scan it with your phone (on the same Wi-Fi as the TV), tick them there and send. Only for the next 5 minutes, and once; unencrypted over your home network.'));
            poll();
        }).then(null, function (e) { if (!over) { pageFailed('Tick on the phone', how, U.t('Your phone can’t reach the TV just now (no home network, or StremioK’s service isn’t running).'))(e); } });
    }

    function _current() {
        var names = ['home', 'discover', 'detail', 'search', 'settings', 'addaddon'];
        for (var i = 0; i < names.length; i++) {
            var e = scr(names[i]);
            if (e && e.className.indexOf('hidden') === -1) { return e; }
        }
        return scr('settings');
    }

    // ---------- shared bits ----------
    // Text-entry page header: page title on the left, StremioK on the right (same
    // placement as buildTopMenu(), used by Home / Search / Settings).
    function header(title) {
        var h = U.el('div', 'header');
        h.appendChild(U.el('div', 'header-title', title || ''));
        h.appendChild(U.el('div', 'spacer'));
        var brand = U.el('div', 'brand');
        brand.innerHTML = 'Stremio<span class="dot">K</span>';
        h.appendChild(brand);
        return h;
    }

    // The shared top menu, used on Home / Search / Settings so they look and navigate
    // the same: Watching, then the tabs, Discover and Search in your order (menuItems), then
    // Settings, on the left; StremioK on the right.
    // `active` is the key of the current view: a tab key, 'search' or 'settings'.
    // Side menu (Settings › Appearance › Look): the main menu down the left edge of Home, Discover,
    // Search, Settings and title pages (css/modern.css, body.menu-left).
    // There: UP / DOWN go along it, RIGHT back to where focus was, LEFT stays; it opens wide (its
    // names shown) while focus is in it. Content never reaches it with UP / DOWN, only with LEFT
    // from its leftmost item (js/focus.js).
    var SIDE_SCREENS = /^screen-(home|discover|search|settings|detail)$/;
    function sideMenu(head) {
        if (!document.body.classList || !document.body.classList.contains('menu-left')) { return false; }
        for (var p = head; p && p.nodeType === 1; p = p.parentNode) { if (p.id && SIDE_SCREENS.test(p.id)) { return true; } }
        return false;
    }
    V.sideMenu = sideMenu;
    if (typeof Focus !== 'undefined' && Focus.onFocus) {
        Focus.onFocus(function (n) {
            var heads = document.querySelectorAll('.home-header');
            for (var i = 0; i < heads.length; i++) { heads[i].classList[heads[i].contains(n) ? 'add' : 'remove']('menu-open'); }
        });
    }
    // A title page has no item of its own: its menu marks the page it was opened from (the last
    // main page's: a Home tab, Discover, Search), so going into the menu lands there, not on Watching.
    var _lastMain = '';
    function buildTopMenu(active) {
        if (active === 'detail') { active = _lastMain; } else { _lastMain = active; }
        var head = U.el('div', 'header home-header');
        // Going UP into the menu always lands on the current view's item (not the pill
        // nearest the column you left), and remembers where you came from so DOWN
        // returns there. A re-render (e.g. switching tabs) starts fresh.
        head.__onEnter = function (from) {
            head.__lastContent = from;
            return head.querySelector('.tab-pill.active, .hchip.active');
        };
        function down() { return sideMenu(head) ? false : focusBelowTop(head); }   // (the side menu: DOWN goes along it)
        // the side menu: the next / previous item along it (none: stays), RIGHT back to the page
        function along(n, step) {
            var all = head.querySelectorAll('.focusable'), i = Array.prototype.indexOf.call(all, n);
            return all[i + step] || false;
        }
        function sideHooks(n) {
            n.__goUP = function () { return sideMenu(head) ? along(n, -1) : undefined; };
            n.__goDOWN = function () { return sideMenu(head) ? along(n, 1) : undefined; };
            n.__goLEFT = function () { return sideMenu(head) ? false : undefined; };
            n.__goRIGHT = function () { if (!sideMenu(head)) { return undefined; } focusBelowTop(head); return false; };
        }
        var tabbar = U.el('div', 'tabbar-inline');
        // a pill: a Home tab, Discover (browse any catalog in full, its own screen), Search;
        // Settings a chip like them (name, then icon), after them
        function item(cls, key, label, icon, open, into) {
            var p = U.el('div', cls + ' focusable' + (key === active ? ' active' : ''));
            p.appendChild(U.el('span', 'tab-label', label));   // (its own box: the side menu shows only the icon, then both)
            p.appendChild(U.el('span', 'tab-ic', icon));
            p.__onselect = open;
            p.__navDOWN = down;
            sideHooks(p);
            into.appendChild(p);
        }
        menuItems().forEach(function (m) {
            if (m.tab) { item('tab-pill', m.key, m.tab.label, m.tab.icon, function () { App.goHome(m.key); }, tabbar); }
            else if (m.key === 'discover') { item('tab-pill', 'discover', U.t('Discover'), '🔭', function () { App.openDiscover(); }, tabbar); }
            else if (m.key === 'search') { item('hchip', 'search', U.t('Search'), '🔍', function () { App.openSearch(); }, tabbar); }
        });
        // The items in one strip that scrolls sideways when they don't all fit (Focus keeps the
        // focused one in view); the StremioK name outside it, at the right.
        var strip = U.el('div', 'menu-scroll');
        strip.appendChild(tabbar);
        item('hchip', 'settings', U.t('Settings'), '⚙', function () { App.openSettings(); }, strip);
        if (typeof Profiles !== 'undefined' && Profiles.count() > 1) {   // (who's watching: OK to switch)
            var me = Profiles.active() || { name: '?' }, chip = U.el('div', 'hchip pf-chip focusable');
            chip.appendChild(profileBadge(me, 'small'));
            chip.setAttribute('aria-label', me.name);
            chip.__onselect = function () { profilePicker(null, U.t('Switch profile')); };
            chip.__navDOWN = down;
            sideHooks(chip);
            strip.appendChild(chip);
        }
        head.appendChild(strip);
        setTimeout(function () { showActiveItem(strip); }, 0);   // (once it's on screen)
        var brand = U.el('div', 'brand');
        brand.innerHTML = 'Stremio<span class="dot">K</span>';
        if (Player.isPrivate && Player.isPrivate()) { brand.className += ' private'; }   // (private viewing on: drawn as an outline)
        head.appendChild(brand);
        return head;
    }

    // The page's own item scrolled into view (one picked by number, far to the right), with
    // room for a neighbour on either side; focus may be on the page below.
    function showActiveItem(strip) {
        var a = strip.querySelector('.active'), w = strip.clientWidth, mx = 90;
        if (!a || !w) { return; }
        if (a.offsetLeft < strip.scrollLeft + mx) { strip.scrollLeft = Math.max(0, a.offsetLeft - mx); }
        else if (a.offsetLeft + a.offsetWidth > strip.scrollLeft + w - mx) { strip.scrollLeft = a.offsetLeft + a.offsetWidth - w + mx; }
    }

    // DOWN from the top menu returns to where focus was before going UP (if it's still
    // on screen), else the first focusable in the content area below the menu.
    function focusBelowTop(head) {
        var last = head && head.__lastContent;
        if (last && document.documentElement.contains(last)) {
            var lr = last.getBoundingClientRect();
            if (lr.width > 0 && lr.height > 0) { Focus.setFocus(last); return true; }
        }
        var s = _current(), side = sideMenu(head);
        var all = s.querySelectorAll('.focusable');
        for (var i = 0; i < all.length; i++) {
            if (side && head.contains(all[i])) { continue; }
            var r = all[i].getBoundingClientRect();
            if (r.height > 0 && (side ? r.width > 0 : r.top > 80 * U.zoom())) { Focus.setFocus(all[i]); return true; }   // (below the menu, or beside it: on screen, zoomed)
        }
        return false;
    }

    // A title's id (a movie's or a show's, from IMDb, TMDB, TVDB or an anime database), and
    // the anime types some addons use for them (AIOMetadata: "anime.movie", "anime.series").
    var TITLE_ID = /^(tt\d|tmdb:|tvdb:|tvdbc:|mal:|kitsu:|anilist:|anidb:|tvmaze:)/;
    function titleType(t) { return t === 'anime.movie' ? 'movie' : t === 'anime.series' ? 'series' : t; }

    // Accent color › From the artwork: the focused title's poster (U.artFocus: once focus rests)
    Focus.onFocus(function (node) { if (node && node.__meta && U.artFocus) { U.artFocus(node.__meta); } });
    // A channel's tile with no logo: up to two letters from its name (its words' first letters, or a
    // single word's first two; "(720p)", "[HD]", quality words left out) on a colour from the name,
    // the same every time.
    var TILE_SKIP = /^(hd|fhd|uhd|sd|4k|8k|hevc|h265|720p|1080p|2160p|\d+p)$/i;
    function tileLetters(name) {
        // (emoji and symbols left out: "⚽ Sports", "💾 …" — half of one would show as a stray mark)
        var words = String(name || '').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2000-\u2BFF\uFE0F\u200D]/g, ' ').replace(/[(\[{][^)\]}]*[)\]}]/g, ' ').split(/[\s\-_.:|\/•·]+/).filter(function (w) { return w && !TILE_SKIP.test(w); });
        if (!words.length) { return '?'; }
        var t = words.length > 1 ? words[0].charAt(0) + words[1].charAt(0) : words[0].slice(0, 2);
        return t.toUpperCase();
    }
    function tileHue(name) {
        var h = 0, s = String(name || '');
        for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) % 360; }
        return h;
    }
    function letterTile(name) {
        var d = U.el('div', 'fallback letter-tile', tileLetters(name));
        d.style.background = 'hsl(' + tileHue(name) + ', 45%, 34%)';
        return d;
    }
    V.tileLetters = tileLetters;
    function posterCard(meta, fallbackType) {
        var landscape = Stremio.getPrefs().posterShape === 'landscape';
        var c = U.el('div', 'card focusable' + (landscape ? ' landscape' : ''));
        c.setAttribute('data-id', meta.id || '');   // lets Home put focus back on it after a rebuild
        var src = meta._cardImage || (landscape ? (meta.background || meta.thumbnail || meta.poster) : (meta.poster || meta.background));   // (_cardImage: DeArrow's, for either shape)
        src = U.cardImage(src, landscape ? 'landscape' : 'poster');   // card-sized, not full-screen artwork
        if (src) {
            var img = U.el('img', 'poster');
            img.onerror = function () {
                if (meta._posterAlt && !img.__alt) { img.__alt = true; U.deferImage(img, U.cardImage(meta._posterAlt, landscape ? 'landscape' : 'poster')); return; }   // (a second picture to try)
                img.style.display = 'none'; c.classList.remove('art'); c.classList.add('name-only'); c.appendChild(nameTile());
            };
            // (#46: a poster carries its own title: Cinema leaves the name off it on Home, where the
            // focused one's is above the row; a channel's or a station's logo keeps it)
            if (!landscape && !/^(tv|channel|radio|events?|youtube)$/i.test(meta.type || fallbackType || '')) { c.classList.add('art'); }
            c.appendChild(img);
            U.deferImage(img, src);
        } else {
            c.className += ' name-only';   // (no picture: its name on the tile; see .local-video.name-only)
            c.appendChild(nameTile());
        }
        // (a channel with no logo, or one that didn't load: its initials on a tile of its own colour)
        // (not Local's drives, folders and files: 'local' isn't a channel, though isLive counts it)
        function nameTile() { return fallbackType !== 'local' && isLive() ? letterTile(meta.name || meta.title || '') : U.el('div', 'fallback', meta.name || meta.title || ''); }
        c.appendChild(U.el('div', 'cap', meta.name || meta.title || ''));
        c.__meta = meta;   // shown above the rows on Home while focused
        var kind = meta.type || fallbackType;
        c.__kind = kind;
        if ((kind === 'movie' || kind === 'series') && meta.id && Player.isWatched(kind, meta.id)) { markCard(c, true); }
        if ((kind === 'movie' || kind === 'series') && meta.id) { markLibrary(c, kind, meta.id); }
        var rating = parseFloat(meta.imdbRating);   // (Ratings on posters: the catalog's own, nothing downloaded)
        if (rating > 0 && rating <= 10 && Stremio.getPrefs().posterRatings) { c.appendChild(U.el('div', 'card-rating', '★ ' + rating.toFixed(1))); }   // (a series: marked watched whole, see setTitleWatched / the title page)
        if (kind === 'movie' || kind === 'series') { c.__onlongpress = function () { posterActions(meta, kind, c); }; }
        else if (youTubeList(meta.id)) { c.__onlongpress = function () { addYouTubeCatalog(meta); }; }   // (a channel / playlist: to your YouTube)
        else if (typeof IPTV !== 'undefined' && IPTV.owns(meta.id) && typeof EPG !== 'undefined') {   // one of your IPTV channels: what's on, and its schedule
            guideOnCard(c, meta.id);
            c.__onlongpress = function () { liveSchedule(meta, c); };
        }
        else if (typeof IPTV !== 'undefined' && typeof EPG !== 'undefined' && /^(tv|radio|sport|sports|channel)$/i.test('' + kind) && meta.id) {   // an addon's channel (#43): Watch now, favorites; what's on and its schedule from your Extra TV guides
            if (EPG.knows && EPG.knows(meta.id)) { guideOnCard(c, meta.id); }
            c.__onlongpress = function () { liveSchedule(meta, c); };
        }
        function isLive() {
            var t = titleType(meta.type || fallbackType);
            // (an "anime" or "other" item: a title whatever its id; a debrid library's download, an
            // addon's own "cnc:…" show: its page, so its episodes or files, not a channel's sources)
            var isTitle = t === 'movie' || t === 'series' || TITLE_ID.test(meta.id || '') || /^(anime|other)$/i.test(t || '');
            return !!fallbackType && fallbackType !== 'movie' && fallbackType !== 'series' && !isTitle && !/^(youtube|channel)$/i.test(fallbackType) && !/^(ytk|yt_id):/.test(meta.id || '');
        }
        c.__onselect = function () {
            var t = titleType(meta.type || fallbackType);
            // Live TV catalogs (anything that isn't movies/series) skip the info page and
            // go straight to Play — auto-playing when there's a single source. YouTube videos
            // and channels (YouTubio's "YouTube", Stremio's "channel") are titles: their page
            // (a video plays from it at once, a channel lists its videos). So is anything that
            // is a movie or series itself, or has a title's id, whatever its catalog's type
            // (AIOMetadata's "anime" catalogs list movies and series: "mal:28851", a movie).
            if (isLive()) {
                App.openLive(t, meta.id, meta, rowChannels(c));
            } else {
                App.openDetail(t, meta.id, meta, t === 'series' && meta._openEp ? meta._openEp : null);   // (Jellyfin's Next up: at that episode)
            }
        };
        // the remote's Play key: a movie's or channel's top source; a series has no one episode, so its page
        // (one with an episode of its own, Jellyfin's Next up: that episode's top source)
        if (titleType(kind) === 'movie') { c.__onplay = function () { App.openDetail('movie', meta.id, meta, null, { playBest: true }); }; }
        else if (titleType(kind) === 'series' && meta._openEp) { c.__onplay = function () { App.openDetail('series', meta.id, meta, meta._openEp, { playBest: true }); }; }
        else if (titleType(kind) === 'series') { c.__onplay = function () { c.__onselect(); }; }
        else if (fallbackType !== 'local' && isLive()) { c.__onplay = function () { App.openLive(titleType(kind), meta.id, meta, rowChannels(c), { playBest: true }); }; }   // (a channel)
        return c;
    }

    // ---- TV guide (js/epg.js) on IPTV channel cards ----
    // What's on now, under the channel's name, with how far along it is; drawn again when the
    // guide brings more (the cards still on a page; the most recent GUIDE_CARDS).
    var _guideCards = [], GUIDE_CARDS = 3000;
    function guideOnCard(card, id) {
        drawGuide(card, id);
        _guideCards.push(card);
        if (_guideCards.length > GUIDE_CARDS) { _guideCards = _guideCards.slice(-GUIDE_CARDS); }
    }
    function drawGuide(card, id) {
        guideLogo(card, id);
        var g = EPG.now(id), old = card.querySelector('.card-epg');
        if (!g || !g.now) { if (old) { card.removeChild(old); } return; }
        var t = Date.now() / 1000, pct = Math.max(0, Math.min(100, Math.round((t - g.now.start) / (g.now.stop - g.now.start) * 100)));
        var box = old || U.el('div', 'card-epg');
        U.clear(box);
        box.appendChild(U.el('div', 'card-epg-t', g.now.title));
        var bar = U.el('div', 'card-epg-bar'), fill = U.el('i', 'card-epg-fill');
        fill.setAttribute('style', 'width: ' + pct + '%');
        bar.appendChild(fill);
        box.appendChild(bar);
        if (!old) { card.appendChild(box); }
    }
    // A channel card without a picture (no tvg-logo): its guide's logo, once it's known; the
    // name stays until it has loaded.
    function guideLogo(card, id) {
        var src = !card.__guideLogo && !card.querySelector('img.poster') && EPG.logo(id);
        if (!src) { return; }
        card.__guideLogo = true;
        var img = U.el('img', 'poster'), fb = card.querySelector('.fallback');
        img.style.visibility = 'hidden';
        img.onload = function () { img.style.visibility = ''; if (fb && fb.parentNode) { fb.parentNode.removeChild(fb); } };
        img.onerror = function () { if (img.parentNode) { img.parentNode.removeChild(img); } };
        card.insertBefore(img, card.firstChild);
        U.deferImage(img, U.cardImage(src, 'landscape'));
    }
    function redrawGuideCards() {
        _guideCards = _guideCards.filter(function (c) { return document.documentElement.contains(c); });
        _guideCards.forEach(function (c) { drawGuide(c, c.getAttribute('data-id')); });
    }
    if (typeof EPG !== 'undefined') {
        EPG.onChange(redrawGuideCards);
        // every minute: the cards' progress bars (and what's on, once it changed) along with the time
        setInterval(function () {
            if (!_guideCards.length || document.hidden || (typeof Player !== 'undefined' && Player.isActive())) { return; }
            redrawGuideCards();
        }, 60000);
    }
    // A hold-OK menu that waits for something first (a channel's schedule, a title's details):
    // shown only if, when it comes, you're still where you held it: the card in the page, its
    // screen not hidden (Settings or a title opened meanwhile; Home stays in the page, hidden),
    // no player, no other menu up, and no hold since (that one's). -> { still(), latest() }
    var _holdGen = 0;
    function holdNow(card) {
        var gen = ++_holdGen, screen = null;
        for (var n = card; n && !screen; n = n.parentNode) { if (/\bscreen\b/.test(n.className || '')) { screen = n; } }
        return {
            latest: function () { return gen === _holdGen; },
            still: function () {
                return gen === _holdGen && !!card && document.documentElement.contains(card) && (!screen || !/\bhidden\b/.test(screen.className)) &&
                    !(typeof Player !== 'undefined' && Player.isActive()) && !isModalOpen();
            }
        };
    }
    // A program's catch-up (IPTV.catchupStream: a past one within its channel's days, or the one on
    // now from its start), played as a recording: seekable, nothing remembered (an IPTV id), back
    // where it was picked. id: the channel's; p: the program. false when it has none.
    function playCatchup(id, name, logo, p) {
        var st = typeof IPTV !== 'undefined' && IPTV.catchupStream ? IPTV.catchupStream(id, p.start, p.stop) : null;
        if (!st) { return false; }
        var back = Focus.current(), scope = _current();
        // (Settings › IPTV › When a catch-up recording ends › Watch the channel live: AquaPlay's idea)
        var ch = IPTV.channel ? IPTV.channel(id) : null, live = IPTV.cuEnd && IPTV.cuEnd() === 'live' ? function () {
            var meta = { id: id, type: (ch && ch.type) || 'tv', name: name, poster: logo || '', logo: logo || '', posterShape: 'landscape' };
            App.openLive(meta.type, id, meta, { list: [{ meta: meta, card: null }], idx: 0 });
        } : null;
        function go(s) {
            Player.play({ url: s.url, type: 'tv', id: id, name: p.title + '   ·   ' + name, poster: logo || '', streams: [], stream: s, _headers: s._headers || undefined, fromStart: true, afterEnd: live },
                function () { if (back && document.documentElement.contains(back)) { Focus.setScope(scope, back); } });
        }
        if (!st._later) { go(st); return true; }
        U.spinner(true);   // (a Stalker portal's recording: its link from the service first)
        st._later().then(function (s) { U.spinner(false); go(s); }, function (e) { U.spinner(false); U.toast(U.t('Couldn’t open this recording ({why})', { why: U.problem(e) }), 6000); });
        return true;
    }
    function catchupOk(id, p) { return !!(typeof IPTV !== 'undefined' && IPTV.catchupStream && IPTV.catchupStream(id, p.start, p.stop)); }
    // ▲▼ Move in favorites (#47: your own order), from a favorite channel's menu (a card's, the
    // Guide's): Up, Down, To the top, To the bottom, Done — the menu stays open, on what you picked,
    // so OK again moves it on; its place in the title. The IPTV rows follow once it closes (Done
    // or BACK): Home doesn't redraw under a menu, and a reload done while it was open left them
    // as they were (seen on the 2017 TV: To the top, still 4th).
    function moveFavoriteMenu(meta) {
        var name = meta.name || meta.title || '', last = 'up', moved = false;
        function title() { var pl = IPTV.favPlace(meta.id); return U.t('Move in favorites') + ':  ' + name + (pl ? '  ·  ' + U.t('{at} of {of}', { at: pl.at, of: pl.of }) : ''); }
        function closed() {
            setTimeout(function () {   // (closed for a pick, opened again at once: not yet)
                if (!moved || isModalOpen()) { return; }
                moved = false;
                markHomeDirty();
                refreshAddonRows('local:iptv');
            }, 0);
        }
        function open() {
            pickList(title(), [['up', U.t('▲  Up')], ['down', U.t('▼  Down')], ['top', U.t('▲  To the top')], ['bottom', U.t('▼  To the bottom')], ['done', U.t('✓  Done')]], last, function (v) {
                if (v === 'done') { return; }
                last = v;
                if (IPTV.moveFavorite(meta.id, v)) { moved = true; }
                open();
            });
            onModalClose(closed);
        }
        open();
    }
    function canMoveFavorite(id) { var pl = IPTV.favPlace && IPTV.favPlace(id); return !!pl && pl.of > 1; }
    V.moveFavoriteMenu = moveFavoriteMenu; V.canMoveFavorite = canMoveFavorite;

    // Hold OK on a channel card: ▶ Watch now, ★ Add to / Remove from favorites, 🔍 Find in your
    // addons (what's on now, as the Guide's menu does: js/view-guide.js), and its schedule from 2
    // hours ago to tomorrow (what's on now marked, and picked); OK on a program says what it is.
    // A channel without a guide: the first two.
    function liveSchedule(meta, card) {
        var hold = holdNow(card);
        U.spinner(true);
        EPG.schedule(meta.id).then(null, function () { return []; }).then(function (list) {
            if (!hold.latest()) { return; }   // (held on another card since: its own)
            U.spinner(false);
            if (!hold.still()) { return; }   // (left meanwhile)
            var fav = IPTV.isFavorite(meta.id), t = Date.now() / 1000, at = 'play';
            var items = [['play', U.t('▶  Watch now')], ['fav', fav ? U.t('★  Remove from favorites') : U.t('★  Add to favorites')]];
            if (fav && canMoveFavorite(meta.id)) { items.push(['move', U.t('▲▼  Move in favorites')]); }
            var onNow = list.filter(function (p) { return p.start <= t && t < p.stop && p.title; })[0];
            if (onNow && V.findInAddons) { items.push(['find', U.t('🔍  Find in your addons')]); }
            if (IPTV.owns(meta.id)) { items.push(['reload', U.t('↻  Reload playlists')]); }   // (#50: a playlist's channel)
            list.forEach(function (p, i) {
                var on = p.start <= t && t < p.stop, cu = !on && p.stop <= t && catchupOk(meta.id, p);
                if (on) { at = 'p' + i; if (catchupOk(meta.id, p)) { items.push(['s' + i, '⏮  ' + U.t('From the start: “{title}”', { title: p.title })]); } }
                items.push(['p' + i, (on ? '●  ' : cu ? '↺  ' : '') + EPG.dayTime(p.start) + '   ' + p.title]);
            });
            pickList((meta.name || '') + (list.length ? '  ·  ' + U.t('TV guide') : ''), items, at, function (v) {
                if (v === 'play') { card.__onselect(); return; }
                if (v === 'move') { moveFavoriteMenu(meta); return; }
                if (v === 'reload') { reloadAllPlaylists(); return; }
                if (v === 'find') { var home = scr('home'); V.findInAddons(onNow, function () { return !/\bhidden\b/.test(home.className); }); return; }
                if (v === 'fav') {
                    IPTV.setFavorite(meta.id, !fav, meta);   // (an addon's channel: kept with its name and logo)
                    U.toast(fav ? U.t('Removed from favorites') : U.t('Added to favorites: ★ Favorites, first on the IPTV tab'), 3000);
                    refreshAddonRows('local:iptv');
                    return;
                }
                var p = list[+v.slice(1)];
                if (p && (v.charAt(0) === 's' || p.stop <= Date.now() / 1000) && playCatchup(meta.id, meta.name || '', meta.logo || meta.poster, p)) { return; }   // (↺: its catch-up; ⏮: what's on, from its start)
                if (p) { U.toast(EPG.dayTime(p.start) + '–' + EPG.hhmm(p.stop) + '   ' + p.title + (p.desc ? ':  ' + p.desc : ''), 8000); }
            });
        });
    }

    // The channels of the row a live card sits in, for CH+/CH− while it plays.
    function rowChannels(card) {
        var sib = card.parentNode ? card.parentNode.children : [card], list = [], idx = 0;
        for (var i = 0; i < sib.length; i++) {
            if (!sib[i].__meta) { continue; }
            if (sib[i] === card) { idx = list.length; }
            list.push({ meta: sib[i].__meta, card: sib[i] });
        }
        // (a long row: the channels whose cards aren't built yet too; a card made when it's asked for)
        var row = card.parentNode && card.parentNode.parentNode;
        if (row && row.__rest && row.__more) {
            row.__rest().forEach(function (m) {
                var e = { meta: m };
                Object.defineProperty(e, 'card', { get: function () { return row.__cardOf(m); } });
                list.push(e);
            });
        }
        return { list: list, idx: idx };
    }

    // Long-press on a movie / series poster: open it, add it to (or remove it from) Now
    // Playing, or mark it watched / unwatched (a series as a whole). The title's details
    // are fetched first (usually cached) so the choices match its current state.
    function posterActions(meta, type, card) {
        var hold = holdNow(card);
        U.spinner(true);
        titleActions(meta, type).then(function (a) {
            if (!hold.latest()) { return; }   // (held on another card since: its own)
            U.spinner(false);
            if (hold.still()) { pickList(a.name, a.items, null, a.run); }   // (not over a screen opened meanwhile)
        });
    }
    // What a title's hold-OK menu offers, wherever it's held (a poster; the player's Cast & more,
    // in its own menu): -> Promise of { name, items: [[key, label]], run(key) } — Details, Add to
    // / Remove from Continue Watching, Mark watched / unwatched (a series: when its episodes load).
    function titleActions(meta, type) {
        return Stremio.getMeta(type, meta.id).then(null, function () { return null; }).then(function (full) {
            var m = Object.assign({ id: meta.id, type: type }, meta, full || {});
            var eps = (type === 'series') ? (m.videos || []) : null;
            var opts = [['details', U.t('Details')]];
            if (type === 'movie' || eps.length) {
                opts.push(['np', inNowPlaying(type, m.id) ? U.t('Remove from Continue Watching') : U.t('Add to Continue Watching')]);
            }
            var watched = (type === 'movie') ? Player.isWatched('movie', m.id) : (eps.length > 0 && eps.every(episodeWatched));
            if (type === 'movie' || eps.length) {
                opts.push(['watched', watched ? U.t('Mark unwatched') : (type === 'series' ? U.t('Mark whole series watched') : U.t('Mark watched'))]);
            }
            // The Libraries connected (your Stremio account's, a Nuvio profile's): in each, or not
            if (type === 'movie' || type === 'series') { libraries().forEach(function (L) { opts.push(['lib:' + L.id, L.has(type, m.id) ? L.remove : L.add]); }); }
            // Rate on Trakt (connected, a title with an IMDb id): yours shown once rated
            var canRate = typeof Trakt !== 'undefined' && Trakt.isConnected() && Trakt.rate && /^tt\d+$/.test(m.id);
            var mine = canRate ? Trakt.myRating(type, m.id) : null;
            if (canRate) { opts.push(['rate', mine ? U.t('Your rating: {n} · change', { n: mine }) : U.t('Rate on Trakt')]); }
            return { name: m.name || m.title || '', items: opts, run: function (v) {
                if (v === 'details') { App.openDetail(type, m.id, meta); }
                else if (v === 'np') { toggleNowPlaying(type, m); }
                else if (/^lib:/.test(v)) { toggleLibrary(type, m, v.slice(4)); }
                else if (v === 'watched') { setTitleWatched(type, m, !watched); }
                else if (v === 'rate') { rateOnTrakt(type, m.id, m.name || m.title || ''); }
            } };
        });
    }

    // 1 to 10, as Trakt words them; Remove rating when it has yours. kind: 'movie' | 'series' |
    // 'season' (id 'tt…:N').
    var TRAKT_RATINGS = [U.t('Weak Sauce'), U.t('Terrible'), U.t('Bad'), U.t('Poor'), U.t('Meh'), U.t('Fair'), U.t('Good'), U.t('Great'), U.t('Superb'), U.t('Totally Ninja!')];
    function rateOnTrakt(kind, id, name) {
        var mine = Trakt.myRating(kind, id), opts = [];
        for (var n = 10; n >= 1; n--) { opts.push(['' + n, n + ' · ' + TRAKT_RATINGS[n - 1]]); }
        if (mine) { opts.push(['0', U.t('Remove rating')]); }
        pickList(U.t('Rate “{name}” on Trakt', { name: name }), opts, mine ? '' + mine : null, function (v) {
            Trakt.rate(kind, id, +v);
            U.toast(+v ? U.t('Rated {n} on Trakt', { n: v }) : U.t('Rating removed on Trakt'));
        });
    }
    V.rateOnTrakt = rateOnTrakt;
    // Watched / unwatched for a whole movie or series. Marking watched also drops it from
    // Continue Watching (a finished title leaves the row).
    function setTitleWatched(type, m, on) {
        if (type === 'movie') {
            Player.setWatched('movie', m.id, on);
            if (on) { Player.removeProgress('movie', m.id); }
        } else {
            Player.setWatchedMany('series', (m.videos || []).map(function (v) { return v.id; }), on);
            Player.setWatched('series', m.id, on);   // (the show itself: its cards' tick)
            if (on) { nowPlayingEntries('series', m.id).forEach(function (e) { Player.removeProgress(e.type, e.id); }); }
        }
        watchedTicks(m.id, on);
        markHomeDirty();
        U.toast(on ? U.t('Marked watched') : U.t('Marked unwatched'));
    }
    // Every card of this title on screen, in every row (Home, Discover, Search): its ✓.
    function watchedTicks(id, on) {
        var cards = document.querySelectorAll('.card');
        for (var i = 0; i < cards.length; i++) {
            if (cards[i].getAttribute('data-id') === id) { markCard(cards[i], on); }
        }
    }
    // A card watched or not: its ✓, and dimmed too with Settings › Appearance › Watched titles: Dim.
    function markCard(card, on) {
        var badge = card.querySelector('.card-watched'), dim = on && Stremio.getPrefs().watchedCards === 'dim';
        if (on && !badge) { card.appendChild(U.el('div', 'card-watched', '✓')); }
        if (!on && badge) { card.removeChild(badge); }
        var cls = ('' + card.className).replace(/\s*\bwatched-dim\b/g, '');
        card.className = dim ? cls + ' watched-dim' : cls;
    }
    // Marks that came from elsewhere (your media servers): every movie or series card on screen
    // as it now is; Home's other tabs rebuilt when next opened.
    function watchedChanged() {
        var cards = document.querySelectorAll('.card');
        for (var i = 0; i < cards.length; i++) {
            var m = cards[i].__meta, k = cards[i].__kind;
            if (m && m.id && (k === 'movie' || k === 'series')) { markCard(cards[i], Player.isWatched(k, m.id)); }
        }
        markHomeDirty();
    }
    V.watchedChanged = watchedChanged;
    // Left out of Home's and Discover's rows (Settings › Appearance › Watched titles: Hide).
    function watchedHidden(meta, type) {
        var k = (meta && meta.type) || type;
        return Stremio.getPrefs().watchedCards === 'hide' && !!meta && !!meta.id && (k === 'movie' || k === 'series') && Player.isWatched(k, meta.id);
    }
    V.watchedHidden = watchedHidden;
    // Left out of Home's and Discover's rows in a Kids profile: a title whose rating, already known
    // (Stremio.ageRating: kept once a title's been looked up), is over its limit, or one that can't
    // have a rating while those are blocked. (Not looked up yet: shown; its page is the gate.)
    function ageHidden(meta, type) {
        if (!meta || !meta.id || typeof Profiles === 'undefined' || !Profiles.kids || !Profiles.kids() || !Stremio.ageVerdict) { return false; }
        var v = Stremio.ageVerdict((meta.type || type), meta.id);
        // (no rating, while those are blocked: left out only when it can never have one — not an
        // IMDb or TMDB id, an adult catalog's — not while it's just not looked up yet)
        return !!(v && v.blocked && (v.why !== 'unrated' || !Stremio.ageRateable(meta.id)));
    }
    V.ageHidden = ageHidden;

    // ----- Add to Continue Watching -----
    // Lists a title in Continue Watching without playing it:
    // a movie as itself, a series as its next-up episode (what Resume / Play would start).
    // It stays there until it's finished or removed.
    // (Trakt's Watching entries too — its paused titles, a show's next episode — when connected:
    // they're in Watching as much as StremioK's own are)
    function nowPlayingEntries(type, id) {
        var all = Player.continueList();
        if (typeof Trakt !== 'undefined' && Trakt.isConnected && Trakt.isConnected() && Trakt.continueList) { all = all.concat(Trakt.continueList()); }
        if (typeof StremioSync !== 'undefined' && StremioSync.isConnected()) { all = all.concat(StremioSync.continueList()); }   // (your Stremio account's)
        return all.filter(function (e) {
            return e.type === type && (e.id === id || e.parent === id || (type === 'series' && ('' + e.id).split(':')[0] === id));
        });
    }
    function inNowPlaying(type, id) { return nowPlayingEntries(type, id).length > 0; }
    // A show's episode after its last listed one (its next season's or episode's id, not listed yet),
    // or null.
    function pastLastEpisode(m) {
        var last = null;
        (m.videos || []).forEach(function (v) {
            var sn = v.season === undefined ? 1 : v.season, en = v.episode || v.number || 0;
            if (sn > 0 && en > 0 && (!last || sn > last.season || (sn === last.season && en > last.episode))) { last = { season: sn, episode: en }; }
        });
        return last ? { id: m.id + ':' + last.season + ':' + (last.episode + 1), season: last.season, episode: last.episode + 1 } : null;
    }
    function toggleNowPlaying(type, m) {
        var present = nowPlayingEntries(type, m.id);
        if (present.length) {
            present.forEach(function (e) {   // (Trakt's: hidden from Watching, as Watching's own Remove does; your Stremio account's: off there too)
                if (e._trakt) { if (Trakt.dismiss) { Trakt.dismiss(e.type, e.id); } } else if (!e._stremio) { Player.removeProgress(e.type, e.id); }
                if (typeof StremioSync !== 'undefined' && StremioSync.dismiss) { StremioSync.dismiss(e.type, e.id); }
            });
            U.toast(U.t('Removed from Continue Watching'));
        } else if (type === 'movie') {
            Player.addToContinue({ id: m.id, type: 'movie', name: m.name || m.title, poster: m.poster, background: m.background, parent: m.id });
            U.toast(U.t('Added to Continue Watching'));
        } else {
            var v = nextUp(m).v;
            // (everything out watched and no next episode listed yet: the one after the last, which
            // Upcoming shows with no date — not the first episode again)
            if (v && Player.isWatched('series', v.id)) { v = pastLastEpisode(m) || v; }
            if (V.noteShowInfo) { V.noteShowInfo(m); }   // (its episodes' dates kept now: a next one not out goes straight to Upcoming)
            Player.addToContinue({ id: v.id, type: 'series', name: (m.name || '') + '  ' + epCode(v), poster: m.poster, background: m.background, parent: m.id });
            U.toast(U.t('Added to Continue Watching'));
        }
        markHomeDirty();
    }
    // The button's label, for a title page's meta (checked by the same id toggleNowPlaying
    // adds and removes by: the id the title's details came with, which can differ from the
    // one it was opened by, e.g. a TMDB id in Discover for an IMDb one).
    function nowPlayingLabel(type, id) { return inNowPlaying(type, id) ? U.t('✓  In Continue Watching') : U.t('+  Add to Continue Watching'); }
    // Your Stremio account's Library (Settings › Integrations › Stremio account): a title in it or not.
    // The Libraries this profile has: its Stremio account's (connected), its Nuvio profile's (kept in step).
    function libraries() {
        var out = [];
        if (typeof StremioSync !== 'undefined' && StremioSync.isConnected()) {
            out.push({ id: 'stremio', has: StremioSync.inLibrary, set: StremioSync.setInLibrary, add: U.t('Add to Stremio Library'), remove: U.t('Remove from Stremio Library'),
                inLabel: U.t('✓  In Stremio Library'), outLabel: U.t('+  Stremio Library'), added: U.t('Added to your Stremio Library'), removed: U.t('Removed from your Stremio Library') });
        }
        if (typeof NuvioSync !== 'undefined' && NuvioSync.isConnected()) {
            out.push({ id: 'nuvio', has: NuvioSync.inLibrary, set: NuvioSync.setInLibrary, add: U.t('Add to Nuvio Library'), remove: U.t('Remove from Nuvio Library'),
                inLabel: U.t('✓  In Nuvio Library'), outLabel: U.t('+  Nuvio Library'), added: U.t('Added to your Nuvio Library'), removed: U.t('Removed from your Nuvio Library') });
        }
        return out;
    }
    function libraryOf(which) { return libraries().filter(function (L) { return L.id === (which || 'stremio'); })[0] || libraries()[0]; }
    function libraryLabel(type, id, which) { var L = libraryOf(which); return L ? (L.has(type, id) ? L.inLabel : L.outLabel) : ''; }
    function toggleLibrary(type, m, which) {
        var L = libraryOf(which);
        if (!L) { return; }
        var on = !L.has(type, m.id);
        L.set(type, { id: m.id, name: m.name || m.title || '', poster: m.poster || '', background: m.background || '' }, on);
        U.toast(on ? L.added : L.removed);
        markLibraryCards(m.id);
        if (V.libraryChanged) { V.libraryChanged(); }   // (Watching's Library row, drawn again at once)
    }
    function libraryOn() { return libraries().length > 0; }
    // A poster's ribbon (Nuvio's idea): the title is in one of your Libraries (Stremio's, Nuvio's).
    // Drawn in CSS (.card-library), no symbol a TV's font might lack.
    function markLibrary(card, type, id) {
        var on = libraries().some(function (L) { try { return L.has(type, id); } catch (e) { return false; } });
        var r = card.querySelector('.card-library');
        if (on && !r) { card.appendChild(U.el('div', 'card-library')); }
        if (!on && r) { card.removeChild(r); }
        card.classList[on ? 'add' : 'remove']('in-library');
    }
    function markLibraryCards(id) {
        var cards = document.querySelectorAll('.card');
        for (var i = 0; i < cards.length; i++) {
            var c = cards[i];
            if (c.getAttribute('data-id') === id && (c.__kind === 'movie' || c.__kind === 'series')) { markLibrary(c, c.__kind, id); }
        }
    }

    // "Hold OK for more": shown while the focused item has a menu of its own behind a held OK
    // (a card, a season, an episode, a source, a file on the USB drive…), so those menus can
    // be found. In #app: hidden with it during playback.
    var _holdHint = null;
    Focus.onFocus(function (node) {
        if (!_holdHint) {
            var app = U.byId('app');
            if (!app) { return; }
            _holdHint = U.el('div', 'hidden', U.t('Hold OK for more'));
            _holdHint.id = 'hold-hint';
            app.appendChild(_holdHint);
        }
        // (the IPTV tab's channel browser says it in its own pane, where this would cover the preview)
        var said = !!(node && node.closest && node.closest('.iptvb'));
        _holdHint.className = (node && typeof node.__onlongpress === 'function' && !said) ? '' : 'hidden';
    });

    // ----- published for the other parts (and js/views.js) -----
    V._current = _current;
    V.addonActions = addonActions;
    V.playCatchup = playCatchup; V.liveSchedule = liveSchedule; V.reloadAllPlaylists = reloadAllPlaylists;
    V.catchupOk = catchupOk;
    V.addonRefresh = addonRefresh;
    V.playlistReload = playlistReload;
    V.buildTopMenu = buildTopMenu;
    V.askPin = askPin; V.modalDigit = modalDigit;
    V.profilePicker = profilePicker; V.switchProfile = switchProfile; V.profileBadge = profileBadge; V.PROFILE_COLORS = PROFILE_COLORS;
    V.closeModal = closeModal;
    V.confirm = confirm;
    // A long text in a box (Read more: a synopsis or a biography cut short on its page): as many whole
    // lines as fit the screen at its zoom (laid out 1080 / zoom tall), ▲ ▼ scroll it a screenful at a
    // time less a line (one line seen again), OK / BACK close it.
    function textBox(title, text) {
        var existing = document.querySelector('.modal-overlay');
        if (existing) { existing.parentNode.removeChild(existing); }
        var overlay = U.el('div', 'modal-overlay');
        var box = U.el('div', 'modal-box text-box');
        if (title) { box.appendChild(U.el('div', 'text-box-title', title)); }
        var body = U.el('div', 'text-box-body', text);
        box.appendChild(body);
        var row = U.el('div', 'modal-row');
        var close = U.el('div', 'pill focusable modal-btn', U.t('Close'));
        close.__onselect = function () { closeModal(); };
        var page = 1;
        var step = function (dir) { body.scrollTop = Math.max(0, body.scrollTop + dir * page); return false; };
        close.__goUP = function () { return step(-1); };
        close.__goDOWN = function () { return step(1); };
        row.appendChild(close);
        box.appendChild(row);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        showModal(overlay, close);
        var lh = parseFloat(window.getComputedStyle ? window.getComputedStyle(body).lineHeight : '') || 36;
        var tall = (document.body && document.body.clientHeight) || 1080;
        var lines = Math.max(4, Math.min(15, Math.floor((tall - 300) / lh)));   // (room left by the title, Close and the box's padding)
        body.style.maxHeight = (lines * lh) + 'px';
        page = (lines - 1) * lh;
        if (body.scrollHeight > body.clientHeight + 2) { box.className += ' text-box-scrolls'; }
    }
    V.textBox = textBox;
    V.qrModal = qrModal; V.phoneGive = phoneGive;
    V.phoneEntry = phoneEntry;
    V.header = header;
    V.isModalOpen = isModalOpen;
    V.pickListUpdate = pickListUpdate;
    V.nowPlayingLabel = nowPlayingLabel;
    V.inNowPlaying = inNowPlaying;
    V.onModalClose = onModalClose;
    V.alsoOnModalClose = alsoOnModalClose;
    V.pickList = pickList;
    V.pickMany = pickMany;
    V.playlistActions = playlistActions;
    V.posterCard = posterCard;
    V.posterActions = posterActions;
    V.titleActions = titleActions;
    V.scr = scr;
    V.showModal = showModal;
    V.toggleNowPlaying = toggleNowPlaying;
    V.libraryLabel = libraryLabel;
    V.toggleLibrary = toggleLibrary;
    V.libraryOn = libraryOn;
    V.libraries = libraries;
})(ViewParts);
