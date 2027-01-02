/* YouTube support (live IPTV channels, trailers, videos from addons). Global namespace: YTPlay
   The YouTube service (service/index.js) resolves a YouTube page to its HLS master on the
   TV and serves it at /yt?u=<page>; the Player then plays that like any HLS channel
   (autoplay, ● LIVE, quality menu, Back-to-grid). This module works out how StremioK was
   installed, which says where the service runs and who starts it:
     - 'wgt'       sideloaded .wgt: our own <tizen:service>, port 28099, started from here
     - 'tizenbrew' TizenBrew module: TizenBrew runs the service (package.json serviceFile)
                   when it launches StremioK, port 28098; we can only wait for it
     - 'browser'   a desktop browser (development): no service */
var YTPlay = (function () {
    'use strict';

    // TizenBrew serves an app module's pages from its own local server:
    // http://127.0.0.1:8081/module/<npm%2Fstremiok>/index.html
    function installMode() {
        var href = '' + ((window.location && window.location.href) || '');
        if (/^https?:\/\/(127\.0\.0\.1|localhost):8081\/module\//i.test(href)) { return 'tizenbrew'; }
        if (window.tizen && tizen.application) { return 'wgt'; }
        return 'browser';
    }
    var MODE = installMode();
    var PORT = MODE === 'tizenbrew' ? 28098 : 28099;   // (the service picks the same, see service/index.js; 8099/8098 before 2.4.26)
    var PROXY = 'http://localhost:' + PORT;

    // A 2016 TV (Tizen 2.4): its player takes YouTube's H.264 versions only, and its sound only as
    // MPEG-TS (the service's /yta, /yts)
    var OLD_TV = typeof navigator !== 'undefined' && /Tizen 2\./.test(navigator.userAgent || '');
    // The playable HLS URL for a YouTube page (served by the service).
    //   height : cap the master to a single video rung of this pixel height (0/omit = full ladder)
    //   fresh  : bypass the service's resolve cache so googlevideo's live URLs are current
    //            (needed when RE-opening mid-stream — the cached master's session goes stale)
    //   lang   : that audio language instead of the original (a YouTube dub: see audioLang)
    function resolverUrl(ytPage, height, fresh, lang) {
        var u = PROXY + '/yt?u=' + encodeURIComponent(ytPage);
        if (height) { u += '&h=' + height; }
        if (fresh) { u += '&fresh=1'; }
        if (lang) { u += '&lang=' + encodeURIComponent(lang); }
        if (OLD_TV) { u += '&old=1'; }   // (a 2016 TV: H.264 only, its sound made MPEG-TS by the service)
        return u;
    }
    // A video's audio languages and links (end screen, cards): { audio: [{ lang, name,
    // original }], links: [{ kind, id, title, teaser, startMs, endMs }] }.
    function infoUrl(ytPage) { return PROXY + '/ytinfo?u=' + encodeURIComponent(ytPage); }
    // Entering text from the phone (the service's one-time page on the home network, see
    // service/index.js): open it (-> { url, token }), ask what was sent (-> text, or null), close it.
    // The service answers these to StremioK alone: the sideloaded app sends the token the
    // service keeps in its private folder (as for the USB drives) when it can read it (the
    // 2017 TV); where it can't (TizenBrew has none; on Tizen 6 the service keeps it elsewhere),
    // an X-StremioK header instead (only then: a header could make an older engine send an
    // Origin, which the service refuses).
    var HEADER = { q: '', h: { 'X-StremioK': '1' } };
    function entryAuth() {
        if (MODE === 'tizenbrew') { return Promise.resolve(HEADER); }
        var t = (typeof LocalMedia !== 'undefined' && LocalMedia.serviceToken) ? LocalMedia.serviceToken() : Promise.resolve('');
        return t.then(function (tk) { return tk ? { q: '&token=' + encodeURIComponent(tk), h: null } : HEADER; }, function () { return HEADER; });
    }
    // An export (a configuration file) given to the phone: a one-time page to copy or download it
    // -> { url, token } (polled like an entry: { seen }; closed with entryClose). POSTed: the token,
    // or the guide ticket (the page's POST carries an Origin the header alone doesn't pass).
    // kind: 'logs' for Settings › Diagnostics › Logs › Send to your phone (its own page and file name).
    // kind 'groups': a list to tick on the phone (text: JSON { title, items: [{ k, name, n, on }] });
    // polled with entryPoll, which gives the keys ticked, by commas ('-': none).
    function entryGive(text, kind) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                var q = (cred ? cred.replace(/^&/, '') : '') + (kind === 'logs' || kind === 'groups' || kind === 'guide' ? (cred ? '&' : '') + 'kind=' + kind : '');
                return U.postJSON(PROXY + '/entry/give' + (q ? '?' + q : ''), text, 10000, 65536, a.h);
            });
        });
    }
    // A backup (kind 'backup') or the logs ('logs') written to a USB drive (its mount point,
    // /opt/media/…), into its StremioK folder: -> { file, size }. POSTed as entryGive is.
    function bakWrite(drive, kind, text) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                var q = 'drive=' + encodeURIComponent(drive) + '&kind=' + (kind === 'logs' ? 'logs' : 'backup') + (cred ? '&' + cred.replace(/^&/, '') : '');
                return U.postJSON(PROXY + '/bak/write?' + q, text, 20000, 4096, a.h);
            });
        });
    }
    // A file on a USB drive deleted (#44: Local's hold OK, a finished download), with the subtitle
    // and audio files named after it beside it (sides) -> { deleted: [names] }. POSTed as bakWrite is;
    // the service refuses anything but a video, subtitle or audio file there (see its fsDelete).
    function fsDelete(path, sides) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                var q = 'path=' + encodeURIComponent(path) + (sides ? '&sides=1' : '') + (cred ? '&' + cred.replace(/^&/, '') : '');
                return U.postJSON(PROXY + '/fsdel?' + q, '', 20000, 65536, a.h);
            });
        });
    }
    // In-place updates (service/index.js, updControl): '/update/status', '/update/check?get=1', … -> its status
    function updAsk(path, ms) {
        if (MODE !== 'wgt') { return Promise.reject(new Error('no updates here')); }
        return ensureService().then(entryAuth).then(function (a) {
            var q = a.q ? a.q.replace(/^&/, '') : '';
            return U.getJSON(PROXY + path + (q ? (path.indexOf('?') === -1 ? '?' : '&') + q : ''), ms || 8000, 65536, null, a.h, null, true);
        });
    }
    // Home Assistant over MQTT (js/homeassistant.js): its settings, what's on, or how it's going,
    // POSTed as JSON to the service's /ha -> { on, connected, why, since, config }.
    function haAsk(body, ms) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                return U.postJSON(PROXY + '/ha' + (cred ? '?' + cred.replace(/^&/, '') : ''), JSON.stringify(body), ms || 8000, 16384, a.h);
            });
        });
    }
    // The logs written to a network folder (#42): u its address, h its sign-in's headers
    // (NetFolders.headers), into its StremioK folder -> { file, size }, or { why, message } for
    // what the user can fix. POSTed as bakWrite is.
    function netLog(u, h, text) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                var q = 'u=' + encodeURIComponent(u) + (cred ? '&' + cred.replace(/^&/, '') : ''), hh = {};
                [a.h, h].forEach(function (x) { Object.keys(x || {}).forEach(function (k) { hh[k] = x[k]; }); });
                return U.postJSON(PROXY + '/netlog?' + q, text, 40000, 65536, hh);
            });
        });
    }
    // Your YouTube account (js/youtube.js): an ask of the service's /ytacct (JSON { op, … }),
    // POSTed as netLog is, so the sign-in it carries is never in an address -> its JSON answer.
    function ytAccount(ask) {
        if (MODE === 'browser') { return Promise.reject(new Error(U.t('Needs StremioK’s service (not in a desktop browser)'))); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                return U.postJSON(PROXY + '/ytacct' + (cred ? '?' + cred.replace(/^&/, '') : ''), JSON.stringify(ask), 30000, 4194304, a.h);
            });
        });
    }
    // The TV's YouTube app on a video (service/index.js ytAppOpen: through the TV's DIAL server).
    function ytAppOpen(vid) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getText(PROXY + '/ytapp?v=' + encodeURIComponent(vid) + a.q, 8000, 4096, null, true, a.h);
        });
    }
    // The backup on a USB drive -> { text, at }; rejects when there's none.
    function bakRead(drive) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + '/bak/read?drive=' + encodeURIComponent(drive) + a.q, 15000, 3 * 1048576, null, a.h);
        });
    }
    // An image's link, downloaded by the service (a profile picture): its bytes (Uint8Array).
    function imageBytes(url) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) { return U.getText(PROXY + '/img?u=' + encodeURIComponent(url) + a.q, 25000, 8388608, null, true, a.h, null, true); });
    }
    function entryOpen(what) {
        return entryAuth().then(function (a) { return U.getJSON(PROXY + '/entry/open?what=' + encodeURIComponent(what || 'link') + a.q, 8000, undefined, null, a.h); });
    }
    function entryPoll(token) {
        return entryAuth().then(function (a) { return U.getJSON(PROXY + '/entry/poll?t=' + encodeURIComponent(token) + a.q, 5000, 4194304, null, a.h); })
            .then(function (r) { return (r && typeof r.text === 'string') ? r.text : null; });
    }
    function entrySeen(token) {   // (an export's page: kept open by asking, and whether the phone has opened it)
        return entryAuth().then(function (a) { return U.getJSON(PROXY + '/entry/poll?t=' + encodeURIComponent(token) + a.q, 5000, 4194304, null, a.h); })
            .then(function (r) { return !!(r && r.seen); });
    }
    function entryClose(token) {
        return entryAuth().then(function (a) { return U.getText(PROXY + '/entry/close?t=' + encodeURIComponent(token) + a.q, 4000, 4096, null, true, a.h); }).then(null, function () {});
    }
    // A live HLS channel whose sound the TV's player stutters on (its server cuts the AAC sound
    // mid-frame): the service looks at it and, if so, gives a relay that repacks the sound:
    // { fix, sure, why, url, cc: [{ ch, lang }] (its closed captions), ccSure }. force: the relay
    // at once (the channel's already known to need it). h: the channel's own User-Agent /
    // Referer ({ ua, ref }). opts (with force): { fix: false (the sound as it is), cc: the caption
    // channels to add as subtitle tracks }. cancel (a U.cancelToken): the look stopped, the
    // service's downloads with it (another channel, the player closed).
    // A source's own headers (h: U.sanitizeHeaders's) as the service's query, each in the link's
    // own query: User-Agent, Referer, Cookie, Origin, Accept, Accept-Language.
    function headerQuery(h) {
        if (!h) { return ''; }
        return (h.ua ? '&ua=' + encodeURIComponent(h.ua) : '') + (h.ref ? '&ref=' + encodeURIComponent(h.ref) : '') + (h.cookie ? '&cookie=' + encodeURIComponent(h.cookie) : '') +
            (h.origin ? '&origin=' + encodeURIComponent(h.origin) : '') + (h.accept ? '&accept=' + encodeURIComponent(h.accept) : '') + (h.lang ? '&lang=' + encodeURIComponent(h.lang) : '');
    }
    // A file (not HLS) through the service's file relay, with its headers and the player's byte
    // range: { url } the player opens. lan: redirects into the home network allowed
    // (Settings › Content › Addons › Local-network links from internet addons).
    // keep: an MKV's subtitle tracks to keep, by their place among its subtitle tracks; the others
    // are blanked (the service's mkvBlanker); none: the file as it is.
    // sub2: a subtitle track (its place among the file's) whose text the service keeps as it
    // passes, the second subtitle (its /live/<id>/cues).
    // dts: 'pcm' | 'ac3' | 'ac351' (AC-3 5.1), an MKV's DTS track converted by the service as it passes (dtsTrack: which,
    // by its place among the file's audio tracks; its /live/<id>/dts says how it goes).
    function fileOpen(url, h, lan, keep, audio, delay, sub2, dts, dtsTrack) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + '/live/file?u=' + encodeURIComponent(url) + headerQuery(h) + (lan ? '&lan=1' : '') + (keep ? '&blank=1&keep=' + keep.join(',') : '') + (audio && audio.length ? '&audio=' + audio.join(',') : '') + (delay ? '&delay=' + Math.round(delay) : '') + (sub2 >= 0 ? '&sub2=' + sub2 : '') +
                (dts === 'pcm' || dts === 'ac3' || dts === 'ac351' ? '&dts=' + dts + (dtsTrack >= 0 ? '&dtsTrack=' + dtsTrack : '') : '') + a.q, 5000, 65536, null, a.h);
        });
    }
    // What's in a source's file, from its header (the service's /live/mi: its container, codecs,
    // audio and subtitle tracks with their names; see the service's mediaInfo). h, lan: as fileOpen.
    function mediaInfo(url, h, lan, cancel) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + '/live/mi?u=' + encodeURIComponent(url) + headerQuery(h) + (lan ? '&lan=1' : '') + a.q, 25000, 262144, cancel, a.h, null, true);
        });
    }
    // Does a source's link lead to a video? The service's /live/probe: { kind: 'video' | 'page' |
    // 'error' | 'unknown', status, type, host, size } (see linkProbe there). h, lan: as fileOpen.
    function linkProbe(url, h, lan, cancel) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + '/live/probe?u=' + encodeURIComponent(url) + headerQuery(h) + (lan ? '&lan=1' : '') + a.q, 12000, 16384, cancel, a.h, null, true);
        });
    }
    // Where a link's redirects end, for a TV whose XHR can't tell: the service's /live/where,
    // { url } ('' when it couldn't). h, lan: as fileOpen. The service isn't started for this: a
    // start takes longer than the player waits, so not running (or still starting) rejects.
    function linkWhere(url, h, lan, cancel) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return isRunning().then(function (up) {
            if (!up) { throw new Error('service-down'); }
            return entryAuth();
        }).then(function (a) {
            return U.getJSON(PROXY + '/live/where?u=' + encodeURIComponent(url) + headerQuery(h) + (lan ? '&lan=1' : '') + a.q, 8000, 16384, cancel, a.h, null, true);
        });
    }
    // Settings › Diagnostics › Speed test: the service downloads for 10 s; { bytes, ms, firstMs } or { error }.
    function speedTest() {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + '/live/speed' + (a.q ? '?' + a.q.replace(/^&/, '') : ''), 25000, 4096, null, a.h, null, true);
        });
    }
    // Where a Nuvio plugin's Worker sends its requests (js/plugins.js): { url, headers }, the
    // token in the link (a Worker's POST then needs no preflight). lan: home-network requests
    // allowed (Local-network links from internet addons).
    // Without the token (it can't be read on every TV), the guide ticket goes in the link too: a
    // Worker's POST can carry an Origin (seen on a Tizen 4 TV: every plugin request refused,
    // "not allowed (origin)"), which the service lets through only with one of them (#21).
    function pluginNet(lan) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                return { url: PROXY + '/plug/fetch?' + (cred || '').replace(/^&/, '') + (lan ? '&lan=1' : ''), headers: a.h || {} };
            });
        });
    }
    function liveOpen(url, h, force, opts, cancel) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        var cc = opts && opts.cc ? opts.cc.map(function (c) { return c.ch + (c.lang ? '-' + c.lang : ''); }).join(',') : '';
        return ensureService().then(entryAuth).then(function (a) {
            var q = '/live/open?u=' + encodeURIComponent(url) + headerQuery(h) + (force ? '&force=1' : '') +
                (force && opts && opts.fix === false ? '&fix=0' : '') + (force && cc ? '&cc=' + encodeURIComponent(cc) : '') + (force && opts && opts.film ? '&film=1' : '') + (force && opts && opts.raw ? '&raw=1' : '');
            return U.getJSON(PROXY + q + a.q, force ? 5000 : 30000, 65536, cancel || null, a.h);
        });
    }
    // An HLS stream's quality list, read by the service with the stream's own User-Agent /
    // Referer (h: { ua, ref }), which a web page can't send: its text.
    function hlsMaster(url, h) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            var q = '/live/master?u=' + encodeURIComponent(url) + headerQuery(h);
            return U.getText(PROXY + q + a.q, 12000, 524288, null, false, a.h);
        });
    }
    // An AIOManager account's addons (its Hydra API, through the service: an instance only
    // answers the web origins it's set to): { addons: [{ url, name, enabled }] }. base: its
    // address; key: the account's API key (a header, never in the link).
    function aiomAddons(base, key) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            var h = { 'X-AIOM-Key': key };
            if (a.h) { Object.keys(a.h).forEach(function (k) { h[k] = a.h[k]; }); }
            return U.getJSON(PROXY + '/aiom/addons?base=' + encodeURIComponent(base) + a.q, 40000, 1048576, null, h);
        });
    }
    // A Stalker portal, through the service (a web page can't send its MAC address cookie or a MAG
    // User-Agent): stalkerList -> { m3u, count } or { refused | unreachable, why }: its channels as
    // an M3U playlist; stalkerLink -> { url } or { why }: a channel's link (u, from that playlist)
    // to play now. portal: its address; mac: 00:1A:79:… (see service/index.js, stalkerControl).
    function stalkerAsk(path, portal, mac, more, ms, max, cancel) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + path + '?portal=' + encodeURIComponent(portal) + '&mac=' + encodeURIComponent(mac) + more + a.q, ms, max, cancel || null, a.h);
        });
    }
    function stalkerList(portal, mac, whole, genres) {   // (whole: the whole portal, see IPTV.stalkerAll; genres: only those, see IPTV.setStalkerGroups)
        var some = genres && genres.length;
        return stalkerAsk('/stalker/list', portal, mac, (whole || some ? '&all=1' : '') + (some ? '&genres=' + encodeURIComponent(genres.join(',')) : ''), whole || some ? 20 * 60000 : 90000, 48 * 1048576);
    }
    function stalkerGenres(portal, mac) { return stalkerAsk('/stalker/genres', portal, mac, '', 40000, 1048576); }
    function stalkerLink(portal, mac, u, cancel) { return stalkerAsk('/stalker/link', portal, mac, '&u=' + encodeURIComponent(u), 25000, 65536, cancel); }
    // Its films and series (see js/stvod.js): more, the request (&type=&do=cats|list|seasons…) ->
    // { cats } | { items, more } | { seasons }, or { why }.
    function stalkerVod(portal, mac, more) { return stalkerAsk('/stalker/vod', portal, mac, more, 45000, 4 * 1048576); }
    // A film's or episode's source: the service's link that asks the portal for one when it's
    // played (cmd, and ep: an episode of a season's cmd), with the token, or the guide ticket (the
    // player sends no header; a ticket is the service's until it starts again).
    function stalkerPlayUrl(portal, mac, cmd, ep) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) { return a.q ? a.q : ticketOf(a); }).then(function (cred) {
            return PROXY + '/stalker/play?portal=' + encodeURIComponent(portal) + '&mac=' + encodeURIComponent(mac) + '&cmd=' + encodeURIComponent(cmd) + (ep >= 0 ? '&ep=' + ep : '') + (cred || '');
        });
    }
    // A Stalker channel's recording (ch: its id; start, stop: seconds): the service's link that finds
    // the program in the portal's guide and asks for its recording when it's played.
    function stalkerArchiveUrl(portal, mac, ch, start, stop) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) { return a.q ? a.q : ticketOf(a); }).then(function (cred) {
            return PROXY + '/stalker/archive?portal=' + encodeURIComponent(portal) + '&mac=' + encodeURIComponent(mac) + '&ch=' + encodeURIComponent(ch) + '&start=' + Math.floor(start) + '&stop=' + Math.ceil(stop) + (cred || '');
        });
    }
    // An Xtream account's films or series, kept by the service (see service/index.js, xtvControl;
    // user= and pass=: names Diagnostics masks):
    // path 'list' (the newest; more: &q= for a search, &skip=) or 'find' (a title's copies: &tmdb=
    // &name= &year=) -> { state, at, error, items: [{ id, name, year, tmdb, cat, ext, pic, rating }] }.
    // An IPTV playlist read by the service (see service/index.js, iptvControl; user= and pass=:
    // names Diagnostics masks). src: { u } (an M3U's link) or { base, user, pass, fmt } (an Xtream
    // account's live channels). iptvRead -> { state, at, total, stale, partial, error, refused,
    // groups (full): [{ k, name, n }] }, asked until it's read (POLL_MS apart, READ_MS at most);
    // iptvText -> the playlist's text with only those groups (keys; none: all), max bytes;
    // iptvForget: the service's copies of it deleted.
    var IPTV_POLL_MS = 1500, IPTV_READ_MS = 15 * 60000;
    function iptvQuery(src) {
        return src.u ? 'u=' + encodeURIComponent(src.u) : 'base=' + encodeURIComponent(src.base) + '&user=' + encodeURIComponent(src.user) + '&pass=' + encodeURIComponent(src.pass) + '&fmt=' + (src.fmt === 'hls' ? 'hls' : 'ts');
    }
    function iptvAsk(path, src, more, ms, max, text) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            var u = PROXY + path + '?' + iptvQuery(src) + (more || '') + a.q;
            return text ? U.getText(u, ms, max, null, false, a.h) : U.getJSON(u, ms, max, null, a.h);
        });
    }
    function iptvRead(src, force, full) {
        var t0 = Date.now(), more = full ? '&full=1' : '';
        function step(r) {
            // (asked to read it again: the new copy waited for — the old one answers meanwhile, refreshing)
            if (!r || !(r.state === 'loading' || (force && r.refreshing)) || Date.now() - t0 > IPTV_READ_MS) { return r; }
            return new Promise(function (ok) { setTimeout(ok, IPTV_POLL_MS); }).then(function () { return iptvAsk('/iptv/read', src, more, 20000, 4194304); }).then(step);
        }
        return iptvAsk('/iptv/read', src, more + (force ? '&force=1' : ''), 20000, 4194304).then(step);
    }
    function iptvText(src, keys, max) {
        return iptvAsk('/iptv/m3u', src, '&groups=' + encodeURIComponent((keys || []).join(',')) + '&max=' + (max || 0), 180000, (max || 0) + 1048576, true);
    }
    function iptvForget(src) { return iptvAsk('/iptv/forget', src, '', 10000, 4096).then(null, function () {}); }
    function xtvodAsk(path, acc, type, more) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return U.getJSON(PROXY + '/xtvod/' + path + '?base=' + encodeURIComponent(acc.base) + '&user=' + encodeURIComponent(acc.user) + '&pass=' + encodeURIComponent(acc.pass) +
                '&type=' + type + (more || '') + a.q, 30000, 4 * 1048576, null, a.h);
        });
    }
    // A playlist's TV guide, read and kept by the service (see service/index.js, epgControl):
    // epgLoad asks it to read it for these channels (k: their keys as a bitset, EPG.bitsFor) ->
    // { state, at, channels, programmes, partial, error }; epgGet: their programs -> { <key>:
    // [[start, stop, title, desc]] }. Both POSTs, what's asked in the body: a newer TV's service
    // reads 8 KB of a request's address and headers, less than thousands of channels' keys.
    // (a POST refused, a service from before it took them or one without the token: asked
    // again as a GET, when it fits in the address)
    // An app that can't read the service's token (its header instead): the guide ticket, asked
    // for once, given with the POSTs (the TV adds an Origin to them, which the header alone doesn't pass).
    var _ticket = null;
    function epgTicket(a) {
        if (a.q || MODE === 'tizenbrew') { return Promise.resolve(a.q); }   // (the token; TizenBrew's origin passes as it is)
        return ticketOf(a);
    }
    function ticketOf(a) {
        if (!_ticket) {
            _ticket = U.getJSON(PROXY + '/epg/ticket', 8000, 4096, null, a.h).then(function (r) {
                return r && /^[0-9a-f]{48}$/.test(r.ticket || '') ? '&ticket=' + r.ticket : '';
            }, function () { _ticket = null; return ''; });
        }
        return _ticket;
    }
    function epgAsk(path, body, maxBytes) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return epgTicket(a).then(function (cred) { return { a: a, cred: cred }; });
        }).then(function (x) {
            var a = x.a, q = x.cred ? '?' + x.cred.replace(/^&/, '') : '';
            return U.postJSON(PROXY + path + q, body, 15000, maxBytes, a.h).then(null, function (err) {
                if (err && /^HTTP 403\b/.test(err.message || '') && /ticket=/.test(q)) { _ticket = null; }   // (the service started again since: a new ticket next time)
                if (!(err && /^HTTP (403|405)\b/.test(err.message || '') && body.length < 6000)) { throw err; }
                return U.getJSON(PROXY + path + (q ? q + '&' : '?') + body, 15000, maxBytes, null, a.h);
            });
        });
    }
    // A Widevine channel's license request (challenge: base64), posted by the service to its
    // license server with the playlist's headers (see service/index.js, drmControl) -> { license:
    // base64 } or { why }. b64: the server answers in base64 already.
    function drmLicense(server, headers, challenge, b64) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                var body = JSON.stringify({ u: server, h: headers || {}, c: challenge, b64: !!b64 });
                return U.postJSON(PROXY + '/drm/license' + (cred ? '?' + cred.replace(/^&/, '') : ''), body, 20000, 2 * 1048576, a.h);
            });
        });
    }
    // Your qBittorrent or Transmission, through the service (see service/index.js, dlcControl):
    // ask { kind, u, user, pass, do: 'test'|'add', magnet, cat, dir } -> { ok, text } or { why }.
    function dlcAsk(ask) {
        if (MODE === 'browser') { return Promise.reject(new Error('no service')); }
        return ensureService().then(entryAuth).then(function (a) {
            return (a.q ? Promise.resolve(a.q) : ticketOf(a)).then(function (cred) {
                return U.postJSON(PROXY + '/dlc/ask' + (cred ? '?' + cred.replace(/^&/, '') : ''), JSON.stringify(ask), 50000, 65536, a.h);
            });
        });
    }
    // Settings › Storage: the saved guides ({ count, bytes }), and deleting them all.
    function epgFiles() {
        if (MODE === 'browser') { return Promise.resolve(null); }
        return ensureService().then(entryAuth).then(function (a) { return U.getJSON(PROXY + '/epg/files' + (a.q ? '?' + a.q.replace(/^&/, '') : ''), 8000, 4096, null, a.h); });
    }
    function epgClear() { return epgAsk('/epg/clear', '', 4096); }
    function epgLoad(u, k, force) {
        return epgAsk('/epg/load', 'u=' + encodeURIComponent(u) + '&k=' + k + (force ? '&force=1' : ''), 65536);
    }
    function epgGet(u, keys, from, to, max, match) {   // (match: which guide channel answered each key, _ids; Diagnostics › TV guide matches)
        return epgAsk('/epg/get', 'u=' + encodeURIComponent(u) + '&ids=' + encodeURIComponent(keys.join('|')) + '&from=' + from + '&to=' + to + (max ? '&max=' + max : '') + (match ? '&match=1' : ''), 4194304);
    }
    // Whether YouTube gives the video out to the service (it refuses some uploads to the player
    // the service asks as): false when it says no; true when it does, or no answer came (the
    // player tries). The service keeps what it found, so playing it next asks YouTube nothing new.
    function canPlay(ytPage) {
        return U.getText(infoUrl(ytPage), 30000, 2097152, null, true).then(function () { return true; },
            function (e) { return !/^HTTP [45]\d\d/.test((e && e.message) || ''); });
    }
    // A caption track of the video, as WebVTT (auto: YouTube's automatic one).
    function subsUrl(ytPage, lang, auto) { return PROXY + '/ytsubs?u=' + encodeURIComponent(ytPage) + '&lang=' + encodeURIComponent(lang) + (auto ? '&auto=1' : ''); }

    // The audio language you picked for a video (Player › Audio language), remembered per
    // video ('' = the original, the default). Kept for the last 300 videos.
    var LANG_KEY = 'stremiok.ytlang', LANG_MAX = 300;
    function videoKey(ytPage) { var m = ('' + ytPage).match(/[?&]v=([A-Za-z0-9_-]{11})/); return m ? m[1] : ''; }
    function audioLang(ytPage) {
        var all = U.store.get(LANG_KEY, {}) || {}, k = videoKey(ytPage);
        return (k && all[k] && typeof all[k].l === 'string') ? all[k].l : '';
    }
    function setAudioLang(ytPage, lang) {
        var k = videoKey(ytPage);
        if (!k) { return; }
        var all = U.store.get(LANG_KEY, {}) || {};
        if (lang) { all[k] = { l: '' + lang, at: Date.now() }; } else { delete all[k]; }
        var keys = Object.keys(all);
        if (keys.length > LANG_MAX) {
            keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0); });
            keys.slice(0, keys.length - LANG_MAX).forEach(function (x) { delete all[x]; });
        }
        U.store.set(LANG_KEY, all);
    }

    // Resolve once the service answers /health. Sideloaded, launch our <tizen:service> if it
    // isn't up yet. Under TizenBrew it's TizenBrew's to start (it does on launching StremioK,
    // after downloading the file), so just wait a little longer.
    // A 2016 TV (Tizen 2.x) starts the service slowly (131 s the first time, Tizen 2.4 probe 2):
    // waited for up to 3 minutes there (360 checks, half a second apart), 20 s elsewhere.
    var SLOW_START = typeof navigator !== 'undefined' && /Tizen 2\./.test(navigator.userAgent || '');
    // One start at a time. A second caller while the service starts (the warm-up at launch,
    // then a play: js/app.js) waits for the same answer, not a second launch and a second wait.
    var _starting = null;
    function ensureService() {
        if (_starting) { return _starting; }
        var p = _starting = startService();
        function done() { if (_starting === p) { _starting = null; } }
        p.then(done, done);
        return p;
    }
    function starting() { return !!_starting; }   // (it is being started: js/player-core.js waits longer)
    function startService() {
        return new Promise(function (resolve, reject) {
            function poll(left) {
                U.getText(PROXY + '/health', 2500, 4096, null, true).then(function () { resolve(); }, function () {
                    if (left <= 0) {
                        U.log('youtube', 'StremioK\'s YouTube service didn\'t answer (' + (MODE === 'tizenbrew' ? 'TizenBrew didn\'t start it' : 'started, then checked for a while') + ')');
                        reject(new Error('service-down'));
                        return;
                    }
                    setTimeout(function () { poll(left - 1); }, 500);
                });
            }
            // (its checks while it starts are expected to fail: quiet, see U.getText)
            U.getText(PROXY + '/health', 1500, 4096, null, true).then(function () { resolve(); }, function () {
                if (MODE === 'tizenbrew') { poll(20); return; }
                if (MODE !== 'wgt') { reject(new Error('service-down')); return; }
                var launched = false;
                try {
                    if (tizen.application.launchAppControl) {
                        var pkgId = tizen.application.getCurrentApplication().appInfo.packageId;
                        tizen.application.launchAppControl(
                            new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'),
                            pkgId + '.StremioKProxy',
                            function () {}, function () {}
                        );
                        launched = true;
                    }
                } catch (e) { /* fall through to polling */ }
                poll(launched ? (SLOW_START ? 360 : 40) : 10);
            });
        });
    }

    // What to tell you when the service doesn't answer. what: 'channel' | 'trailer'
    function unavailableMessage(what) {
        // (each said whole: what plays through the service, and why it didn't answer)
        if (MODE === 'tizenbrew') {
            return what === 'trailer' ? U.t('Trailers play through StremioK’s YouTube service, which TizenBrew hasn’t started. Close StremioK and open it again from TizenBrew; if that doesn’t help, update TizenBrew.')
                : what === 'video' ? U.t('YouTube videos play through StremioK’s YouTube service, which TizenBrew hasn’t started. Close StremioK and open it again from TizenBrew; if that doesn’t help, update TizenBrew.')
                : U.t('YouTube channels play through StremioK’s YouTube service, which TizenBrew hasn’t started. Close StremioK and open it again from TizenBrew; if that doesn’t help, update TizenBrew.');
        }
        if (MODE === 'wgt') {
            return what === 'trailer' ? U.t('Trailers play through StremioK’s YouTube service, which didn’t start. Try again, or restart StremioK.')
                : what === 'video' ? U.t('YouTube videos play through StremioK’s YouTube service, which didn’t start. Try again, or restart StremioK.')
                : U.t('YouTube channels play through StremioK’s YouTube service, which didn’t start. Try again, or restart StremioK.');
        }
        return what === 'trailer' ? U.t('Trailers play through StremioK’s YouTube service, which runs on the TV (not in a browser).')
            : what === 'video' ? U.t('YouTube videos play through StremioK’s YouTube service, which runs on the TV (not in a browser).')
            : U.t('YouTube channels play through StremioK’s YouTube service, which runs on the TV (not in a browser).');
    }

    // One look at the service, without starting it: resolves true / false.
    function isRunning() {
        return U.getText(PROXY + '/health', 1500, 4096, null, true).then(function () { return true; }, function () { return false; });
    }

    // For Settings: how StremioK was installed.
    function installLabel() {
        return MODE === 'tizenbrew' ? U.t('TizenBrew module') : MODE === 'wgt' ? U.t('Sideloaded app (.wgt)') : U.t('Browser (development)');
    }

    return { updAsk: updAsk, haAsk: haAsk, ensureService: ensureService, starting: starting, resolverUrl: resolverUrl, infoUrl: infoUrl, canPlay: canPlay, liveOpen: liveOpen, fileOpen: fileOpen, mediaInfo: mediaInfo, linkProbe: linkProbe, linkWhere: linkWhere, speedTest: speedTest, pluginNet: pluginNet, hlsMaster: hlsMaster, aiomAddons: aiomAddons, stalkerList: stalkerList, stalkerVod: stalkerVod, drmLicense: drmLicense, dlcAsk: dlcAsk, stalkerPlayUrl: stalkerPlayUrl, stalkerArchiveUrl: stalkerArchiveUrl, stalkerGenres: stalkerGenres, stalkerLink: stalkerLink, xtvodAsk: xtvodAsk, iptvRead: iptvRead, iptvText: iptvText, iptvForget: iptvForget, epgLoad: epgLoad, epgGet: epgGet, epgFiles: epgFiles, epgClear: epgClear, entryOpen: entryOpen, imageBytes: imageBytes, entryGive: entryGive, bakWrite: bakWrite, bakRead: bakRead, fsDelete: fsDelete, netLog: netLog, ytAccount: ytAccount, ytAppOpen: ytAppOpen, entrySeen: entrySeen, entryPoll: entryPoll, entryClose: entryClose, subsUrl: subsUrl, audioLang: audioLang, setAudioLang: setAudioLang, installMode: function () { return MODE; },
        installLabel: installLabel, unavailableMessage: unavailableMessage, isRunning: isRunning, port: PORT };
})();
