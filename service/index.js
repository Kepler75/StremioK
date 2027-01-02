"use strict";
/*
 * StremioK YouTube service: resolves a YouTube page (a live channel, a trailer, a video) to its
 * HLS master so StremioK plays it natively through AVPlay. Two endpoints:
 *   /health          -> "ok" (the app waits for this before playing)
 *   /yt?u=<page>     -> the HLS master; &h=<height> keeps one video rung, &fresh=1
 *                       resolves again instead of using the 4-minute cache, &lang=<code>
 *                       keeps that audio language (else the original)
 *   /ytlist?src=…    -> JSON: a YouTube search / channel / playlist page (StremioK's own
 *                       YouTube catalogs), &kind &sort &q &page &meta=1 &orig=1 (titles in
 *                       their own language): see ytList
 *   /ytsb?v=<id>     -> JSON { segments: [{ cat, action, start, end }], brand: { title, thumbAt } }:
 *                       SponsorBlock's marked sections and DeArrow's title / thumbnail
 *                       (sponsor.ajay.app, asked by a hash prefix: see sbVideo)
 *   /ytsubs?u=<page>&lang=<code>[&auto=1] -> the video's captions in that language as WebVTT
 *   Everything but /health answers StremioK only (this address, no Origin: callerProblem).
 *   The four USB ones (/fs…) also need its token (see fsAllowed) and have no CORS header;
 *   links aren't followed out of a drive (fsRealOk).
 *   /entry/open|poll|close -> the phone's one-time page on the home network (entryControl)
 *   /aiom/addons?base=<AIOManager address> (+ X-AIOM-Key: the account's API key) -> JSON
 *                       { addons: [{ url, name, enabled }] }: the account's addons (its Hydra
 *                       API), StremioK registered as a Pull app; StremioK only (entryAllowed)
 *   POST /dlc/ask, JSON { kind: 'qbit'|'trans', u, user, pass, do: 'test'|'add', magnet, cat, dir }
 *                       -> JSON { ok, text } or { why }: a torrent sent to your qBittorrent or
 *                       Transmission (or whether it answers); StremioK only (dlcControl)
 *   /xtvod/list?base=<server>&user=<user>&pass=<password>&type=movie|series[&q=<words>][&skip=n][&force=1] -> JSON
 *                       { state, at, items: [{ id, name, year, tmdb, cat, ext, pic, rating }] }: an Xtream
 *                       account's newest films or series (200), or those whose names have the words
 *                       (force: its list read again now, as Reload asks);
 *                       /xtvod/find?…&type&[tmdb=][&name=&year=] -> the same: a title's copies there
 *                       (see xtvControl); StremioK only (entryAllowed)
 *   /stalker/list?portal=<address>&mac=<MAC> -> JSON { m3u, count } or { refused | unreachable,
 *                       why }: a Stalker portal's channels as an M3U playlist; /stalker/link?portal&mac
 *                       &u=<a channel's link in it> -> JSON { url } or { why }: its link to play now
 *                       (see stalkerControl); StremioK only (entryAllowed)
 *   /stalker/vod?portal&mac&type=movie|series&do=cats|list|seasons[&cat=][&q=][&skip=][&id=][&via=vod]
 *                       -> JSON { cats } | { items, more } | { seasons } or { why }: its films and
 *                       series; /stalker/play?portal&mac&cmd=[&ep=] -> 302 to a film's or episode's
 *                       link, asked now (the player's: the token, or the guide ticket)
 *   /epg/load?u=<guide>&k=<bitset>[&force=1] (or POSTed: the same in its body, as StremioK
 *                       asks) -> JSON { state, at, channels, programmes, partial,
 *                       error }: a playlist's TV guide (XMLTV) read for StremioK's channels
 *                       only; /epg/get?u=<guide>&ids=<key>|<key>&from&to[&max] -> JSON { <key>:
 *                       [[start, stop, title, desc, picture?, about?]], _icons: { <key>: logo } }: their programs and
 *                       the guide's logos for them (see epgControl)
 *   /entry/give (POSTed: a configuration file) -> JSON { url, token }: a one-time phone page to
 *                       copy or download it (see entryControl); the token or the ticket
 *   /drm/license (POSTed: { u, h, c }) -> JSON { license } or { why }: a Widevine channel's license
 *                       request posted to its license server (see drmControl); the token or the ticket
 *   /epg/ticket -> JSON { ticket }: for guide POSTs from an app without the token (see hasTicket)
 *   /epg/files -> JSON { count, bytes, xtv: { count, bytes } }: the saved guides, and Xtream lists;
 *                       /epg/clear (POST) -> { cleared }: all of them deleted
 *   /live/open?u=<playlist>[&ua=&ref=&force=1] -> JSON { fix, sure, why, url }: is a live HLS
 *                       channel's AAC sound cut mid-frame (the TV's player stutters on it)?
 *                       If so, url: a relay that repacks it (/live/<id>/m|s?n=, see liveControl)
 *   /live/file?u=<file>[&blank=1&keep=&audio=&delay=&sub2=][&dts=pcm|ac3&dtsTrack=n] -> JSON { url }:
 *                       a file through the relay (liveFile; /live/<id>/f), an MKV's DTS track converted
 *                       on the TV with dts= (dtsConverter); /live/<id>/dts?n= -> JSON: how that goes
 *                       (dtsState, its [dts] log lines after n); /net/<ticket>/f|cues|dts?p=…&dts= the same
 *                       for a share's MKV (a 24/32-bit PCM track made 16 bit the same way, pcmWide);
 *                       /net/<ticket>/xa?p=… -> JSON { tracks, ms }: its audio files beside it read through first
 *   /fsdl/add|list|cancel|clear|space -> downloads to a USB drive (dlControl), as the USB ones
 *   /fsfile?path=<file> -> a USB file, with Range (206): the 2017 TV's player can't read past
 *                       2 GB of a file straight from the drive (every jump stalls), so StremioK
 *                       plays one that big from here (LocalMedia.openUrl)
 *   /fsdel?path=<file>[&sides=1] (POST) -> JSON { deleted: [names] }: a video, subtitle or audio
 *                       file on a USB drive deleted, at your word (#44; see fsDelete for what it
 *                       refuses); sides=1: the subtitle and audio files named after it beside it
 *   /fslist?path=<dir> -> JSON { entries: [{ name, dir, size }], bad: [{ name, err }], total }:
 *                       a USB folder (under /opt/media/ only), each entry looked at on its own
 *                       (the app's own listing fails a whole folder over one it can't read)
 *   /fswalk?path=<dir> -> JSON { files: [{ p, size }], dirs, truncated }: the video and
 *                       subtitle files under a USB folder (relative paths; hidden ones left out)
 *   /fsunzip?u=<link>[&s=<season>&e=<episode>] -> JSON { name, text, files }: an addon's
 *                       subtitle file that comes zipped (ZIP or gzip) downloaded and unpacked; from
 *                       a ZIP with several, the episode's (s, e), else the first (see subUnzip)
 *   /fssub?path=<file> -> a subtitle file next to a video, as UTF-8 text (SRT / WebVTT as they
 *                       are; ASS / SSA as SRT; Windows-1252 and UTF-16 files converted)
 *   /fshash?path=<file> -> JSON { size, hash }: a video's OpenSubtitles hash (its size and the
 *                       first and last 64 KB), so subtitle addons can find ones made for it
 *   /netlog?u=<folder> (POST: the logs; + X-Dav-Auth, X-Dav-Cert) -> JSON { file, size } or
 *                       { why, message }: Diagnostics' logs written to a network folder (an SMB
 *                       share or a WebDAV folder), into its StremioK folder (#42; see netLog)
 *   /ytacct (POST: JSON { op, … }) -> your YouTube account, signed in as YouTube's TV app:
 *                       the code to enter, your Subscriptions feed, your channels and lists
 *                       (private ones too); StremioK only (see ytaControl)
 *   /dav/list?u=<folder>&p=<path>, /dav/walk?u=, /dav/sub?u=&p= (+ X-Dav-Auth, X-Dav-Cert) ->
 *                       a network folder's (WebDAV) listing, every video and subtitle file under
 *                       it, a subtitle file as UTF-8 (see davControl); the token or the header
 *   /ytinfo?u=<page> -> JSON { audio: [{ lang, name, original }], links: [{ kind, id, title,
 *                       teaser, startMs, endMs }], details, chapters: [{ t, title }] }: the
 *                       audio languages, the end screen and cards, the video, its chapters
 *
 * Runs two ways, from this one file:
 *   - the sideloaded .wgt: a bundled <tizen:service> (config.xml), on 127.0.0.1:28099
 *   - TizenBrew: package.json "serviceFile" — TizenBrew downloads this file and runs it
 *     inside its own Node service (a vm sandbox, no __filename), on 127.0.0.1:28098.
 *     Separate ports, so with both installed each app talks to its own copy.
 * Under TizenBrew an uncaught error would take down TizenBrew's service too, so every
 * request and callback here is fenced: a failure ends that one request, nothing more.
 *
 * Node core modules only (no bundling). ES5 only: the TV's Node is old (4.x on Tizen 3).
 */

var http = require('http');
var https = require('https');
var net = require('net');
var tls = require('tls');
var zlib = require('zlib');
var crypto = require('crypto');
var urllib = require('url');
var StringDecoder = require('string_decoder').StringDecoder;

var UNDER_TIZENBREW = typeof __filename === 'undefined';   // TizenBrew's sandbox has no module paths
var PORT = UNDER_TIZENBREW ? 28098 : 28099;   // (8099/8098 before 2.4.26: Vetro, another TV app, listens on 8099 by default, #52)
var TIMEOUT_MS = 15000;              // any single upstream request
var MAX_BODY = 8 * 1024 * 1024;      // a YouTube page is ~1-2 MB; anything far bigger is wrong
var CACHE_MAX = 50;                  // resolved pages kept

// The HLS master is fetched with a TV user-agent, as the TV's player would.
var TV_UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36';

function log(msg) { try { console.log('[StremioK service] ' + msg); } catch (e) {} }
// Buffer.from arrived in Node 4.5; before that the name exists but is Uint8Array.from
// (inherited), which does something else entirely, so only a real one is used.
var HAS_BUFFER_FROM = typeof Buffer.from === 'function' && Buffer.from !== Uint8Array.from;
function toBuffer(s) { return HAS_BUFFER_FROM ? Buffer.from(s, 'utf8') : new Buffer(s, 'utf8'); }
function fromBase64(s) { return HAS_BUFFER_FROM ? Buffer.from(String(s), 'base64') : new Buffer(String(s), 'base64'); }
function allocBuffer(n) { return typeof Buffer.alloc === 'function' ? Buffer.alloc(n) : new Buffer(n); }

// A callback that runs at most once, and never throws out to Node.
function once(cb) {
    var done = false;
    return function () {
        if (done) { return; }
        done = true;
        try { cb.apply(null, arguments); } catch (e) { log('callback error: ' + (e && e.message)); }
    };
}

// Unpacks gzip / deflate as a stream and stops at MAX_UNPACKED: a small compressed answer
// can't expand into gigabytes (the old Node here has no output limit of its own).
var MAX_UNPACKED = 10 * 1024 * 1024;
function decompress(buf, enc, cb, _raw) {
    cb = once(cb);
    enc = (enc || '').toLowerCase();
    if (enc !== 'gzip' && enc !== 'deflate') { cb(null, buf); return; }
    try {
        var z = enc === 'gzip' ? zlib.createGunzip() : (_raw ? zlib.createInflateRaw() : zlib.createInflate());
        var out = [], size = 0;
        z.on('data', function (c) {
            size += c.length;
            if (size > MAX_UNPACKED) { cb(new Error('unpacked answer too large')); try { z.removeAllListeners('data'); z.close(); } catch (e) {} return; }
            out.push(c);
        });
        z.on('end', function () { cb(null, Buffer.concat(out)); });
        z.on('error', function (e) {
            if (enc === 'deflate' && !_raw) { decompress(buf, enc, cb, true); return; }   // (raw deflate, no zlib header)
            cb(e);
        });
        z.end(buf);
    } catch (e) { cb(e); }
}

// Hosts each request may go to, redirects included (checked at every hop): YouTube for the
// page and its API, googlevideo for the HLS master. HTTPS only.
function youtubeHost(h) { return /(^|\.)youtube\.com$/i.test(h) || /^youtu\.be$/i.test(h); }
function videoHost(h) { return /(^|\.)googlevideo\.com$/i.test(h) || youtubeHost(h); }

// Minimal HTTPS request: cb(err, status, body as a string). Follows up to 4 redirects (a
// channel's /live URL redirects to /watch), each to a host `allow(host)` accepts; gives up
// after TIMEOUT_MS of silence or MAX_BODY bytes; an answer other than 200 is an error.
// Returns abort() (the hop under way, and no further one). Only through httpReq's gate.
// The body of an answer read straight off the connection: only when it's complete. Chunked:
// every chunk's size line, its bytes and their CRLF, up to the closing zero-size chunk; else its
// declared Content-Length, all of it. { body } or { error }.
function rawBody(hd, buf) {
    if (/chunked/i.test(hd['transfer-encoding'] || '')) {
        var out = [], pos = 0;
        for (;;) {
            var nl = buf.indexOf('\r\n', pos);
            if (nl === -1) { return { error: 'incomplete answer' }; }
            var line = buf.slice(pos, nl).toString('binary').split(';')[0].trim();
            if (!/^[0-9a-f]{1,8}$/i.test(line)) { return { error: 'malformed answer' }; }
            var n = parseInt(line, 16);
            if (n === 0) { return { body: Buffer.concat(out) }; }   // (the end: trailers, if any, not needed)
            if (nl + 2 + n + 2 > buf.length || buf[nl + 2 + n] !== 13 || buf[nl + 3 + n] !== 10) { return { error: 'incomplete answer' }; }
            out.push(buf.slice(nl + 2, nl + 2 + n));
            pos = nl + 2 + n + 2;
        }
    }
    if (hd['content-length'] !== undefined) {
        var len = +hd['content-length'];
        if (!(len >= 0) || buf.length < len) { return { error: 'incomplete answer' }; }
        return { body: buf.slice(0, len) };
    }
    return { body: buf };   // (no length: what came before the connection closed)
}
function rawReq(method, urlStr, headers, body, cb, allow, _n, _at) {
    cb = once(cb);
    var at = _at || {};
    var pu;
    try { pu = urllib.parse(urlStr); } catch (e) { cb(e); return; }
    if (pu.protocol !== 'https:') { cb(new Error('not https: ' + pu.protocol)); return; }
    if (!allow || !allow(pu.hostname || '')) { cb(new Error('host not allowed: ' + pu.hostname)); return; }
    if (at.aborted) { return; }
    var mod = pu.protocol === 'http:' ? http : https;
    var r;
    try {
        r = mod.request({
            hostname: pu.hostname, port: pu.port || (pu.protocol === 'http:' ? 80 : 443),
            path: pu.path, method: method, headers: headers || {},
            maxHeaderSize: 65536   // (YouTube's answers can bring 12 KB of headers; a newer Node reads 8 KB unless told: an older one ignores this)
        }, function (resp) {
            try {
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && (_n || 0) < 4) {
                    resp.resume();
                    rawReq(method, urllib.resolve(urlStr, resp.headers.location), headers, body, cb, allow, (_n || 0) + 1, at);   // (re-checked)
                    return;
                }
                if (sc !== 200 && allow.keepError && sc >= 400 && sc < 500) {   // (Google's sign-in: "still waiting" and the like come as JSON with a 4xx)
                    var eb = '';
                    resp.setEncoding('utf8');
                    resp.on('data', function (c) { if (eb.length < 4096) { eb += c; } });
                    resp.on('end', function () { cb(Object.assign(new Error('HTTP ' + sc), { status: sc, body: eb.slice(0, 4096) })); });
                    resp.on('error', function () { cb(new Error('HTTP ' + sc)); });
                    return;
                }
                if (sc !== 200) { resp.resume(); cb(new Error('HTTP ' + sc)); return; }
                var chunks = [], size = 0;
                resp.on('data', function (c) {
                    size += c.length;
                    if (size > MAX_BODY) { cb(new Error('response too large')); try { r.abort(); } catch (e) {} return; }
                    chunks.push(c);
                });
                resp.on('end', function () {
                    var raw = Buffer.concat(chunks);
                    decompress(raw, resp.headers['content-encoding'], function (e, buf) {
                        if (e) { cb(e); return; }
                        cb(null, sc, buf.toString('utf8'));
                    });
                });
                resp.on('error', function (e) { cb(e); });
            } catch (e) { cb(e); }
        });
        at.r = r;
        r.on('error', function (e) {
            // An answer with more headers than this Node reads ("Header overflow": YouTube's watch
            // page often brings an experiment's 7 KB header, 12 KB in all; a Tizen 6 TV's Node 12.4
            // reads 8 KB, and its maxHeaderSize option came later): a GET is read here instead
            // (bigHeaderGet: no limit of its own); anything else is asked again, twice at most.
            if (e && e.code === 'HPE_HEADER_OVERFLOW' && method === 'GET' && !body && !at.aborted && !at.bigHeaders) {
                at.bigHeaders = true;
                bigHeaderGet(urlStr, headers, cb, allow, at);
                return;
            }
            if (/Parse Error/i.test((e && e.message) || '') && (at.parseTries || 0) < 2 && !at.aborted) {
                at.parseTries = (at.parseTries || 0) + 1;
                rawReq(method, urlStr, headers, body, cb, allow, _n, at);
                return;
            }
            // (which parser error, on which Node, and from where: Diagnostics' log says)
            if (e && e.code && /^HPE_/.test(e.code) && String(e.message).indexOf(e.code) === -1) {
                e.message += ' (' + e.code + ', ' + pu.hostname + ', node ' + process.version + ')';
            }
            cb(e);
        });
        r.setTimeout(TIMEOUT_MS, function () { cb(new Error('timed out')); try { r.abort(); } catch (e) {} });
        if (body) { r.write(body); }
        r.end();
    } catch (e) { cb(e); }
    return function () { at.aborted = true; try { if (at.r) { at.r.abort(); } } catch (e) {} };
}

// A GET read straight off a TLS connection (rawReq's fallback for an answer whose headers this
// Node won't read): the status line and headers parsed here, redirects followed (to hosts
// allow() takes), a chunked body put back together; gzip isn't asked for. cb(err, status, text).
function bigHeaderGet(urlStr, headers, cb, allow, at, _n) {
    cb = once(cb);
    var pu;
    try { pu = urllib.parse(urlStr); } catch (e) { cb(e); return; }
    if (pu.protocol !== 'https:' || !allow || !allow(pu.hostname || '')) { cb(new Error('host not allowed: ' + pu.hostname)); return; }
    var lines = ['GET ' + (pu.path || '/') + ' HTTP/1.1', 'Host: ' + pu.host, 'Connection: close', 'Accept-Encoding: identity'];
    Object.keys(headers || {}).forEach(function (k) { if (!/^(host|connection|accept-encoding|content-length)$/i.test(k)) { lines.push(k + ': ' + String(headers[k]).replace(/[\r\n]/g, ' ')); } });
    var chunks = [], size = 0, done = false, sock;
    function end(err, sc, text) { if (done) { return; } done = true; clearTimeout(timer); try { sock.destroy(); } catch (e) {} cb(err, sc, text); }
    var timer = setTimeout(function () { end(new Error('timed out')); }, TIMEOUT_MS);
    try {
        sock = tls.connect({ host: pu.hostname, port: +pu.port || 443, servername: pu.hostname }, function () { sock.write(lines.join('\r\n') + '\r\n\r\n'); });
    } catch (e) { end(e); return; }
    if (at) { at.r = { abort: function () { end(new Error('aborted')); } }; }
    sock.on('data', function (c) { chunks.push(c); size += c.length; if (size > MAX_BODY + 262144) { end(new Error('response too large')); } });
    sock.on('error', function (e) { end(e); });
    sock.on('close', function () {
        if (done) { return; }
        var all = Buffer.concat(chunks, size), at2 = all.indexOf('\r\n\r\n');
        if (at2 === -1) { end(new Error('no answer')); return; }
        var head = all.slice(0, at2).toString('binary').split('\r\n'), m = /^HTTP\/1\.[01] (\d{3})/.exec(head[0] || ''), hd = {};
        if (!m) { end(new Error('not an HTTP answer')); return; }
        head.slice(1).forEach(function (l) { var i = l.indexOf(':'); if (i > 0) { var k = l.slice(0, i).trim().toLowerCase(); hd[k] = hd[k] ? hd[k] + ', ' + l.slice(i + 1).trim() : l.slice(i + 1).trim(); } });
        var sc = +m[1], bodyBuf = all.slice(at2 + 4);
        if (sc >= 300 && sc < 400 && hd.location && (_n || 0) < 4) {
            done = true; clearTimeout(timer);
            bigHeaderGet(urllib.resolve(urlStr, hd.location), headers, cb, allow, at, (_n || 0) + 1);
            return;
        }
        var whole = rawBody(hd, bodyBuf);
        if (sc !== 200) { end(new Error('HTTP ' + sc)); return; }
        if (whole.error) { end(new Error(whole.error)); return; }
        bodyBuf = whole.body;
        if (bodyBuf.length > MAX_BODY) { end(new Error('response too large')); return; }
        end(null, sc, bodyBuf.toString('utf8'));
    });
}

// Every request the service makes to the internet goes through one gate: UP_ACTIVE at a
// time, UP_QUEUED waiting (more are told it's busy), UP_PER_MINUTE started a minute;
// identical GETs in progress share one download (UP_SHARED waiting on it at most); each is
// given UP_DEADLINE_MS from start to finish (TIMEOUT_MS above is silence only). Returns
// leave(): the one asking gave up (its request to the service closed), so its place in the
// queue goes, and a download nobody waits for any more is stopped.
var UP_ACTIVE = 6, UP_QUEUED = 40, UP_SHARED = 16, UP_PER_MINUTE = 600, UP_DEADLINE_MS = 30000;
var _upActive = 0, _upQueue = [], _upShared = {}, _upRecent = [];
function upError(msg, status) { return Object.assign(new Error(msg), { status: status }); }
function noop() {}
function httpReq(method, urlStr, headers, body, cb, allow) {
    var sub = { cb: once(cb), gone: false };
    var key = method === 'GET' && !body ? urlStr + '\n' + JSON.stringify(headers || {}) : null;
    var job = key ? _upShared[key] : null;
    if (job) {
        if (job.subs.length >= UP_SHARED) { sub.cb(upError('busy', 503)); return noop; }
        job.subs.push(sub);
        return upLeave(job, sub);
    }
    var now = Date.now();
    _upRecent = _upRecent.filter(function (t) { return now - t < 60000; });
    if (_upRecent.length >= UP_PER_MINUTE) { sub.cb(upError('too many requests, try again in a minute', 429)); return noop; }
    if (_upActive >= UP_ACTIVE && _upQueue.length >= UP_QUEUED) { sub.cb(upError('busy', 503)); return noop; }
    job = { key: key, subs: [sub], started: false, over: false, abort: null, finish: null };
    job.start = function () {
        job.started = true; _upActive++; _upRecent.push(Date.now());
        var deadline = setTimeout(function () { if (job.abort) { job.abort(); } finish(new Error('timed out')); }, UP_DEADLINE_MS);
        function finish(err, sc, text) {
            if (job.over) { return; }
            job.over = true; _upActive--; clearTimeout(deadline);
            if (key && _upShared[key] === job) { delete _upShared[key]; }
            job.subs.forEach(function (x) { if (!x.gone) { x.cb(err, sc, text); } });
            upPump();
        }
        job.finish = finish;
        var abort = rawReq(method, urlStr, headers, body, finish, allow);
        job.abort = typeof abort === 'function' ? abort : null;
    };
    if (key) { _upShared[key] = job; }
    if (_upActive < UP_ACTIVE) { job.start(); } else { _upQueue.push(job); }
    return upLeave(job, sub);
}
function upPump() { while (_upActive < UP_ACTIVE && _upQueue.length) { _upQueue.shift().start(); } }
function upLeave(job, sub) {
    return function () {
        if (sub.gone || job.over) { return; }
        sub.gone = true;
        if (job.subs.some(function (x) { return !x.gone; })) { return; }
        if (!job.started) {
            var i = _upQueue.indexOf(job);
            if (i !== -1) { _upQueue.splice(i, 1); }
            job.over = true;
            if (job.key && _upShared[job.key] === job) { delete _upShared[job.key]; }
            return;
        }
        if (job.abort) { job.abort(); }
        job.finish(upError('nobody waiting', 499));
    };
}

// ---- YouTube page -> HLS master ----
// Asks YouTube's InnerTube player API as the "visionOS" client, with the page's
// visitorData: for live streams it answers with hlsManifestUrl, with no PO token and no
// signature work, so it's doable in plain Node. The TV's player then fetches the master's
// variants and segments straight from googlevideo; the same device resolved and plays, so
// the IP-bound URLs match.
var VISIONOS_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
var _ytCache = {};   // page -> { master, links, exp }

function cacheSet(page, master, links) {
    var now = Date.now(), keys = Object.keys(_ytCache);
    keys.forEach(function (k) { if (_ytCache[k].exp <= now) { delete _ytCache[k]; } });
    keys = Object.keys(_ytCache);
    if (keys.length >= CACHE_MAX) {
        keys.sort(function (a, b) { return _ytCache[a].exp - _ytCache[b].exp; });
        keys.slice(0, keys.length - CACHE_MAX + 1).forEach(function (k) { delete _ytCache[k]; });
    }
    _ytCache[page] = { master: master, links: links || [], exp: now + 240000 };   // 4 min
}

// A YouTube channel's other pages to try for its live stream (@handle, /channel/, /c/, /user/,
// on any tab): its /live, then its Featured tab, leaving out the one given. A video's link: none.
function ytLivePages(u) {
    var m = /^(https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:@[^\/?#]+|(?:channel|c|user)\/[^\/?#]+))(\/[^?#]*)?(?:[?#].*)?$/i.exec(String(u || ''));
    if (!m) { return []; }
    var tab = (m[2] || '').replace(/\/+$/, '').toLowerCase();
    return ['/live', '/featured'].filter(function (t) { return t !== tab; }).map(function (t) { return m[1] + t; });
}
// The page as given first; with no live stream there, the channel's others in turn (ytLivePages).
// Which one leads to the stream on now varies: a channel's /live can point at one that isn't on
// while its Featured tab leads with the live one, or the other way round. A channel's page takes
// only a stream that's live now (its first video can be any upload, and an ended stream's /live a
// recording): none on, it says so. A video's page plays whatever it is.
function resolveYtLive(page, fresh, cb) {
    var others = ytLivePages(page), live = others.length > 0, tries = [page].concat(others), first = null;
    (function next(i) {
        resolveYtMaster(tries[i], fresh, function (err, master, links) {
            if (!err) { cb(null, master, links); return; }
            first = first || err;
            if (i + 1 < tries.length) { next(i + 1); } else { cb(live ? Object.assign(new Error('no live stream on this channel now'), { status: 404 }) : first); }
        }, live);
    })(0);
}
// live: only a stream on now (YouTube's videoDetails.isLive), else 'not live now'.
function resolveYtMaster(ytPage, fresh, cb, live) {
    cb = once(cb);
    var hit = _ytCache[ytPage];
    if (!fresh && hit && Date.now() < hit.exp) { cb(null, hit.master, hit.links); return; }
    httpReq('GET', ytPage, { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en,es' }, null, function (err, sc, html) {
        if (err || !html) { cb(err || new Error('page fetch failed')); return; }
        var vid = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
        if (!vid) { cb(new Error('no videoId on page')); return; }
        var vd = html.match(/"visitorData":"([^"]+)"/);
        var links = [];
        try { links = pageLinks(html); } catch (eL) { links = []; }   // (the video plays without them)
        try { links.details = pageDetails(html); } catch (eD) {}
        try { links.chapters = pageChapters(html); } catch (eC) {}
        var payload = JSON.stringify({
            videoId: vid[1],
            context: { client: {
                clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple',
                deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471',
                hl: 'en', gl: 'US', visitorData: vd ? vd[1] : ''
            } },
            contentCheckOk: true, racyCheckOk: true
        });
        httpReq('POST', 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
            'Content-Type': 'application/json',
            'X-YouTube-Client-Name': '101', 'X-YouTube-Client-Version': '1.02',
            'User-Agent': VISIONOS_UA, 'Content-Length': Buffer.byteLength(payload)
        }, payload, function (e2, sc2, resp) {
            if (e2 || !resp) { cb(e2 || new Error('player call failed')); return; }
            var info = null;
            try { info = JSON.parse(resp); } catch (eJ) { info = null; }
            if (live && !(info && info.videoDetails && info.videoDetails.isLive === true)) { cb(new Error('not live now')); return; }
            var m = resp.match(/"hlsManifestUrl":"([^"]+)"/);
            if (!m) { cb(new Error('no hlsManifestUrl (not live / blocked?)')); return; }
            var master;
            try { master = JSON.parse('"' + m[1] + '"'); }          // decode &, \/ etc.
            catch (e3) { master = m[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/'); }
            try { links.captions = captionTracks(info || JSON.parse(resp)); } catch (eC) { links.captions = []; }
            cacheSet(ytPage, master, links);
            cb(null, master, links);
        }, youtubeHost);
    }, youtubeHost);
}

// Lookups are limited: identical ones in progress share one; at most MAX_ACTIVE run at a
// time, MAX_QUEUED wait, and MAX_PER_MINUTE fresh ones (cache hits don't count). Any page
// on the TV can reach this port; this keeps one from making the TV hammer YouTube. Returns
// leave(): the one asking gave up; a lookup nobody waits for that hasn't started is dropped
// (one under way finishes: it's kept for the next ask).
var MAX_ACTIVE = 2, MAX_QUEUED = 6, MAX_PER_MINUTE = 30;
var _active = 0, _queue = [], _inflight = {}, _recent = [];
function limitedResolve(page, fresh, cb) {
    var hit = _ytCache[page];
    if (!fresh && hit && Date.now() < hit.exp) { cb(null, hit.master, hit.links); return noop; }
    var key = page + (fresh ? '#fresh' : '');
    function leave() {
        var w = _inflight[key], i = w ? w.indexOf(cb) : -1;
        if (i === -1) { return; }
        w.splice(i, 1);
        var q = w.run ? _queue.indexOf(w.run) : -1;
        if (!w.length && q !== -1) { _queue.splice(q, 1); delete _inflight[key]; }
    }
    if (_inflight[key]) { _inflight[key].push(cb); return leave; }
    var now = Date.now();
    _recent = _recent.filter(function (t) { return now - t < 60000; });
    if (_recent.length >= MAX_PER_MINUTE) { cb(Object.assign(new Error('too many lookups, try again in a minute'), { status: 429 })); return noop; }
    if (_active >= MAX_ACTIVE && _queue.length >= MAX_QUEUED) { cb(Object.assign(new Error('busy'), { status: 503 })); return noop; }
    _inflight[key] = [cb];
    function run() {
        _active++; _recent.push(Date.now());
        resolveYtLive(page, fresh, function (err, master, links) {
            _active--;
            var waiting = _inflight[key] || [];
            delete _inflight[key];
            waiting.forEach(function (w) { try { w(err, master, links); } catch (e) {} });
            var next = _queue.shift();
            if (next) { next(); }
        });
    }
    if (_active < MAX_ACTIVE) { run(); } else { _inflight[key].run = run; _queue.push(run); }
    return leave;
}

// Reduce an HLS master to one video rung (by height), keeping the audio renditions and
// headers: the player gets an exact quality without relying on AVPlay's bitrate capping.
function filterMaster(text, h) {
    if (!h) { return text; }
    var lines = text.split(/\r?\n/), out = [], i = 0, kept = false;
    while (i < lines.length) {
        var ln = lines[i];
        if (ln.indexOf('#EXT-X-STREAM-INF') === 0) {
            var m = ln.match(/RESOLUTION=\d+x(\d+)/);
            var uri = (i + 1 < lines.length) ? lines[i + 1] : '';
            if (m && parseInt(m[1], 10) === h) { out.push(ln); out.push(uri); kept = true; }
            i += 2; continue;
        }
        out.push(ln); i++;
    }
    if (kept) { return out.join('\n'); }
    // none that tall (a wider picture: a 2:1 trailer's 1080p is 1920×960): the tallest below it
    var below = 0;
    text.replace(/RESOLUTION=\d+x(\d+)/g, function (all, y) { y = +y; if (y < h && y > below) { below = y; } return all; });
    return below ? filterMaster(text, below) : text;   // (nothing below either: the full master)
}

// YouTube now adds AI-dubbed audio to many videos: the master lists every language as an
// audio rendition ("American English - original", "Deutsch (Deutschland) - dubbed-auto",
// …), none marked default, a dub often first. AVPlay may start on a dub, and switching
// tracks on such a stream right after it starts hangs the 2017 TV's player (sound gone,
// picture frozen, the app waiting on it). So only the original is kept, as the default:
// one track, nothing to switch. A master with no track marked original is left as it is.
// lang (from the app's Audio language menu, "es", "pt-BR"…): that dub instead, where the
// video has it (same language: "es" is "es-US"); the original where it doesn't.
// A YouTube live stream's master lists its live captions as a WebVTT rendition (TYPE=SUBTITLES,
// its own hour-long playlist): the 2017 TV's player never gets past preparing such a master (its
// video and audio each play alone), so a live one's captions are left out. (A video's captions
// come through /ytsubs as before.)
function liveNoCaptions(text) {
    if (!/yt_live_broadcast|\/live\/1\//.test(text) || text.indexOf('TYPE=SUBTITLES') === -1) { return text; }
    return text.split(/\r?\n/).filter(function (ln) { return !(ln.indexOf('#EXT-X-MEDIA:') === 0 && /(^|[:,])TYPE=SUBTITLES(,|$)/.test(ln)); })
        .map(function (ln) { return ln.indexOf('#EXT-X-STREAM-INF') === 0 ? ln.replace(/,SUBTITLES="[^"]*"/, '') : ln; }).join('\n');
}
function isAudioLine(ln) { return ln.indexOf('#EXT-X-MEDIA:') === 0 && /(^|[:,])TYPE=AUDIO(,|$)/.test(ln); }
function isOriginalAudio(ln) { return /NAME="[^"]*\boriginal\b[^"]*"/i.test(ln); }
function attr(ln, name) { var m = ln.match(new RegExp('(?:^|[:,])' + name + '="([^"]*)"')); return m ? m[1] : ''; }
function sameLang(a, b) {
    a = ('' + a).toLowerCase(); b = ('' + b).toLowerCase();
    return !!a && !!b && (a === b || a.split('-')[0] === b.split('-')[0]);
}
function keepOriginalAudio(text, lang) {
    var lines = text.split(/\r?\n/), keep = {}, i, g, ln;
    // per audio group, the one to keep: the language asked for (exact first), else the original
    for (i = 0; i < lines.length; i++) {
        ln = lines[i];
        if (!isAudioLine(ln)) { continue; }
        g = attr(ln, 'GROUP-ID');
        var k = keep[g] || {}, l = attr(ln, 'LANGUAGE');
        if (lang && l.toLowerCase() === ('' + lang).toLowerCase()) { k.exact = i; }
        else if (lang && sameLang(l, lang) && k.near === undefined) { k.near = i; }
        if (isOriginalAudio(ln)) { k.original = i; }
        keep[g] = k;
    }
    var out = [], changed = false;
    for (i = 0; i < lines.length; i++) {
        ln = lines[i];
        if (isAudioLine(ln)) {
            var kk = keep[attr(ln, 'GROUP-ID')];
            var pick = kk.exact !== undefined ? kk.exact : kk.near !== undefined ? kk.near : kk.original;
            if (pick !== undefined) {
                if (pick !== i) { changed = true; continue; }   // another language: left out
                ln = ln.replace(/DEFAULT=NO/, 'DEFAULT=YES');
            }
        }
        out.push(ln);
    }
    return changed ? out.join('\n') : text;
}
// The video's audio languages, for the app's menu: [{ lang, name, original }] (each once).
function audioLanguages(text) {
    var seen = {}, out = [];
    text.split(/\r?\n/).forEach(function (ln) {
        if (!isAudioLine(ln)) { return; }
        var l = attr(ln, 'LANGUAGE');
        if (!l || seen[l]) { return; }
        seen[l] = true;
        out.push({ lang: l.slice(0, 20), name: attr(ln, 'NAME').slice(0, 80), original: isOriginalAudio(ln) });
    });
    return out.slice(0, 40);
}

// The video's end screen and cards, from the page (its ytInitialPlayerResponse): the links
// to other videos, with when they're on screen. [{ kind: 'end' | 'card', id, title, teaser,
// startMs, endMs }]. Only video links (channels, playlists and websites have nowhere to go
// in the app). Read with a bracket scan, not by parsing the whole page's JSON.
function objectAfter(text, key, from, to) {
    var at = text.indexOf(key, from);
    if (at === -1 || at > to) { return null; }
    var i = text.indexOf('{', at), depth = 0, inStr = false, esc = false;
    if (i === -1) { return null; }
    for (var j = i; j < text.length && j < i + 2000000; j++) {
        var ch = text.charAt(j);
        if (inStr) { if (esc) { esc = false; } else if (ch === '\\') { esc = true; } else if (ch === '"') { inStr = false; } continue; }
        if (ch === '"') { inStr = true; } else if (ch === '{') { depth++; } else if (ch === '}') { depth--; if (depth === 0) { return JSON.parse(text.slice(i, j + 1)); } }
    }
    return null;
}
function textOf(t) {
    if (!t) { return ''; }
    if (typeof t.simpleText === 'string') { return t.simpleText; }
    return (t.runs || []).map(function (r) { return r && r.text || ''; }).join('');
}
var VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
// The video's title, channel, length and description (for a page about it).
function pageDetails(html) {
    var from = html.indexOf('ytInitialPlayerResponse');
    if (from === -1) { return null; }
    var to = html.indexOf('ytInitialData', from);
    var d = objectAfter(html, '"videoDetails":', from, to === -1 ? html.length : to);
    if (!d || !VIDEO_ID.test(d.videoId || '')) { return null; }
    return { id: d.videoId, title: ('' + (d.title || '')).slice(0, 300), by: ('' + (d.author || '')).slice(0, 120), channelId: d.channelId || '',
        description: ('' + (d.shortDescription || '')).slice(0, 2000), seconds: +d.lengthSeconds || 0, live: !!d.isLiveContent };
}
function pageLinks(html) {
    var from = html.indexOf('ytInitialPlayerResponse');
    if (from === -1) { return []; }
    var to = html.indexOf('ytInitialData', from);
    if (to === -1) { to = html.length; }
    var out = [];
    var end = objectAfter(html, '"endscreen":', from, to);
    ((end && end.endscreenRenderer && end.endscreenRenderer.elements) || []).forEach(function (e) {
        var r = e && e.endscreenElementRenderer, ep = r && r.endpoint && r.endpoint.watchEndpoint;
        if (!r || r.style !== 'VIDEO' || !ep || !VIDEO_ID.test(ep.videoId || '')) { return; }
        out.push({ kind: 'end', id: ep.videoId, title: textOf(r.title).slice(0, 200), startMs: +r.startMs || 0, endMs: +r.endMs || 0 });
    });
    var cards = objectAfter(html, '"cards":', from, to);
    ((cards && cards.cardCollectionRenderer && cards.cardCollectionRenderer.cards) || []).forEach(function (c) {
        var r = c && c.cardRenderer, v = r && r.content && r.content.videoInfoCardContentRenderer;
        var ep = v && v.action && v.action.watchEndpoint, cue = (r && r.cueRanges && r.cueRanges[0]) || {};
        if (!v || !ep || !VIDEO_ID.test(ep.videoId || '')) { return; }
        var teaser = r.teaser && r.teaser.simpleCardTeaserRenderer && textOf(r.teaser.simpleCardTeaserRenderer.message);
        out.push({ kind: 'card', id: ep.videoId, title: textOf(v.videoTitle).slice(0, 200), teaser: (teaser || '').slice(0, 200),
            startMs: +cue.startCardActiveMs || 0, endMs: +cue.endCardActiveMs || 0 });
    });
    return out.slice(0, 16);
}

// The video's chapters, as on YouTube's progress bar: [{ t: <start, seconds>, title }],
// in order, from the page's ytInitialData (its player bar's markers). The uploader's (from
// the description) when there are, else YouTube's automatic ones; [] when neither.
function pageChapters(html) {
    var from = html.indexOf('ytInitialData');
    if (from === -1) { return []; }
    var bar = objectAfter(html, '"multiMarkersPlayerBarRenderer":', from, html.length);
    var byKey = {};
    ((bar && bar.markersMap) || []).forEach(function (m) {
        if (m && m.value && m.value.chapters) { byKey[m.key] = m.value.chapters; }
    });
    var list = byKey.DESCRIPTION_CHAPTERS || byKey.AUTO_CHAPTERS || [], out = [], last = -1;
    list.forEach(function (c) {
        var r = c && c.chapterRenderer, t = r ? Math.floor((+r.timeRangeStartMillis || 0) / 1000) : -1;
        if (!r || !(t >= 0) || t <= last) { return; }   // (in order, each once)
        last = t;
        out.push({ t: t, title: textOf(r.title).slice(0, 120) });
    });
    return out.length > 1 ? out.slice(0, 200) : [];
}

// The video's captions, from the player answer: [{ lang, name, auto, url }] (the url, YouTube's
// timedtext link, stays here: the app asks /ytsubs for a track by its language).
function captionTracks(j) {
    var r = j && j.captions && j.captions.playerCaptionsTracklistRenderer, out = [];
    ((r && r.captionTracks) || []).forEach(function (t) {
        if (!t || typeof t.baseUrl !== 'string' || !/^https:\/\/www\.youtube\.com\/api\/timedtext\?/.test(t.baseUrl)) { return; }
        var lang = ('' + (t.languageCode || '')).slice(0, 20);
        if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,2}$/.test(lang)) { return; }
        out.push({ lang: lang, name: textOf(t.name).slice(0, 80), auto: t.kind === 'asr', url: t.baseUrl });
    });
    return out.slice(0, 60);
}
function decodeEntities(t) {
    return t.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, function (all, e) {
        var low = e.toLowerCase();
        if (low.charAt(0) === '#') { var n = low.charAt(1) === 'x' ? parseInt(low.slice(2), 16) : parseInt(low.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCharCode(n > 0xffff ? 0xfffd : n) : ''; }
        return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[low];
    });
}
function vttTime(sec) {
    var ms = Math.max(0, Math.round(sec * 1000)), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return two(h) + ':' + two(m) + ':' + two(s) + '.' + ('00' + (ms % 1000)).slice(-3);
}
// YouTube's caption file (its "srv1" form: <text start dur>…</text>) as WebVTT. Automatic
// captions roll (each line stays up while the next comes): each ends when the next starts,
// one line at a time.
// Tags taken out, a stray < with them: one pass, in time with the text's length however it's
// made (a run of < with no > after it used to take seconds); nothing left can start a tag.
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
function srv1ToVtt(xml, auto) {
    var cues = [], re = /<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g, m;
    while ((m = re.exec(xml)) && cues.length < 20000) {
        var text = noTags(decodeEntities(decodeEntities(m[3]))).replace(/\r/g, '').trim();   // (YouTube escapes them twice)
        if (!text) { continue; }
        var st = +m[1], en = st + (+m[2] || 2);
        cues.push({ st: st, en: en, text: text });
    }
    var out = ['WEBVTT', ''];
    cues.forEach(function (c, i) {
        var next = cues[i + 1], en = c.en;
        if (auto && next && next.st < en) { en = next.st; }
        if (en <= c.st) { en = c.st + 0.5; }
        out.push(vttTime(c.st) + ' --> ' + vttTime(en), c.text.replace(/--!?>/g, '->'), '');
    });
    return out.join('\n');
}

// ---- YouTube lists: searches, channels, playlists (StremioK's own YouTube catalogs) ----
// YouTube's InnerTube API as its web client (no key, no sign-in): a search, a channel's
// videos, a playlist, and their next pages. Asked from the TV, so YouTube sees a home
// connection, not a shared server. /ytlist answers JSON:
//   { items: [{ kind: 'video' | 'channel' | 'playlist', id, title, thumb, by, length, ago, views }],
//     next: '<token for the next page>' | '', head: { title, description, thumb } (with &meta=1) }
var WEB_CLIENT = { clientName: 'WEB', clientVersion: '2.20260901.00.00', hl: 'en', gl: 'US' };
var VIDEOS_TAB = 'EgZ2aWRlb3PyBgQKAjoA';   // a channel's Videos tab, newest first
// search filters: what (videos / channels / everything) x order
var SEARCH_SP = {
    videos: { relevance: 'EgIQAQ%3D%3D', date: 'CAISAhAB', views: 'CAMSAhAB', rating: 'CAESAhAB' },
    channels: { relevance: 'EgIQAg%3D%3D', date: 'CAISAhAC', views: 'CAMSAhAC', rating: 'CAESAhAC' },
    auto: { relevance: '', date: 'CAI%3D', views: 'CAM%3D', rating: 'CAE%3D' },
    live: { relevance: 'EgJAAQ%3D%3D', date: 'CAISAkAB', views: 'CAMSAkAB', rating: 'CAESAkAB' }
};
var LIVE_TAB = 'EgdzdHJlYW1z8gYECgJ6AA%3D%3D';   // a channel's Live tab (its streams, live now first)
var LIST_MAX_PER_MINUTE = 60, LIST_CACHE_MAX = 60, LIST_TTL_MS = 10 * 60 * 1000;
var _listCache = {}, _listRecent = [];

function innertube(endpoint, body, cb, hl) {
    body.context = { client: hl ? { clientName: WEB_CLIENT.clientName, clientVersion: WEB_CLIENT.clientVersion, hl: hl, gl: WEB_CLIENT.gl } : WEB_CLIENT };
    var payload = JSON.stringify(body);
    httpReq('POST', 'https://www.youtube.com/youtubei/v1/' + endpoint + '?prettyPrint=false', {
        'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', 'Content-Length': Buffer.byteLength(payload)
    }, payload, function (err, sc, text) {
        if (err || !text) { cb(err || new Error('no answer')); return; }
        var j;
        try { j = JSON.parse(text); } catch (e) { cb(new Error('not JSON')); return; }
        cb(null, j);
    }, youtubeHost);
}

// What a source names: { type: 'channel', id: 'UC…' | handle: '@x' | url } | { type:
// 'playlist', id } | { type: 'search', q } | null. Takes an @handle, a channel / playlist ID,
// a youtube.com link (/@x, /channel/UC…, /c/x, /user/x, ?list=…), or "search:words".
function classify(src) {
    src = ('' + (src || '')).trim();
    var m;
    if (/^search:/i.test(src)) { return { type: 'search', q: src.slice(7).trim() }; }
    if ((m = src.match(/[?&]list=([A-Za-z0-9_-]{10,64})/))) { return { type: 'playlist', id: m[1] }; }
    if (/^(PL|UU|OL|FL|RD)[A-Za-z0-9_-]{10,64}$/.test(src)) { return { type: 'playlist', id: src }; }
    if ((m = src.match(/(?:^|\/channel\/)(UC[A-Za-z0-9_-]{22})(?:[\/?#]|$)/))) { return { type: 'channel', id: m[1] }; }
    if ((m = src.match(/(?:^|youtube\.com\/)(@[A-Za-z0-9._-]{2,64})/))) { return { type: 'channel', url: 'https://www.youtube.com/' + m[1] }; }
    if ((m = src.match(/youtube\.com\/((?:c|user)\/[A-Za-z0-9._-]{1,100})/))) { return { type: 'channel', url: 'https://www.youtube.com/' + m[1] }; }
    return src ? { type: 'search', q: src } : null;
}

function textOf2(t) {
    if (!t) { return ''; }
    if (typeof t === 'string') { return t; }
    if (typeof t.content === 'string') { return t.content; }
    return textOf(t);
}
function bigThumb(list) {   // the largest no wider than 720 (a TV card or page), else the first
    var best = null;
    (list || []).forEach(function (t) { if (t && t.url && (t.width || 0) <= 720 && (!best || (t.width || 0) > (best.width || 0))) { best = t; } });
    best = best || (list && list[0]);
    if (!best || !best.url) { return ''; }
    return /^\/\//.test(best.url) ? 'https:' + best.url : best.url;
}
function videoThumb(id) { return 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'; }   // 320×180
// Every video / channel / playlist in an answer, in order (shorts left out: vertical, made
// for phones), and the next page's token: the list's own "more" entry
// (continuationItemRenderer / -ViewModel) after the most items, not a filter chip's.
function listItems(j) {
    var items = [], seen = {}, next = '', nextAt = -1;
    function add(it) { if (it.id && !seen[it.kind + it.id]) { seen[it.kind + it.id] = true; items.push(it); } }
    function walk(o, depth) {
        if (!o || typeof o !== 'object' || depth > 60) { return; }
        if (o.reelItemRenderer || o.shortsLockupViewModel) { return; }
        var v = o.videoRenderer || o.gridVideoRenderer || o.playlistVideoRenderer || o.compactVideoRenderer;
        if (v && VIDEO_ID.test(v.videoId || '')) {
            var it = { kind: 'video', id: v.videoId, title: textOf(v.title).slice(0, 300), thumb: videoThumb(v.videoId),
                by: textOf(v.ownerText || v.shortBylineText || v.longBylineText).slice(0, 120), length: textOf(v.lengthText),
                ago: textOf(v.publishedTimeText), views: textOf(v.shortViewCountText || v.viewCountText) };
            if (/BADGE_STYLE_TYPE_LIVE_NOW/.test(JSON.stringify(v.badges || [])) || /"style":"LIVE"/.test(JSON.stringify(v.thumbnailOverlays || []))) { it.live = true; }
            add(it);
            return;
        }
        var c = o.channelRenderer;
        if (c && /^UC[A-Za-z0-9_-]{22}$/.test(c.channelId || '')) {
            add({ kind: 'channel', id: c.channelId, title: textOf(c.title).slice(0, 200), thumb: bigThumb(c.thumbnail && c.thumbnail.thumbnails),
                by: textOf(c.subscriberCountText || c.videoCountText), description: textOf(c.descriptionSnippet).slice(0, 400) });
            return;
        }
        var pl = o.playlistRenderer;
        if (pl && pl.playlistId) {
            add({ kind: 'playlist', id: pl.playlistId, title: textOf(pl.title).slice(0, 200), thumb: bigThumb(pl.thumbnails && pl.thumbnails[0] && pl.thumbnails[0].thumbnails),
                by: textOf(pl.shortBylineText || pl.longBylineText), views: textOf(pl.videoCountText) });
            return;
        }
        var l = o.lockupViewModel;
        if (l && l.contentId) {
            var md = l.metadata && l.metadata.lockupMetadataViewModel, parts = [], len = '';
            ((md && md.metadata && md.metadata.contentMetadataViewModel && md.metadata.contentMetadataViewModel.metadataRows) || []).forEach(function (r) {
                (r.metadataParts || []).forEach(function (p) { var t = textOf2(p.text); if (t) { parts.push(t); } });
            });
            JSON.stringify(l.contentImage || {}).replace(/"(?:text|content)":"(\d{1,2}(?::\d{2}){1,2})"/, function (all, t) { len = t; return all; });
            var ago = '', views = '', by = '';
            parts.forEach(function (t) { if (/\bago$/.test(t)) { ago = t; } else if (/views?$|watching$/.test(t)) { views = t; } else if (!by) { by = t; } });
            if (l.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && VIDEO_ID.test(l.contentId)) {
                var lv = { kind: 'video', id: l.contentId, title: textOf2(md && md.title).slice(0, 300), thumb: videoThumb(l.contentId), by: by, length: len, ago: ago, views: views };
                if (/THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE"/.test(JSON.stringify(l.contentImage || {}))) { lv.live = true; }
                add(lv);
            } else if (l.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
                var img = l.contentImage && (l.contentImage.collectionThumbnailViewModel || l.contentImage.thumbnailViewModel);
                img = img && (img.primaryThumbnail ? img.primaryThumbnail.thumbnailViewModel : img);
                add({ kind: 'playlist', id: l.contentId, title: textOf2(md && md.title).slice(0, 200), thumb: bigThumb(img && img.image && img.image.sources), by: by });
            }
            return;
        }
        var more = o.continuationItemRenderer || o.continuationItemViewModel;
        if (more) {
            var tok = '';
            JSON.stringify(more).replace(/"continuationCommand":\{"token":"([^"]+)"/, function (all, t) { tok = t; return all; });
            if (tok && items.length > nextAt) { next = tok; nextAt = items.length; }   // (a tie: the first, the list's own)
            return;
        }
        for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) { walk(o[k], depth + 1); } }
    }
    walk(j, 0);
    return { items: items, next: next };
}
// A channel's or playlist's name, description and picture, from its first page.
function listHead(j) {
    var cm = j && j.metadata && j.metadata.channelMetadataRenderer, pm = j && j.metadata && j.metadata.playlistMetadataRenderer;
    if (cm) { return { title: cm.title || '', description: (cm.description || '').slice(0, 2000), thumb: bigThumb(cm.avatar && cm.avatar.thumbnails) }; }
    if (pm) { return { title: pm.title || '', description: (pm.description || '').slice(0, 2000), thumb: '' }; }
    return null;
}

// One page: a source's first (src, kind, sort, q for a search catalog's words), or the
// next (page = a token from the last answer, "s:…" a search's, "b:…" a channel's /
// playlist's). meta: a channel / playlist with its name and up to 4 pages of videos.
// Titles in their own language (&orig=1): YouTube puts translated titles (the creator's, or
// its machine translation) in its answers in the language it's asked in, and gives no other.
// Asked again in a language it doesn't translate titles into, the same list comes back with
// the original titles; only those are taken from it (dates, views and the next page stay as
// the English answer has them, for reading them). If that second answer fails, English titles.
var ORIG_HL = 'zu';
function ytList(o, cb) {
    cb = once(cb);
    // innertube(), then (orig) the titles from the same request in ORIG_HL: cb(err, j, titles)
    function ask(endpoint, body, done) {
        var again = JSON.stringify(body);
        innertube(endpoint, body, function (err, j) {
            if (err || !o.orig) { done(err, j, null); return; }
            innertube(endpoint, JSON.parse(again), function (e2, j2) {
                var t = null;
                if (!e2) { t = {}; listItems(j2).items.forEach(function (i) { if (i.title) { t[i.kind + i.id] = i.title; } }); }
                done(null, j, t);
            }, ORIG_HL);
        });
    }
    function titled(r, t) {
        if (t) { r.items.forEach(function (i) { if (t[i.kind + i.id]) { i.title = t[i.kind + i.id]; } }); }
        return r;
    }
    if (o.page) {
        var ep = o.page.charAt(0) === 's' ? 'search' : 'browse';
        ask(ep, { continuation: o.page.slice(2) }, function (err, j, t) {
            if (err) { cb(err); return; }
            var r = titled(listItems(j), t);
            cb(null, { items: r.items, next: r.next ? ep.charAt(0) + ':' + r.next : '' });
        });
        return;
    }
    var what = classify(o.src);
    if (!what) { cb(new Error('no source')); return; }
    if (what.type === 'search') {
        var q = (what.q || '').replace(/\{term\}/g, o.q || '').trim() || o.q || '';
        if (!q) { cb(null, { items: [], next: '' }); return; }
        var sp = (SEARCH_SP[o.kind] || SEARCH_SP.auto)[o.sort] || (SEARCH_SP[o.kind] || SEARCH_SP.auto).relevance;
        var body = { query: q.slice(0, 200) };
        if (sp) { body.params = decodeURIComponent(sp); }
        ask('search', body, function (err, j, t) {
            if (err) { cb(err); return; }
            var r = titled(listItems(j), t);
            if (o.kind === 'videos') { r.items = r.items.filter(function (i) { return i.kind === 'video'; }); }
            if (o.kind === 'channels') { r.items = r.items.filter(function (i) { return i.kind === 'channel'; }); }
            if (o.kind === 'live') { r.items = r.items.filter(function (i) { return i.kind === 'video' && i.live; }); }
            cb(null, { items: r.items, next: r.next ? 's:' + r.next : '' });
        });
        return;
    }
    // A channel's page (meta): also what it's streaming now, from its Live tab, first.
    function withLive(channelId, v) {
        if (!o.meta || !channelId) { cb(null, v); return; }
        ask('browse', { browseId: channelId, params: decodeURIComponent(LIVE_TAB) }, function (e3, j3, t3) {
            if (!e3) { v.live = titled(listItems(j3), t3).items.filter(function (i) { return i.kind === 'video' && i.live; }).slice(0, 10); }
            cb(null, v);
        });
    }
    function browse(browseId, params) {
        var body = { browseId: browseId };
        if (params) { body.params = params; }
        if (o.kind === 'live' && /^UC/.test(browseId)) { body.params = decodeURIComponent(LIVE_TAB); }   // (a channel's streams: the live ones)
        ask('browse', body, function (err, j, t) {
            if (err) { cb(err); return; }
            var r = titled(listItems(j), t), head = o.meta ? listHead(j) : null, pages = 1;
            if (o.kind === 'live' && /^UC/.test(browseId)) { cb(null, { items: r.items.filter(function (i) { return i.kind === 'video' && i.live; }), next: '' }); return; }
            (function more(token) {   // (with meta: a few pages, enough for a series' episodes)
                if (!o.meta || !token || pages >= 4 || r.items.length >= 120) { withLive(/^UC/.test(browseId) ? browseId : '', { items: r.items, next: token ? 'b:' + token : '', head: head }); return; }
                pages++;
                ask('browse', { continuation: token }, function (e2, j2, t2) {
                    if (e2) { withLive(/^UC/.test(browseId) ? browseId : '', { items: r.items, next: 'b:' + token, head: head }); return; }
                    var r2 = titled(listItems(j2), t2), seen = {};
                    r.items.forEach(function (i) { seen[i.kind + i.id] = true; });
                    r2.items.forEach(function (i) { if (!seen[i.kind + i.id]) { r.items.push(i); } });
                    more(r2.next);
                });
            })(r.next);
        });
    }
    if (what.type === 'playlist') { browse('VL' + what.id); return; }
    if (what.id) { browse(what.id, VIDEOS_TAB); return; }
    innertube('navigation/resolve_url', { url: what.url }, function (err, j) {   // @handle, /c/, /user/ -> UC…
        var id = j && j.endpoint && j.endpoint.browseEndpoint && j.endpoint.browseEndpoint.browseId;
        if (err || !/^UC[A-Za-z0-9_-]{22}$/.test(id || '')) { cb(err || new Error('channel not found')); return; }
        browse(id, VIDEOS_TAB);
    });
}
// Limited like the playback lookups (a page on the TV can reach this port), and kept for
// 10 minutes (Home, Discover and a channel's page ask for the same things).
function limitedList(o, cb) {
    var key = JSON.stringify([o.src, o.kind, o.sort, o.q, o.page, !!o.meta, !!o.orig]), now = Date.now(), hit = _listCache[key];
    if (hit && now < hit.exp) { cb(null, hit.v); return; }
    _listRecent = _listRecent.filter(function (t) { return now - t < 60000; });
    if (_listRecent.length >= LIST_MAX_PER_MINUTE) { cb(Object.assign(new Error('too many lookups, try again in a minute'), { status: 429 })); return; }
    _listRecent.push(now);
    ytList(o, function (err, v) {
        if (!err) {
            var keys = Object.keys(_listCache);
            keys.forEach(function (k) { if (_listCache[k].exp <= now) { delete _listCache[k]; } });
            keys = Object.keys(_listCache);
            if (keys.length >= LIST_CACHE_MAX) { delete _listCache[keys[0]]; }
            _listCache[key] = { v: v, exp: Date.now() + LIST_TTL_MS };
        }
        cb(err, v);
    });
}

// ---- Your YouTube account (/ytacct, a POST: StremioK only, its token or the guide ticket) ----
// Signing in as YouTube's own TV app does: a code shown on the TV, entered at google.com/device
// on a phone. No key of StremioK's: the TV app's client id and secret are read from its page
// (youtube.com/tv, its base script), as SmartTube does. What it's for: your Subscriptions feed,
// your subscribed channels and your lists (private ones too), read as YouTube's TV app reads
// them. Not for playing: YouTube refuses the service's player client a signed-in request, and
// the clients that take one give no links it can play (see YouTube page -> HLS master above).
// The app keeps the sign-in (its refresh token) and sends it in the body with each ask; the
// service keeps only short-lived access tokens, in memory, by a hash of it. Asked as JSON:
//   { op: 'start' }                     -> { code, url, device, interval, expires }
//   { op: 'poll', device }              -> { pending: true } | { refresh, name, email } | { why }
//   { op: 'feed', refresh, list?, page? } -> { items, next } (list: a list's id; none: Subscriptions)
//   { op: 'mine', refresh }             -> { channels: [items], lists: [items, private: true where so] }
//   { op: 'out', refresh }              -> { ok: true } (the sign-in withdrawn at Google)
// A sign-in YouTube no longer takes (withdrawn, password changed): { why, signedOut: true }.
var YTA_UA = 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version';
var YTA_BODY_MAX = 8192, YTA_MAX_PER_MINUTE = 60, YTA_CLIENT_TTL_MS = 6 * 3600 * 1000, YTA_PAGES = 5;
var _ytaClient = null, _ytaClientWait = null, _ytaAccess = {}, _ytaRecent = [];
function ytaHost(h) { return youtubeHost(h); }
ytaHost.keepError = true;
function ytaRevokeHost(h) { return h === 'oauth2.googleapis.com'; }
// The TV app's client: { id, secret, ver } (its page and base script, kept YTA_CLIENT_TTL_MS).
function ytaClient(cb) {
    if (_ytaClient && Date.now() < _ytaClient.exp) { cb(null, _ytaClient); return; }
    if (_ytaClientWait) { _ytaClientWait.push(cb); return; }
    _ytaClientWait = [cb];
    function done(err, c) { var w = _ytaClientWait; _ytaClientWait = null; if (c) { _ytaClient = c; } w.forEach(function (f) { f(err, c); }); }
    httpReq('GET', 'https://www.youtube.com/tv', { 'User-Agent': YTA_UA, 'Accept-Language': 'en-US' }, null, function (err, sc, page) {
        if (err || !page) { done(err || new Error('no answer from youtube.com/tv')); return; }
        var ver = /"INNERTUBE_CLIENT_VERSION":"([^"]{1,80})"/.exec(page), base = /<script id="base-js" src="(\/[^"]{1,500})"/.exec(page);
        if (!base) { done(new Error('youtube.com/tv changed: no base script')); return; }
        httpReq('GET', 'https://www.youtube.com' + base[1], { 'User-Agent': YTA_UA }, null, function (e2, sc2, js) {
            var m = js && /clientId:"([0-9A-Za-z_-]{1,120}\.apps\.googleusercontent\.com)",[^"]{0,80}?:"([0-9A-Za-z_-]{8,80})"/.exec(js);
            if (e2 || !m) { done(e2 || new Error('youtube.com/tv changed: no client id')); return; }
            done(null, { id: m[1], secret: m[2], ver: ver ? ver[1].replace(/-.*$/, '') : '7.20261216.16.00', exp: Date.now() + YTA_CLIENT_TTL_MS });
        }, youtubeHost);
    }, youtubeHost);
}
// A POST to youtube.com with JSON: cb(err, json). A 4xx with JSON (Google's sign-in) is an answer.
function ytaPost(url, obj, headers, cb) {
    var payload = JSON.stringify(obj), h = { 'Content-Type': 'application/json', 'User-Agent': YTA_UA, 'Content-Length': Buffer.byteLength(payload) };
    Object.keys(headers || {}).forEach(function (k) { h[k] = headers[k]; });
    return httpReq('POST', url, h, payload, function (err, sc, text) {
        var j = null;
        try { j = JSON.parse((err ? err.body : text) || ''); } catch (e) { j = null; }
        if (err && !(j && j.error)) { cb(err); return; }
        if (!j) { cb(new Error('not JSON')); return; }
        cb(null, j);
    }, ytaHost);
}
function ytaKey(refresh) { return crypto.createHash('sha256').update(String(refresh)).digest('hex').slice(0, 32); }
function ytaSignedOut(why) { return Object.assign(new Error(why || 'YouTube no longer takes this sign-in'), { status: 401, signedOut: true }); }
// An access token for a sign-in (kept until a minute before it runs out): cb(err, token, client).
function ytaToken(refresh, cb) {
    var k = ytaKey(refresh), hit = _ytaAccess[k];
    ytaClient(function (err, c) {
        if (err) { cb(err); return; }
        if (hit && Date.now() < hit.exp) { cb(null, hit.token, c); return; }
        ytaPost('https://www.youtube.com/o/oauth2/token', { client_id: c.id, client_secret: c.secret, refresh_token: refresh, grant_type: 'refresh_token' }, null, function (e2, j) {
            if (e2) { cb(e2); return; }
            if (j.error) { cb(j.error === 'invalid_grant' || j.error === 'unauthorized_client' ? ytaSignedOut() : new Error('YouTube: ' + j.error)); return; }
            if (!j.access_token) { cb(new Error('YouTube gave no access')); return; }
            var keys = Object.keys(_ytaAccess);
            if (keys.length > 20) { keys.forEach(function (x) { if (_ytaAccess[x].exp < Date.now()) { delete _ytaAccess[x]; } }); }
            _ytaAccess[k] = { token: j.access_token, exp: Date.now() + Math.max(60, (+j.expires_in || 3600) - 60) * 1000 };
            cb(null, j.access_token, c);
        });
    });
}
// YouTube's TV app's InnerTube, signed in: cb(err, json).
function ytaInner(refresh, endpoint, body, cb) {
    ytaToken(refresh, function (err, token, c) {
        if (err) { cb(err); return; }
        body.context = { client: { clientName: 'TVHTML5', clientVersion: c.ver, hl: 'en', gl: 'US' } };
        ytaPost('https://www.youtube.com/youtubei/v1/' + endpoint + '?prettyPrint=false', body, {
            Authorization: 'Bearer ' + token, 'X-YouTube-Client-Name': '7', 'X-YouTube-Client-Version': c.ver
        }, function (e2, j) {
            if (e2) { if (/HTTP 401/.test(e2.message)) { delete _ytaAccess[ytaKey(refresh)]; } cb(e2); return; }
            if (j.error) { cb(j.error.code === 401 ? ytaSignedOut() : new Error('YouTube: ' + ((j.error && j.error.message) || 'refused'))); return; }
            cb(null, j);
        });
    });
}
// The TV app's tiles in an answer, in order, as /ytlist's items (video / channel / playlist; a
// list says private: true when it is), and the next page's token: the list's own (its section
// list's or grid's), else any.
function tvItems(j) {
    var items = [], seen = {}, next = '', anyNext = '';
    function pieces(m) {
        var out = [];
        ((m && m.lines) || []).forEach(function (l) {
            ((l.lineRenderer && l.lineRenderer.items) || []).forEach(function (i) {
                String(textOf(i.lineItemRenderer && i.lineItemRenderer.text) || '').split('\u2022').forEach(function (t) { t = t.trim(); if (t) { out.push(t); } });
            });
        });
        return out;
    }
    function tile(t) {
        var m = t.metadata && t.metadata.tileMetadataRenderer, sel = t.onSelectCommand || {}, head = t.header && t.header.tileHeaderRenderer;
        var title = textOf(m && m.title).slice(0, 300), ps = pieces(m), over = JSON.stringify((head && head.thumbnailOverlays) || []);
        var by = '', views = '', ago = '', priv = false, live = /"style":"LIVE"|BADGE_STYLE_TYPE_LIVE/.test(over), len = '';
        ps.forEach(function (x) {
            if (/^Private$/i.test(x)) { priv = true; } else if (/\bago$|^Updated\b/i.test(x)) { ago = x; } else if (/(views?|watching)$/i.test(x)) { views = x; if (/watching$/i.test(x)) { live = true; } } else if (!by) { by = x; }
        });
        ((head && head.thumbnailOverlays) || []).forEach(function (o) { var ts = o && o.thumbnailOverlayTimeStatusRenderer; if (ts && !len) { len = String(textOf(ts.text) || '').trim().slice(0, 20); } });
        var thumb = bigThumb(head && head.thumbnail && head.thumbnail.thumbnails);
        if (t.contentType === 'TILE_CONTENT_TYPE_VIDEO' && sel.watchEndpoint && VIDEO_ID.test(sel.watchEndpoint.videoId || '')) {
            var v = { kind: 'video', id: sel.watchEndpoint.videoId, title: title, thumb: videoThumb(sel.watchEndpoint.videoId), by: by.slice(0, 120), length: /^\d/.test(len) ? len : '', ago: ago, views: views };
            if (live) { v.live = true; }
            return v;
        }
        var b = sel.browseEndpoint && String(sel.browseEndpoint.browseId || '');
        if (t.contentType === 'TILE_CONTENT_TYPE_CHANNEL' && /^UC[A-Za-z0-9_-]{22}$/.test(b)) {
            return { kind: 'channel', id: b, title: title.slice(0, 200), thumb: thumb, by: ps.join('   \u00b7   ').slice(0, 160) };
        }
        if (t.contentType === 'TILE_CONTENT_TYPE_PLAYLIST' && /^VL[A-Za-z0-9_-]{2,64}$/.test(b)) {
            var pl = { kind: 'playlist', id: b.slice(2), title: title.slice(0, 200), thumb: thumb, by: by.slice(0, 120), views: /videos?$/i.test(len) ? len : '' };
            if (priv || /^(WL|LL)$/.test(pl.id)) { pl.private = true; }
            return pl;
        }
        return null;
    }
    function walk(o, depth, owner) {
        if (!o || typeof o !== 'object' || depth > 60) { return; }
        if (o.tileRenderer) {
            var it = tile(o.tileRenderer);
            if (it && !seen[it.kind + it.id]) { seen[it.kind + it.id] = true; items.push(it); }
            return;
        }
        var tok = (o.nextContinuationData && o.nextContinuationData.continuation) || (o.continuationCommand && o.continuationCommand.token) || '';
        if (typeof tok === 'string' && tok) { if (/^(sectionListRenderer|gridRenderer|sectionListContinuation|gridContinuation)$/.test(owner || '') && !next) { next = tok; } else if (!anyNext) { anyNext = tok; } }
        for (var k in o) {
            if (!Object.prototype.hasOwnProperty.call(o, k)) { continue; }
            var own = /^(sectionListRenderer|gridRenderer|sectionListContinuation|gridContinuation)$/.test(k) ? k : (k === 'continuations' || k === 'continuation' || /^\d+$/.test(k) || k === 'nextContinuationData' ? owner : '');
            walk(o[k], depth + 1, own);
        }
    }
    walk(j, 0, '');
    return { items: items, next: next || anyNext };
}
// One page of a feed: the first (browseId) or the next (its token).
function ytaPage(refresh, browseId, page, cb) {
    ytaInner(refresh, 'browse', page ? { continuation: page } : { browseId: browseId }, function (err, j) {
        if (err) { cb(err); return; }
        var r = tvItems(j);
        cb(null, { items: r.items.slice(0, 200), next: r.next && r.next !== page ? r.next : '' });
    });
}
// Every page of a feed (YTA_PAGES at most): cb(err, items).
function ytaAll(refresh, browseId, kind, cb) {
    var all = [], seen = {};
    (function more(page, n) {
        ytaPage(refresh, browseId, page, function (err, r) {
            if (err) { if (n) { cb(null, all); } else { cb(err); } return; }
            r.items.forEach(function (it) { if (it.kind === kind && !seen[it.id]) { seen[it.id] = true; all.push(it); } });
            if (r.next && n + 1 < YTA_PAGES && all.length < 400) { more(r.next, n + 1); } else { cb(null, all); }
        });
    })('', 0);
}
function ytaDevice() { var h = crypto.randomBytes(16).toString('hex'); return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), h.slice(16, 20), h.slice(20)].join('-'); }
// The TV's YouTube app on a video: through the TV's own DIAL server (what a phone's cast button
// talks to), POST "v=<id>" to its YouTube. Asked from here, not from StremioK's page: the DIAL
// server refuses a web page's request (it carries an Origin: HTTP 403, 2017 TV 2026-12-18).
// Only that one address, only an 11-character video id: nothing else can be sent through it.
// A YouTube already running (in the background) is closed first: brought to the front, it asks
// which profile and drops the video; started afresh, it plays it once a profile is picked.
function ytAppOpen(res, vid) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) { send(res, 400, 'text/plain', 'bad video id'); return; }
    var body = 'v=' + vid, done = false;
    function end(code, text) { if (done) { return; } done = true; send(res, code, 'text/plain', text); }
    function dial(method, path, data, cb) {
        var rq = http.request({ host: '127.0.0.1', port: 8080, method: method, path: path,
            headers: data ? { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(data) } : {} }, function (r) {
            var t = ''; r.setEncoding('utf8');
            r.on('data', function (c) { if (t.length < 8192) { t += c; } });
            r.on('end', function () { cb(r.statusCode, t); });
        });
        rq.setTimeout(5000, function () { rq.destroy(); cb(0, 'timed out'); });
        rq.on('error', function (e) { cb(0, e.code || e.message); });
        rq.end(data || undefined);
    }
    function state(cb) { dial('GET', '/ws/apps/YouTube', null, function (c, t) { var m = /<state>([^<]*)<\/state>/.exec(t); cb(m ? m[1] : ''); }); }
    function start() {
        dial('POST', '/ws/apps/YouTube', body, function (c, t) { end(c === 200 || c === 201 ? 200 : c ? 502 : 504, 'DIAL ' + (c || t)); });
    }
    state(function (st) {
        if (st !== 'running') { start(); return; }
        dial('DELETE', '/ws/apps/YouTube/run', null, function () {
            var tries = 0;
            (function wait() {
                state(function (s2) {
                    if (s2 !== 'running' || ++tries >= 8) { setTimeout(start, 300); return; }
                    setTimeout(wait, 500);
                });
            })();
        });
    });
}
function ytaControl(req, res, query, body, leaving) {
    function json(o) { send(res, 200, 'application/json', JSON.stringify(o)); }
    function fail(err) {
        if (err && err.signedOut) { json({ why: err.message, signedOut: true }); return; }
        send(res, (err && err.status && err.status < 600) ? err.status : 502, 'text/plain', 'YouTube account: ' + ((err && err.message) || 'failed'));
    }
    var q = null;
    try { q = JSON.parse(body || ''); } catch (e) { q = null; }
    if (!q || typeof q !== 'object') { send(res, 400, 'text/plain', 'bad ask'); return; }
    var now = Date.now();
    _ytaRecent = _ytaRecent.filter(function (t) { return now - t < 60000; });
    if (q.op !== 'poll' && _ytaRecent.length >= YTA_MAX_PER_MINUTE) { send(res, 429, 'text/plain', 'too many, try again in a minute'); return; }
    if (q.op !== 'poll') { _ytaRecent.push(now); }
    var refresh = typeof q.refresh === 'string' && /^[\x21-\x7e]{10,600}$/.test(q.refresh) ? q.refresh : '';
    if (q.op === 'start') {
        ytaClient(function (err, c) {
            if (err) { fail(err); return; }
            leaving.push(ytaPost('https://www.youtube.com/o/oauth2/device/code', { client_id: c.id, scope: 'http://gdata.youtube.com https://www.googleapis.com/auth/youtube-paid-content',
                device_id: ytaDevice(), device_model: 'ytlr::' }, null, function (e2, j) {
                if (e2 || !j || !j.user_code || !j.device_code) { fail(e2 || new Error((j && j.error) || 'no code')); return; }
                json({ code: String(j.user_code).slice(0, 40), url: String(j.verification_url || 'https://www.google.com/device').slice(0, 200), device: String(j.device_code).slice(0, 600),
                    interval: Math.min(30, Math.max(3, +j.interval || 5)), expires: Math.min(3600, +j.expires_in || 1800) });
            }));
        });
        return;
    }
    if (q.op === 'poll') {
        var device = typeof q.device === 'string' && /^[\x21-\x7e]{10,600}$/.test(q.device) ? q.device : '';
        if (!device) { send(res, 400, 'text/plain', 'bad device'); return; }
        ytaClient(function (err, c) {
            if (err) { fail(err); return; }
            leaving.push(ytaPost('https://www.youtube.com/o/oauth2/token', { client_id: c.id, client_secret: c.secret, code: device, grant_type: 'http://oauth.net/grant_type/device/1.0' }, null, function (e2, j) {
                if (e2) { fail(e2); return; }
                if (j.error === 'authorization_pending' || j.error === 'slow_down') { json({ pending: true }); return; }
                if (j.error) { json({ why: j.error === 'access_denied' ? 'denied' : j.error === 'expired_token' ? 'expired' : String(j.error).slice(0, 60) }); return; }
                if (!j.refresh_token || !j.access_token) { json({ why: 'no sign-in given' }); return; }
                _ytaAccess[ytaKey(j.refresh_token)] = { token: j.access_token, exp: Date.now() + Math.max(60, (+j.expires_in || 3600) - 60) * 1000 };
                ytaInner(j.refresh_token, 'account/accounts_list', {}, function (e3, a) {   // (whose account: its name and address, shown in Settings)
                    var s = a ? JSON.stringify(a) : '', name = '', email = '';
                    s.replace(/"accountName":\{(?:"simpleText":"([^"]{1,100})"|"runs":\[\{"text":"([^"]{1,100})")/, function (all, x, y) { name = x || y || ''; return all; });
                    s.replace(/"accountByline":\{(?:"simpleText":"([^"]{1,100})"|"runs":\[\{"text":"([^"]{1,100})")/, function (all, x, y) { email = x || y || ''; return all; });
                    json({ refresh: j.refresh_token, name: name, email: email });
                });
            }));
        });
        return;
    }
    if (!refresh) { send(res, 400, 'text/plain', 'not signed in'); return; }
    if (q.op === 'feed') {
        var list = typeof q.list === 'string' && /^(WL|LL|[A-Za-z0-9_-]{10,64})$/.test(q.list) ? q.list : '';
        var page = typeof q.page === 'string' && /^[A-Za-z0-9_%=-]{4,2000}$/.test(q.page) ? q.page : '';
        if (q.list && !list) { send(res, 400, 'text/plain', 'bad list'); return; }
        ytaPage(refresh, list ? 'VL' + list : 'FEsubscriptions', page, function (err, r) { if (err) { fail(err); return; } json(r); });
        return;
    }
    if (q.op === 'mine') {
        ytaAll(refresh, 'FEchannels', 'channel', function (err, channels) {
            if (err) { fail(err); return; }
            ytaAll(refresh, 'FEplaylist_aggregation', 'playlist', function (e2, lists) { if (e2) { fail(e2); return; } json({ channels: channels, lists: lists }); });
        });
        return;
    }
    if (q.op === 'out') {   // (withdrawn at Google; whatever it answers, the app forgets the sign-in)
        delete _ytaAccess[ytaKey(refresh)];
        leaving.push(httpReq('POST', 'https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(refresh), { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': 0 }, '', function () { json({ ok: true }); }, ytaRevokeHost));
        return;
    }
    send(res, 400, 'text/plain', 'bad ask');
}

// ---- SponsorBlock and DeArrow (sponsor.ajay.app): sections of a video its viewers marked
// (sponsor, self-promotion…), and titles / thumbnails they wrote to replace clickbait. No key,
// no account. The video you play is asked for by the first 4 characters of its id's SHA-256
// (as their browser extensions do): the answer covers every video sharing them, so the server
// isn't told which one. Lists (/ytlist &brand=1) ask per video: what a channel lists, not what
// you watch.
var SB_API = 'https://sponsor.ajay.app/api/';
var SB_CATEGORIES = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic', 'filler', 'poi_highlight', 'exclusive_access'];
var SB_ACTIONS = ['skip', 'poi', 'full'];
var SB_MAX_PER_MINUTE = 300, SB_TTL_MS = 60 * 60 * 1000, SB_CACHE_MAX = 2000, BRAND_BUDGET_MS = 4000, BRAND_PARALLEL = 8;
var _sbCache = {}, _sbCount = 0, _sbRecent = [];
function sbHost(h) { return h === 'sponsor.ajay.app'; }
function sbCached(key) { var h = _sbCache[key]; return h && Date.now() < h.exp ? h.v : undefined; }
function sbKeep(key, v) {
    if (!_sbCache[key]) { _sbCount++; }
    _sbCache[key] = { v: v, exp: Date.now() + SB_TTL_MS };
    if (_sbCount > SB_CACHE_MAX) {   // (the oldest half goes)
        var keys = Object.keys(_sbCache);
        keys.slice(0, keys.length >> 1).forEach(function (k) { delete _sbCache[k]; });
        _sbCount = Object.keys(_sbCache).length;
    }
}
// GET sponsor.ajay.app/api/<path>: cb(err, json); "nothing there" (404) is null, not an error.
function sbJSON(path, cb) {
    var now = Date.now();
    _sbRecent = _sbRecent.filter(function (t) { return now - t < 60000; });
    if (_sbRecent.length >= SB_MAX_PER_MINUTE) { cb(Object.assign(new Error('too many lookups, try again in a minute'), { status: 429 })); return; }
    _sbRecent.push(now);
    httpReq('GET', SB_API + path, { 'User-Agent': 'StremioK' }, null, function (err, sc, text) {
        if (err) { cb(/HTTP 404/.test(err.message) ? null : err, null); return; }
        var j;
        try { j = JSON.parse(text); } catch (e) { cb(new Error('not JSON')); return; }
        cb(null, j);
    }, sbHost);
}
function hashPrefix(id) { return crypto.createHash('sha256').update(id).digest('hex').slice(0, 4); }
function cleanTitle(t) { return ('' + t).replace(/(^|\s)>(?=\S)/g, '$1').trim().slice(0, 300); }   // (">" marks a word not to re-case)
// DeArrow's pick for a video: the top title / thumbnail its voters stand by (not the original).
function pickBrand(b) {
    var out = {};
    if (!b || typeof b !== 'object') { return out; }
    function good(x) { return x && !x.original && (x.locked || (+x.votes || 0) >= 0); }
    var t = (Array.isArray(b.titles) ? b.titles : []).filter(function (x) { return good(x) && typeof x.title === 'string' && x.title.trim(); })[0];
    var th = (Array.isArray(b.thumbnails) ? b.thumbnails : []).filter(function (x) { return good(x) && typeof x.timestamp === 'number' && x.timestamp >= 0; })[0];
    if (t) { out.title = cleanTitle(t.title); }
    if (th) { out.thumbAt = Math.round(th.timestamp * 1000) / 1000; }
    return out;
}
function sbSegments(list, id) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (v) {
        if (!v || v.videoID !== id) { return; }
        (v.segments || []).forEach(function (x) {
            var seg = x && x.segment, a = seg && +seg[0], b = seg && +seg[1];
            if (!seg || SB_CATEGORIES.indexOf(x.category) === -1 || SB_ACTIONS.indexOf(x.actionType) === -1 || !(a >= 0) || !(b >= a)) { return; }
            out.push({ cat: x.category, action: x.actionType, start: Math.round(a * 10) / 10, end: Math.round(b * 10) / 10 });
        });
    });
    out.sort(function (x, y) { return x.start - y.start; });
    return out.slice(0, 100);
}
// The video you play: its marked sections and its DeArrow title / thumbnail.
function sbVideo(id, cb) {
    var hit = sbCached('v:' + id);
    if (hit) { cb(null, hit); return; }
    var prefix = hashPrefix(id), left = 2, out = { segments: [], brand: {} }, failed = null;
    function done(err) {
        if (err) { failed = err; }
        if (--left) { return; }
        if (failed && !out.segments.length && !out.brand.title) { cb(failed); return; }
        if (!failed) { sbKeep('v:' + id, out); }
        cb(null, out);
    }
    sbJSON('skipSegments/' + prefix + '?categories=' + encodeURIComponent(JSON.stringify(SB_CATEGORIES)) + '&actionTypes=' + encodeURIComponent(JSON.stringify(SB_ACTIONS)), function (err, j) {
        if (!err) { out.segments = sbSegments(j, id); }
        done(err);
    });
    sbJSON('branding/' + prefix, function (err, j) {
        if (!err && j && typeof j === 'object') { out.brand = pickBrand(j[id]); sbKeep('b:' + id, out.brand); }
        done(err);
    });
}
// DeArrow for a list's videos: { id: { title, thumbAt } }, what's in by BRAND_BUDGET_MS (the
// rest without; they're kept for next time).
function brandMany(ids, cb) {
    cb = once(cb);
    var out = {}, todo = [], running = 0;
    ids.forEach(function (id) {
        var hit = sbCached('b:' + id);
        if (hit) { out[id] = hit; } else if (todo.indexOf(id) === -1) { todo.push(id); }
    });
    if (!todo.length) { cb(out); return; }
    var timer = setTimeout(function () { cb(out); }, BRAND_BUDGET_MS);
    function next() {
        if (!todo.length) { if (!running) { clearTimeout(timer); cb(out); } return; }
        var id = todo.shift();
        running++;
        sbJSON('branding?videoID=' + id, function (err, j) {
            running--;
            if (!err) { out[id] = pickBrand(j); sbKeep('b:' + id, out[id]); }
            next();
        });
    }
    for (var i = 0; i < BRAND_PARALLEL; i++) { next(); }
}

// ---- USB drives (the Local tab) ----
// Folders and files on the TV's USB mounts only (/opt/media/<drive>/…). Who may ask (see
// fsAllowed): StremioK itself — a request that names this service by its local address (a
// web page's DNS-rebound request names its own domain), carries no Origin (StremioK's pages
// send none; a web page's always does) and the token the service keeps in StremioK's private
// folder, which no web page or other app can read. Answers carry no CORS header. Links are
// never followed, nor out of the drive asked about; the work is bounded: FS_PARALLEL file
// lookups at a time for the whole service, FS_LISTS_MAX listings at once, one drive walk.
var FS_LIST_MAX = 2000, FS_PARALLEL = 12, FS_LISTS_MAX = 4;
var VIDEO_EXT = /\.(mkv|mp4|m4v|avi|ts|m2ts|mts|mov|webm|wmv|mpe?g|flv|3gp|ogv|vob)$/i;
var SUB_EXT = /\.(srt|vtt|ass|ssa|smi|sub|txt)$/i;
// A drive's walk lists videos and subtitles; a .sub or .txt only when named like a video in its
// folder (Film.txt for Film.mkv: not every readme), as the app takes them (local.js' sidecars).
var WEAK_SUB_EXT = /\.(sub|txt)$/i;
function walkWants(n, siblings) {
    if (VIDEO_EXT.test(n)) { return true; }
    if (!SUB_EXT.test(n)) { return false; }
    if (!WEAK_SUB_EXT.test(n)) { return true; }
    var low = n.toLowerCase();
    return siblings.some(function (v) { return VIDEO_EXT.test(v) && low.indexOf(v.replace(/\.[^.]+$/, '').toLowerCase()) === 0; });
}
var HIDDEN_NAME = /^(\.|\$RECYCLE\.BIN$|System Volume Information$)/i;
function fsDirOk(p) {
    if (typeof p !== 'string' || p.length > 1024 || p.indexOf('\0') !== -1) { return false; }
    if (!/^\/opt\/media\/[^\/]+(\/|$)/.test(p)) { return false; }
    return !p.split('/').some(function (seg) { return seg === '..' || seg === '.'; });
}
function mountOf(p) { var m = /^\/opt\/media\/[^\/]+/.exec(p); return m ? m[0] : ''; }
function inside(p, root) { return p === root || p.indexOf(root + '/') === 0; }

// The token (see fsAllowed): kept in StremioK's private folder (the app reads it there as
// wgt-private), the same one across restarts. Where it can't be kept (TizenBrew runs this
// file inside its own package), the USB endpoints stay closed.
var TOKEN_FILE = 'stremiok-service-token';
// Next to where it runs (…/<package>/res/wgt/service: …/<package>/data) when that folder is
// there; a TV that runs it from its read-only install area (Tizen 6: /opt/usr/apps/<package>/…)
// keeps the app's data under apps_rw instead (/opt/usr/home/owner/apps_rw/<package>/data).
var _tokenDir;
// The app's own folders, in order: the package's data folder, the TV's writable one for that
// package, then the default package's (none under TizenBrew).
function appDirs() {
    var tries = [];
    // (the Android app's own folder, which it hands over: android/app/…/NodeService.java)
    if (typeof process !== 'undefined' && process.env && process.env.STREMIOK_DATA) { tries.push(process.env.STREMIOK_DATA); }
    if (typeof __filename === 'string') {
        var i = __filename.indexOf('/res/wgt/');
        if (i !== -1) {
            var base = __filename.slice(0, i), pkg = base.split('/').pop();
            tries.push(base + '/data');
            if (/^[\w.-]{1,64}$/.test(pkg)) { tries.push('/opt/usr/home/owner/apps_rw/' + pkg + '/data'); }
        }
    }
    if (!UNDER_TIZENBREW) { tries.push('/opt/usr/home/owner/apps_rw/StremioK01/data'); }
    return tries;
}
function tokenDir() {
    if (_tokenDir !== undefined) { return _tokenDir; }
    var fs = require('fs'), tries = appDirs();
    _tokenDir = tries[0] || null;
    for (var k = 0; k < tries.length; k++) {
        try { if (fs.statSync(tries[k]).isDirectory()) { _tokenDir = tries[k]; break; } } catch (e) {}
    }
    return _tokenDir;
}
// Where saved copies go (playlists, guides, Xtream lists): the first of these folders a file can
// really be written in, tried once: tokenDir's, the app's other folders (the package's data folder
// exists but is read-only on a 2024 TV, Tizen 9), then a folder in the system's temporary one
// (emptied on a restart: copies read again). null: none, nothing saved. (From ediziks' fork, #29.)
var _saveDir;
function saveDirFrom(list, fs) {
    for (var i = 0; i < list.length; i++) {
        var d = list[i], probe = d && d + '/.stremiok-write-test';
        if (!d) { continue; }
        try {
            try { fs.mkdirSync(d, 448); } catch (e0) {}   // (0700; it may be there already)
            fs.writeFileSync(probe, 'ok', { mode: 384 });
            try { fs.unlinkSync(probe); } catch (e1) {}   // (written: that's what counts)
            return d;
        } catch (e) {}
    }
    return null;
}
function saveDir() {
    if (_saveDir !== undefined) { return _saveDir; }
    var os = null;
    try { os = require('os'); } catch (e) {}
    var list = [tokenDir()].concat(appDirs());   // (tokenDir's first; each tried once at most)
    if (os && os.tmpdir) { list.push(os.tmpdir() + '/stremiok-' + (UNDER_TIZENBREW ? 'tb' : 'app')); }
    _saveDir = saveDirFrom(list, require('fs'));
    log('Saved copies: ' + (_saveDir || 'nowhere (no folder could be written)'));
    return _saveDir;
}
var _fsToken = null;
// Whether the service can keep files: { dir, ok, code } — saveDir's folder; none: why not, asked
// of the system about tokenDir's (for Diagnostics: a folder that isn't there, or isn't this process's).
function dirCheck() {
    var saved = saveDir();
    if (saved) { return { dir: saved, ok: true }; }   // (where saved copies go: the first folder written to, see saveDir)
    var fs = require('fs'), dir = tokenDir(), W = (fs.constants && fs.constants.W_OK) || fs.W_OK || 2;
    if (!dir) { return { dir: null, ok: false, code: 'none' }; }
    try { fs.accessSync(dir, W); return { dir: dir, ok: true }; }
    catch (e) {
        var ex = null;
        try { ex = fs.statSync(dir); } catch (e2) {}
        return { dir: dir, ok: false, code: e.code || e.message, exists: !!ex, mode: ex ? (ex.mode & 511).toString(8) : null, uid: ex ? ex.uid : null, me: typeof process.getuid === 'function' ? process.getuid() : null, file: __filename };
    }
}
(function () {
    try {
        var fs = require('fs'), dir = tokenDir();
        if (!dir) { log('USB endpoints closed: nowhere private to keep their token'); return; }
        var p = dir + '/' + TOKEN_FILE, t = '';
        try { t = String(fs.readFileSync(p, 'utf8')).trim(); } catch (e) {}
        if (!/^[0-9a-f]{48}$/.test(t)) {
            t = crypto.randomBytes(24).toString('hex');
            fs.writeFileSync(p, t, { mode: 384 });   // (0600: StremioK only)
        }
        _fsToken = t;
    } catch (e) {
        // (the sideloaded app where its folder can't be written: a token kept in memory, which the
        // app can't read either, so it uses its header — see fsAllowed)
        _fsToken = UNDER_TIZENBREW ? null : crypto.randomBytes(24).toString('hex');
        log('USB token not kept (' + (e && (e.code || e.message)) + ')' + (_fsToken ? ': StremioK\'s header instead' : ': USB endpoints closed'));
    }
})();
function sameToken(a, b) {   // (in constant time)
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) { return false; }
    var d = 0;
    for (var i = 0; i < a.length; i++) { d |= a.charCodeAt(i) ^ b.charCodeAt(i); }
    return d === 0;
}
var TIZENBREW_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost):8081$/;
// Who the service answers (everything but /health): a request that names it by its local
// address (a web page's DNS-rebound request names its own domain) and carries no Origin
// (StremioK's pages and the TV's player send none; a web page's request always does), or,
// under TizenBrew, comes from TizenBrew's own pages. null when allowed, else why not.
function callerProblem(req) {
    var host = String((req.headers && req.headers.host) || '').toLowerCase();
    if (host !== '127.0.0.1:' + PORT && host !== 'localhost:' + PORT) { return 'host'; }
    var origin = req.headers.origin;
    if (origin !== undefined && !(UNDER_TIZENBREW && TIZENBREW_ORIGIN.test(origin))) { return 'origin'; }
    return null;
}
function hasToken(query) {
    var m = /(?:^|&)token=([0-9a-f]{1,64})(?:&|$)/.exec(query || '');
    return !!(m && _fsToken && sameToken(m[1], _fsToken));
}
// null when allowed, else why not
function fsAllowed(req, query) {
    var why = callerProblem(req);
    if (why) { return why; }
    if (!_fsToken) { return 'closed'; }
    // the token; or, where the app can't read it (Tizen 6: the service's folder isn't the
    // app's), its X-StremioK header, which a web page can't send without a pre-check (refused)
    if (!hasToken(query) && !(req.headers && req.headers['x-stremiok'])) { return 'token'; }
    return null;
}

// File lookups, a few at a time for the whole service (a big folder or drive can't flood it).
var _fsActive = 0, _fsQueue = [];
function fsOp(fn) { _fsQueue.push(fn); fsPump(); }
function fsPump() {
    while (_fsActive < FS_PARALLEL && _fsQueue.length) {
        _fsActive++;
        (function (fn) {
            var released = false;
            function done() { if (released) { return; } released = true; _fsActive--; setTimeout(fsPump, 0); }
            try { fn(done); } catch (e) { done(); }
        })(_fsQueue.shift());
    }
}
function pReaddir(fs, p, cb) { fsOp(function (done) { fs.readdir(p, function (e, n) { done(); cb(e, n); }); }); }
function pLstat(fs, p, cb) { fsOp(function (done) { fs.lstat(p, function (e, st) { done(); cb(e, st); }); }); }
function errStatus(e) { return e.code === 'ENOENT' ? 404 : e.code === 'EACCES' || e.code === 'EPERM' ? 403 : 500; }

// Where a path really is (links resolved), refused unless it's still inside the drive it
// was asked under (that drive's own real place: a link to another drive, or out of
// /opt/media, isn't followed).
function fsRealOk(p, cb) {
    var fs = require('fs');
    fs.realpath(mountOf(p), function (e0, realMount) {
        if (e0) { cb({ status: errStatus(e0), message: e0.code || e0.message }); return; }
        fs.realpath(p, function (err, real) {
            if (err) { cb({ status: errStatus(err), message: err.code || err.message }); return; }
            if (!inside(real, realMount)) { cb({ status: 403, message: 'outside the USB drive' }); return; }
            cb(null, real);
        });
    });
}

// A folder: each entry looked at on its own (Tizen 3's own listing fails a whole folder over
// one it can't look at); the ones that can't be, and links (not followed), named.
var _lists = 0;
function fsList(dir, cb) {
    cb = once(cb);
    var fs;
    try { fs = require('fs'); } catch (e) { cb({ status: 501, message: 'no file access here' }); return; }
    if (_lists >= FS_LISTS_MAX) { cb({ status: 503, message: 'busy' }); return; }
    _lists++;
    var finish = once(function (err, val) { _lists--; cb(err, val); });
    fsRealOk(dir, function (err, real) {
        if (err) { finish(err); return; }
        pReaddir(fs, real, function (e, names) {
            if (e || !names) { finish({ status: e ? errStatus(e) : 500, message: e ? (e.code || e.message) : 'unreadable' }); return; }
            var total = names.length, out = [], bad = [];
            names = names.slice(0, FS_LIST_MAX);
            var left = names.length;
            if (!left) { finish(null, { entries: [], bad: [], total: total }); return; }
            names.forEach(function (n) {
                pLstat(fs, real + '/' + n, function (e2, st) {
                    try {
                        if (e2 || !st) { bad.push({ name: n, err: (e2 && (e2.code || e2.message)) || 'unreadable' }); }
                        else if (st.isSymbolicLink()) { bad.push({ name: n, err: 'a link (not followed)' }); }
                        else { out.push({ name: n, dir: st.isDirectory(), size: st.isFile() ? st.size : 0 }); }
                    } catch (x) { bad.push({ name: n, err: 'unreadable' }); }
                    if (--left === 0) { finish(null, { entries: out, bad: bad, total: total }); }
                });
            });
        });
    });
}

// The video and subtitle files under a drive's folder (its index): two folders at a time,
// their entries through the shared lookups, links not followed; at most FS_WALK_DIRS
// folders / FS_WALK_FILES files / FS_WALK_DEPTH deep, and nothing new started after
// FS_WALK_MS. One walk at a time: the same drive asked again shares it, another waits.
var FS_WALK_DIRS = 5000, FS_WALK_FILES = 20000, FS_WALK_DEPTH = 12, FS_WALK_MS = 90000;
// Everyone who asked gone (StremioK stopped indexing: its request closed), the walk stops too
// (fsWalkLeave): nothing new is looked at.
var _walk = null;   // { root, cbs, cancelled }
function fsWalk(root, cb) {
    cb = once(cb);
    var fs;
    try { fs = require('fs'); } catch (e) { cb({ status: 501, message: 'no file access here' }); return; }
    if (_walk) {
        if (_walk.root === root && !_walk.cancelled) { _walk.cbs.push(cb); return cb; }
        cb({ status: 503, message: 'busy: another drive is being indexed' });
        return cb;
    }
    var w = _walk = { root: root, cbs: [cb], cancelled: false };
    function finish(err, val) { if (_walk === w) { _walk = null; } var cbs = w.cbs; w.cbs = []; cbs.forEach(function (f) { f(err, val); }); }
    fsRealOk(root, function (err, base) {
        if (err) { finish(err); return; }
        var files = [], queue = [{ rel: '', depth: 0 }], dirs = 0, running = 0, truncated = false, deadline = Date.now() + FS_WALK_MS;
        function over() {
            if (w.cancelled) { return true; }
            if (Date.now() > deadline || dirs >= FS_WALK_DIRS || files.length >= FS_WALK_FILES) { truncated = true; return true; }
            return false;
        }
        function next() {
            while (running < 2 && queue.length && !over()) { readOne(queue.shift()); }
            if (queue.length && over()) { queue = []; }
            if (!running && !queue.length) { finish(null, { files: files, dirs: dirs, truncated: truncated }); }
        }
        function readOne(d) {
            running++; dirs++;
            var abs = base + (d.rel ? '/' + d.rel : ''), finished = false;
            function dirDone() { if (finished) { return; } finished = true; running--; next(); }
            pReaddir(fs, abs, function (e, names) {
                if (e || !names) { dirDone(); return; }
                names = names.filter(function (n) { return !HIDDEN_NAME.test(n); }).slice(0, FS_LIST_MAX);
                var i = 0, active = 0;
                function step() {
                    while (active < FS_PARALLEL && i < names.length) {
                        if (over()) { i = names.length; break; }   // (past the deadline: nothing new)
                        look(names[i++]);
                    }
                    if (i >= names.length && !active) { dirDone(); }
                }
                function look(n) {
                    active++;
                    var rel = d.rel ? d.rel + '/' + n : n;
                    pLstat(fs, abs + '/' + n, function (e2, st) {
                        active--;
                        try {
                            if (!e2 && st && !st.isSymbolicLink()) {
                                if (st.isDirectory()) { if (d.depth + 1 <= FS_WALK_DEPTH) { queue.push({ rel: rel, depth: d.depth + 1 }); } else { truncated = true; } }
                                else if (walkWants(n, names)) { if (files.length < FS_WALK_FILES) { files.push({ p: rel, size: st.size }); } else { truncated = true; } }   // (one too many: the index says it's incomplete)
                            }
                        } catch (x) {}
                        step();
                    });
                }
                step();
            });
        }
        next();
    });
    return cb;
}
function fsWalkLeave(cb) {
    var w = _walk;
    if (!w) { return; }
    var i = w.cbs.indexOf(cb);
    if (i !== -1) { w.cbs.splice(i, 1); }
    if (!w.cbs.length && !w.cancelled) { w.cancelled = true; _walk = null; log('drive walk stopped: nobody waiting for it'); }
}

// Subtitle text: the file's encoding worked out: a byte-order mark, else UTF-8 when it reads as
// UTF-8, else one of the old Windows ones, told apart by their letters (oldEncoding). Passed on as
// text: the page reads its format (SRT, WebVTT, ASS, SAMI, MicroDVD…: player-subs' parseCues).
var FS_SUB_MAX = 5 * 1024 * 1024;
// Windows-1252 (Western), -1250 (Central European) and -1251 (Cyrillic): bytes 0x80-0xFF.
var CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';   // (0xA0 on: as Latin-1)
var CP1250_HIGH = '€\u0081‚\u0083„…†‡\u0088‰Š‹ŚŤŽŹ\u0090‘’“”•–—\u0098™š›śťžź ˇ˘Ł¤Ą¦§¨©Ş«¬­®Ż°±˛ł´µ¶·¸ąş»Ľ˝ľżŔÁÂĂÄĹĆÇČÉĘËĚÍÎĎĐŃŇÓÔŐÖ×ŘŮÚŰÜÝŢßŕáâăäĺćçčéęëěíîďđńňóôőö÷řůúűüýţ˙';
var CP1251_HIGH = 'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0098™љ›њќћџ ЎўЈ¤Ґ¦§Ё©Є«¬­®Ї°±Ііґµ¶·ё№є»јЅѕї\u0410\u0411\u0412\u0413\u0414\u0415\u0416\u0417\u0418\u0419\u041A\u041B\u041C\u041D\u041E\u041F\u0420\u0421\u0422\u0423\u0424\u0425\u0426\u0427\u0428\u0429\u042A\u042B\u042C\u042D\u042E\u042F\u0430\u0431\u0432\u0433\u0434\u0435\u0436\u0437\u0438\u0439\u043A\u043B\u043C\u043D\u043E\u043F\u0440\u0441\u0442\u0443\u0444\u0445\u0446\u0447\u0448\u0449\u044A\u044B\u044C\u044D\u044E\u044F';
// Windows-1253 (Greek), -1254 (Turkish), -1255 (Hebrew), -1256 (Arabic): bytes 0x80-0xFF.
var CP1253_HIGH = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u0088\u2030\u008A\u2039\u008C\u008D\u008E\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u0098\u2122\u009A\u203A\u009C\u009D\u009E\u009F\u00A0\u0385\u0386\u00A3\u00A4\u00A5\u00A6\u00A7\u00A8\u00A9\u00AA\u00AB\u00AC\u00AD\u00AE\u2015\u00B0\u00B1\u00B2\u00B3\u0384\u00B5\u00B6\u00B7\u0388\u0389\u038A\u00BB\u038C\u00BD\u038E\u038F\u0390\u0391\u0392\u0393\u0394\u0395\u0396\u0397\u0398\u0399\u039A\u039B\u039C\u039D\u039E\u039F\u03A0\u03A1\u00D2\u03A3\u03A4\u03A5\u03A6\u03A7\u03A8\u03A9\u03AA\u03AB\u03AC\u03AD\u03AE\u03AF\u03B0\u03B1\u03B2\u03B3\u03B4\u03B5\u03B6\u03B7\u03B8\u03B9\u03BA\u03BB\u03BC\u03BD\u03BE\u03BF\u03C0\u03C1\u03C2\u03C3\u03C4\u03C5\u03C6\u03C7\u03C8\u03C9\u03CA\u03CB\u03CC\u03CD\u03CE\u00FF';
var CP1254_HIGH = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u008E\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u009E\u0178\u00A0\u00A1\u00A2\u00A3\u00A4\u00A5\u00A6\u00A7\u00A8\u00A9\u00AA\u00AB\u00AC\u00AD\u00AE\u00AF\u00B0\u00B1\u00B2\u00B3\u00B4\u00B5\u00B6\u00B7\u00B8\u00B9\u00BA\u00BB\u00BC\u00BD\u00BE\u00BF\u00C0\u00C1\u00C2\u00C3\u00C4\u00C5\u00C6\u00C7\u00C8\u00C9\u00CA\u00CB\u00CC\u00CD\u00CE\u00CF\u011E\u00D1\u00D2\u00D3\u00D4\u00D5\u00D6\u00D7\u00D8\u00D9\u00DA\u00DB\u00DC\u0130\u015E\u00DF\u00E0\u00E1\u00E2\u00E3\u00E4\u00E5\u00E6\u00E7\u00E8\u00E9\u00EA\u00EB\u00EC\u00ED\u00EE\u00EF\u011F\u00F1\u00F2\u00F3\u00F4\u00F5\u00F6\u00F7\u00F8\u00F9\u00FA\u00FB\u00FC\u0131\u015F\u00FF';
var CP1255_HIGH = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u008A\u2039\u008C\u008D\u008E\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u009A\u203A\u009C\u009D\u009E\u009F\u00A0\u00A1\u00A2\u00A3\u20AA\u00A5\u00A6\u00A7\u00A8\u00A9\u00D7\u00AB\u00AC\u00AD\u00AE\u00AF\u00B0\u00B1\u00B2\u00B3\u00B4\u00B5\u00B6\u00B7\u00B8\u00B9\u00F7\u00BB\u00BC\u00BD\u00BE\u00BF\u05B0\u05B1\u05B2\u05B3\u05B4\u05B5\u05B6\u05B7\u05B8\u05B9\u00CA\u05BB\u05BC\u05BD\u05BE\u05BF\u05C0\u05C1\u05C2\u05C3\u05F0\u05F1\u05F2\u05F3\u05F4\u00D9\u00DA\u00DB\u00DC\u00DD\u00DE\u00DF\u05D0\u05D1\u05D2\u05D3\u05D4\u05D5\u05D6\u05D7\u05D8\u05D9\u05DA\u05DB\u05DC\u05DD\u05DE\u05DF\u05E0\u05E1\u05E2\u05E3\u05E4\u05E5\u05E6\u05E7\u05E8\u05E9\u05EA\u00FB\u00FC\u200E\u200F\u00FF';
var CP1256_HIGH = '\u20AC\u067E\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0679\u2039\u0152\u0686\u0698\u0688\u06AF\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u06A9\u2122\u0691\u203A\u0153\u200C\u200D\u06BA\u00A0\u060C\u00A2\u00A3\u00A4\u00A5\u00A6\u00A7\u00A8\u00A9\u06BE\u00AB\u00AC\u00AD\u00AE\u00AF\u00B0\u00B1\u00B2\u00B3\u00B4\u00B5\u00B6\u00B7\u00B8\u00B9\u061B\u00BB\u00BC\u00BD\u00BE\u061F\u06C1\u0621\u0622\u0623\u0624\u0625\u0626\u0627\u0628\u0629\u062A\u062B\u062C\u062D\u062E\u062F\u0630\u0631\u0632\u0633\u0634\u0635\u0636\u00D7\u0637\u0638\u0639\u063A\u0640\u0641\u0642\u0643\u00E0\u0644\u00E2\u0645\u0646\u0647\u0648\u00E7\u00E8\u00E9\u00EA\u00EB\u0649\u064A\u00EE\u00EF\u064B\u064C\u064D\u064E\u00F4\u064F\u0650\u00F7\u0651\u00F9\u0652\u00FB\u00FC\u200E\u200F\u06D2';
// A script written almost all in high bytes: which, by its most common letters as each encoding
// has them (Russian о е а и н т; Greek α ο ι ε τ ν and its accented vowels; Arabic ا ل ي م و ن and
// "ال" above all; Hebrew י ו ה ל א מ, none of its letters below 0xE0).
function scriptEncoding(c, alLam) {
    var sum = function (bs) { var n = 0; for (var i = 0; i < bs.length; i++) { n += c[bs[i]]; } return n; };
    var lowHigh = 0; for (var b = 0xC0; b < 0xE0; b++) { lowHigh += c[b]; }
    var highAll = lowHigh; for (var b2 = 0xE0; b2 <= 0xFF; b2++) { highAll += c[b2]; }
    var s = [
        [sum([0xEE, 0xE5, 0xE0, 0xE8, 0xED, 0xF2]), CP1251_HIGH],
        [sum([0xE1, 0xEF, 0xE9, 0xE5, 0xF4, 0xED]) + 2 * sum([0xDC, 0xDD, 0xDE, 0xDF, 0xFC, 0xFD, 0xFE]), CP1253_HIGH],
        [sum([0xC7, 0xE1, 0xED, 0xE3, 0xE6, 0xE4]) + 3 * alLam, CP1256_HIGH],
        [lowHigh > highAll * 0.1 ? 0 : sum([0xE9, 0xE5, 0xE4, 0xEC, 0xE0, 0xEE]), CP1255_HIGH]
    ];
    s.sort(function (x, y) { return y[0] - x[0]; });
    return s[0][1];
}
// Which old encoding: when most letters are high bytes, a script written in them (Cyrillic, Greek,
// Arabic, Hebrew: scriptEncoding); else Turkish when its own letters show (ğ ı ş İ); else Central
// European when its own letters show (ą ł ś ź ż ť ř ů ě, which in Western are ¹ ³ œ Ÿ
// and the like) more than Western's (à, ¡, ¿ starting a word); Western otherwise.
function isLetterByte(b) { return (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A) || b >= 0xC0; }
function oldEncoding(buf) {
    var high = 0, ascii = 0, ce = 0, we = 0, tr = 0, alLam = 0, n = Math.min(buf.length, 262144), c = [];
    for (var k = 0; k < 256; k++) { c[k] = 0; }
    for (var i = 0; i < n; i++) {
        var b = buf[i], prev = i ? buf[i - 1] : 0x20, next = i + 1 < n ? buf[i + 1] : 0x20;
        if ((b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A)) { ascii++; continue; }
        if (b < 0x80) { continue; }
        c[b]++;
        if (b === 0xC7 && next === 0xE1) { alLam++; }   // (Arabic "ال")
        if (b === 0xD0 || b === 0xDD || b === 0xDE || b === 0xF0 || b === 0xFD || b === 0xFE) { tr++; }   // (Turkish Ğ İ Ş ğ ı ş: Ð Ý Þ ð ý þ in Western, rare)
        if (b >= 0xC0) { high++; }
        if (b === 0x8C || b === 0x8D || b === 0x8F || b === 0x9C || b === 0x9D || b === 0x9F || b === 0xA5 || b === 0xB9 || b === 0xB3) { ce += 3; }
        else if (b === 0xBF) { if (isLetterByte(prev)) { ce += 3; } else if (isLetterByte(next)) { we += 2; } }   // (ż inside a word; ¿ before one)
        else if (b === 0xA3) { if (isLetterByte(next)) { ce += 1; } }   // (Ł before letters; £ before a number)
        else if (b === 0xF8 || b === 0xD8 || b === 0xEC || b === 0xF9) { ce += 1; }   // (ř Ř ě ů: ø Ø ì ù in Western, rarer)
        else if (b === 0xE0 || b === 0xC0 || b === 0xA1) { we += 2; }   // (à À ¡: ŕ Ŕ ˇ in Central European, rare)
    }
    if (high > 20 && high > (high + ascii) * 0.45) { return scriptEncoding(c, alLam); }
    if (tr >= 3 && tr > ce) { return CP1254_HIGH; }
    return ce >= 2 && ce > we ? CP1250_HIGH : CP1252_HIGH;
}
function decodeText(buf) {
    if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) { return buf.slice(2).toString('utf16le'); }
    if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {   // (UTF-16 big-endian: bytes swapped first)
        var sw = allocBuffer(buf.length - 2);
        for (var i = 2; i + 1 < buf.length; i += 2) { sw[i - 2] = buf[i + 1]; sw[i - 1] = buf[i]; }
        return sw.toString('utf16le');
    }
    if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) { return buf.slice(3).toString('utf8'); }
    var t = buf.toString('utf8');
    if (t.indexOf('�') === -1) { return t; }
    var table = oldEncoding(buf), full = table.length === 128;
    var out = [];
    for (var j = 0; j < buf.length; j++) {
        var b = buf[j];
        out.push(b < 0x80 ? String.fromCharCode(b) : full ? table.charAt(b - 0x80) : b < 0xA0 ? table.charAt(b - 0x80) : String.fromCharCode(b));
    }
    return out.join('');
}
function fsSub(p, cb) {
    cb = once(cb);
    if (!SUB_EXT.test(p)) { cb({ status: 400, message: 'not a subtitle file' }); return; }
    fsRealOk(p, function (err, real) {
        if (err) { cb(err); return; }
        var fs = require('fs');
        fs.stat(real, function (e, st) {
            if (e || !st || !st.isFile()) { cb({ status: 404, message: 'not a file' }); return; }
            if (st.size > FS_SUB_MAX) { cb({ status: 413, message: 'over 5 MB' }); return; }
            fs.readFile(real, function (e2, buf) {
                if (e2) { cb({ status: 500, message: e2.code || e2.message }); return; }
                var text = decodeText(buf);
                cb(null, text);
            });
        });
    });
}

// OpenSubtitles' hash: the file's size plus its first and last 64 KB read as 64-bit
// little-endian numbers, all added (wrapping at 64 bits); 16 hex digits. (Two 32-bit halves:
// the TV's Node has no 64-bit integers.)
var HASH_CHUNK = 65536, TWO32 = 4294967296;
function osHashOf(size, head, tail) {
    var lo = size % TWO32, hi = Math.floor(size / TWO32) % TWO32;
    [head, tail].forEach(function (b) {
        for (var i = 0; i + 8 <= b.length; i += 8) {
            lo += b.readUInt32LE(i);
            hi += b.readUInt32LE(i + 4) + Math.floor(lo / TWO32);
            lo = lo % TWO32; hi = hi % TWO32;
        }
    });
    function hex8(n) { return ('00000000' + n.toString(16)).slice(-8); }
    return hex8(hi) + hex8(lo);
}
function fsHash(p, cb) {
    cb = once(cb);
    if (!VIDEO_EXT.test(p)) { cb({ status: 400, message: 'not a video file' }); return; }
    fsRealOk(p, function (err, real) {
        if (err) { cb(err); return; }
        var fs = require('fs');
        fs.open(real, 'r', function (e, fd) {
            if (e) { cb({ status: 404, message: e.code || e.message }); return; }
            function close(errOut, val) { fs.close(fd, function () { cb(errOut, val); }); }
            fs.fstat(fd, function (e1, st) {
                if (e1 || !st) { close({ status: 500, message: 'stat failed' }); return; }
                var size = st.size, n = Math.min(HASH_CHUNK, size), head = allocBuffer(n), tail = allocBuffer(n);
                fs.read(fd, head, 0, n, 0, function (e2) {
                    if (e2) { close({ status: 500, message: e2.code || e2.message }); return; }
                    fs.read(fd, tail, 0, n, Math.max(0, size - n), function (e3) {
                        if (e3) { close({ status: 500, message: e3.code || e3.message }); return; }
                        close(null, { size: size, hash: osHashOf(size, head, tail) });
                    });
                });
            });
        });
    });
}

// ---- What's in a video file: its header read (/live/mi, /fsmi, /dav/mi) ----
// A file's container, length and tracks, from its header only: an MKV / WebM's EBML header,
// Info and Tracks (through its SeekHead when they come after the start), an MP4's moov box. Read
// in pieces (MI_CHUNK at a time), MI_BYTES and MI_READS at most whatever the file's size, by
// MI_MS; a server that won't read from a given place (no Range) only for the start. Every length
// the file gives is bounded by what was read (a broken or hostile file can't make it allocate,
// loop or recurse). AVI, MPEG-TS and the rest: { container: null } (unknown).
// The answer: { container, duration (s), size, video: { codec, width, height, bitDepth, hdr
// ('hdr10' | 'hlg' | ''), dv: { profile, compat } }, audio: [{ codec, channels, lang, name,
// default, forced, commentary }], subs: [{ codec, lang, name, default, forced, hi, text }],
// cues (it can be jumped through), more (tracks left out past MI_TRACKS) }.
var MI_BYTES = 16 * 1048576, MI_READS = 10, MI_MS = 20000, MI_CHUNK = 262144, MI_ELEMENT_MAX = 8 * 1048576, MI_TRACKS = 128, MI_ACTIVE_MAX = 2;
var _miActive = 0;
// readAt(offset, length, cb(err, buf, total)) -> { get(offset, length, cb(err, buf)), size() }:
// what was read kept, so a piece already in is never asked for again.
function miReader(readAt) {
    var pieces = [], total = null, used = 0, reads = 0;
    function have(off, len) {
        for (var i = 0; i < pieces.length; i++) {
            var p = pieces[i];
            if (off >= p.off && off + len <= p.off + p.buf.length) { return p.buf.slice(off - p.off, off - p.off + len); }
        }
        return null;
    }
    function get(off, len, cb) {
        if (!(off >= 0) || !(len >= 0)) { cb(upError('bad place in the file', 422)); return; }
        if (total !== null) { if (off >= total) { cb(null, allocBuffer(0)); return; } len = Math.min(len, total - off); }
        var h = have(off, len);
        if (h) { cb(null, h); return; }
        // (the end of a piece already read, when the file ended there: what there is)
        for (var i = 0; i < pieces.length; i++) { if (pieces[i].short && off >= pieces[i].off && off <= pieces[i].off + pieces[i].buf.length) { cb(null, pieces[i].buf.slice(off - pieces[i].off)); return; } }
        var want = Math.max(len, MI_CHUNK);
        if (total !== null) { want = Math.min(want, total - off); }
        if (reads >= MI_READS || used + want > MI_BYTES) { cb(upError('the header is too big to read', 422)); return; }
        reads++; used += want;
        readAt(off, want, function (err, buf, tot) {
            if (err) { cb(err); return; }
            if (tot > 0) { total = tot; }
            pieces.push({ off: off, buf: buf, short: buf.length < want });
            cb(null, buf.slice(0, Math.min(len, buf.length)));
        });
    }
    return { get: get, size: function () { return total; } };
}
// EBML (MKV / WebM): an element's ID (its length marker kept, as the spec writes IDs) and size.
function ebmlId(b, o) {
    var x = b[o];
    if (x === undefined) { return null; }
    var n = x & 0x80 ? 1 : x & 0x40 ? 2 : x & 0x20 ? 3 : x & 0x10 ? 4 : 0;
    if (!n || o + n > b.length) { return null; }
    var v = 0;
    for (var i = 0; i < n; i++) { v = v * 256 + b[o + i]; }
    return { v: v, n: n };
}
function ebmlSize(b, o) {
    var x = b[o];
    if (x === undefined) { return null; }
    var n = 1, mask = 0x80;
    while (n <= 8 && !(x & mask)) { n++; mask = mask >> 1; }
    if (n > 8 || o + n > b.length) { return null; }
    var v = x & (mask - 1), all = v === mask - 1;
    for (var i = 1; i < n; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 0xFF) { all = false; } }
    return { v: all ? -1 : v, n: n };   // (-1: unknown, to the end of what holds it)
}
// Each child element of b[o..end): fn(id, dataStart, dataSize); false stops. Sizes past the end
// are cut to it; 4096 children at most.
function ebmlEach(b, o, end, fn) {
    end = Math.min(end, b.length);
    for (var n = 0; o < end && n < 4096; n++) {
        var id = ebmlId(b, o), sz = id && ebmlSize(b, o + id.n);
        if (!id || !sz) { return; }
        var d = o + id.n + sz.n, s = sz.v < 0 ? end - d : sz.v;
        if (d > end) { return; }
        if (d + s > end) { s = end - d; }
        if (fn(id.v, d, s) === false) { return; }
        o = d + s;
    }
}
function ebmlUint(b, d, s) { var v = 0; for (var i = 0; i < Math.min(s, 8); i++) { v = v * 256 + b[d + i]; } return v; }   // (8 bytes: exact to 2^53, past any file)
function ebmlStr(b, d, s) { return b.slice(d, d + Math.min(s, 400)).toString('utf8').replace(/\0[\s\S]*$/, '').trim(); }
function ebmlFloat(b, d, s) { try { return s === 4 ? b.readFloatBE(d) : s === 8 ? b.readDoubleBE(d) : 0; } catch (e) { return 0; } }
var MKV_IDS = { SEGMENT: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB, SEEKPOS: 0x53AC, INFO: 0x1549A966, SCALE: 0x2AD7B1, DURATION: 0x4489,
    TRACKS: 0x1654AE6B, CLUSTER: 0x1F43B675, CUES: 0x1C53BB6B, DOCTYPE: 0x4282 };
// A codec, short and the same whatever the container: h264, hevc, av1, vp9, aac, ac3, eac3,
// dts, truehd, flac, opus, srt, ass, pgs… ('' unknown).
var MI_CODECS = [
    [/^V_MPEG4\/ISO\/AVC|^(avc1|avc3)$/, 'h264'], [/^V_MPEGH\/ISO\/HEVC|^(hvc1|hev1|dvh1|dvhe)$/, 'hevc'], [/^V_AV1|^(av01|dav1)$/, 'av1'], [/^V_VP9|^vp09$/, 'vp9'],
    [/^V_VP8|^vp08$/, 'vp8'], [/^V_MPEG2|^(mp2v|m2v1)$/, 'mpeg2'], [/^V_MPEG4\/ISO\/(SP|ASP|AP)|^V_MS\/VFW|^mp4v$/, 'mpeg4'], [/^V_REAL/, 'real'], [/^(dvav|dva1)$/, 'h264'],
    [/^A_AAC|^mp4a$/, 'aac'], [/^A_AC3|^ac-3$/, 'ac3'], [/^A_EAC3|^ec-3$/, 'eac3'], [/^A_DTS|^dts[chle]$|^dtsx$/, 'dts'], [/^A_TRUEHD|^mlpa$/, 'truehd'], [/^A_FLAC|^fLaC$/, 'flac'],
    [/^A_OPUS|^Opus$/, 'opus'], [/^A_VORBIS/, 'vorbis'], [/^A_MPEG\/L3|^\.mp3$/, 'mp3'], [/^A_MPEG\/L2/, 'mp2'], [/^A_PCM|^(lpcm|ipcm|sowt|twos)$/, 'pcm'], [/^A_ALAC|^alac$/, 'alac'],
    [/^S_TEXT\/UTF8|^S_TEXT\/ASCII/, 'srt'], [/^S_TEXT\/ASS|^S_ASS/, 'ass'], [/^S_TEXT\/SSA|^S_SSA/, 'ssa'], [/^S_TEXT\/WEBVTT|^D_WEBVTT|^wvtt$/, 'vtt'], [/^S_HDMV\/PGS/, 'pgs'],
    [/^S_VOBSUB/, 'vobsub'], [/^S_DVBSUB/, 'dvb'], [/^S_HDMV\/TEXTST/, 'textst'], [/^tx3g$/, 'mov_text'], [/^stpp$/, 'ttml'], [/^c608$/, 'cc608'], [/^S_TEXT\/USF/, 'usf']];
var MI_TEXT_SUBS = /^(srt|ass|ssa|vtt|mov_text|ttml|usf|textst)$/;
function miCodec(id) {
    id = String(id || '');
    for (var i = 0; i < MI_CODECS.length; i++) { if (MI_CODECS[i][0].test(id)) { return MI_CODECS[i][1]; } }
    return '';
}
// A Dolby Vision configuration record (dvcC / dvvC): { profile, compat } (compat 1: an HDR10
// layer underneath, 4: HLG, 2: SDR, 0: none).
function miDv(b, d, s) {
    if (s < 5) { return null; }
    return { profile: (b[d + 2] >> 1) & 0x7F, compat: b[d + 4] >> 4 };
}
function miMkvTrack(b, d, s) {
    var t = { type: 0, codec: '', lang: 'eng', name: '', default: true, forced: false, hi: false, commentary: false };
    ebmlEach(b, d, d + s, function (id, cd, cs) {
        if (id === 0x83) { t.type = ebmlUint(b, cd, cs); }
        else if (id === 0x86) { t.codecId = ebmlStr(b, cd, cs); t.codec = miCodec(t.codecId); }
        else if (id === 0x63A2 && cs >= 4) { t.priv = [cd, cs]; }   // (CodecPrivate: HEVC's or AV1's record, its bit depth)
        else if (id === 0x22B59C) { t.lang = ebmlStr(b, cd, cs).slice(0, 12); }
        else if (id === 0x22B59D) { t.bcp = ebmlStr(b, cd, cs).slice(0, 35); }
        else if (id === 0x536E) { t.name = ebmlStr(b, cd, cs).slice(0, 120); }
        else if (id === 0x88) { t.default = ebmlUint(b, cd, cs) !== 0; }
        else if (id === 0x55AA) { t.forced = ebmlUint(b, cd, cs) !== 0; }
        else if (id === 0x55AB) { t.hi = ebmlUint(b, cd, cs) !== 0; }
        else if (id === 0x55AF) { t.commentary = ebmlUint(b, cd, cs) !== 0; }
        else if (id === 0xE0) {   // Video
            ebmlEach(b, cd, cd + cs, function (vid, vd, vs) {
                if (vid === 0xB0) { t.width = ebmlUint(b, vd, vs); }
                else if (vid === 0xBA) { t.height = ebmlUint(b, vd, vs); }
                else if (vid === 0x55B0) {   // Colour
                    ebmlEach(b, vd, vd + vs, function (cid, xd, xs) {
                        if (cid === 0x55B2) { t.bitDepth = ebmlUint(b, xd, xs); }
                        else if (cid === 0x55BA) { var tc = ebmlUint(b, xd, xs); t.hdr = tc === 16 ? 'hdr10' : tc === 18 ? 'hlg' : ''; }
                    });
                }
            });
        }
        else if (id === 0xE1) {   // Audio
            ebmlEach(b, cd, cd + cs, function (aid, ad, as) { if (aid === 0x9F) { t.channels = ebmlUint(b, ad, as); } else if (aid === 0x6264) { t.bits = ebmlUint(b, ad, as); } });
        }
        else if (id === 0x41E4) {   // BlockAdditionMapping: Dolby Vision's record
            var kind = 0, extra = null;
            ebmlEach(b, cd, cd + cs, function (mid, md, ms) { if (mid === 0x41E7) { kind = ebmlUint(b, md, ms); } else if (mid === 0x41ED) { extra = [md, ms]; } });
            if ((kind === 0x64766343 || kind === 0x64767643) && extra) { t.dv = miDv(b, extra[0], extra[1]); }
        }
    });
    if (t.bcp) { t.lang = t.bcp; }
    if (t.priv && !t.bitDepth) {
        if (t.codec === 'hevc' && t.priv[1] >= 19 && b[t.priv[0]] === 1) { t.bitDepth = (b[t.priv[0] + 17] & 7) + 8; }
        else if (t.codec === 'av1') { t.bitDepth = (b[t.priv[0] + 2] & 0x40) ? ((b[t.priv[0] + 2] & 0x20) ? 12 : 10) : 8; }
    }
    return t;
}
// The tracks as answered: the first video, every audio and subtitle (MI_TRACKS at most).
function miTracks(out, list) {
    var n = 0;
    list.forEach(function (t) {
        if (n >= MI_TRACKS) { out.more = true; return; }
        if (t.type === 1 && !out.video) {
            out.video = { codec: t.codec, width: t.width || 0, height: t.height || 0, bitDepth: t.bitDepth || 0, hdr: t.hdr || '' };
            if (t.dv) { out.video.dv = t.dv; }
            n++;
        } else if (t.type === 2) {
            out.audio.push({ codec: t.codec, channels: t.channels || 0, lang: t.lang || '', name: t.name || '', default: !!t.default, forced: !!t.forced, commentary: !!t.commentary || /commentary/i.test(t.name || '') });
            if (t.bits && t.codec === 'pcm') { out.audio[out.audio.length - 1].bits = t.bits; }   // (a PCM track's: 24 bit is made 16 for the TV, #53)
            n++;
        } else if (t.type === 17) {
            out.subs.push({ codec: t.codec, lang: t.lang || '', name: t.name || '', default: !!t.default, forced: !!t.forced || /forced/i.test(t.name || ''), hi: !!t.hi || /\bSDH\b|hearing/i.test(t.name || ''), text: MI_TEXT_SUBS.test(t.codec) });
            n++;
        }
    });
}
function miMkv(r, out, cb) {
    var I = MKV_IDS, segData = 0, segEnd = Infinity, seek = {}, got = {}, steps = 0, jumps = 0;
    r.get(0, 64, function (e, b) {
        var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
        if (!sz || sz.v < 0) { cb(e || upError('not a Matroska file', 422)); return; }
        ebmlEach(b, id.n + sz.n, id.n + sz.n + sz.v, function (cid, d, s) { if (cid === I.DOCTYPE && ebmlStr(b, d, s) === 'webm') { out.container = 'webm'; } });
        var at = id.n + sz.n + sz.v;
        r.get(at, 16, function (e2, b2) {
            var sid = !e2 && ebmlId(b2, 0), ssz = sid && ebmlSize(b2, sid.n);
            if (!ssz || sid.v !== I.SEGMENT) { cb(e2 || upError('no Matroska segment', 422)); return; }
            segData = at + sid.n + ssz.n;
            if (ssz.v >= 0) { segEnd = segData + ssz.v; }
            walk(segData);
        });
    });
    function parse(id, b) {
        if (id === I.INFO) {
            var scale = 1000000, dur = 0;
            ebmlEach(b, 0, b.length, function (cid, d, s) { if (cid === I.SCALE) { scale = ebmlUint(b, d, s) || 1000000; } else if (cid === I.DURATION) { dur = ebmlFloat(b, d, s); } });
            if (dur > 0 && isFinite(dur)) { out.duration = Math.round(dur * scale / 1e6) / 1000; }
            got.info = true;
        } else if (id === I.TRACKS) {
            var list = [];
            ebmlEach(b, 0, b.length, function (cid, d, s) { if (cid === 0xAE) { list.push(miMkvTrack(b, d, s)); } });
            miTracks(out, list);
            got.tracks = true;
        } else if (id === I.SEEKHEAD && !got.seek) {   // (the first one only: one pointing at itself can't send it round)
            got.seek = true;
            ebmlEach(b, 0, b.length, function (cid, d, s) {
                if (cid !== I.SEEK) { return; }
                var sid = 0, pos = -1;
                ebmlEach(b, d, d + s, function (x, xd, xs) { if (x === I.SEEKID) { sid = ebmlUint(b, xd, xs); } else if (x === I.SEEKPOS) { pos = ebmlUint(b, xd, xs); } });
                if (pos >= 0) { if (sid === I.INFO) { seek.info = pos; } else if (sid === I.TRACKS) { seek.tracks = pos; } else if (sid === I.CUES) { out.cues = true; } }
            });
        }
    }
    function element(at, then) {   // one element at at: read and parsed when it's one wanted; then(next place, its id)
        r.get(at, 16, function (e, b) {
            var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
            if (!sz) { then(-1, 0); return; }
            var d = at + id.n + sz.n;
            if (sz.v < 0 || id.v === I.CLUSTER) { then(-1, id.v); return; }
            if (id.v === I.CUES) { out.cues = true; }
            if ((id.v === I.INFO || id.v === I.TRACKS || id.v === I.SEEKHEAD) && sz.v <= MI_ELEMENT_MAX) {
                r.get(d, sz.v, function (e2, body) { if (!e2) { parse(id.v, body); } then(d + sz.v, id.v); });
                return;
            }
            then(d + sz.v, id.v);
        });
    }
    function walk(at) {
        if (got.info && got.tracks) { cb(null); return; }
        if (at < 0 || at >= segEnd || steps++ > 64 || (r.size() !== null && at >= r.size())) { fromSeek(); return; }
        element(at, walk);
    }
    function fromSeek() {   // (Info or Tracks after the clusters: where its SeekHead says)
        var want = !got.tracks && seek.tracks >= 0 ? seek.tracks : !got.info && seek.info >= 0 ? seek.info : -1;
        if (jumps++ >= 2) { want = -1; }
        if (want < 0) { cb(got.tracks ? null : upError('no track list found', 422)); return; }
        if (want === seek.tracks) { seek.tracks = -1; } else { seek.info = -1; }
        element(segData + want, function () { fromSeek(); });
    }
}
// MP4 / MOV: the top-level boxes walked to moov, read when it's MI_ELEMENT_MAX or less.
function mp4Each(b, o, end, fn) {
    end = Math.min(end, b.length);
    for (var n = 0; o + 8 <= end && n < 4096; n++) {
        var size = b.readUInt32BE(o), type = b.toString('binary', o + 4, o + 8), hdr = 8;
        if (size === 1) { if (o + 16 > end) { return; } size = b.readUInt32BE(o + 8) * TWO32 + b.readUInt32BE(o + 12); hdr = 16; }
        else if (size === 0) { size = end - o; }
        if (size < hdr) { return; }
        if (fn(type, o + hdr, Math.min(size, end - o) - hdr) === false) { return; }
        o += size;
    }
}
var MP4_GENERIC_NAMES = /handler|^core media|^mainconcept|^gpac|^l-smash|^apple |^isomedia|^bento4|^video$|^audio$|^sound$|^subtitle$|^text$/i;
function miMp4Track(b, d, s) {
    var t = { type: 0, codec: '', lang: '', name: '', default: false };
    (function walk(o, end, depth) {
        if (depth > 6) { return; }
        mp4Each(b, o, end, function (type, bd, bs) {
            if (type === 'mdia' || type === 'minf' || type === 'stbl' || type === 'udta') { walk(bd, bd + bs, depth + 1); }
            else if (type === 'tkhd' && bs >= 4) { t.enabled = (b[bd + 3] & 1) === 1; }
            else if (type === 'mdhd' && bs >= 24) {
                var lo = b[bd] === 1 ? bd + 32 : bd + 20;
                if (lo + 2 <= bd + bs) { var l = b.readUInt16BE(lo); if (l && l !== 0x7FFF) { t.lang = String.fromCharCode(((l >> 10) & 31) + 0x60, ((l >> 5) & 31) + 0x60, (l & 31) + 0x60); } }
            }
            else if (type === 'hdlr' && bs >= 12) {
                var h = b.toString('binary', bd + 8, bd + 12);
                t.type = h === 'vide' ? 1 : h === 'soun' ? 2 : (h === 'subt' || h === 'text' || h === 'sbtl' || h === 'clcp') ? 17 : 0;
                var nm = bs > 24 ? b.slice(bd + 24, bd + Math.min(bs, 24 + 200)).toString('utf8').replace(/\0[\s\S]*$/, '').trim() : '';
                if (nm && !MP4_GENERIC_NAMES.test(nm) && !t.name) { t.name = nm.slice(0, 120); }
            }
            else if (type === 'name' && bs > 0 && bs < 400) { var un = b.slice(bd, bd + bs).toString('utf8').replace(/\0/g, '').trim(); if (un && !MP4_GENERIC_NAMES.test(un)) { t.name = un.slice(0, 120); } }
            else if (type === 'stsd' && bs >= 16) { mp4Each(b, bd + 8, bd + bs, function (et, ed, es) { entry(et, ed, es); return false; }); }
        });
    })(d, d + s, 0);
    function entry(type, ed, es) {   // the first sample description: its codec, and what's in it
        t.codecId = type;
        t.codec = miCodec(type);
        if (/^(dvh1|dvhe|dvav|dva1)$/.test(type)) { t.dv = t.dv || { profile: 0, compat: 0 }; }
        if (t.type === 1 && es >= 78) {
            t.width = b.readUInt16BE(ed + 24); t.height = b.readUInt16BE(ed + 26);
            mp4Each(b, ed + 78, ed + es, function (ct, cd, cs) {
                if ((ct === 'dvcC' || ct === 'dvvC') && cs >= 5) { t.dv = miDv(b, cd, cs); }
                else if (ct === 'colr' && cs >= 10 && b.toString('binary', cd, cd + 4) === 'nclx') { var tc = b.readUInt16BE(cd + 6); t.hdr = tc === 16 ? 'hdr10' : tc === 18 ? 'hlg' : ''; }
                else if (ct === 'hvcC' && cs >= 19) { t.bitDepth = (b[cd + 17] & 7) + 8; }
                else if (ct === 'av1C' && cs >= 3) { t.bitDepth = (b[cd + 2] & 0x40) ? ((b[cd + 2] & 0x20) ? 12 : 10) : 8; }
            });
        } else if (t.type === 2 && es >= 28) {
            t.channels = b.readUInt16BE(ed + 16);
            mp4Each(b, ed + 28, ed + es, function (ct, cd, cs) {
                var acmod = -1, lfe = 0;
                if (ct === 'dac3' && cs >= 3) { var v = (b[cd] << 16) | (b[cd + 1] << 8) | b[cd + 2]; acmod = (v >> 11) & 7; lfe = (v >> 10) & 1; }
                else if (ct === 'dec3' && cs >= 6) { var u = b.readUInt32BE(cd + 2); acmod = (u >>> 17) & 7; lfe = (u >>> 16) & 1; }
                if (acmod >= 0) { t.channels = [2, 1, 2, 3, 3, 4, 4, 5][acmod] + lfe; }
            });
        }
    }
    return t;
}
function miMp4(r, out, cb) {
    var steps = 0;
    out.container = 'mp4';
    (function box(at) {
        if (steps++ > 32 || (r.size() !== null && at >= r.size())) { cb(upError('no moov box found', 422)); return; }
        r.get(at, 16, function (e, b) {
            if (e || b.length < 8) { cb(e || upError('no moov box found', 422)); return; }
            var size = b.readUInt32BE(0), type = b.toString('binary', 4, 8), hdr = 8;
            if (size === 1) { if (b.length < 16) { cb(upError('a broken box', 422)); return; } size = b.readUInt32BE(8) * TWO32 + b.readUInt32BE(12); hdr = 16; }
            else if (size === 0) { size = r.size() !== null ? r.size() - at : -1; }
            if (!/^[\x20-\x7e]{4}$/.test(type) || size < hdr) { cb(upError('not an MP4 file', 422)); return; }
            if (type === 'qt  ' || type === 'ftyp') { if (type === 'ftyp' && b.length >= 12 && b.toString('binary', 8, 12) === 'qt  ') { out.container = 'mov'; } }
            if (type !== 'moov') { box(at + size); return; }
            if (size - hdr > MI_ELEMENT_MAX) { cb(upError('the header is too big to read', 422)); return; }
            r.get(at + hdr, size - hdr, function (e2, m) {
                if (e2) { cb(e2); return; }
                var list = [], ts = 0, dur = 0;
                mp4Each(m, 0, m.length, function (t, d, s) {
                    if (t === 'mvhd' && s >= 20) {
                        if (m[d] === 1 && s >= 32) { ts = m.readUInt32BE(d + 20); dur = m.readUInt32BE(d + 24) * TWO32 + m.readUInt32BE(d + 28); }
                        else { ts = m.readUInt32BE(d + 12); dur = m.readUInt32BE(d + 16); }
                    }
                    else if (t === 'trak') { list.push(miMp4Track(m, d, s)); }
                    else if (t === 'mvex') { out.fragmented = true; }
                });
                if (ts > 0 && dur > 0 && dur < 0xFFFFFFFF) { out.duration = Math.round(dur / ts * 1000) / 1000; }
                var firstOf = {};
                list.forEach(function (t) { if (!firstOf[t.type] && t.enabled !== false) { firstOf[t.type] = true; t.default = true; } });   // (MP4 has no default flag: the first enabled one plays)
                miTracks(out, list);
                out.cues = true;   // (an MP4's sample tables: always seekable)
                cb(null);
            });
        });
    })(0);
}
// The file's header read through readAt (see miReader): cb(err, answer).
function mediaInfo(readAt, cb) {
    cb = once(cb);
    if (_miActive >= MI_ACTIVE_MAX) { cb(upError('busy', 503)); return; }
    _miActive++;
    var done = false, timer = setTimeout(function () { finish(upError('timed out', 504)); }, MI_MS);
    function finish(err, val) { if (done) { return; } done = true; clearTimeout(timer); _miActive--; cb(err, val); }
    var r = miReader(readAt), out = { container: null, duration: 0, size: 0, video: null, audio: [], subs: [], cues: false };
    r.get(0, 64, function (e, b) {
        if (e) { finish(e); return; }
        var then = function (err) { out.size = r.size() || 0; if (err && !out.video && !out.audio.length) { finish(err); return; } finish(null, out); };
        if (b.length >= 4 && b.readUInt32BE(0) === 0x1A45DFA3) { out.container = 'mkv'; miMkv(r, out, then); }
        else if (b.length >= 8 && /^(ftyp|moov|mdat|free|skip|wide|pnot)$/.test(b.toString('binary', 4, 8))) { miMp4(r, out, then); }
        else { out.size = r.size() || 0; finish(null, out); }   // (AVI, MPEG-TS…: not read)
    });
    return function () { finish(upError('stopped', 499)); };
}
// readAt for a link (a source's): Range requests with its own headers, its redirects followed
// once (the next pieces asked at the final address), not into the home network from outside it
// unless lan, never to the TV itself; a server that ignores Range: only from the start.
function miHttpReader(url, who, lan, stops, seen) {
    var at = url, firstHost = null, hops = 0;
    // (one connection kept open for a file's reads, its header's few small pieces: each one a new
    // connection, its TLS handshake slow on the 2017 TV, a slow host took over 20 s — the file then
    // played straight from the server; let go once the reading's done)
    var agents = {};
    function agentFor(proto) { return agents[proto] || (agents[proto] = new (proto === 'https:' ? https : http).Agent({ keepAlive: true, maxSockets: 1 })); }
    stops.push(function () { Object.keys(agents).forEach(function (k) { try { agents[k].destroy(); } catch (e) {} }); agents = {}; });
    return function readAt(off, len, cb) {
        cb = once(cb);
        var pu;
        try { pu = urllib.parse(at); } catch (e) { cb(upError('bad link', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { cb(upError('a link it can\'t follow', 400)); return; }
        if (firstHost === null) { firstHost = pu.hostname; }
        else if (!fileHopOk(firstHost, pu.hostname, lan)) { cb(upError('a link into your home network', 403)); return; }
        var h = liveHeaders(who), r = null, chunks = [], got = 0, ended = false, whole = false;
        h.Range = 'bytes=' + off + '-' + (off + len - 1);
        h['Accept-Encoding'] = 'identity';
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: 'GET', headers: h, agent: agentFor(pu.protocol) };
        if (pu.auth && pu.hostname === firstHost) { opts.auth = pu.auth; }   // (a WebDAV folder's sign-in in its link: its own host only)
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        function end(err, total) {
            if (ended) { return; }
            ended = true; clearTimeout(timer);
            if (err || !whole) { try { if (r) { r.abort(); } } catch (e) {} }   // (answered in full: its connection kept for the next piece)
            if (err) { cb(err); return; }
            var buf = Buffer.concat(chunks, got);
            cb(null, buf.length > len ? buf.slice(0, len) : buf, total);
        }
        var timer = setTimeout(function () { end(upError('timed out', 504)); }, 12000);
        stops.push(function () { end(upError('stopped', 499)); });
        try {
            r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (ended) { resp.resume(); return; }
                var sc = resp.statusCode, total = 0;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 5) {
                    resp.resume(); hops++; ended = true; clearTimeout(timer);
                    try { at = urllib.resolve(at, String(resp.headers.location)); } catch (e) { cb(upError('bad link', 400)); return; }
                    readAt(off, len, cb);
                    return;
                }
                if (sc === 200 && off > 0) { resp.resume(); end(upError('the server only sends the whole file', 502)); return; }
                // (a piece reaching past the file's end, refused — MiniDLNA does, where most hosts cut
                // it short: asked again up to its end, the size its answer gives; past the end: nothing)
                var r416 = sc === 416 && /\*\/(\d+)\s*$/.exec(String(resp.headers['content-range'] || ''));
                if (r416) {
                    resp.resume(); ended = true; clearTimeout(timer);
                    var size = +r416[1];
                    if (off >= size) { cb(null, allocBuffer(0), size); return; }
                    if (off + len > size) { readAt(off, size - off, cb); return; }
                    cb(upError('HTTP 416', 416)); return;
                }
                if (sc !== 200 && sc !== 206) { resp.resume(); end(upError('HTTP ' + sc, sc >= 400 && sc < 600 ? sc : 502)); return; }
                var cr = /\/(\d+)\s*$/.exec(String(resp.headers['content-range'] || ''));
                total = cr ? +cr[1] : sc === 200 ? +(resp.headers['content-length'] || 0) : 0;
                if (seen) { seen.type = String(resp.headers['content-type'] || '').split(';')[0].trim().toLowerCase().slice(0, 100); seen.host = pu.hostname; seen.url = at; }
                var exact = sc === 206 && +(resp.headers['content-length'] || 0) > 0 && +resp.headers['content-length'] <= len;   // (just what was asked: read to its end)
                resp.on('data', function (c) { if (ended) { return; } chunks.push(c); got += c.length; if (got >= len && !exact) { end(null, total); } });
                resp.on('end', function () { whole = true; end(null, total); });
                resp.on('error', function () { end(upError('the host stopped sending', 502)); });
            });
            guardSelf(r, function () { end(upError('a link it can\'t follow', 400)); });
            r.on('error', function (e) { end(upError((e && e.message) || 'network error', 502)); });
            r.end();
        } catch (e) { end(upError('bad link', 400)); }
    };
}
// Does a source's link lead to a video? Its first KB asked (as the player would: its headers,
// its redirects): { kind: 'video' | 'page' | 'error' | 'unknown', status, type, host, size }.
// 'page': a web page (HTML) where the file should be; 'error': the host said no (HTTP 4xx / 5xx).
// Only those two are sure; a host that doesn't answer in time is 'unknown' (the player tries it).
var PROBE_MS = 8000;
function linkProbe(url, who, lan, cb) {
    cb = once(cb);
    var stops = [], seen = {}, read = miHttpReader(url, who, lan, stops, seen);
    var timer = setTimeout(function () { stop(); cb(null, { kind: 'unknown', why: 'no answer in ' + (PROBE_MS / 1000) + ' s' }); }, PROBE_MS);
    function stop() { stops.forEach(function (f) { try { f(); } catch (e) {} }); }
    read(0, 1024, function (err, b, total) {
        clearTimeout(timer); stop();
        try { judge(err, b, total); } catch (e) { log('link check: ' + e.message); cb(null, { kind: 'unknown', why: 'couldn\'t tell' }); }   // (never left unanswered)
    });
    function judge(err, b, total) {
        if (err) {
            var st = err.status || 0;
            cb(null, st >= 400 && st < 600 && st !== 499 && st !== 504 && /^HTTP \d+$/.test(err.message || '') ? { kind: 'error', status: st, host: seen.host || hostOfUrl(url) } : { kind: 'unknown', why: String(err.message || '').slice(0, 120) });
            return;
        }
        // ('binary', not 'latin1': the 2017 TV's Node doesn't know that name)
        var head = b ? b.slice(0, 512).toString('binary').replace(/^\xEF\xBB\xBF/, '').replace(/^\s+/, '').slice(0, 64).toLowerCase() : '';
        var sig = b && b.length >= 8 && (b.readUInt32BE(0) === 0x1A45DFA3 || /^(ftyp|moov|mdat|free|skip|wide|pnot)$/.test(b.toString('binary', 4, 8)) || b[0] === 0x47 || b.toString('binary', 0, 4) === 'RIFF');
        var page = !sig && (/^text\/html|^application\/xhtml/.test(seen.type || '') || /^<(!doctype html|html|head|body|script|meta)\b/.test(head));
        cb(null, { kind: sig ? 'video' : page ? 'page' : 'unknown', type: seen.type || '', host: seen.host || hostOfUrl(url), size: total || 0 });
    }
}
// Where a link's redirects end, for a TV whose player page can't tell (Tizen 2.4's XHR has no
// responseURL): one byte asked, { url }; '' on an error or no answer in time. Under the page's 8 s,
// so it still gets the answer.
var WHERE_MS = 7000;
function linkWhere(url, who, lan, cb) {
    cb = once(cb);
    var stops = [], seen = {}, read = miHttpReader(url, who, lan, stops, seen);
    var timer = setTimeout(function () { stop(); cb(null, { url: '' }); }, WHERE_MS);
    function stop() { stops.forEach(function (f) { try { f(); } catch (e) {} }); }
    read(0, 1, function (err) {
        clearTimeout(timer); stop();
        // (a Location's raw non-ASCII bytes are decoded by Node as latin1, or UTF-8 on an old one:
        // such an address would be wrong, so none is given)
        var to = err ? '' : seen.url || '';
        cb(null, { url: /^[\x21-\x7e]*$/.test(to) ? to : '' });
    });
}
function hostOfUrl(u) { try { return urllib.parse(u).hostname || ''; } catch (e) { return ''; } }
// Settings › Diagnostics › Speed test: how fast the TV downloads (/live/speed). Cloudflare's speed
// test files (nothing about you is sent: plain downloads; it refuses one over about 25 MB), one
// after another for SPEED_MS, the last one dropped where it is. { bytes, ms, firstMs } or { error }.
// Slow start included, as a video's start has it.
var SPEED_URL = 'https://speed.cloudflare.com/__down?bytes=25000000', SPEED_MS = 10000;
function speedTest(cb) {
    cb = once(cb);
    var t0 = Date.now(), from = 0, bytes = 0, req = null, over = false;
    var timer = setTimeout(function () { finish(bytes ? null : 'no answer in ' + ((SPEED_MS + 5000) / 1000) + ' s'); }, SPEED_MS + 5000);
    function finish(err) {
        if (over) { return; }
        over = true; clearTimeout(timer);
        try { if (req) { req.abort(); } } catch (e) {}
        if (err && !bytes) { cb(null, { error: String(err).slice(0, 120) }); return; }
        cb(null, { bytes: bytes, ms: from ? Date.now() - from : 0, firstMs: from ? from - t0 : 0 });
    }
    function next() {
        if (over) { return; }
        var opts = urllib.parse(SPEED_URL);
        opts.headers = { 'User-Agent': 'StremioK speed test', 'Accept-Encoding': 'identity' };
        try {
            req = https.get(opts, function (res) {
                if (res.statusCode !== 200) { res.resume(); finish('HTTP ' + res.statusCode); return; }
                if (!from) { from = Date.now(); }
                res.on('data', function (c) { bytes += c.length; if (Date.now() - from >= SPEED_MS) { finish(); } });
                res.on('end', function () { if (Date.now() - from >= SPEED_MS) { finish(); } else { next(); } });
                res.on('error', function (e) { finish(e.message); });
            });
            req.on('error', function (e) { finish(e.code || e.message); });
        } catch (e) { finish(e.message); }
    }
    next();
}
// readAt for a file on a USB drive (a video, on a drive: fsRealOk); done() closes it.
function miFileReader(p, cb) {
    if (!VIDEO_EXT.test(p)) { cb({ status: 400, message: 'not a video file' }); return; }
    fsRealOk(p, function (err, real) {
        if (err) { cb(err); return; }
        var fs = require('fs');
        fs.open(real, 'r', function (e, fd) {
            if (e) { cb({ status: 404, message: e.code || e.message }); return; }
            fs.fstat(fd, function (e1, st) {
                var size = !e1 && st ? st.size : 0;
                cb(null, function readAt(off, len, rcb) {
                    var n = Math.max(0, Math.min(len, size - off)), buf = allocBuffer(n);
                    if (!n) { rcb(null, buf, size); return; }
                    fs.read(fd, buf, 0, n, off, function (e2, got) { if (e2) { rcb({ status: 500, message: e2.code || e2.message }); return; } rcb(null, buf.slice(0, got), size); });
                }, function done() { fs.close(fd, function () {}); });
            });
        });
    });
}
// readAt for a file in a network folder (davReq: its sign-in, its certificate).
function miDavReader(f, url, stops) {
    return function readAt(off, len, cb) {
        stops.push(davReq(f, 'GET', url, { Range: 'bytes=' + off + '-' + (off + len - 1) }, null, len + 65536, function (err, sc, buf) {
            if (err) { cb(err); return; }
            if (sc !== 206 && !(sc === 200 && off === 0)) { cb(upError('HTTP ' + sc, 502)); return; }
            cb(null, buf.length > len ? buf.slice(0, len) : buf, 0);
        }));
    };
}

// /fsmi: a video's header on a USB drive.
function fsMediaInfo(p, cb) {
    miFileReader(p, function (err, readAt, done) {
        if (err) { cb(err); return; }
        mediaInfo(readAt, function (e, r) { done(); if (e) { cb(e); return; } xaMi(xaUsb(), p, r, function (r2) { cb(null, r2); }); });   // (audio files beside it: #40)
    });
}
// ---- Downloads to a USB drive ----
// StremioK asks (/fsdl/add: a link, the folder on a drive, the file's name); one at a time, the
// rest wait. Into "<name>.part", renamed when complete. A dropped connection is picked up where
// it stopped (a Range request; from the start if the server won't), DL_TRIES times, waiting
// longer each time; a link the server refuses (4xx: an expired debrid link) stops it. Before
// writing: enough free space (df), and no file over 4 GB on a FAT32 drive. Over HTTPS with
// Mozilla's list of trusted certificates (service/cacert.pem): the 2017 TV's Node (4.4) has a
// 2016 one that refuses many servers. Not to this TV itself (localhost, link-local). Kept in
// memory: StremioK adds again what the service no longer knows (js/downloads.js), and a
// partial file is picked up from where it is.
var DL_TRIES = 5, DL_WAIT_MS = [5000, 15000, 30000, 60000, 120000], DL_SILENCE_MS = 60000, DL_MAX = 50, FAT_MAX = 4294967295, DL_SPARE = 50 * 1048576;
var _dls = [], _dlActive = null, _dlSeq = 0, _ca = null;
function caList() {
    if (_ca === null) {
        try {
            var t = String(require('fs').readFileSync(require('path').join(require('path').dirname(__filename), 'cacert.pem'), 'utf8'));
            _ca = t.split(/(?=-----BEGIN CERTIFICATE-----)/).filter(function (c) { return c.indexOf('-----BEGIN CERTIFICATE-----') === 0; });
        } catch (e) { _ca = []; }
    }
    return _ca;
}
function dlName(n) {   // a file name: no folders, nothing a drive refuses, not hidden
    var s = String(n || '').replace(/[\/\\:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
    return s.slice(0, 200);
}
// The TV itself (loopback, unspecified, link-local), however an address is written: dotted,
// decimal, hex or octal IPv4 ("2130706433", "0x7f.1", "0177.0.0.1"), IPv6 and IPv4-mapped IPv6
// ("::ffff:127.0.0.1", "::ffff:7f00:1"), "localhost". Home-network addresses (a NAS) are fine.
function ipv4Int(h) {   // inet_aton's forms: 1 to 4 parts, each decimal, 0x hex or 0 octal; else -1
    var parts = h.split('.');
    if (!parts.length || parts.length > 4) { return -1; }
    var nums = [];
    for (var i = 0; i < parts.length; i++) {
        var t = parts[i], v;
        if (/^0x[0-9a-f]+$/i.test(t)) { v = parseInt(t.slice(2), 16); }
        else if (/^0[0-7]*$/.test(t)) { v = parseInt(t, 8); }
        else if (/^[1-9][0-9]*$/.test(t)) { v = parseInt(t, 10); }
        else { return -1; }
        if (!isFinite(v)) { return -1; }
        nums.push(v);
    }
    var last = nums.pop(), max = [4294967296, 16777216, 65536, 256][nums.length], n = 0;
    if (last >= max || nums.some(function (x) { return x > 255; })) { return -1; }
    nums.forEach(function (x, k) { n += x * Math.pow(256, 3 - k); });
    return n + last;
}
function ipv6Words(h) {   // 8 numbers, or null
    var tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(h), extra = null;
    if (tail) {   // (a dotted IPv4 at the end: its two words)
        var v = ipv4Int(tail[1]);
        if (v < 0) { return null; }
        extra = [Math.floor(v / 65536), v % 65536];
        h = h.slice(0, -tail[1].length) + '0:0';
    }
    var halves = h.split('::');
    if (halves.length > 2) { return null; }
    var a = halves[0] ? halves[0].split(':') : [], b = halves.length === 2 && halves[1] ? halves[1].split(':') : [], all;
    if (halves.length === 1) { all = a; }
    else {
        var fill = 8 - a.length - b.length, zeros = [];
        if (fill < 1) { return null; }
        while (zeros.length < fill) { zeros.push('0'); }
        all = a.concat(zeros, b);
    }
    if (all.length !== 8 || !all.every(function (w) { return /^[0-9a-f]{1,4}$/i.test(w); })) { return null; }
    all = all.map(function (w) { return parseInt(w, 16); });
    if (extra) { all[6] = extra[0]; all[7] = extra[1]; }
    return all;
}
function isSelfAddr(host) {
    var h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\.$/, '');
    if (!h || h === 'localhost' || /\.localhost$/.test(h)) { return true; }
    function v4self(n) { var a = Math.floor(n / 16777216); return a === 127 || a === 0 || Math.floor(n / 65536) === 0xA9FE; }
    if (h.indexOf(':') === -1) { var n = ipv4Int(h); return n >= 0 && v4self(n); }
    var w = ipv6Words(h);
    if (!w) { return false; }
    var zero5 = w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0;
    if (zero5 && (w[5] === 0xffff || w[5] === 0) && !(w[5] === 0 && w[6] === 0 && w[7] <= 1)) { return v4self(w[6] * 65536 + w[7]); }   // (IPv4-mapped, or the old IPv4-compatible)
    if (zero5 && w[5] === 0 && w[6] === 0 && w[7] <= 1) { return true; }   // (::1, ::)
    return (w[0] & 0xffc0) === 0xfe80;   // (link-local)
}
function dlHostOk(h) { return !!String(h || '') && !isSelfAddr(h); }
// Checked again where a name actually leads: the address it resolves to, before connecting, and
// the one connected to (a name that resolves to the TV itself, now or after a change, is refused).
function guardSelf(req, fail) {
    req.on('socket', function (sock) {
        // (a kept-open connection used again, relayAgent: checked when it connected — the same host
        // and port — so looked at now, no more listeners added each time)
        if (sock._skGuarded) { if (!sock.connecting && sock.remoteAddress && isSelfAddr(sock.remoteAddress)) { fail(); } return; }
        sock._skGuarded = true;
        sock.on('lookup', function (err, addr) { if (!err && isSelfAddr(addr)) { fail(); } });
        sock.on('connect', function () { if (isSelfAddr(sock.remoteAddress)) { fail(); } });
    });
}
// A drive's free space: df run directly (execFile: the path an argument, never a shell), without
// holding up the service. cb({ free, total } in bytes, or null).
function dfOf(dir, cb) {
    try {
        require('child_process').execFile('df', ['-k', dir], { timeout: 5000 }, function (err, out) {
            if (err) { cb(null); return; }
            var line = String(out || '').trim().split('\n').slice(-1)[0].split(/\s+/);
            var total = +line[1] * 1024, free = +line[3] * 1024;
            cb(isFinite(total) && isFinite(free) ? { total: total, free: free } : null);
        });
    } catch (e) { cb(null); }
}
// A USB drive that's actually mounted (in /proc/mounts, its mount point's escapes undone).
// What the service sees of the TV's drives, said with a refusal (#41: a Tizen 8 TV's USB drive
// read fine by the app, every write refused as "not a USB drive"): the folder asked, and the
// mounts that look like a drive's (under /opt/media, /media, /mnt, or named usb / sd*).
function usbSeen(asked) {
    var seen = [];
    try {
        String(require('fs').readFileSync('/proc/mounts', 'utf8')).split('\n').forEach(function (l) {
            var f = l.split(' '), at = (f[1] || '').replace(/\\([0-7]{3})/g, function (a, o) { return String.fromCharCode(parseInt(o, 8)); });
            if (/^\/(opt\/media|media|mnt|run\/media|storage)\//.test(at) || /usb|\/sd[a-z]/i.test(at)) { seen.push(at + ' (' + (f[2] || '?') + ')'); }
        });
    } catch (e) {
        seen.push('mounts not readable: ' + (e.code || e.message));
        try {   // (then: the drives' folders that are on a file system of their own, see mountPoint)
            require('fs').readdirSync('/opt/media').slice(0, 6).forEach(function (n) { var c = _mounts['/opt/media/' + n]; seen.push('/opt/media/' + n + (!c ? '' : c.ok ? ' (its own device)' : ' (not a drive)')); });   // (what whenMounted found: nothing asked of the drive here)
        } catch (e2) { seen.push('/opt/media not readable: ' + (e2.code || e2.message)); }
    }
    return ' (asked: ' + String(asked || '').split('/').slice(0, 4).join('/') + '; the service sees: ' + (seen.length ? seen.slice(0, 6).join(', ') : 'no drive mounted') + ')';
}
function isMounted(mount) {
    try {
        return String(require('fs').readFileSync('/proc/mounts', 'utf8')).split('\n').some(function (l) {
            return (l.split(' ')[1] || '').replace(/\\([0-7]{3})/g, function (a, o) { return String.fromCharCode(parseInt(o, 8)); }) === mount;
        });
    } catch (e) { return null; }   // (not readable: see whenMounted)
}
// #41: Tizen 8 doesn't let the service read /proc/mounts (EACCES). A drive's folder is then known
// by its device: another file system than the folder it's in (/opt/media), as mountpoint(1) does —
// asked without waiting (2.4.18.1: a stat that waited froze the whole service while the drive was
// busy with a download — every request, SMB playback too, went unanswered). No answer within
// MOUNT_WAIT_MS: mounted (a drive too busy to answer is one); answers kept a while.
var MOUNT_OK_MS = 10 * 60000, MOUNT_NO_MS = 5000, MOUNT_WAIT_MS = 3000, _mounts = {};
function whenMounted(dir, cb) {
    cb = once(cb);
    if (!dir) { cb(false); return; }
    var listed = isMounted(dir);
    if (listed !== null) { cb(listed); return; }
    var c = _mounts[dir], now = Date.now();
    if (c && now - c.at < (c.ok ? MOUNT_OK_MS : MOUNT_NO_MS)) { cb(c.ok); return; }
    var fs = require('fs'), up = dir.replace(/\/[^\/]+\/?$/, '') || '/';
    var timer = setTimeout(function () { _mounts[dir] = { ok: true, at: Date.now(), slow: true }; cb(true); }, MOUNT_WAIT_MS);
    fs.stat(dir, function (e, st) {
        fs.stat(up, function (e2, ust) {
            clearTimeout(timer);
            var ok = !e && !e2 && st.isDirectory() && st.dev !== ust.dev;
            _mounts[dir] = { ok: ok, at: Date.now() };
            cb(ok);
        });
    });
}
function fsTypeOf(mount) {
    try {
        var hit = String(require('fs').readFileSync('/proc/mounts', 'utf8')).split('\n').filter(function (l) { return l.split(' ')[1] === mount; })[0];
        return hit ? hit.split(' ')[2] : '';
    } catch (e) { return ''; }
}
// /fsfile: a file on a USB drive, with ranges: only where it really is (fsRealOk: a link that
// leads off the drive is refused), opened once, and served only if that's a regular file.
function fsFileServe(req, res, path) {
    var fs = require('fs');
    fsRealOk(path, function (bad, real) {
        if (bad) { send(res, bad.status === 403 ? 403 : 404, 'text/plain', bad.status === 403 ? 'not on the USB drive' : 'no such file'); return; }
        fs.open(real, 'r', function (oe, fd) {
            if (oe) { send(res, 404, 'text/plain', 'no such file'); return; }
            fs.fstat(fd, function (se, st) {
                if (se || !st.isFile()) { fs.close(fd, function () {}); send(res, 404, 'text/plain', 'no such file'); return; }
                var size = st.size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || ''), a0 = 0, b0 = size - 1, part = false;
                if (m) { part = true; if (m[1] !== '') { a0 = +m[1]; if (m[2] !== '') { b0 = Math.min(+m[2], size - 1); } } else if (m[2] !== '') { a0 = Math.max(0, size - (+m[2])); } }
                if (a0 > b0 || a0 >= size) { fs.close(fd, function () {}); res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return; }
                var h = { 'Content-Type': /\.mp4$|\.m4v$/i.test(real) ? 'video/mp4' : 'video/x-matroska', 'Accept-Ranges': 'bytes', 'Content-Length': b0 - a0 + 1, 'Cache-Control': 'no-store' };
                if (part) { h['Content-Range'] = 'bytes ' + a0 + '-' + b0 + '/' + size; }
                res.writeHead(part ? 206 : 200, h);
                var rs = fs.createReadStream(real, { fd: fd, start: a0, end: b0 });
                rs.on('error', function () { try { res.end(); } catch (e) {} });
                res.on('close', function () { try { rs.destroy(); } catch (e) {} });
                rs.pipe(res);
            });
        });
    });
}
function dlView(e) {
    return { id: e.id, title: e.title, name: e.name, dir: e.dir, size: e.size || 0, got: e.got || 0, speed: Math.round(e.speed || 0), state: e.state, err: e.err || '', at: e.at, tries: e.tries || 0 };
}
function dlControl(path, query, res, mounted) {
    var q = {};
    (query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) {} } });
    if (path === '/fsdl/list') { send(res, 200, 'application/json', JSON.stringify({ items: _dls.map(dlView) })); return; }
    if (path === '/fsdl/space') {
        var m = mountOf(q.path || '');
        if (!m || !fsDirOk(m)) { send(res, 400, 'text/plain', 'not a USB drive' + usbSeen(m)); return; }
        whenMounted(m, function (ok) {
            if (!ok) { send(res, 400, 'text/plain', 'not a USB drive' + usbSeen(m)); return; }
            dfOf(m, function (df) { send(res, 200, 'application/json', JSON.stringify({ free: df ? df.free : null, total: df ? df.total : null, fs: fsTypeOf(m) })); });
        });
        return;
    }
    if (path === '/fsdl/add') {
        var dir = q.dir || '', name = dlName(q.name), u = q.url || '', pu = null;
        try { pu = urllib.parse(u); } catch (e) {}
        if (!fsDirOk(dir) || dir.split('/').length > 6) { send(res, 400, 'text/plain', 'not a folder on a USB drive' + usbSeen(dir)); return; }
        if (!mounted) { whenMounted(mountOf(dir), function (ok) { if (!ok) { send(res, 400, 'text/plain', 'not a folder on a USB drive' + usbSeen(dir)); return; } dlControl(path, query, res, true); }); return; }
        if (!name) { send(res, 400, 'text/plain', 'no file name'); return; }
        if (!pu || (pu.protocol !== 'https:' && pu.protocol !== 'http:') || !dlHostOk(pu.hostname)) { send(res, 400, 'text/plain', 'not a link it can download'); return; }
        var same = _dls.filter(function (x) { return x.dir === dir && x.name === name && (x.state === 'queued' || x.state === 'downloading' || x.state === 'waiting'); })[0];
        if (same) { send(res, 200, 'application/json', JSON.stringify(dlView(same))); return; }
        if (_dls.filter(function (x) { return x.state !== 'done'; }).length >= DL_MAX) { send(res, 429, 'text/plain', 'too many downloads waiting'); return; }
        var e = { id: 'd' + Date.now().toString(36) + (++_dlSeq), title: String(q.title || '').slice(0, 200), name: name, dir: dir, url: u, size: +q.size || 0, got: 0, state: 'queued', at: Date.now(),
            headers: { 'User-Agent': String(q.ua || 'Mozilla/5.0').slice(0, 300) } };
        if (/^https?:\/\//.test(q.ref || '')) { e.headers.Referer = String(q.ref).slice(0, 2000); }
        _dls = _dls.filter(function (x) { return !(x.dir === dir && x.name === name); });   // (a done / failed one of the same file: replaced)
        // Asked again by the app (this service restarted meanwhile): one that had already finished
        // (its file there, a regular file at its size, no partial file left) is done, not downloaded twice.
        dlFinishedBefore(q.again === '1' ? e : null, function (done) {
            if (done) { e.state = 'done'; e.got = e.size = done.size; }
            _dls.push(e);
            if (!done) { dlPump(); }
            send(res, 200, 'application/json', JSON.stringify(dlView(e)));
        });
        return;
    }
    var x = _dls.filter(function (y) { return y.id === q.id; })[0];
    if (!x) { send(res, 404, 'text/plain', 'no such download'); return; }
    if (path === '/fsdl/cancel') { dlCancel(x); send(res, 200, 'application/json', JSON.stringify(dlView(x))); return; }
    if (path === '/fsdl/clear') {
        if (x.state === 'downloading' || x.state === 'queued' || x.state === 'waiting') { dlCancel(x); }
        else if (x.state === 'failed') { require('fs').unlink(x.dir + '/' + x.name + '.part', function () {}); }   // (its partial file: not left behind)
        _dls = _dls.filter(function (y) { return y !== x; });
        send(res, 200, 'text/plain', 'cleared');
        return;
    }
    send(res, 404, 'text/plain', 'not found');
}
function dlCancel(e) {
    var fs = require('fs');
    e.state = 'cancelled'; e.err = '';
    if (e.stop) { try { e.stop(); } catch (er) {} }
    clearTimeout(e.timer);
    fs.unlink(e.dir + '/' + e.name + '.part', function () {});
    if (_dlActive === e) { _dlActive = null; setTimeout(dlPump, 0); }
}
function dlPump() {
    if (_dlActive) { return; }
    var next = _dls.filter(function (e) { return e.state === 'queued'; })[0];
    if (!next) { return; }
    _dlActive = next;
    dlRun(next);
}
function dlEnd(e, state, err) {
    e.state = state; e.err = err || ''; e.stop = null; e.speed = 0;
    if (_dlActive === e) { _dlActive = null; }
    setTimeout(dlPump, 0);
}
// cb({ size }) when e's file is already on the drive, finished: a regular file, at its size (when
// known), with no partial file beside it; else cb(null).
function dlFinishedBefore(e, cb) {
    if (!e) { cb(null); return; }
    var fs = require('fs'), file = e.dir + '/' + e.name;
    fs.lstat(file + '.part', function (pe) {
        if (!pe) { cb(null); return; }   // (a partial file: picked up where it stopped instead)
        fs.lstat(file, function (fe, st) {
            if (fe || !st.isFile() || (e.size && st.size !== e.size)) { cb(null); return; }
            cb({ size: st.size });
        });
    });
}
// A partial answer's range ("bytes <first>-<last>/<total or *>"): { first, last, total (0:
// unknown) }, or null when it isn't one that can be (last before first, past the total).
function rangeOf(contentRange) {
    var m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(String(contentRange || '').trim());
    if (!m) { return null; }
    var r = { first: +m[1], last: +m[2], total: m[3] === '*' ? 0 : +m[3] };
    return (r.last < r.first || (r.total && r.last >= r.total)) ? null : r;
}
// A partial answer must go on exactly where the file so far ends (have: 0 for a new one).
function resumeOk(have, contentRange) {
    var r = rangeOf(contentRange);
    return !!r && r.first === have;
}
// A streamed playlist (HLS, DASH) isn't a file to download: by its type, or its first bytes.
function isPlaylistAnswer(type, first) {
    if (/mpegurl|dash\+xml/i.test(String(type || ''))) { return true; }
    var t = String(first || '').replace(/^\uFEFF/, '').replace(/^\s+/, '');
    return t.indexOf('#EXTM3U') === 0 || (/^<\?xml/.test(t) && /<MPD[\s>]/.test(t.slice(0, 512))) || t.indexOf('<MPD') === 0;
}
// The partial file opened without following a link (O_NOFOLLOW where the TV's Node has it),
// and only if it's a regular file. cb(err, fd).
function openPart(fs, part, append, cb) {
    var C = {};
    try { C = require('constants'); } catch (e) {}
    var flags = append ? 'a' : 'w';
    if (C.O_WRONLY && C.O_CREAT) { flags = C.O_WRONLY | C.O_CREAT | (append ? C.O_APPEND : C.O_TRUNC) | (C.O_NOFOLLOW || 0); }
    fs.lstat(part, function (le, lst) {
        if (!le && !lst.isFile()) { cb(new Error('the partial file isn\'t a regular file')); return; }
        fs.open(part, flags, 420, function (oe, fd) {
            if (oe) { cb(oe); return; }
            fs.fstat(fd, function (fe, st) {
                if (fe || !st.isFile()) { fs.close(fd, function () {}); cb(fe || new Error('the partial file isn\'t a regular file')); return; }
                cb(null, fd);
            });
        });
    });
}
// A partial download's version tag (ETag / Last-Modified), for resuming it after a restart: kept
// in StremioK's own folder by the partial file's path (DL_VALIDATORS at most, the oldest dropped),
// never on the drive, where a prepared file could be a link elsewhere (read: its contents sent
// as If-Range; written: overwritten). None to keep it in (TizenBrew): downloads are closed there.
var DL_VALIDATORS = 64;
function dlValFile() { var d = saveDir(); return d ? d + '/dl-validators.json' : null; }
function dlValAll() {
    var f = dlValFile(), o = null;
    if (!f) { return {}; }
    try { o = JSON.parse(require('fs').readFileSync(f, 'utf8')); } catch (e) { o = null; }
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
}
function dlValGet(part) { var v = dlValAll()[part]; return typeof v === 'string' ? v.slice(0, 300) : ''; }
function dlValSet(part, v) {
    var f = dlValFile();
    if (!f) { return; }
    var all = dlValAll();
    delete all[part];
    if (v) { all[part] = String(v).slice(0, 300); }
    var keys = Object.keys(all);
    while (keys.length > DL_VALIDATORS) { delete all[keys.shift()]; }
    try { require('fs').writeFileSync(f, JSON.stringify(all), { mode: 384 }); } catch (e) { log('download version not kept: ' + (e && (e.code || e.message))); }
}
function dlRun(e) {
    var fs = require('fs'), part = e.dir + '/' + e.name + '.part';
    e.state = 'downloading'; e.err = '';
    function again(why) {   // a dropped connection, a server's 5xx: picked up later, DL_TRIES times
        e.tries = (e.tries || 0) + 1;
        if (e.tries > DL_TRIES) { dlEnd(e, 'failed', why + ' (' + DL_TRIES + ' tries)'); return; }
        e.state = 'waiting'; e.err = why; e.speed = 0;
        e.timer = setTimeout(function () { if (e.state === 'waiting') { e.state = 'downloading'; dlRun(e); } }, DL_WAIT_MS[Math.min(e.tries - 1, DL_WAIT_MS.length - 1)]);
    }
    fs.mkdir(e.dir, function () {
        fsRealOk(e.dir, function (bad) {
            if (bad) { dlEnd(e, 'failed', 'the folder: ' + bad.message); return; }
            fs.lstat(part, function (se, st) {   // (not through a link: a partial file is a regular one, see openPart)
                if (!se && !st.isFile()) { dlEnd(e, 'failed', 'the partial file isn\'t a regular file'); return; }
                var have = se ? 0 : st.size;
                if (!have || e.answered) { get(e.url, 0, have); return; }   // (this one's own, from this run: picked up as it was)
                e.validator = dlValGet(part);   // (a partial file from before a restart: resumed only with its version kept)
                if (e.validator) { get(e.url, 0, have); } else { dropPart(function () { get(e.url, 0, 0); }); }
            });
        });
    });
    // (….part.v: where 2.1.17–2.2.1 kept the version, removed; a link removed, not what it points to)
    function dropPart(then) { dlValSet(part, ''); fs.unlink(part + '.v', function () { fs.unlink(part, function () { then(); }); }); }
    function get(u, hops, have) {
        if (e.state !== 'downloading') { return; }
        var pu = urllib.parse(u), mod = pu.protocol === 'https:' ? https : http;
        if ((pu.protocol !== 'https:' && pu.protocol !== 'http:') || !dlHostOk(pu.hostname)) { dlEnd(e, 'failed', 'a link it can\'t follow'); return; }
        var h = {};
        Object.keys(e.headers).forEach(function (k) { h[k] = e.headers[k]; });
        if (have > 0) { h.Range = 'bytes=' + have + '-'; if (e.validator) { h['If-Range'] = e.validator; } }   // (the same file, or the whole of it again)
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, headers: h };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        var r, ws = null, closed = false;
        function stop() { closed = true; try { r.abort(); } catch (er) {} if (ws) { try { ws.end(); } catch (er2) {} } }
        e.stop = stop;
        try { r = mod.get(opts, onResp); } catch (er) { again('couldn\'t connect: ' + (er.code || er.message)); return; }
        guardSelf(r, function () { if (!closed) { stop(); dlEnd(e, 'failed', 'a link to the TV itself'); } });
        r.on('error', function (er) { if (!closed) { closed = true; if (ws) { try { ws.end(); } catch (x) {} } again('connection: ' + (er.code || er.message)); } });
        r.setTimeout(DL_SILENCE_MS, function () { if (!closed) { stop(); again('no data for ' + (DL_SILENCE_MS / 1000) + ' s'); } });
        function onResp(resp) {
            var sc = resp.statusCode;
            if (sc >= 300 && sc < 400 && resp.headers.location && hops < 6) { resp.resume(); get(urllib.resolve(u, resp.headers.location), hops + 1, have); return; }
            if (sc >= 400 && sc < 500) { resp.resume(); closed = true; dlEnd(e, 'failed', 'the server refused it (HTTP ' + sc + '): the link may have expired'); return; }
            if (sc >= 500) { resp.resume(); closed = true; again('the server: HTTP ' + sc); return; }
            if (sc !== 200 && sc !== 206) { resp.resume(); closed = true; dlEnd(e, 'failed', 'HTTP ' + sc); return; }
            if (sc === 206 && !resumeOk(have, resp.headers['content-range'])) {   // (not where the file so far ends, or a range that can't be)
                resp.resume(); closed = true;
                if (have > 0) { dropPart(function () { if (e.state === 'downloading') { get(e.url, 0, 0); } }); }   // (started over)
                else { dlEnd(e, 'failed', 'the server sent part of the file, not from its start'); }
                return;
            }
            var range = sc === 206 ? rangeOf(resp.headers['content-range']) : null, expect = range ? range.last - range.first + 1 : 0, came = 0;
            var resumed = sc === 206 && have > 0;
            if (!resumed) { have = 0; }
            e.answered = true;   // (its partial file is this run's: see dlRun)
            if (!resumed) {   // (asked again on a resume: If-Range; kept beside the partial file, for one after a restart)
                var et = resp.headers.etag;
                e.validator = et && !/^W\//.test(et) ? et : (resp.headers['last-modified'] || '');
                dlValSet(part, e.validator);
            }
            if (isPlaylistAnswer(resp.headers['content-type'], '')) { resp.resume(); closed = true; dlEnd(e, 'failed', 'a streamed playlist (HLS or DASH), not a file: it can\'t be downloaded'); return; }
            var total = 0, cr = /\/(\d+)\s*$/.exec(resp.headers['content-range'] || '');
            if (cr) { total = +cr[1]; } else if (resp.headers['content-length']) { total = have + (+resp.headers['content-length']); }
            if (total) { e.size = total; }
            var need = (e.size || 0) - have, mount = mountOf(e.dir), fsType = fsTypeOf(mount);
            if (e.size > FAT_MAX && /^(vfat|msdos|fat)/.test(fsType)) { resp.resume(); closed = true; dlEnd(e, 'failed', 'the drive is FAT32, which can\'t hold a file over 4 GB'); return; }
            dfOf(e.dir, function (df) {   // (the answer waits, unread, meanwhile)
                if (closed || e.state !== 'downloading') { resp.resume(); return; }
                if (df && need > 0 && df.free < need + DL_SPARE) { resp.resume(); closed = true; dlEnd(e, 'failed', 'not enough space on the drive'); return; }
                openPart(fs, part, resumed, function (oe, fd) {
                    if (closed || e.state !== 'downloading') { if (fd) { fs.close(fd, function () {}); } resp.resume(); return; }
                    if (oe) { resp.resume(); closed = true; dlEnd(e, 'failed', 'can\'t write to the drive: ' + (oe.code || oe.message)); return; }
                    write(fd);
                });
            });
            function write(fd) {
            try { ws = fs.createWriteStream(part, { fd: fd }); }
            catch (er) { resp.resume(); closed = true; dlEnd(e, 'failed', 'can\'t write to the drive: ' + (er.code || er.message)); return; }
            e.got = have;
            var seen = resumed, head = [], headLen = 0;   // (a playlist's first bytes, where its type didn't say: refused; up to 600, however they come)
            function lookAtHead() {
                seen = true;
                if (isPlaylistAnswer('', Buffer.concat(head).slice(0, 600).toString('utf8'))) { stop(); dropPart(function () {}); dlEnd(e, 'failed', 'a streamed playlist (HLS or DASH), not a file: it can\'t be downloaded'); }
                head = null;
            }
            resp.on('data', function (c) {
                came += c.length;
                if (seen) { return; }
                head.push(c); headLen += c.length;
                if (headLen >= 600) { lookAtHead(); }
            });
            var tick = { at: Date.now(), got: have };
            ws.on('error', function (er) { if (!closed) { stop(); dlEnd(e, 'failed', 'can\'t write to the drive: ' + (er.code || er.message)); } });
            resp.on('data', function (c) {
                e.got += c.length;
                var t = Date.now();
                if (t - tick.at >= 1000) { var sp = (e.got - tick.got) / ((t - tick.at) / 1000); e.speed = e.speed ? e.speed * 0.7 + sp * 0.3 : sp; tick = { at: t, got: e.got }; }
            });
            // (the server closing before the end: a dropped connection, picked up where it stopped)
            var ended = false;
            resp.on('end', function () { ended = true; if (!seen) { lookAtHead(); } });
            function dropped() {
                // (all of it came: on the 2017 TV's Node a small answer without a size — a
                // subtitle, sent chunked — can report its connection closed before its end
                // is read: not a dropped connection)
                if (ended || closed || resp.complete) { return; }
                closed = true;
                try { ws.end(); } catch (er) {}
                again('the connection dropped');
            }
            resp.on('aborted', dropped);
            resp.on('close', dropped);
            resp.on('error', dropped);
            resp.pipe(ws);
            ws.on('finish', function () {
                if (closed || e.state !== 'downloading') { return; }
                closed = true;
                if (expect && came > expect) { dropPart(function () {}); dlEnd(e, 'failed', 'more came than the server said it sent: started again it may work'); return; }
                if (e.size && e.got < e.size) { again('the connection dropped'); return; }   // (picked up where it stopped)
                if (e.size && e.got > e.size) { dropPart(function () {}); dlEnd(e, 'failed', 'more came than the file\'s size: started again it may work'); return; }
                var final = e.dir + '/' + e.name;
                fs.lstat(final, function (fe) {   // (anything there, a link too: not replaced)
                    if (!fe) { final = e.dir + '/' + e.name.replace(/(\.[^.]+)?$/, ' (' + Date.now().toString(36) + ')$1'); }   // (one already there: not overwritten)
                    fs.rename(part, final, function (re) {
                        if (re) { dlEnd(e, 'failed', 'couldn\'t finish the file: ' + (re.code || re.message)); return; }
                        e.name = final.split('/').pop(); e.tries = 0;
                        dlValSet(part, ''); fs.unlink(part + '.v', function () {});
                        dlEnd(e, 'done');
                    });
                });
            });
            }
        }
    }
}

// ---- Backup and logs on a USB drive: /bak/write (POST), /bak/read ----
// For when the phone's page can't be reached: Export configuration's file and Diagnostics' logs
// written to a USB drive StremioK lists (a mounted one under /opt/media), and the backup read back.
// Only into its StremioK folder, under two names: stremiok-backup.txt (replaced each time) and
// stremiok-logs-<date and time>.txt; BAK_MAX at most. Written in full to a .part file, flushed to
// the drive, then renamed (a stick pulled meanwhile leaves the last backup whole). Nothing else
// is read or written: no path comes from the page but the drive's.
var BAK_MAX = 1572864, BAK_DIR = 'StremioK', BAK_FILE = 'stremiok-backup.txt';
function bakDrive(q) {
    var d = String(q.drive || '');
    if (!/^\/opt\/media\/[^\/]+$/.test(d) || !fsDirOk(d)) { return null; }
    return d;
}
function bakName(kind) {
    if (kind === 'backup') { return BAK_FILE; }
    var t = new Date(Date.now()), two = function (n) { return (n < 10 ? '0' : '') + n; };
    return 'stremiok-logs-' + t.getFullYear() + '-' + two(t.getMonth() + 1) + '-' + two(t.getDate()) + '-' + two(t.getHours()) + two(t.getMinutes()) + two(t.getSeconds()) + '.txt';
}
function bakWrite(drive, kind, text, cb) {
    cb = once(cb);
    var fs = require('fs'), dir = drive + '/' + BAK_DIR, name = bakName(kind), data = toBuffer(text);
    if (data.length > BAK_MAX) { cb({ status: 413, message: 'too much' }); return; }
    fs.mkdir(dir, function (e0) {
        if (e0 && e0.code !== 'EEXIST') { cb({ status: errStatus(e0), message: e0.code || e0.message }); return; }
        fsRealOk(dir, function (err, realDir) {   // (StremioK's folder, not a link out of the drive)
            if (err) { cb(err); return; }
            fs.lstat(realDir, function (e1, st) {
                if (e1 || !st || !st.isDirectory()) { cb({ status: 409, message: 'not a folder' }); return; }
                var part = realDir + '/' + name + '.part', dest = realDir + '/' + name;
                fs.open(part, 'w', function (e2, fd) {
                    if (e2) { cb({ status: errStatus(e2), message: e2.code || e2.message }); return; }
                    fs.write(fd, data, 0, data.length, 0, function (e3) {
                        fs.fsync(fd, function () {
                            fs.close(fd, function () {
                                if (e3) { fs.unlink(part, function () {}); cb({ status: 507, message: e3.code || e3.message }); return; }
                                fs.rename(part, dest, function (e4) {
                                    if (e4) { fs.unlink(part, function () {}); cb({ status: errStatus(e4), message: e4.code || e4.message }); return; }
                                    cb(null, { file: BAK_DIR + '/' + name, size: data.length });
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}
function bakRead(drive, cb) {
    cb = once(cb);
    var fs = require('fs'), p = drive + '/' + BAK_DIR + '/' + BAK_FILE;
    fsRealOk(p, function (err, real) {
        if (err) { cb(err.status === 404 || /ENOENT/.test(err.message || '') ? { status: 404, message: 'no backup on that drive' } : err); return; }
        fs.open(real, 'r', function (e0, fd) {
            if (e0) { cb({ status: 404, message: 'no backup on that drive' }); return; }
            fs.fstat(fd, function (e1, st) {
                if (e1 || !st || !st.isFile()) { fs.close(fd, function () {}); cb({ status: 404, message: 'no backup on that drive' }); return; }
                if (st.size > BAK_MAX) { fs.close(fd, function () {}); cb({ status: 413, message: 'too large to be a backup' }); return; }
                var buf = allocBuffer(st.size);
                fs.read(fd, buf, 0, st.size, 0, function (e2, n) {
                    fs.close(fd, function () {});
                    if (e2) { cb({ status: 500, message: e2.code || e2.message }); return; }
                    cb(null, { text: buf.slice(0, n).toString('utf8'), at: st.mtime ? +st.mtime : 0 });
                });
            });
        });
    });
}
function bakControl(req, res, path, query, body) {
    var q = davQ(query), drive = bakDrive(q);
    if (!drive) { send(res, 400, 'text/plain', 'not a USB drive' + usbSeen(q.drive)); return; }
    whenMounted(drive, function (ok) {
        if (!ok) { send(res, 400, 'text/plain', 'not a USB drive' + usbSeen(q.drive)); return; }
        bakOn(res, path, drive, q, body);
    });
}
function bakOn(res, path, drive, q, body) {
    function answer(err, r) {
        if (err) { send(res, err.status && err.status < 600 ? err.status : 500, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
        send(res, 200, 'application/json', JSON.stringify(r));
    }
    if (path === '/bak/write') { bakWrite(drive, q.kind === 'logs' ? 'logs' : 'backup', body, answer); return; }
    bakRead(drive, answer);
}

// ---- The logs to a network folder: /netlog (POST) ----
// #42: Diagnostics' logs written to one of your network folders, an SMB share (smb://, as
// smbFolder takes it) or a WebDAV folder (http(s)://, as davFolder), with its sign-in (X-Dav-Auth,
// X-Dav-Cert: never kept here). Only into its StremioK folder (made if missing), as a new
// stremiok-logs-<date and time>.txt (bakName; -2, -3… if that name's taken): nothing there is
// replaced, read or deleted, and no path comes from the page but the folder's. BAK_MAX at most.
// A share is written on a connection of its own, closed after (smbLog): the connections reading
// and playing use are never touched. What the user can fix: 200 { why, message }, as /smb/ and
// /dav/ answer it (why 'readonly': the folder or account doesn't take files; 'full').
var NETLOG_TRIES = 5;
var SMB_ST_READONLY = [0xc0000022, 0xc00000a2], SMB_ST_FULL = [0xc000007f, 0xc0000044], SMB_ST_TAKEN = 0xc0000035;
function netLogName(n) { var b = bakName('logs'); return n ? b.replace(/\.txt$/, '-' + (n + 1) + '.txt') : b; }
function smbLog(f, data, leaving, cb) {
    cb = once(cb);
    var c = new SmbConn({ host: f.host, port: f.port, share: f.share, user: f.user, pass: f.pass, domain: f.domain });
    var dir = [f.base, BAK_DIR].filter(Boolean).join('/');
    function end(err, r) { c._die('done'); cb(err, r); }
    function fix(e) {
        if (e && SMB_ST_READONLY.indexOf(e.ntStatus) !== -1) { e.why = 'readonly'; e.message = 'this share (or this account) doesn\'t take files'; }
        if (e && SMB_ST_FULL.indexOf(e.ntStatus) !== -1) { e.why = 'full'; e.message = 'the share is full'; }
        return e;
    }
    leaving.push(function () { c._die('left'); });
    c.connect(function (err) {
        if (err) { cb(err); return; }
        c.create(dir, true, function (e1, d) {
            if (e1) { end(fix(e1)); return; }
            c.close(d.id);
            (function tryName(n) {
                var name = netLogName(n);
                c.create(dir + '/' + name, false, function (e2, h) {
                    if (e2 && e2.ntStatus === SMB_ST_TAKEN && n + 1 < NETLOG_TRIES) { tryName(n + 1); return; }
                    if (e2) { end(fix(e2)); return; }
                    c.write(h.id, data, function (e3) {
                        c.close(h.id);
                        if (e3) { end(fix(e3)); return; }
                        log('Network folder: logs written to ' + f.host + '/' + f.share + '/' + dir + '/' + name + ' (' + data.length + ' bytes)');
                        end(null, { file: BAK_DIR + '/' + name, size: data.length });
                    });
                });
            })(0);
        });
    });
}
// A WebDAV folder: MKCOL its StremioK folder (there already: fine), then PUT the file, asked first
// not to replace one (If-None-Match: *; a server that ignores it gets a name nobody else uses).
function davLog(f, data, leaving, cb) {
    cb = once(cb);
    var dirUrl = davUrl(f, BAK_DIR, true);
    function status(sc, what) {
        if (sc === 401) { return davWhy('auth', 'wrong user name or password'); }
        if (sc === 403 || sc === 405 || sc === 501) { return davWhy('readonly', 'this folder (or this account) doesn\'t take files'); }
        if (sc === 507 || sc === 413) { return davWhy('full', 'the folder is full'); }
        if (sc === 404 || sc === 409) { return davWhy('missing', 'no such folder there'); }
        return davWhy('other', what + ': HTTP ' + sc);
    }
    leaving.push(davReq(f, 'MKCOL', dirUrl, {}, null, 65536, function (err, sc) {
        if (err) { cb(err); return; }
        if (!(sc >= 200 && sc < 300) && sc !== 405 && sc !== 301) { cb(status(sc, 'its StremioK folder')); return; }   // (405: it's there already; on a server that takes nothing, the PUT says so)
        (function tryName(n) {
            var name = netLogName(n), url = davUrl(f, BAK_DIR + '/' + name);
            leaving.push(davReq(f, 'PUT', url, { 'Content-Type': 'text/plain; charset=utf-8', 'If-None-Match': '*' }, data, 65536, function (e2, sc2) {
                if (e2) { cb(e2); return; }
                if (sc2 === 412 && n + 1 < NETLOG_TRIES) { tryName(n + 1); return; }
                if (!(sc2 >= 200 && sc2 < 300)) { cb(status(sc2, 'the file')); return; }
                log('Network folder: logs written to ' + f.pu.host + f.pu.pathname + BAK_DIR + '/' + name + ' (' + data.length + ' bytes)');
                cb(null, { file: BAK_DIR + '/' + name, size: data.length });
            }));
        })(0);
    }));
}
function netLogControl(req, res, query, body, leaving) {
    var q = davQ(query), u = String(q.u || ''), data = toBuffer(body);
    if (!data.length) { send(res, 400, 'text/plain', 'nothing to write'); return; }
    if (data.length > BAK_MAX) { send(res, 413, 'text/plain', 'too much'); return; }
    if (/^smb:/i.test(u)) {
        var sf = smbFolder(req, q);
        if (!sf) { send(res, 400, 'text/plain', 'not a share in the home network'); return; }
        smbLog(sf, data, leaving, function (err, r) {
            if (err) { send(res, 200, 'application/json', JSON.stringify(smbProblem(err))); return; }
            send(res, 200, 'application/json', JSON.stringify(r));
        });
        return;
    }
    var f = davFolder(req, q);
    if (!f) { send(res, 400, 'text/plain', 'bad folder'); return; }
    davLog(f, data, leaving, function (err, r) {
        if (!err) { send(res, 200, 'application/json', JSON.stringify(r)); return; }
        if (err.status === 400) { send(res, 400, 'text/plain', err.message); return; }
        davProblem(f, err, function (p) { send(res, 200, 'application/json', JSON.stringify(p)); });
    });
}

// ---- Deleting a file on a USB drive: /fsdel (POST, #44) ----
// Only what the Local tab or a finished download shows, deleted when you've said yes on screen:
// one file at a time, by its full path, and only if it is
//   - on a mounted USB drive (under /opt/media/<drive>/, no "." or ".." in the path, not the
//     drive itself), still inside that drive once links are resolved (fsRealOk);
//   - a plain file (not a folder, not a link: lstat), named as a video, a subtitle or a separate
//     audio file (#40) — nothing else on the drive can be named;
//   - not a download still going (_dls).
// sides=1: the subtitle and audio files beside it named after it (Film.en.srt, Film.eng.ac3 for
// Film.mkv), each checked the same way. Each deletion is logged. Nothing here reads or changes
// what the other USB endpoints do.
var DEL_NAME = /\.(mkv|mp4|m4v|avi|ts|m2ts|mts|mov|webm|wmv|mpe?g|flv|3gp|ogv|vob|srt|vtt|ass|ssa|smi|sub|txt|ac3|eac3|ec3|aac)$/i;
function fsDelOk(p) {
    return fsDirOk(p) && /^\/opt\/media\/[^\/]+\/./.test(p) && !/\/$/.test(p) && DEL_NAME.test(p.split('/').pop());
}
function fsDelBusy(p) {
    return _dls.some(function (x) { return x.dir + '/' + x.name === p && (x.state === 'queued' || x.state === 'downloading' || x.state === 'waiting'); });
}
function fsDelOne(p, cb) {
    var fs = require('fs');
    if (!fsDelOk(p)) { cb({ status: 400, message: 'not a video, subtitle or audio file on a USB drive' }); return; }
    if (fsDelBusy(p)) { cb({ status: 409, message: 'still downloading' }); return; }
    fsRealOk(p, function (err) {
        if (err) { cb(err); return; }
        fs.lstat(p, function (e1, st) {
            if (e1) { cb({ status: errStatus(e1), message: e1.code || e1.message }); return; }
            if (!st.isFile() || st.isSymbolicLink()) { cb({ status: 400, message: 'not a plain file' }); return; }
            fs.unlink(p, function (e2) {
                if (e2) { cb({ status: errStatus(e2), message: e2.code || e2.message }); return; }
                log('USB: deleted ' + p.replace(/^\/opt\/media\//, '') + ' (' + st.size + ' bytes)');
                cb(null);
            });
        });
    });
}
function fsDelete(p, sides, cb) {
    cb = once(cb);
    fsDelOne(p, function (err) {
        if (err) { cb(err); return; }
        var name = p.split('/').pop(), deleted = [name];
        if (!sides || !VIDEO_EXT.test(name)) { cb(null, { deleted: deleted }); return; }
        var dir = p.slice(0, p.length - name.length - 1), stem = name.replace(/\.[^.]+$/, '').toLowerCase() + '.';
        require('fs').readdir(dir, function (e, names) {
            var near = (names || []).filter(function (n) { return n !== name && n.toLowerCase().indexOf(stem) === 0 && (SUB_EXT.test(n) || XA_EXT.test(n)); }).slice(0, 50);
            (function next() {
                if (!near.length) { cb(null, { deleted: deleted }); return; }
                var n = near.shift();
                fsDelOne(dir + '/' + n, function (e2) { if (!e2) { deleted.push(n); } next(); });
            })();
        });
    });
}

// ---- zipped subtitle files ----
// Some subtitle addons hand out their files zipped (a ZIP, sometimes a whole season's; or gzip,
// as OpenSubtitles' old links): the TV's browser can't unpack them, so StremioK asks here
// (/fsunzip). The file is downloaded (SUBZIP_MAX at most, from anywhere but the TV itself),
// unpacked (SUBZIP_TEXT_MAX at most) and decoded as /fssub's files are (decodeText). From a ZIP
// with several subtitle files: the one named for the episode (S01E03, 1x03, E03), else the first.
var SUBZIP_MAX = 8 * 1024 * 1024, SUBZIP_TEXT_MAX = 4 * 1024 * 1024, SUBZIP_MS = 25000;
var SUBZIP_EXT = /\.(srt|ass|ssa|vtt|sub|smi|sami|txt|mpl|tmp)$/i;
function subZipGet(u, cb) {
    cb = once(cb);
    var hops = 0, r = null, gone = false;
    var timer = setTimeout(function () { stop(); cb(upError('timed out', 504)); }, SUBZIP_MS);
    function stop() { gone = true; clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} }
    function fail(e) { stop(); cb(e); }
    function get(url) {
        var pu;
        try { pu = urllib.parse(url); } catch (e) { fail(upError('not a link', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { fail(upError('a link it can\'t follow', 400)); return; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, headers: { 'User-Agent': TV_UA, 'Accept': '*/*' } };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        try {
            r = (pu.protocol === 'https:' ? https : http).get(opts, function (resp) {
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 5) {
                    resp.resume(); hops++;
                    if (!gone) { get(urllib.resolve(url, resp.headers.location)); }
                    return;
                }
                if (sc !== 200) { resp.resume(); fail(upError('HTTP ' + sc, 502)); return; }
                var chunks = [], size = 0;
                resp.on('data', function (c) {
                    if (gone) { return; }
                    size += c.length;
                    if (size > SUBZIP_MAX) { fail(upError('too large', 502)); return; }
                    chunks.push(c);
                });
                resp.on('end', function () {
                    if (gone) { return; }
                    clearTimeout(timer);
                    decompress(Buffer.concat(chunks, size), resp.headers['content-encoding'], cb);
                });
                resp.on('error', fail);
            });
            r.on('error', fail);
            guardSelf(r, function () { fail(upError('a link to the TV itself', 400)); });
        } catch (e) { fail(e); }
    }
    get(u);
    return stop;
}
// A ZIP's files: { name, method, csize, size, at (where its data starts) }, from its central
// directory (found from the end); [] when it isn't one.
function zipEntries(buf) {
    var end = -1;
    for (var i = buf.length - 22; i >= 0 && i >= buf.length - 65557; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
    }
    if (end === -1) { return []; }
    var count = buf.readUInt16LE(end + 10), pos = buf.readUInt32LE(end + 16), out = [];
    for (var k = 0; k < count && k < 2000 && pos + 46 <= buf.length; k++) {
        if (buf.readUInt32LE(pos) !== 0x02014b50) { break; }
        var flags = buf.readUInt16LE(pos + 8), method = buf.readUInt16LE(pos + 10), csize = buf.readUInt32LE(pos + 20), size = buf.readUInt32LE(pos + 24);
        var nlen = buf.readUInt16LE(pos + 28), xlen = buf.readUInt16LE(pos + 30), clen = buf.readUInt16LE(pos + 32), local = buf.readUInt32LE(pos + 42);
        var name = buf.slice(pos + 46, pos + 46 + nlen).toString((flags & 0x800) ? 'utf8' : 'binary');
        pos += 46 + nlen + xlen + clen;
        if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) { continue; }
        var at = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        if (!(flags & 1) && at + csize <= buf.length) { out.push({ name: name, method: method, csize: csize, size: size, at: at }); }   // (encrypted ones left out)
    }
    return out;
}
// Which of a ZIP's subtitle files: the episode's when s and e are given and one is named for it.
function zipPick(subs, s, e) {
    if (!subs.length) { return null; }
    if (e > 0) {
        var se = new RegExp('(^|[^0-9])(s0*' + s + '[ ._-]*e0*' + e + '|0*' + s + 'x0*' + e + ')(?![0-9])', 'i');
        var only = new RegExp('(^|[^a-z0-9])(e|ep|episode)[ ._-]*0*' + e + '(?![0-9])', 'i');
        var hit = (s > 0 ? subs.filter(function (z) { return se.test(z.name); })[0] : null) || subs.filter(function (z) { return only.test(z.name); })[0];
        if (hit) { return hit; }
    }
    return subs[0];
}
function subUnzip(u, s, e, cb) {
    cb = once(cb);
    return subZipGet(u, function (err, buf) {
        if (err) { cb(err); return; }
        function done(name, b, files) {
            if (b.length > SUBZIP_TEXT_MAX) { cb(upError('too large', 502)); return; }
            cb(null, { name: name, text: decodeText(b), files: files });
        }
        if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {   // (gzip)
            decompress(buf, 'gzip', function (ge, out) { if (ge) { cb(upError('couldn\'t unpack it', 502)); return; } done('', out, 1); });
            return;
        }
        if (!(buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50)) { done('', buf, 1); return; }   // (not packed after all: as it is)
        var subs = zipEntries(buf).filter(function (z) { return SUBZIP_EXT.test(z.name) && !/(^|\/)(__MACOSX|\.)/.test(z.name) && z.size <= SUBZIP_TEXT_MAX; });
        subs.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
        var z = zipPick(subs, s, e);
        if (!z) { cb(upError('no subtitle file in it', 404)); return; }
        var data = buf.slice(z.at, z.at + z.csize);
        if (z.method === 0) { done(z.name, data, subs.length); return; }
        if (z.method !== 8) { cb(upError('packed in a way it can\'t unpack', 502)); return; }
        decompress(data, 'deflate', function (de, out) { if (de) { cb(upError('couldn\'t unpack it', 502)); return; } done(z.name, out, subs.length); }, true);
    });
}

// ---- HTTP ----
function send(res, code, type, body) {
    try {
        if (res.headersSent) { res.end(); return; }
        var h = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
        if (!res.__noCors) { h['Access-Control-Allow-Origin'] = '*'; }   // (the USB endpoints: none, see fsAllowed)
        res.writeHead(code, h);
        res.end(typeof body === 'string' ? toBuffer(body) : body);
    } catch (e) { log('send failed: ' + (e && e.message)); }
}

// Each request is answered within REQ_MS (504 otherwise; the USB ones have their own
// limits), and at most MAX_CONNECTIONS are open at once.
var REQ_MS = 60000, MAX_CONNECTIONS = 64;
function handle(req, res) {
    try {
        var parts = String(req.url || '').split('?'), path = parts[0];
        var isFs = /^\/fs/.test(path);   // (the USB endpoints: StremioK only, no CORS; see fsAllowed)
        res.__noCors = isFs;
        if (!isFs) {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'X-StremioK, X-AIOM-Key, X-Dav-Auth, X-Dav-Cert, *');   // (named: older engines don't take *)
        }
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (path === '/health' && req.method === 'GET') { send(res, 200, 'text/plain', 'ok'); return; }
        if (/^\/app\/\d/.test(path) && req.method === 'GET' && callerProblem(req) !== 'host') { updServe(path, res); return; }   // (a downloaded version's files, for the page: see updServe)
        var who = callerProblem(req);
        // The app's own guide POSTs: a browser sends an Origin with every POST (the app's page is
        // file://: "null"); let through with the token, or the guide ticket (for an app that can't
        // read the token: see /epg/ticket), which no web page has (/epg/ only).
        if (who === 'origin' && req.method === 'POST' && /^\/(epg\/(load|get|clear)|drm\/license|dlc\/ask|entry\/give|plug\/fetch|bak\/write|fsdel|netlog|ytacct|ha)$/.test(path) && /^(null|file:\/\/)$/.test(String(req.headers.origin || '')) && (hasToken(parts[1]) || hasTicket(parts[1]))) { who = null; }   // (and a DRM license's: see drmControl)
        if (who) { send(res, 403, 'text/plain', 'not allowed (' + who + ')'); return; }
        if (req.method === 'OPTIONS') { if (isFs) { send(res, 403, 'text/plain', 'not allowed'); return; } res.writeHead(200); res.end(); return; }
        var epgPost = req.method === 'POST' && /^\/epg\/(load|get|clear)$/.test(path);   // (a guide's channels: in the body, see epgControl)
        var drmPost = req.method === 'POST' && path === '/drm/license';   // (a Widevine license request: see drmControl)
        var dlcPost = req.method === 'POST' && path === '/dlc/ask';   // (a torrent for your download client: see dlcControl)
        var givePost = req.method === 'POST' && path === '/entry/give';   // (a configuration file for the phone: see entryControl)
        var plugPost = req.method === 'POST' && path === '/plug/fetch';   // (a Nuvio plugin's request: see plugControl)
        var bakPost = req.method === 'POST' && path === '/bak/write';   // (a backup or the logs for a USB drive: see bakControl)
        var delPost = req.method === 'POST' && path === '/fsdel';   // (a file on a USB drive deleted: see fsDelete)
        var logPost = req.method === 'POST' && path === '/netlog';   // (the logs for a network folder: see netLog)
        var ytaPostReq = req.method === 'POST' && path === '/ytacct';   // (your YouTube account: see ytaControl)
        var haPost = req.method === 'POST' && path === '/ha';   // (Home Assistant over MQTT: see haControl)
        if (req.method !== 'GET' && !epgPost && !drmPost && !dlcPost && !givePost && !plugPost && !bakPost && !delPost && !logPost && !ytaPostReq && !haPost) { send(res, 405, 'text/plain', 'GET only'); return; }   // (before any work)
        if (req.url.length > (/^\/(epg\/|iptv\/m3u$)/.test(path) ? 32768 : /^\/(fsdl\/add|live\/(open|master|where)|dav\/(list|walk|sub|mi|open)|smb\/[a-z]+|dlna\/[a-z]+)$/.test(path) ? 8192 : 2048)) { send(res, 414, 'text/plain', 'request too long'); return; }   // (a download's link can be long; a guide's channels, a bitset)
        // (StremioK gave up on it — a screen left, the player closed: what it still waits for is
        // dropped; 'close' before the response finished means that on every Node)
        var leaving = [];
        function leaveAll() { var l = leaving; leaving = []; l.forEach(function (f) { try { f(); } catch (e) {} }); }
        if (!isFs && path !== '/dav/walk' && path !== '/smb/walk' && path !== '/dlna/walk' && !/^\/live\/[0-9a-f]{32}\/[tf]$/.test(path) && !/^\/net\/[0-9a-f]{32}\/f$/.test(path)) {   // (a folder's walk, a raw channel's or a file's stream: their own limits)
            var deadline = setTimeout(function () { if (!res.headersSent) { send(res, 504, 'text/plain', 'took too long'); } leaveAll(); }, REQ_MS);
            res.on('finish', function () { clearTimeout(deadline); });
            res.on('close', function () { clearTimeout(deadline); if (!res.finished) { leaveAll(); } });
        }

        if (/^\/update\//.test(path)) { updControl(req, res, path, parts[1]); return; }   // (in-place updates: see updControl)
        if (givePost) {
            if (+(req.headers['content-length'] || 0) > GIVE_MAX) { send(res, 413, 'text/plain', 'too much'); req.resume(); return; }
            var gbody = '', gover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (gover) { return; } gbody += c; if (gbody.length > GIVE_MAX) { gover = true; send(res, 413, 'text/plain', 'too much'); } });
            req.on('end', function () { if (!gover) { entryControl(req, res, path, parts[1], gbody); } });
            return;
        }
        if (bakPost || path === '/bak/read') {
            if (!entryAllowed(req, parts[1]) && !(bakPost && hasTicket(parts[1]))) { send(res, 403, 'text/plain', 'not allowed (token)'); req.resume(); return; }
            if (!bakPost) { bakControl(req, res, path, parts[1], ''); return; }
            if (+(req.headers['content-length'] || 0) > BAK_MAX) { send(res, 413, 'text/plain', 'too much'); req.resume(); return; }
            var bbody = '', bover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (bover) { return; } bbody += c; if (bbody.length > BAK_MAX) { bover = true; send(res, 413, 'text/plain', 'too much'); } });
            req.on('end', function () { if (!bover) { bakControl(req, res, path, parts[1], bbody); } });
            return;
        }
        if (path === '/ytacct') {   // (your YouTube account: see ytaControl)
            if (!ytaPostReq) { send(res, 405, 'text/plain', 'POST only'); return; }
            if (!entryAllowed(req, parts[1]) && !hasTicket(parts[1])) { send(res, 403, 'text/plain', 'not allowed (token)'); req.resume(); return; }
            if (+(req.headers['content-length'] || 0) > YTA_BODY_MAX) { send(res, 413, 'text/plain', 'too much'); req.resume(); return; }
            var ybody = '', yover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (yover) { return; } ybody += c; if (ybody.length > YTA_BODY_MAX) { yover = true; send(res, 413, 'text/plain', 'too much'); } });
            req.on('end', function () { if (!yover) { ytaControl(req, res, parts[1], ybody, leaving); } });
            return;
        }
        if (path === '/ytapp') {   // (a video StremioK couldn't play, to the TV's YouTube app: see ytAppOpen)
            if (!entryAllowed(req, parts[1]) && !hasTicket(parts[1])) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
            ytAppOpen(res, davQ(parts[1]).v || '');
            return;
        }
        if (path === '/netlog') {
            if (!logPost) { send(res, 405, 'text/plain', 'POST only'); return; }
            if (!entryAllowed(req, parts[1]) && !hasTicket(parts[1])) { send(res, 403, 'text/plain', 'not allowed (token)'); req.resume(); return; }
            if (+(req.headers['content-length'] || 0) > BAK_MAX) { send(res, 413, 'text/plain', 'too much'); req.resume(); return; }
            var lbody = '', lover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (lover) { return; } lbody += c; if (lbody.length > BAK_MAX) { lover = true; send(res, 413, 'text/plain', 'too much'); } });
            req.on('end', function () { if (!lover) { netLogControl(req, res, parts[1], lbody, leaving); } });
            return;
        }
        if (path === '/ha') {
            if (!haPost) { send(res, 405, 'text/plain', 'POST only'); req.resume(); return; }
            if (!entryAllowed(req, parts[1]) && !hasTicket(parts[1])) { send(res, 403, 'text/plain', 'not allowed (token)'); req.resume(); return; }
            if (+(req.headers['content-length'] || 0) > HA_BODY_MAX) { send(res, 413, 'text/plain', 'too much'); req.resume(); return; }
            var hbody = '', hover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (hover) { return; } hbody += c; if (hbody.length > HA_BODY_MAX) { hover = true; send(res, 413, 'text/plain', 'too much'); } });
            req.on('end', function () { if (!hover) { haControl(res, hbody); } });
            return;
        }
        if (/^\/entry\//.test(path)) { entryControl(req, res, path, parts[1]); return; }
        if (/^\/live\//.test(path)) { liveControl(req, res, path, parts[1], leaving); return; }
        if (epgPost) {   // what's asked, in the body (to EPG_BODY_MAX), after the address's own (its token)
            if (+(req.headers['content-length'] || 0) > EPG_BODY_MAX) { send(res, 413, 'text/plain', 'too much asked'); req.resume(); return; }
            var body = '', over = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (over) { return; } body += c; if (body.length > EPG_BODY_MAX) { over = true; send(res, 413, 'text/plain', 'too much asked'); } });
            req.on('end', function () { if (!over) { epgControl(req, res, path, (parts[1] ? parts[1] + '&' : '') + body); } });
            return;
        }
        if (path === '/plug/fetch' && !plugPost) { send(res, 405, 'text/plain', 'POST only'); return; }
        if (plugPost) {
            if (!entryAllowed(req, parts[1])) { send(res, 403, 'text/plain', 'not allowed (token)'); req.resume(); return; }
            if (+(req.headers['content-length'] || 0) > PLUG_ASK_MAX) { send(res, 413, 'text/plain', 'too much asked'); req.resume(); return; }
            var pbody = '', pover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (pover) { return; } pbody += c; if (pbody.length > PLUG_ASK_MAX) { pover = true; send(res, 413, 'text/plain', 'too much asked'); } });
            req.on('end', function () { if (!pover) { plugControl(res, parts[1], pbody, leaving); } });
            return;
        }
        if (drmPost) {
            if (+(req.headers['content-length'] || 0) > DRM_BODY_MAX) { send(res, 413, 'text/plain', 'too much asked'); req.resume(); return; }
            var dbody = '', dover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (dover) { return; } dbody += c; if (dbody.length > DRM_BODY_MAX) { dover = true; send(res, 413, 'text/plain', 'too much asked'); } });
            req.on('end', function () { if (!dover) { drmControl(req, res, parts[1], dbody, leaving); } });
            return;
        }
        if (dlcPost) {
            if (+(req.headers['content-length'] || 0) > DLC_BODY_MAX) { send(res, 413, 'text/plain', 'too much asked'); req.resume(); return; }
            var cbody = '', cover = false;
            req.setEncoding('utf8');
            req.on('data', function (c) { if (cover) { return; } cbody += c; if (cbody.length > DLC_BODY_MAX) { cover = true; send(res, 413, 'text/plain', 'too much asked'); } });
            req.on('end', function () { if (!cover) { dlcControl(req, res, parts[1], cbody, leaving); } });
            return;
        }
        if (/^\/epg\//.test(path)) { epgControl(req, res, path, parts[1]); return; }   // (a playlist's TV guide: see epgControl)
        if (/^\/dav\//.test(path)) { davControl(req, res, path, parts[1], leaving); return; }
        if (/^\/net\//.test(path)) { netControl(req, res, path, parts[1]); return; }
        if (/^\/smb\//.test(path)) { smbControl(req, res, path, parts[1], leaving); return; }   // (a Windows / NAS share: see smbControl)
        if (/^\/dlna\//.test(path)) { dlnaControl(req, res, path, parts[1], leaving); return; }   // (a DLNA media server: see dlnaControl)   // (a network folder's file, for the player: its ticket)   // (a network folder: see davControl)
        if (path === '/aiom/addons') { aiomControl(req, res, parts[1], leaving); return; }
        if (path === '/img') { imgControl(req, res, parts[1], leaving); return; }   // (an image's link, for a profile picture: see imgControl)
        if (path === '/iptv/read' || path === '/iptv/m3u' || path === '/iptv/forget') { iptvControl(req, res, path, parts[1]); return; }   // (an IPTV playlist read here: see iptvControl)
        if (path === '/xtvod/list' || path === '/xtvod/find') { xtvControl(req, res, path, parts[1]); return; }   // (an Xtream account's films and series: see xtvControl)
        if (path === '/stalker/list' || path === '/stalker/link' || path === '/stalker/genres' || path === '/stalker/vod' || path === '/stalker/play') { stalkerControl(req, res, path, parts[1], leaving); return; }   // (a Stalker portal: see stalkerControl)   // (AIOManager's addons: see aiomControl)   // (a live channel's sound repacked: see liveControl)   // (the phone's one-time page: see below)
        if (path === '/fsfile') {   // a USB file over HTTP, with Range: the player reads a big one from here (see fsfile in the header)
            var whyF = fsAllowed(req, parts[1]);
            if (whyF) { send(res, 403, 'text/plain', 'not allowed (' + whyF + ')'); return; }
            var fq = {};
            (parts[1] || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { fq[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
            if (!fsDirOk(fq.path || '')) { send(res, 400, 'text/plain', 'not on a USB drive'); return; }
            if (fq.xa === '1' && /\.mkv$/i.test(fq.path)) {   // (an MKV with audio files beside it, played as its own tracks: #40)
                var xu = xaUsb(), uAud = String(fq.audio || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16);
                xaSession(xu, fq.path, uAud, function (plan) { if (plan) { xaRelay(xu, fq.path, plan, req, res, null); } else { fsFileServe(req, res, fq.path); } });
                return;
            }
            fsFileServe(req, res, fq.path);
            return;
        }
        if (path === '/fsdel') {   // (a file on a USB drive deleted, a POST only: see fsDelete)
            req.resume();   // (nothing in its body)
            if (!delPost) { send(res, 405, 'text/plain', 'POST only'); return; }
            if (!_fsToken || (!entryAllowed(req, parts[1]) && !hasTicket(parts[1]))) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
            var dq = davQ(parts[1]), dp = String(dq.path || '');
            if (!fsDelOk(dp)) { send(res, 400, 'text/plain', 'not a video, subtitle or audio file on a USB drive'); return; }
            whenMounted(mountOf(dp), function (ok) {
                if (!ok) { send(res, 400, 'text/plain', 'not a USB drive' + usbSeen(dp)); return; }
                fsDelete(dp, dq.sides === '1', function (err, r) {
                    if (err) { send(res, err.status && err.status < 600 ? err.status : 500, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
                    send(res, 200, 'application/json', JSON.stringify(r));
                });
            });
            return;
        }
        if (/^\/fsdl\//.test(path)) {   // (downloads to a USB drive: see dlControl)
            var whyDl = fsAllowed(req, parts[1]);
            if (whyDl) { send(res, 403, 'text/plain', 'not allowed (' + whyDl + ')'); return; }
            dlControl(path, parts[1], res);
            return;
        }
        if (path === '/fsunzip') {   // (a zipped subtitle file: see subUnzip)
            var whyZ = fsAllowed(req, parts[1]);
            if (whyZ) { send(res, 403, 'text/plain', 'not allowed (' + whyZ + ')'); return; }
            var zq = {};
            (parts[1] || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { zq[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
            var zStop = subUnzip(String(zq.u || ''), +zq.s || 0, +zq.e || 0, function (err, r) {
                if (err) { send(res, err.status || 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
                send(res, 200, 'application/json', JSON.stringify(r));
            });
            res.on('close', function () { if (!res.finished) { zStop(); } });
            return;
        }
        if (isFs) {
            if (['/fslist', '/fswalk', '/fssub', '/fshash', '/fsmi'].indexOf(path) === -1) { send(res, 404, 'text/plain', 'not found'); return; }
            var why = fsAllowed(req, parts[1]);
            if (why) { send(res, 403, 'text/plain', 'not allowed (' + why + ')'); return; }
            var fm = (parts[1] || '').match(/(?:^|&)path=([^&]*)/), fp = '';
            try { fp = fm ? decodeURIComponent(fm[1]) : ''; } catch (e) { fp = ''; }
            if (!fsDirOk(fp)) { send(res, 400, 'text/plain', 'not on a USB drive'); return; }
            var job = path === '/fslist' ? fsList : path === '/fswalk' ? fsWalk : path === '/fssub' ? fsSub : path === '/fsmi' ? fsMediaInfo : fsHash;
            var waiting = job(fp, function (err, r) {
                if (err) { send(res, err.status || 500, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
                if (path === '/fssub') { send(res, 200, 'text/plain; charset=utf-8', r); return; }
                send(res, 200, 'application/json', JSON.stringify(r));
            });
            // (the app gone before the answer — Stop, Clear: its request closed — a walk stops;
            // 'close' before the response finished means that on every Node)
            if (path === '/fswalk') { res.on('close', function () { if (!res.finished) { fsWalkLeave(waiting); } }); }
            return;
        }
        if (path === '/ytlist') {   // (StremioK's YouTube catalogs: see ytList)
            var o = {};
            (parts[1] || '').split('&').forEach(function (kv) {
                var i = kv.indexOf('='), k = i === -1 ? kv : kv.slice(0, i), v = '';
                try { v = i === -1 ? '' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { v = ''; }
                if (['src', 'kind', 'sort', 'q', 'page', 'meta', 'brand', 'orig'].indexOf(k) !== -1) { o[k] = v.slice(0, k === 'page' ? 2000 : 300); }
            });
            o.meta = o.meta === '1';
            o.orig = o.orig === '1';
            var brand = o.brand === '1';
            delete o.brand;
            if (o.page && !/^[sb]:[A-Za-z0-9_%=-]+$/.test(o.page)) { send(res, 400, 'text/plain', 'bad page'); return; }
            limitedList(o, function (err, v) {
                if (err) { send(res, (err && err.status) || 502, 'text/plain', 'list failed: ' + ((err && err.message) || 'unknown')); return; }
                var vids = (v.items || []).filter(function (it) { return it.kind === 'video'; });
                if (!brand || !vids.length) { send(res, 200, 'application/json', JSON.stringify(v)); return; }
                brandMany(vids.map(function (it) { return it.id; }), function (b) {   // (DeArrow's titles: on copies, the list kept as YouTube gave it)
                    var out = {};
                    Object.keys(v).forEach(function (k) { out[k] = v[k]; });
                    out.items = v.items.map(function (it) {
                        var x = it.kind === 'video' && b[it.id];
                        if (!x || (!x.title && x.thumbAt === undefined)) { return it; }
                        var c = {};
                        Object.keys(it).forEach(function (k) { c[k] = it[k]; });
                        c.brand = x;
                        return c;
                    });
                    send(res, 200, 'application/json', JSON.stringify(out));
                });
            });
            return;
        }
        if (path === '/ytsb') {   // (SponsorBlock / DeArrow for the video you play)
            var vm = (parts[1] || '').match(/(?:^|&)v=([A-Za-z0-9_-]{11})(?:&|$)/);
            if (!vm) { send(res, 400, 'text/plain', 'bad video id'); return; }
            sbVideo(vm[1], function (err, r) {
                if (err) { send(res, (err && err.status) || 502, 'text/plain', 'lookup failed: ' + ((err && err.message) || 'unknown')); return; }
                send(res, 200, 'application/json', JSON.stringify(r));
            });
            return;
        }
        if (path === '/yta' || path === '/yts') { oldTvSound(res, path, parts[1]); return; }   // (a 2016 TV's YouTube sound: see oldTvMaster)
        if (path !== '/yt' && path !== '/ytinfo' && path !== '/ytsubs') { send(res, 404, 'text/plain', 'not found'); return; }
        var info = path === '/ytinfo', subs = path === '/ytsubs', subAuto = /(?:^|&)auto=1(?:&|$)/.test(parts[1] || '');

        var page = '', height = 0, fresh = false, lang = '', old = false;
        (parts[1] || '').split('&').forEach(function (kv) {
            if (kv.indexOf('u=') === 0) { try { page = decodeURIComponent(kv.slice(2)); } catch (e) {} }
            else if (kv === 'old=1') { old = true; }   // (a 2016 TV: see oldTvMaster)
            else if (kv.indexOf('h=') === 0) { height = parseInt(kv.slice(2), 10) || 0; }
            else if (kv.indexOf('fresh=') === 0) { fresh = kv.slice(6) === '1'; }
            else if (kv.indexOf('lang=') === 0) { lang = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,2}$/.test(kv.slice(5)) ? kv.slice(5) : ''; }
        });
        // YouTube pages only (the same test the app uses for playlist entries): this is
        // no general-purpose fetcher
        if (!/^https?:\/\/(?:[^\/]+\.)?youtube\.com(?::\d+)?(?:\/|$)/i.test(page) &&
            !/^https?:\/\/youtu\.be(?::\d+)?(?:\/|$)/i.test(page)) { send(res, 400, 'text/plain', 'not a YouTube page'); return; }
        page = page.replace(/^http:/i, 'https:');   // (fetched over HTTPS only)

        leaving.push(limitedResolve(page, fresh, function (err, master, links) {
            if (err || !master) { send(res, (err && err.status) || 502, 'text/plain', 'yt resolve failed: ' + ((err && err.message) || 'no manifest')); return; }
            if (subs) {   // /ytsubs: a caption track (by language; &auto=1 the automatic one) as WebVTT
                var track = null;
                ((links && links.captions) || []).forEach(function (t) { if (!track && t.lang === lang && t.auto === subAuto) { track = t; } });
                if (!track) { send(res, 404, 'text/plain', 'no such captions'); return; }
                leaving.push(httpReq('GET', track.url + '&fmt=srv1', { 'User-Agent': 'Mozilla/5.0' }, null, function (e4, sc4, xml) {
                    if (e4 || !xml) { send(res, 502, 'text/plain', 'captions fetch failed'); return; }
                    send(res, 200, 'text/vtt; charset=utf-8', srv1ToVtt(xml, track.auto));
                }, youtubeHost));
                return;
            }
            // The master's variant / segment URLs are absolute googlevideo ones that AVPlay
            // fetches directly.
            leaving.push(httpReq('GET', master, { 'User-Agent': TV_UA }, null, function (e2, sc2, body) {
                if (e2 || !body) { send(res, 502, 'text/plain', 'master fetch failed'); return; }
                if (info) {   // /ytinfo: the audio languages and the links, for the app
                    send(res, 200, 'application/json', JSON.stringify({ audio: audioLanguages(body), links: links || [], details: (links && links.details) || null,
                        chapters: (links && links.chapters) || [],
                        captions: ((links && links.captions) || []).map(function (t) { return { lang: t.lang, name: t.name, auto: t.auto }; }) }));
                    return;
                }
                var m = keepOriginalAudio(liveNoCaptions(body), lang);
                send(res, 200, 'application/vnd.apple.mpegurl', old ? oldTvMaster(filterMaster(avcOnly(m), height)) : filterMaster(m, height));
            }, videoHost));
        }));
    } catch (e) {
        log('request failed: ' + (e && e.message));
        send(res, 500, 'text/plain', 'service error');
    }
}

// ---- Live channels with choppy sound (/live/…) ----
// Some IPTV servers cut a channel's AAC sound into PES packets of a fixed size, whatever the
// frames: each packet then starts inside a frame, and the TV's player stutters on every one.
// Once a live HLS channel plays, StremioK asks here (/live/open?u=<playlist>[&ua=&ref=], its
// token or header: entryAllowed): the start of one of its segments says whether its sound is
// cut that way (liveCut). If so, a relay for it: /live/<id>/m?n= its playlists, /live/<id>/s?n=
// its segments, only the links its own playlists named (by number), each fetched with the
// channel's User-Agent and Referer. A segment comes back with its sound repacked (liveFix:
// whole ADTS frames per packet, each packet with its first frame's own time), everything else
// as it was. &force=1: the relay without the look (StremioK already knows the channel); &fix=0
// with it: the sound as it is. &cc=: the relay with closed captions too (see ccSegment).
// A raw MPEG-TS channel (one endless stream, no playlist: an Xtream account's default) is looked
// at the same way, its first LIVE_RAW_PROBE bytes (raw: true); its relay, /live/<id>/t, is the
// stream as it comes, its sound repacked on the way (liveStream); &raw=1 asks for that one.
var HLS_MASTER_MAX = 524288;   // (an HLS quality list: /live/master)
var LIVE_RAW_PROBE = 1048576, LIVE_RAW_CHUNK = 65536;
var FILE_WINDOW = 16 * 1048576;   // (a file relay's pieces asked of the host: see liveFile)
var LIVE_MAX = 4, LIVE_IDLE_MS = 5 * 60 * 1000, LIVE_LINKS = 400, LIVE_LIST_MAX = 1048576, LIVE_SEG_MAX = 32 * 1048576, LIVE_PROBE = 1536 * 1024, LIVE_MS = 20000;
var ADTS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
var _live = Object.create(null);   // (no prototype: whatever key it's asked for, nothing shared is reached)
// A link's body: cb(err, Buffer, the link it ended at). part: stop at max and keep what came
// (the look at a segment's start), else more than max is an error. Returns abort().
// For all the relay's downloads together: LIVE_ACTIVE_MAX at once, LIVE_HELD_MAX bytes held
// between them (a segment can be 32 MB; four channels' sessions don't mean four downloads):
// past either, "busy" (503), which the TV's player asks again; one let go stops at once.
var LIVE_ACTIVE_MAX = 6, LIVE_HELD_MAX = 64 * 1048576, _liveActive = 0, _liveHeld = 0;
function liveGet(u, who, max, cb, part) {
    if (_liveActive >= LIVE_ACTIVE_MAX) { cb(upError('busy: too many at once', 503)); return function () {}; }
    _liveActive++;
    var held = 0, freed = false;
    function free() { if (freed) { return; } freed = true; _liveActive--; _liveHeld -= held; held = 0; }
    var answer = cb;
    cb = once(function (err, body, at) { free(); answer(err, body, at); });
    var hops = 0, r = null, gone = false;
    function get(url) {
        var pu;
        try { pu = urllib.parse(url); } catch (e) { cb(e); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { cb(upError('a link it can\'t follow', 400)); return; }
        var h = liveHeaders(who);
        if (who.range) { h.Range = who.range; }   // (a film's piece that's part of a file: EXT-X-BYTERANGE)
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, headers: h };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        var chunks = [], size = 0, done = false;
        var timer = setTimeout(function () { end(upError('timed out', 504)); }, LIVE_MS);
        function end(err) {
            if (done) { return; }
            done = true; clearTimeout(timer);
            try { r.abort(); } catch (e) {}
            cb(err, err ? null : Buffer.concat(chunks, size), url);
        }
        try {
            r = (pu.protocol === 'https:' ? https : http).get(opts, function (resp) {
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 5) {
                    done = true; clearTimeout(timer); resp.resume(); hops++;
                    if (!gone) { get(urllib.resolve(url, resp.headers.location)); }
                    return;
                }
                if (who.range && sc === 200) { resp.resume(); end(upError('the server sent the whole file, not the part asked for', 502)); return; }
                if (sc !== 200 && !(sc === 206 && who.range)) { resp.resume(); end(upError('HTTP ' + sc, sc >= 400 && sc < 600 ? sc : 502)); return; }
                resp.on('data', function (c) {
                    if (done) { return; }
                    chunks.push(c); size += c.length; held += c.length; _liveHeld += c.length;
                    if (size >= max) { if (part) { end(null); } else { end(upError('too large', 502)); } }
                    else if (_liveHeld > LIVE_HELD_MAX) { end(upError('busy: too much at once', 503)); }
                });
                resp.on('end', function () { end(null); });
                resp.on('error', function (e) { end(e); });
            });
            r.on('error', function (e) { end(e); });
            guardSelf(r, function () { end(upError('a link to the TV itself', 400)); });
        } catch (e) { end(e); }
    }
    get(u);
    return function () { gone = true; try { if (r) { r.abort(); } } catch (e) {} free(); };
}

// MPEG-TS: a packet's PID, where its payload starts (-1: none).
function tsPid(b, i) { return ((b[i + 1] & 0x1f) << 8) | b[i + 2]; }
function tsPayload(b, i) {
    var afc = (b[i + 3] >> 4) & 3, o = i + 4;
    if (!(afc & 1)) { return -1; }
    if (afc & 2) { o += 1 + b[i + 4]; }
    return o < i + 188 ? o : -1;
}
// The program's streams and the PID its clock is on: { pcr, list: [{ type, pid }] } or null.
function tsProgram(b) {
    var pmt = -1;
    for (var i = 0; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47 || !(b[i + 1] & 0x40)) { continue; }
        var pid = tsPid(b, i), p = tsPayload(b, i);
        if (p < 0 || (pid !== 0 && pid !== pmt)) { continue; }
        var o = p + 1 + b[p], len = ((b[o + 1] & 15) << 8) | b[o + 2], last = Math.min(o + 3 + len - 4, i + 188), k;
        if (pid === 0 && b[o] === 0) {
            for (k = o + 8; k + 4 <= last; k += 4) { if ((b[k] << 8 | b[k + 1]) !== 0) { pmt = ((b[k + 2] & 0x1f) << 8) | b[k + 3]; break; } }
        } else if (pid === pmt && b[o] === 2) {
            var list = [];
            for (k = o + 12 + (((b[o + 10] & 15) << 8) | b[o + 11]); k + 5 <= last; k += 5 + (((b[k + 3] & 15) << 8) | b[k + 4])) {
                list.push({ type: b[k], pid: ((b[k + 1] & 0x1f) << 8) | b[k + 2] });
            }
            return { pcr: ((b[o + 8] & 0x1f) << 8) | b[o + 9], list: list };
        }
    }
    return null;
}
// The program's first AAC (ADTS) stream and the PID its clock is on: { audio, pcr } or null.
function tsAudio(b) {
    var pr = tsProgram(b), audio = null;
    if (!pr) { return null; }
    for (var k = 0; k < pr.list.length && audio === null; k++) { if (pr.list[k].type === 0x0f) { audio = pr.list[k].pid; } }
    return { audio: audio, pcr: pr.pcr };
}
function readPts(b, o) { return ((b[o] >> 1) & 7) * 1073741824 + ((b[o + 1] << 7) | (b[o + 2] >> 1)) * 32768 + ((b[o + 3] << 7) | (b[o + 4] >> 1)); }
function writePts(b, o, v) {
    v = Math.round(v) % 8589934592;   // (33 bits: wraps)
    var hi = Math.floor(v / 1073741824), mid = Math.floor(v / 32768) % 32768, lo = v % 32768;
    b[o] = 0x21 | (hi << 1); b[o + 1] = mid >> 7; b[o + 2] = ((mid & 127) << 1) | 1; b[o + 3] = lo >> 7; b[o + 4] = ((lo & 127) << 1) | 1;
}
function adtsAt(b, k) { return b[k] === 0xff && (b[k + 1] & 0xf6) === 0xf0; }
// Is the sound cut mid-frame? { fix, sure, why } from the start of a segment.
function liveCut(b) {
    if (!b || b.length < 188 * 10 || b[0] !== 0x47 || b[188] !== 0x47) { return { fix: false, sure: true, why: 'not MPEG-TS segments' }; }
    var pr = tsAudio(b);
    if (!pr || pr.audio === null) { return { fix: false, sure: true, why: 'no AAC sound' }; }
    if (pr.pcr === pr.audio) { return { fix: false, sure: true, why: 'its clock is on the sound' }; }
    var starts = 0, mid = 0;
    for (var i = 0; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47 || tsPid(b, i) !== pr.audio || !(b[i + 1] & 0x40)) { continue; }
        var p = tsPayload(b, i);
        if (p < 0 || b[p] !== 0 || b[p + 1] !== 0 || b[p + 2] !== 1) { continue; }
        var d = p + 9 + b[p + 8];
        if (d + 1 >= i + 188) { continue; }
        starts++;
        if (!adtsAt(b, d)) { mid++; }
    }
    if (starts < 2) { return { fix: false, sure: false, why: 'too little sound to tell' }; }
    return { fix: mid * 2 > starts, sure: true, why: mid + ' of ' + starts + ' sound packets start mid-frame' };
}
// A relay's state for its sound, across its segments (each the next one: what's left of a
// frame at a segment's end goes on in the next).
function liveAudio() { return { pid: null, pcr: null, sid: 0xc0, buf: allocBuffer(0), base: 0, marks: [], prev: null, prevDur: 0, cc: 0, seq: null, wait: true }; }
// The complete frames at the front of what's come so far, each with its time: a packet's own
// for the first frame starting in it, else the frame before's plus one frame.
function liveFrames(a, group) {
    while (a.buf.length >= 7) {
        var x = a.buf, k;
        if (!adtsAt(x, 0)) {   // (a frame's tail, or what can't be read: up to the next frame)
            for (k = 1; k + 1 < x.length && !adtsAt(x, k); k++) {}
            liveDrop(a, k);
            continue;
        }
        var len = ((x[3] & 3) << 11) | (x[4] << 3) | (x[5] >> 5), rate = ADTS_RATES[(x[2] >> 2) & 15];
        if (len < 7 || !rate) { liveDrop(a, 1); continue; }
        if (x.length < len) { break; }
        var pts = null;
        while (a.marks.length && a.marks[0][0] <= a.base) { pts = a.marks.shift()[1]; }
        if (pts === null && a.prev !== null) { pts = a.prev + a.prevDur; }
        a.prev = pts; a.prevDur = 1024 * 90000 / rate * ((x[6] & 3) + 1);
        if (pts !== null) { group.push({ data: x.slice(0, len), pts: pts, dur: a.prevDur }); }
        liveDrop(a, len);
    }
}
function liveDrop(a, k) { a.buf = a.buf.slice(k); a.base += k; }
// Frames out as PES packets (one per run of frames back to back), in TS packets.
function livePes(a, group) {
    var out = [], run = [];
    function pes() {
        if (!run.length) { return; }
        var payload = Buffer.concat(run.map(function (f) { return f.data; })), head = allocBuffer(14), plen = 8 + payload.length;
        head[0] = 0; head[1] = 0; head[2] = 1; head[3] = a.sid;
        if (plen > 65535) { plen = 0; }
        head[4] = plen >> 8; head[5] = plen & 255; head[6] = 0x84; head[7] = 0x80; head[8] = 5;
        writePts(head, 9, run[0].pts);
        var all = Buffer.concat([head, payload]);
        for (var o = 0; o < all.length; o += 184) {
            var n = Math.min(184, all.length - o), t = allocBuffer(188), h = 4;
            t[0] = 0x47; t[1] = (o === 0 ? 0x40 : 0) | ((a.pid >> 8) & 0x1f); t[2] = a.pid & 255;
            if (n < 184) {
                var af = 183 - n;
                t[3] = 0x30 | a.cc; t[4] = af;
                if (af > 0) { t[5] = 0; t.fill(0xff, 6, 5 + af); }
                h = 5 + af;
            } else { t[3] = 0x10 | a.cc; }
            a.cc = (a.cc + 1) & 15;
            all.copy(t, h, o, o + n);
            out.push(t);
        }
        run = [];
    }
    group.forEach(function (f) {
        var last = run[run.length - 1];
        if (last && Math.abs(f.pts - (last.pts + last.dur)) > last.dur / 2) { pes(); }
        run.push(f);
    });
    pes();
    return Buffer.concat(out);
}
// A segment with its sound repacked; seq: its number in the playlist (the one after the last:
// it goes on from it; another: its sound from its first packet start).
function liveFix(s, b, seq) {
    var a = s.a;
    if (b.length < 188 || b[0] !== 0x47) { return b; }
    var pr = tsAudio(b);
    if (pr && pr.audio !== null) {
        if (a.pid !== pr.audio) { s.a = a = liveAudio(); a.pid = pr.audio; }
        a.pcr = pr.pcr;
    }
    if (a.pid === null || a.pcr === a.pid) { return b; }
    if (a.seq === null || seq !== a.seq + 1) { a.buf = allocBuffer(0); a.marks = []; a.prev = null; a.wait = true; }
    a.seq = seq;
    var out = [], from = 0, group = [];
    for (var i = 0; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47) { a.seq = null; return b; }   // (lost sync: as it is)
        if (tsPid(b, i) !== a.pid) { continue; }
        if (i > from) { out.push(b.slice(from, i)); }
        from = i + 188;
        var p = tsPayload(b, i), d = p;
        if (p < 0) { continue; }
        if (b[i + 1] & 0x40) {
            if (b[p] !== 0 || b[p + 1] !== 0 || b[p + 2] !== 1) { continue; }
            a.sid = b[p + 3];
            d = p + 9 + b[p + 8];
            if (group.length) { out.push(livePes(a, group)); group = []; }   // (what came before it, here)
            if (b[p + 7] & 0x80) { a.marks.push([a.base + a.buf.length, readPts(b, p + 9)]); }
            a.wait = false;
        }
        if (a.wait || d >= i + 188) { continue; }
        a.buf = Buffer.concat([a.buf, b.slice(d, i + 188)]);
        liveFrames(a, group);
    }
    if (from < b.length - b.length % 188) { out.push(b.slice(from, b.length - b.length % 188)); }
    if (group.length) { out.push(livePes(a, group)); }
    return Buffer.concat(out);
}

// ---- A live channel's closed captions (CEA-608, inside its picture) ----
// Some channels carry their subtitles as closed captions in the video itself (ATSC A/53: in each
// picture's own data, 'GA94'), which the TV's player doesn't show. The look (/live/open) says
// which caption channels have text (cc: [{ ch: 'CC1', lang }]); asked for (&cc=CC1-en,CC3), the
// relay adds a subtitle track for each: a WebVTT playlist (/live/<id>/c?n=) whose segments
// (/live/<id>/v?n=) hold the captions of the picture's own segments, read from them as they pass
// (one download for both: liveShared). CC1/CC2 are the first field's two channels, CC3/CC4 the
// second's. Pop-on captions (films) become a cue each; roll-up ones (live shows) a cue per
// finished line, with the lines above it.
var CC_KEEP = 30, CC_BODIES = 2, CC_BODY_MAX = 8 * 1048576, CC_BODY_MS = 30000, CC_PROBE = 8 * 1048576;
var CC_VIDEO = { 0x1b: true, 0x24: true, 0x02: false };   // (H.264, HEVC: their bytes escaped; MPEG-2 video: not)
var CC_ROW = [11, 1, 3, 12, 14, 5, 7, 9];   // (a row code's first byte, low 3 bits: its row, 1–15; the next one down with 0x20 in the second)
var CC_BASIC = { 0x2a: 'á', 0x5c: 'é', 0x5e: 'í', 0x5f: 'ó', 0x60: 'ú', 0x7b: 'ç', 0x7c: '÷', 0x7d: 'Ñ', 0x7e: 'ñ', 0x7f: '█' };
var CC_SPECIAL = '®°½¿™¢£♪à èâêîôû';
var CC_EXT = ['ÁÉÓÚÜü‘¡*’—©℠•“”ÀÂÇÈÊËëÎÏïÔÙùÛ«»',
    'ÃãÍÌìÒòÕõ{}\\^_|~ÄäÖöß¥¤¦ÅåØø┌┐└┘'];
var CC_WORDS = { en: / (the|you|and|that|what|this|it|is|to|of|don't|i'm|we|are)(?= )/g, es: / (que|el|los|las|es|por|una|con|para|está|qué|no|lo|se|del)(?= )/g, pt: / (não|você|uma|com|para|isso|está|que|o|é|do|da)(?= )/g };
var GA94 = toBuffer('GA94');
var _ccTag = 0;
// A picture's caption pairs: [field, b1, b2, …] (parity off; empty ones left out).
function ccPairs(d, esc) {
    var out = [], k = 0;
    while ((k = d.indexOf(GA94, k)) >= 0) {
        var at = k, w, i;
        k += 4;
        if (!((at >= 3 && d[at - 3] === 0xb5 && d[at - 2] === 0 && d[at - 1] === 0x31) || (at >= 4 && d[at - 4] === 0 && d[at - 3] === 0 && d[at - 2] === 1 && d[at - 1] === 0xb2))) { continue; }
        if (d[k] !== 3) { continue; }
        w = d.slice(k + 1, k + 1 + 2 + 31 * 3 + 12);
        if (esc) {   // (H.264 / HEVC: a 3 after two zeros is only there to break a start code)
            var raw = w, z = 0;
            w = [];
            for (i = 0; i < raw.length; i++) { if (z >= 2 && raw[i] === 3) { z = 0; continue; } w.push(raw[i]); z = raw[i] === 0 ? z + 1 : 0; }
        }
        if (w.length < 2 || !(w[0] & 0x40)) { continue; }
        for (i = 0; i < (w[0] & 0x1f) && 2 + 3 * i + 2 < w.length; i++) {
            var m = w[2 + 3 * i], b1 = w[3 + 3 * i] & 0x7f, b2 = w[4 + 3 * i] & 0x7f;
            if ((m & 4) && (m & 3) < 2 && (b1 || b2)) { out.push(m & 3, b1, b2); }
        }
    }
    return out;
}
// A segment's pictures with captions, in the order they're shown: { start, end, frames: [{ pts,
// pairs }] } (times unwrapped from the first picture's), or null (no video it can read).
function ccFrames(b) {
    var pr = tsProgram(b), v = null, i;
    if (!pr) { return null; }
    for (i = 0; i < pr.list.length && !v; i++) { if (CC_VIDEO[pr.list[i].type] !== undefined) { v = pr.list[i]; } }
    if (!v) { return null; }
    var esc = CC_VIDEO[v.type], frames = [], cur = null, base = null, lo = null, hi = null, n = 0;
    function done() {
        if (!cur) { return; }
        var d = Buffer.concat(cur.parts);
        cur.parts = null;
        if (cur.pts !== null) {
            if (base === null) { base = cur.pts; }
            var r = cur.pts - base;
            if (r > 4294967296) { r -= 8589934592; } else if (r < -4294967296) { r += 8589934592; }
            cur.pts = base + r; n++;
            if (lo === null || cur.pts < lo) { lo = cur.pts; }
            if (hi === null || cur.pts > hi) { hi = cur.pts; }
            cur.pairs = ccPairs(d, esc);
            if (cur.pairs.length) { frames.push(cur); }
        }
        cur = null;
    }
    for (i = 0; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47) { break; }
        if (tsPid(b, i) !== v.pid) { continue; }
        var p = tsPayload(b, i);
        if (p < 0) { continue; }
        if (b[i + 1] & 0x40) {
            done();
            if (b[p] !== 0 || b[p + 1] !== 0 || b[p + 2] !== 1 || p + 9 + b[p + 8] > i + 188) { continue; }
            cur = { pts: (b[p + 7] & 0x80) ? readPts(b, p + 9) : null, parts: [b.slice(p + 9 + b[p + 8], i + 188)] };
        } else if (cur) { cur.parts.push(b.slice(p, i + 188)); }
    }
    done();
    if (lo === null) { return null; }
    frames.sort(function (x, y) { return x.pts - y.pts; });
    return { start: lo, end: hi + (n > 1 ? (hi - lo) / (n - 1) : 3003), frames: frames };
}
function ccRows() { var r = []; for (var i = 0; i < 15; i++) { r.push([]); } return r; }
// One caption channel: what's on screen (rows) and what's being written off it (back, pop-on),
// the cursor, and the cue it shows since when.
function ccChan() { return { mode: 'pop', rows: ccRows(), back: ccRows(), roll: 2, row: 14, col: 0, shown: '', since: 0, out: null, seen: '' }; }
function ccField() { return { ch: 0, last: -1, xds: false }; }
function ccState() { return { f: [ccField(), ccField()], d: [ccChan(), ccChan(), ccChan(), ccChan()], seq: null, segs: Object.create(null), order: [] }; }
function ccText(rows) {
    var out = [];
    for (var r = 0; r < rows.length; r++) { var s = rows[r].join('').replace(/^\s+|\s+$/g, ''); if (s) { out.push(s); } }
    return out.join('\n');
}
// The screen changed (or may have): the cue up to now out, a new one from now.
function ccCommit(c, t) {
    var s = ccText(c.rows);
    if (s === c.shown) { return; }
    if (c.shown && c.out && t > c.since) { c.out.push({ from: c.since, to: t, text: c.shown }); }
    c.shown = s; c.since = t;
}
function ccPut(c, ch) {
    if (c.mode === 'text') { return; }
    var line = (c.mode === 'pop' ? c.back : c.rows)[c.row];
    while (line.length < c.col) { line.push(' '); }
    line[c.col] = ch;
    if (c.col < 31) { c.col++; }
    if (c.seen.length < 4000) { c.seen += ch; }
}
function ccRoll(c) {   // (roll-up: the lines move up one, the bottom one starts empty)
    var top = c.row - c.roll + 1, r;
    for (r = 0; r < 15; r++) { if (r < top || r > c.row) { c.rows[r] = []; } }
    for (r = Math.max(top, 0); r < c.row; r++) { c.rows[r] = c.rows[r + 1]; }
    c.rows[c.row] = []; c.col = 0;
}
// A control code (its channel bit off: 0x10–0x17 first).
function ccControl(c, b1, b2, t) {
    if ((b1 === 0x14 || b1 === 0x15) && b2 >= 0x20 && b2 <= 0x2f) {
        var line = (c.mode === 'pop' ? c.back : c.rows)[c.row];
        if (b2 === 0x20) { c.mode = 'pop'; }   // (resume loading: pop-on)
        else if (b2 === 0x21) { if (c.col > 0) { c.col--; if (line.length > c.col) { line[c.col] = ' '; } } }   // (backspace)
        else if (b2 === 0x24) { if (line.length > c.col) { line.length = c.col; } }   // (delete to the end of the row)
        else if (b2 >= 0x25 && b2 <= 0x27) {   // (roll-up, 2–4 rows)
            if (c.mode !== 'roll') { c.rows = ccRows(); c.back = ccRows(); c.row = 14; c.col = 0; }
            c.mode = 'roll'; c.roll = b2 - 0x23;
            ccCommit(c, t);
        }
        else if (b2 === 0x29) { c.mode = 'paint'; }   // (paint-on)
        else if (b2 === 0x2a || b2 === 0x2b) { c.mode = 'text'; }   // (text mode: not captions)
        else if (b2 === 0x2c) { c.rows = ccRows(); ccCommit(c, t); }   // (erase what's shown)
        else if (b2 === 0x2d) { if (c.mode === 'roll') { ccCommit(c, t); ccRoll(c); } else { if (c.mode === 'paint') { ccCommit(c, t); } c.col = 0; } }   // (carriage return: roll-up shows the lines as they stand once one's finished)
        else if (b2 === 0x2e) { c.back = ccRows(); }   // (erase what's being written)
        else if (b2 === 0x2f) { var x = c.rows; c.rows = c.back; c.back = x; c.mode = 'pop'; ccCommit(c, t); }   // (end of caption: it shows)
        return;
    }
    if (b1 === 0x17 && b2 >= 0x21 && b2 <= 0x23) { c.col = Math.min(31, c.col + b2 - 0x20); return; }   // (tab)
    if (b1 === 0x11 && b2 >= 0x20 && b2 <= 0x2f) { ccPut(c, ' '); return; }   // (a style change: shows as a space)
    if (b1 === 0x11 && b2 >= 0x30 && b2 <= 0x3f) { ccPut(c, CC_SPECIAL.charAt(b2 - 0x30)); return; }
    if ((b1 === 0x12 || b1 === 0x13) && b2 >= 0x20 && b2 <= 0x3f) {   // (an accented letter: in place of the plain one sent before it)
        if (c.col > 0) { c.col--; }
        ccPut(c, CC_EXT[b1 - 0x12].charAt(b2 - 0x20));
        return;
    }
    if (b2 >= 0x40 && b2 <= 0x7f && !(b1 === 0x10 && b2 >= 0x60)) {   // (a row and indent)
        var row = CC_ROW[b1 & 7] + ((b2 & 0x20) ? 1 : 0) - 1;
        if (c.mode === 'roll' && row !== c.row) {   // (the roll-up lines move to it)
            var moved = ccRows();
            for (var k = 0; k < c.roll; k++) { if (c.row - k >= 0 && row - k >= 0) { moved[row - k] = c.rows[c.row - k]; } }
            c.rows = moved;
        }
        if (c.mode === 'paint') { ccCommit(c, t); }
        c.row = row; c.col = (b2 & 0x10) ? ((b2 & 0x0e) >> 1) * 4 : 0;
    }
}
function ccFeed(st, field, b1, b2, t) {
    var f = st.f[field], c;
    if (b1 >= 0x01 && b1 <= 0x0f) { f.xds = b1 !== 0x0f; f.last = -1; return; }   // (programme data, not captions)
    if (b1 >= 0x10 && b1 <= 0x1f) {
        f.xds = false;
        var code = (b1 << 8) | b2;
        if (code === f.last) { f.last = -1; return; }   // (each control code is sent twice)
        f.last = code; f.ch = (b1 & 0x08) ? 1 : 0;
        ccControl(st.d[field * 2 + f.ch], b1 & 0xf7, b2, t);
        return;
    }
    if (f.xds) { return; }
    f.last = -1; c = st.d[field * 2 + f.ch];
    if (b1 >= 0x20) { ccPut(c, CC_BASIC[b1] || String.fromCharCode(b1)); }
    if (b2 >= 0x20) { ccPut(c, CC_BASIC[b2] || String.fromCharCode(b2)); }
}
// A segment's cues per caption channel ({ start, cues: [[…CC1], …] }), read once (by number:
// asked again, the same), the channels going on from the segment before when it's the next one.
function ccSegment(st, b, seq) {
    if (st.segs[seq]) { return st.segs[seq]; }
    var fr = ccFrames(b), seg = { start: fr ? fr.start : 0, cues: [[], [], [], []] }, k;
    if (!fr || st.seq === null || seq !== st.seq + 1) { st.f = [ccField(), ccField()]; st.d = [ccChan(), ccChan(), ccChan(), ccChan()]; }
    st.seq = fr ? seq : null;
    if (fr) {
        for (k = 0; k < 4; k++) { st.d[k].out = seg.cues[k]; st.d[k].since = fr.start; }
        fr.frames.forEach(function (f) { for (var j = 0; j + 2 < f.pairs.length; j += 3) { ccFeed(st, f.pairs[j], f.pairs[j + 1], f.pairs[j + 2], f.pts); } });
        for (k = 0; k < 4; k++) {   // (what's still on: up to the segment's end, and on from the next one's start)
            var c = st.d[k];
            if (c.shown && fr.end > c.since) { c.out.push({ from: c.since, to: fr.end, text: c.shown }); }
            c.out = null;
        }
    }
    st.segs[seq] = seg; st.order.push(seq);
    while (st.order.length > CC_KEEP) { delete st.segs[st.order.shift()]; }
    return seg;
}
// Which caption channels have text in a segment, and their language when the words say it:
// [{ ch: 'CC1', lang: 'en' }] (null: no captions in it at all).
function ccFound(b) {
    var fr = ccFrames(b);
    if (!fr || !fr.frames.length) { return null; }
    var st = ccState(), out = [];
    fr.frames.forEach(function (f) { for (var j = 0; j + 2 < f.pairs.length; j += 3) { ccFeed(st, f.pairs[j], f.pairs[j + 1], f.pairs[j + 2], f.pts); } });
    st.d.forEach(function (c, k) {
        var words = ' ' + c.seen.replace(/[^A-Za-zÀ-ÿ']+/g, ' ').toLowerCase() + ' ';
        if (!/[a-zà-ÿ]{2}/.test(words)) { return; }
        var best = '', n1 = 0, n2 = 0;
        Object.keys(CC_WORDS).forEach(function (l) {
            var n = (words.match(CC_WORDS[l]) || []).length;
            if (n > n1) { n2 = n1; n1 = n; best = l; } else if (n > n2) { n2 = n; }
        });
        out.push({ ch: 'CC' + (k + 1), lang: n1 >= 3 && n1 >= n2 * 1.5 ? best : '' });
    });
    return out;
}
function ccTime(v) {
    v = Math.max(0, Math.round(v / 90));
    function two(x) { return (x < 10 ? '0' : '') + x; }
    var ms = v % 1000;
    return two(Math.floor(v / 3600000)) + ':' + two(Math.floor(v / 60000) % 60) + ':' + two(Math.floor(v / 1000) % 60) + '.' + (ms < 100 ? (ms < 10 ? '00' : '0') : '') + ms;
}
// A segment's WebVTT for caption channel k (0–3): its times on the picture's own clock.
function ccVtt(seg, k) {
    var out = ['WEBVTT', 'X-TIMESTAMP-MAP=MPEGTS:' + ((Math.round(seg.start) % 8589934592) + 8589934592) % 8589934592 + ',LOCAL:00:00:00.000', ''];
    seg.cues[k].forEach(function (q) {
        out.push(ccTime(q.from - seg.start) + ' --> ' + ccTime(q.to - seg.start), q.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), '');
    });
    return out.join('\n');
}
// The caption channels asked for: [{ k: 0–3, lang }] from 'CC1-en,CC3' (others left out).
function ccAsked(v) {
    var out = [];
    String(v || '').split(',').forEach(function (x) {
        var m = /^CC([1-4])(?:-([a-z]{2,3}))?$/.exec(x);
        if (m && !out.some(function (o) { return o.k === m[1] - 1; })) { out.push({ k: m[1] - 1, lang: m[2] || '' }); }
    });
    return out;
}
// A segment downloaded once for its picture and its captions, whichever asks first: kept a
// little (CC_BODIES, each up to CC_BODY_MAX, CC_BODY_MS) for the other. Returns its leave():
// the download stops when no one waits for it any more.
function liveShared(url, s, max, cb) {   // (as liveGet: s, the relay, is who asks)
    var now = Date.now(), e = s.got[url];
    Object.keys(s.got).forEach(function (u) { var x = s.got[u]; if (x.body && now - x.t > CC_BODY_MS) { delete s.got[u]; } });
    e = s.got[url];
    if (e && e.body) { cb(null, e.body, e.at); return function () {}; }
    if (!e) {
        e = s.got[url] = { cbs: [], tag: ++_ccTag };
        e.stop = liveGet(url, s, max, function (err, body, at) {
            var cbs = e.cbs;
            e.cbs = [];
            if (s.got[url] === e) {
                if (err || body.length > CC_BODY_MAX) { delete s.got[url]; }
                else {
                    e.body = body; e.at = at; e.t = Date.now();
                    var kept = Object.keys(s.got).filter(function (u) { return s.got[u].body; }).sort(function (x, y) { return s.got[x].tag - s.got[y].tag; });
                    while (kept.length > CC_BODIES) { delete s.got[kept.shift()]; }
                }
            }
            cbs.forEach(function (f) { f(err, body, at); });
        });
    }
    e.cbs.push(cb);
    return function () {
        var i = e.cbs.indexOf(cb);
        if (i >= 0) { e.cbs.splice(i, 1); }
        if (!e.cbs.length && !e.body) { if (s.got[url] === e) { delete s.got[url]; } e.stop(); }
    };
}
// The top playlist with the captions as subtitle tracks: a quality list gets them added (each
// quality naming them); a plain one is put under a made-up quality list of its own (p).
function ccMaster(s, text, base) {
    var pre = liveBase(s), lines = String(text).split(/\r?\n/), uris = lines.map(function (l) { return l.trim(); }).filter(function (l) { return l && l.charAt(0) !== '#'; });
    if (!uris.length || /#EXT-X-STREAM-INF:[^\n]*SUBTITLES=|#EXT-X-KEY:METHOD=(?!NONE)|#EXT-X-MAP/.test(text)) { return liveRewrite(s, text, base); }
    var master = /#EXT-X-STREAM-INF/.test(text), media = master ? urllib.resolve(base, uris[0]) : base;
    var tracks = s.cc.map(function (c) {
        var name = 'Closed captions (CC' + (c.k + 1) + ')';
        return '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="cc",NAME="' + name + '",' + (c.lang ? 'LANGUAGE="' + c.lang + '",' : '') + 'DEFAULT=NO,AUTOSELECT=YES,FORCED=NO,URI="' + pre + 'c?n=' + liveLink(s, media, 'c', undefined, c.k) + '"';
    });
    if (!master) {
        return ['#EXTM3U'].concat(tracks, ['#EXT-X-STREAM-INF:BANDWIDTH=2000000,SUBTITLES="cc"', pre + 'p?n=' + liveLink(s, base, 'p')]).join('\n') + '\n';
    }
    var out = liveRewrite(s, text, base).split('\n').map(function (l) { return /^#EXT-X-STREAM-INF:/.test(l.trim()) ? l.replace(/\s+$/, '') + ',SUBTITLES="cc"' : l; });
    var head = 0;
    while (head < out.length && !/^#EXTM3U/.test(out[head].trim())) { head++; }
    return out.slice(0, head + 1).concat(tracks, out.slice(head + 1)).join('\n');
}
// A caption track's playlist: the picture's own segments, each as its captions (v).
function ccList(s, text, base, k) {
    var sq = /#EXT-X-MEDIA-SEQUENCE:\s*(\d+)/.exec(text), seq = sq ? +sq[1] : 0, pre = liveBase(s);
    return String(text).split(/\r?\n/).filter(function (ln) { return !/^#EXT-X-(KEY|MAP|BYTERANGE|STREAM-INF|MEDIA:|I-FRAME)/.test(ln.trim()); }).map(function (ln) {
        var t = ln.trim();
        if (!t || t.charAt(0) === '#') { return ln; }
        return pre + 'v?n=' + liveLink(s, urllib.resolve(base, t), 'v', seq++, k);
    }).join('\n');
}

// A playlist with its links through the relay: a master's variants and renditions (m), a media
// playlist's segments (s, numbered from its media sequence); encrypted or fMP4 segments, keys:
// fetched directly (their absolute links).
// A film's relay (&film=1: HLS through StremioK's service) keeps every link (up to
// LIVE_FILM_LINKS: seeking goes back to any of them), a live channel's its last LIVE_LINKS.
// raw: a key, an init section or an encrypted / fMP4 piece, passed on as it is; range: a byte
// range of its link ('bytes=a-b').
var LIVE_FILM_LINKS = 30000, LIVE_FILM_IDLE_MS = 3 * 3600 * 1000;
function liveLink(s, url, kind, seq, ch, raw, range) {
    var key = kind + (ch !== undefined ? ch : '') + (range ? '@' + range : '') + ' ' + url;
    if (s.at[key] !== undefined) { return s.at[key]; }
    var n = s.next++, keep = s.film ? LIVE_FILM_LINKS : LIVE_LINKS;
    s.links[n] = { url: url, kind: kind, seq: seq, ch: ch, key: key, raw: !!raw, range: range || '' };
    s.at[key] = n;
    var old = s.links[n - keep];
    if (old) { delete s.at[old.key]; delete s.links[n - keep]; }
    return n;
}
// EXT-X-BYTERANGE's "<length>[@<offset>]" as a Range header, after the one before it (a piece
// without an offset follows the last of the same link): { range, end } or null.
function liveRange(v, last, url) {
    var m = /^\s*(\d+)(?:@(\d+))?\s*$/.exec(v || '');
    if (!m) { return null; }
    var len = +m[1], off = m[2] !== undefined ? +m[2] : (last && last.url === url ? last.end : 0);
    if (!(len > 0)) { return null; }
    return { range: 'bytes=' + off + '-' + (off + len - 1), end: off + len, url: url };
}
function liveBase(s) { return 'http://localhost:' + PORT + '/live/' + s.id + '/'; }
function liveEntry(s) { return liveBase(s) + (s.raw ? 't' : 'm?n=' + s.top); }   // (the link the player opens)
// Where an MPEG-TS stream's packets start (three in a row), or -1.
function tsSync(b) {
    for (var i = 0; i < 188 && i + 376 < b.length; i++) { if (b[i] === 0x47 && b[i + 188] === 0x47 && b[i + 376] === 0x47) { return i; } }
    return -1;
}
// A raw channel's relay (/live/<id>/t): the stream fetched with its headers and passed on as it
// comes, in whole TS packets, its sound repacked chunk by chunk (liveFix: each chunk the next one,
// what's left of a frame going on in the next). One at a time per relay (the player opening it
// again: the old one stops); the TV's player reading slowly holds the server back (no piling up).
function liveStream(s, req, res) {
    if (s.stop) { s.stop(); }
    var r = null, gone = false, seq = 0, carry = null, started = false, hops = 0, synced = false;
    s.a = liveAudio();
    function stop() { gone = true; try { if (r) { r.abort(); } } catch (e) {} if (s.stop === stop) { s.stop = null; } }
    s.stop = stop;
    res.on('close', stop);
    function fail(code, why) { if (gone) { return; } if (!started) { send(res, code, 'text/plain', 'failed: ' + why); } else { try { res.end(); } catch (e) {} } stop(); }
    var timer = setTimeout(function () { if (!started) { fail(504, 'timed out'); } }, LIVE_MS);
    // A chunk's whole packets out, its sound repacked (what's after its last whole packet kept for
    // the next): false when the player has enough for now.
    function pass(b) {
        var whole = b.length - b.length % 188, out = b.slice(0, whole);
        carry = whole < b.length ? b.slice(whole) : null;
        if (!whole) { return true; }
        if (s.fix) { try { out = liveFix(s, out, seq); } catch (e) { log('live (raw): ' + (e && e.message)); s.a = liveAudio(); } }
        seq++;
        return res.write(out);
    }
    function get(url) {
        var pu;
        try { pu = urllib.parse(url); } catch (e) { fail(400, 'bad link'); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { fail(400, 'a link it can\'t follow'); return; }
        var h = liveHeaders(s);
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, headers: h };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        try {
            r = (pu.protocol === 'https:' ? https : http).get(opts, function (resp) {
                if (gone) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 5) { resp.resume(); hops++; get(urllib.resolve(url, resp.headers.location)); return; }
                if (sc !== 200) { resp.resume(); clearTimeout(timer); fail(sc >= 400 && sc < 600 ? sc : 502, 'HTTP ' + sc); return; }
                clearTimeout(timer);
                started = true;
                res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
                resp.on('data', function (c) {
                    if (gone) { return; }
                    s.last = Date.now();
                    var b = carry ? Buffer.concat([carry, c]) : c;
                    if (!synced) {   // (the stream's first bytes: from its first packet)
                        var at = tsSync(b);
                        if (at < 0) { carry = b.length > 1024 ? b.slice(-376) : b; return; }
                        b = b.slice(at); synced = true;
                    }
                    if (b.length < LIVE_RAW_CHUNK && !(seq === 0 && b.length >= 188 * 3)) { carry = b; return; }   // (whole chunks: fewer, larger pieces to repack)
                    if (!pass(b)) { resp.pause(); res.once('drain', function () { if (!gone) { resp.resume(); } }); }
                });
                resp.on('end', function () {   // (what's held back goes too)
                    if (gone) { return; }
                    if (carry && synced) { pass(carry); }
                    try { res.end(); } catch (e) {}
                    stop();
                });
                resp.on('error', function () { fail(502, 'the stream broke off'); });
            });
            r.on('error', function (e) { fail(502, (e && (e.code || e.message)) || 'unknown'); });
            guardSelf(r, function () { fail(400, 'a link to the TV itself'); });
        } catch (e) { fail(502, (e && e.message) || 'unknown'); }
    }
    get(s.raw);
}
function liveRewrite(s, text, base) {
    var master = /#EXT-X-STREAM-INF/.test(text), direct = !master && /#EXT-X-KEY:METHOD=(?!NONE)|#EXT-X-MAP/.test(text);
    var sq = /#EXT-X-MEDIA-SEQUENCE:\s*(\d+)/.exec(text), seq = sq ? +sq[1] : 0, pre = liveBase(s);
    var span = null, last = null;   // (a film's: the byte range of the next piece, and of the one before)
    return String(text).split(/\r?\n/).map(function (ln) {
        var t = ln.trim();
        if (!t) { return ln; }
        if (t.charAt(0) === '#') {
            if (s.film && /^#EXT-X-BYTERANGE:/.test(t)) { span = t.slice(17); return ln; }
            return t.replace(/URI="([^"]*)"/, function (all, v) {
                var abs = urllib.resolve(base, v);
                if (/^#EXT-X-MEDIA:/.test(t)) { return 'URI="' + pre + 'm?n=' + liveLink(s, abs, 'm') + '"'; }
                if (s.film && /^#EXT-X-(KEY|MAP|SESSION-KEY):/.test(t)) {   // (a film's key or init section: with its headers too)
                    var br = /^#EXT-X-MAP:/.test(t) && /BYTERANGE="([^"]*)"/.exec(t), r = br ? liveRange(br[1], null, abs) : null;
                    return 'URI="' + pre + 's?n=' + liveLink(s, abs, 's', -1, undefined, true, r ? r.range : '') + '"';
                }
                return 'URI="' + abs + '"';
            });
        }
        var abs = urllib.resolve(base, t);
        if (master) { return pre + 'm?n=' + liveLink(s, abs, 'm'); }
        if (s.film) {
            var rg = span !== null ? liveRange(span, last, abs) : null;
            span = null; last = rg;
            return pre + 's?n=' + liveLink(s, abs, 's', seq++, undefined, direct, rg ? rg.range : '');
        }
        if (direct) { seq++; return abs; }
        return pre + 's?n=' + liveLink(s, abs, 's', seq++);
    }).join('\n');
}
// opts: { fix: the sound repacked, cc: the caption channels added (ccAsked) }.
function liveSession(u, who, opts) {
    var ids = Object.keys(_live);
    if (ids.length >= LIVE_MAX) {   // (the one asked for longest ago goes)
        ids.sort(function (x, y) { return _live[x].last - _live[y].last; });
        if (_live[ids[0]].stop) { _live[ids[0]].stop(); }   // (a raw stream it was relaying: stopped)
        delete _live[ids[0]];
    }
    var raw = !!opts.raw && !opts.film;
    var s = { id: crypto.randomBytes(16).toString('hex'), ua: who.ua, ref: who.ref, cookie: who.cookie || '', origin: who.origin || '', accept: who.accept || '', lang: who.lang || '', links: {}, at: {}, next: 0, last: Date.now(), a: liveAudio(),
        fix: opts.fix !== false && !opts.film, cc: opts.cc && opts.cc.length && !opts.film && !raw ? opts.cc : null, film: !!opts.film, c: ccState(), got: Object.create(null),
        raw: raw ? u : null };
    _live[s.id] = s;
    s.top = liveLink(s, u, 'm');
    return s;
}
function livePurge() {
    var now = Date.now();
    Object.keys(_live).forEach(function (id) { if (now - _live[id].last > (_live[id].film ? LIVE_FILM_IDLE_MS : LIVE_IDLE_MS)) { if (_live[id].stop) { _live[id].stop(); } delete _live[id]; } });   // (a film may be paused a while)
}
// The look: the playlist (a master's first variant), then the start of the segment a player
// starts with (the third from the end); with captions in that start, the whole segment (up to
// CC_PROBE) for which caption channels have text: cc, ccSure (false: none had text in it).
function liveProbe(u, who, cb, leaving) {
    var depth = 0;
    function list(url) {
        leaving.push(liveGet(url, who, depth ? LIVE_LIST_MAX : LIVE_RAW_PROBE, function (err, body, at) {
            if (err) { cb(err); return; }
            var text = body.toString('utf8');
            if (!/^\s*#EXTM3U/.test(text)) {
                var at0 = depth ? -1 : tsSync(body);   // (a raw MPEG-TS stream, not a playlist: its first MB looked at)
                if (at0 >= 0) { var vr = liveCut(body.slice(at0)); vr.raw = true; vr.cc = []; vr.ccSure = true; cb(null, vr); return; }
                cb(null, { fix: false, sure: true, why: 'not an HLS playlist' }); return;
            }
            var uris = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l && l.charAt(0) !== '#'; });
            if (/#EXT-X-STREAM-INF/.test(text)) {
                if (!uris.length || ++depth > 2) { cb(null, { fix: false, sure: true, why: 'no variant' }); return; }
                list(urllib.resolve(at, uris[0]));
                return;
            }
            if (/#EXT-X-KEY:METHOD=(?!NONE)|#EXT-X-MAP/.test(text)) { cb(null, { fix: false, sure: true, why: 'encrypted or fMP4 segments', fmp4: /#EXT-X-MAP/.test(text) }); return; }   // (fmp4: a 2016 TV's player can't play those, Tizen 2.4 probe 6)
            if (!uris.length) { cb(null, { fix: false, sure: false, why: 'no segments yet' }); return; }
            var su = urllib.resolve(at, uris[Math.max(0, uris.length - 3)]);
            leaving.push(liveGet(su, who, LIVE_PROBE, function (e2, seg) {
                if (e2) { cb(e2); return; }
                var v = liveCut(seg), found = null;
                try { found = ccFound(seg); } catch (e) { found = null; }
                if (!found) { v.cc = []; v.ccSure = true; cb(null, v); return; }
                leaving.push(liveGet(su, who, CC_PROBE, function (e3, whole) {
                    try { found = e3 ? found : (ccFound(whole) || found); } catch (e) {}
                    v.cc = found; v.ccSure = found.length > 0;
                    cb(null, v);
                }, true));
            }, true));
        }, !depth));   // (the first link: what it gives up to LIVE_RAW_PROBE, a raw stream never ending)
    }
    list(u);
}
// ---- Nuvio plugins' requests (/plug/fetch) ----
// A plugin (js/plugins.js runs it, in QuickJS inside a Web Worker) reaches the network only
// through here: POST, the token in the link (a page's Worker can't send the header without a
// preflight), the ask in the body as JSON { url, method, headers, body, redirect }. http(s) only;
// never the TV itself; the home network only when the link says lan=1 (Local-network links from
// internet addons: Allowed), checked on the name, on the address it resolves to, and at every
// redirect. Nothing of StremioK's is added (no cookies, keys or its headers); the plugin's own
// headers go as they are, but for those that only the connection decides. The answer: JSON
// { status, statusText, url, redirected, headers, body } (text, up to 1 MB after unpacking).
var PLUG_ASK_MAX = 300 * 1024, PLUG_BODY_MAX = 1048576, PLUG_MS = 20000, PLUG_ACTIVE = 6, PLUG_PER_MINUTE = 240, PLUG_HOPS = 5;
var PLUG_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
var PLUG_DROP = /^(host|content-length|connection|keep-alive|transfer-encoding|te|trailer|upgrade|proxy-.*|x-stremiok|accept-encoding)$/i;
var _plugActive = 0, _plugRecent = [];
function plugHeaders(h) {
    var out = {}, n = 0, size = 0;
    if (!h || typeof h !== 'object') { return out; }
    Object.keys(h).forEach(function (k) {
        var v = String(h[k] == null ? '' : h[k]);
        if (n >= 40 || !/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]{1,64}$/.test(k) || PLUG_DROP.test(k) || !/^[\x20-\x7e\t]*$/.test(v) || (size += k.length + v.length) > 16384) { return; }
        out[k] = v; n++;
    });
    return out;
}
function plugControl(res, query, text, leaving) {
    var ask = null;
    try { ask = JSON.parse(text); } catch (e) { ask = null; }
    if (!ask || typeof ask !== 'object') { send(res, 400, 'text/plain', 'failed: not a request'); return; }
    var url = String(ask.url || ''), method = String(ask.method || 'GET').toUpperCase(), lan = /(?:^|&)lan=1(?:&|$)/.test(query || '');
    if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 4096) { send(res, 400, 'text/plain', 'failed: only http(s) links'); return; }
    if (PLUG_METHODS.indexOf(method) === -1) { send(res, 400, 'text/plain', 'failed: method ' + method); return; }
    var body = ask.body == null ? null : String(ask.body);
    var now = Date.now();
    _plugRecent = _plugRecent.filter(function (t) { return now - t < 60000; });
    if (_plugRecent.length >= PLUG_PER_MINUTE) { send(res, 429, 'text/plain', 'failed: too many requests, wait a minute'); return; }
    if (_plugActive >= PLUG_ACTIVE) { send(res, 503, 'text/plain', 'failed: busy'); return; }
    _plugActive++; _plugRecent.push(now);
    var r = null, over = false, hops = 0, headers = plugHeaders(ask.headers);
    if (!Object.keys(headers).some(function (k) { return /^user-agent$/i.test(k); })) { headers['User-Agent'] = TV_UA; }
    headers['Accept-Encoding'] = 'gzip, deflate';
    function done(code, out) {
        if (over) { return; }
        over = true; _plugActive--; clearTimeout(timer);
        try { if (r) { r.abort(); } } catch (e) {}
        if (code === 200) { send(res, 200, 'application/json', JSON.stringify(out)); } else { send(res, code, 'text/plain', 'failed: ' + out); }
    }
    leaving.push(function () { done(499, 'nobody waiting'); });
    var timer = setTimeout(function () { done(504, 'timed out'); }, PLUG_MS);
    function go(u) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { done(400, 'bad link'); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { done(403, 'not a link a plugin may follow'); return; }
        if (!lan && isLanName(pu.hostname)) { done(403, 'a link into your home network (Local-network links from internet addons: Blocked)'); return; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: method, headers: headers };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        try {
            r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (over) { resp.resume(); return; }
                var sc = resp.statusCode, loc = resp.headers.location;
                if (ask.redirect !== 'manual' && sc >= 300 && sc < 400 && loc && sc !== 304) {
                    resp.resume();
                    if (++hops > PLUG_HOPS) { done(502, 'too many redirects'); return; }
                    if (sc === 303 || ((sc === 301 || sc === 302) && method === 'POST')) { method = 'GET'; body = null; }
                    go(urllib.resolve(u, loc));
                    return;
                }
                var parts = [], size = 0;
                resp.on('data', function (c) {
                    if (over) { return; }
                    size += c.length;
                    if (size > PLUG_BODY_MAX) { done(502, 'answer too large (over 1 MB)'); return; }
                    parts.push(c);
                });
                resp.on('end', function () {
                    if (over) { return; }
                    decompress(Buffer.concat(parts), resp.headers['content-encoding'], function (err, buf) {
                        if (err) { done(502, 'couldn\'t unpack the answer'); return; }
                        if (buf.length > PLUG_BODY_MAX) { done(502, 'answer too large (over 1 MB)'); return; }
                        var hs = {};
                        Object.keys(resp.headers).forEach(function (k) { if (!/^(content-encoding|content-length|transfer-encoding|connection)$/i.test(k)) { var v = resp.headers[k]; hs[k] = (Array.isArray(v) ? v.join(', ') : String(v)).slice(0, 8192); } });
                        done(200, { status: sc, statusText: resp.statusMessage || '', url: u, redirected: hops > 0, headers: hs, body: buf.toString('utf8') });
                    });
                });
                resp.on('error', function () { done(502, 'the site stopped sending'); });
            });
            guardSelf(r, function () { done(403, 'not a link a plugin may follow'); });
            if (!lan) {   // (the address a name leads to, before connecting: not into the home network)
                r.on('socket', function (sock) {
                    sock.on('lookup', function (err, addr) { if (!err && isLanName(addr)) { done(403, 'a link into your home network (Local-network links from internet addons: Blocked)'); } });
                    sock.on('connect', function () { if (isLanName(sock.remoteAddress)) { done(403, 'a link into your home network (Local-network links from internet addons: Blocked)'); } });
                });
            }
            r.on('error', function (e) { done(502, (e && e.message) || 'network error'); });
            if (body !== null && method !== 'GET' && method !== 'HEAD') { r.write(body); }
            r.end();
        } catch (e) { done(400, 'bad request'); }
    }
    go(url);
}

// ---- A file through the relay (/live/file, then /live/<id>/f) ----
// A video file (not HLS) that needs headers the TV's player can't send (Origin, Accept,
// Accept-Language; under TizenBrew the page's player sends none), or one asked for (hold OK ›
// Play through StremioK's service): each of the player's requests passed on with the file's
// headers and its byte range (seeking works), the answer streamed back as it comes, nothing kept.
// Shares the relays' count (LIVE_MAX); dropped after LIVE_FILM_IDLE_MS unused. Redirects: the
// downloads' host rule (never the TV itself), and into the home network only when allowed (lan).
function liveFileSession(u, who, lan, keep, audio, delay, sub2, dts, dtsTrack) {
    var ids = Object.keys(_live);
    if (ids.length >= LIVE_MAX) {
        ids.sort(function (x, y) { return _live[x].last - _live[y].last; });
        if (_live[ids[0]].stop) { _live[ids[0]].stop(); }
        delete _live[ids[0]];
    }
    var s = { id: crypto.randomBytes(16).toString('hex'), file: u, ua: who.ua, ref: who.ref, cookie: who.cookie || '', origin: who.origin || '', accept: who.accept || '', lang: who.lang || '',
        lan: !!lan, film: true, links: {}, last: Date.now(), keep: keep || null, audio: audio || [], delay: delay || 0,
        sub2: sub2 >= 0 ? sub2 : -1, cues: [],   // (sub2: a subtitle track's text kept as it passes, the app's second subtitle: cueTap)
        dts: dts || '', dtsTrack: dtsTrack >= 0 ? dtsTrack : -1, dtsWhy: '' };   // (dts: its DTS track converted, 'pcm', 'ac3' or 'ac351' (5.1): see dtsConverter)
    _live[s.id] = s;
    return s;
}

// ---- An MKV's other subtitle tracks left out, as the file passes (blank: /live/file?blank=1) ----
// The 2017 TV's player breaks after a forward jump in an MKV with dozens of subtitle tracks (the
// picture stutters and loses frames; the same file with video and audio only plays clean), even
// with subtitles off. So such a file can come through the relay with those tracks blanked: each
// one's TrackEntry, each of its blocks (SimpleBlock or BlockGroup) and its Cues entries get the
// one-byte ID of a Void element, which every reader skips. Nothing changes size: every offset
// (Cues, SeekHead, cluster sizes, the player's byte ranges) stays the file's own. keep: the
// subtitle tracks kept, by their place among the file's subtitle tracks (the app's choice: your
// languages). The plan (blankPlan) is read once per session from the header and the Cues.
var EBML_VOID = 0xEC, BLANK_BACK_MAX = 64 * 1048576, BLANK_HOLD_MAX = 262144, CUE_OPEN_S = 5;
var MKV_TOP = { 0x1F43B675: 1, 0x1C53BB6B: 1, 0x1254C367: 1, 0x1043A770: 1, 0x1941A469: 1, 0x114D9B74: 1, 0x1549A966: 1, 0x1654AE6B: 1 };
// ---- A subtitle track's text kept as the file passes (the app's second subtitle: /live/file?sub2=n) ----
// The TV's player shows one built-in subtitle at a time; the second comes from here: the chosen
// text track's blocks read as the relay passes them on (nothing changes, nothing more is
// downloaded), their text kept on the session (s.cues), asked for by the app (/live/<id>/cues).
// Its entry: { no, codec, zlib | strip (a compressed track: mkvmerge compresses text by default) },
// null for an encrypted one.
var CUES_MAX = 6000, CUE_TEXT_MAX = 2000;
function cueTrack(b, d, z, no) {
    var t = { no: no, codec: '', zlib: false, strip: null }, bad = false;
    (function walk(o, end, depth) {
        for (var n = 0; o < end && n < 256; n++) {
            var id = ebmlId(b, o), sz = id && ebmlSize(b, o + id.n);
            if (!id || !sz || sz.v < 0) { return; }
            var cd = o + id.n + sz.n, cz = Math.min(sz.v, end - cd);
            if (id.v === 0x86) { t.codec = b.toString('binary', cd, cd + cz); }
            else if (id.v === 0x6D80 || id.v === 0x6240 || id.v === 0x5034) {   // (ContentEncodings › ContentEncoding › ContentCompression)
                if (id.v === 0x5034) { t.zlib = true; }   // (its algorithm: zlib unless said otherwise)
                if (depth < 4) { walk(cd, cd + cz, depth + 1); }
            }
            else if (id.v === 0x4254) { var alg = ebmlUint(b, cd, cz); t.zlib = alg === 0; if (alg === 3) { t.stripped = true; } else if (alg !== 0) { bad = true; } }
            else if (id.v === 0x4255) { t.strip = b.slice(cd, cd + cz); }
            else if (id.v === 0x5035) { bad = true; }   // (ContentEncryption)
            o = cd + cz;
        }
    })(d, d + z, 0);
    if (!t.stripped) { t.strip = null; }
    return bad || !/^S_TEXT\/(UTF8|ASCII|ASS|SSA|WEBVTT)|^S_ASS|^S_SSA/.test(t.codec) ? null : t;
}
// A block's data as text: decompressed, an ASS / SSA event's text only (its first eight fields
// left out), its styling tags and markup taken out; '' when it can't be read.
function cueText(cue, data) {
    try {
        if (cue.strip) { data = Buffer.concat([cue.strip, data]); }
        else if (cue.zlib) { data = zlib.inflateSync(data); }
    } catch (e) { return ''; }
    var t = data.toString('utf8');
    if (/ASS|SSA/.test(cue.codec)) {
        var at = -1;
        for (var k = 0; k < 8; k++) { at = t.indexOf(',', at + 1); if (at < 0) { break; } }
        t = at < 0 ? t : t.slice(at + 1);
        t = t.replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ');
    }
    return t.replace(/<[^>]{1,200}>/g, '').replace(/\r/g, '').replace(/\n{2,}/g, '\n').trim().slice(0, CUE_TEXT_MAX);
}
// A cue kept, in time order, once (a jump back reads the same blocks again); CUES_MAX at most,
// those furthest from the newest dropped.
function addCue(s, c) {
    var l = s.cues, lo = 0, hi = l.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (l[mid].s < c.s) { lo = mid + 1; } else { hi = mid; } }
    for (var i = lo; i < l.length && l[i].s - c.s < 0.002; i++) { if (l[i].t === c.t) { return; } }
    l.splice(lo, 0, c);
    if (l.length > CUES_MAX) { if (lo > l.length / 2) { l.splice(0, l.length - CUES_MAX); } else { l.splice(CUES_MAX); } }
}
// The cues near a time (from a little before it to RELAY_CUES_AHEAD after), for /live/<id>/cues.
var RELAY_CUES_AHEAD = 900, RELAY_CUES_MAX = 500;
function cuesNear(s, from) {
    return s.cues.filter(function (c) { return c.e >= from - 10 && c.s <= from + RELAY_CUES_AHEAD; }).slice(0, RELAY_CUES_MAX);
}

// cb(err, plan | null): { segData, firstCluster, clustersEnd, clusters: [abs], blank: { trackNo: 1 },
// patches: [abs offsets of IDs made Void], subs, blanked }; null: nothing to blank (not an MKV,
// too few subtitle tracks, or all kept).
function blankPlan(s, cb) {
    cb = once(cb);
    var stops = [], r = miReader(s.reader ? s.reader(stops) : miHttpReader(s.file, s, s.lan, stops)), I = MKV_IDS;   // (reader: a network folder's file, netCueSession)
    var plan = { segData: 0, firstCluster: -1, clustersEnd: Infinity, clusters: [], blank: {}, patches: [], subs: 0, blanked: 0, audioNo: {}, shift: 0, scale: 1000000 };
    var seek = {}, steps = 0, keep = {}, keepAll = !s.keep;   // (no keep asked: only the sound moved, every subtitle track kept)
    (s.keep || []).forEach(function (k) { keep[k] = 1; });
    var timer = setTimeout(function () { stops.forEach(function (f) { f(); }); cb(upError('timed out', 504)); }, MI_MS);
    function done(err, p) { clearTimeout(timer); if (s.reader) { stops.forEach(function (f) { try { f(); } catch (e) {} }); } cb(err, p); }
    r.get(0, 64, function (e, b) {
        var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
        if (!sz || sz.v < 0 || id.v !== 0x1A45DFA3) { done(null, null); return; }
        var at = id.n + sz.n + sz.v;
        r.get(at, 16, function (e2, b2) {
            var sid = !e2 && ebmlId(b2, 0), ssz = sid && ebmlSize(b2, sid.n);
            if (!ssz || sid.v !== I.SEGMENT) { done(null, null); return; }
            plan.segData = at + sid.n + ssz.n;
            walk(plan.segData);
        });
    });
    // Each child of b[o..end) with its element's start: fn(id, start, dataStart, dataSize).
    function children(b, o, end, fn) {
        for (var n = 0; o < end && n < 65536; n++) {
            var id = ebmlId(b, o), sz = id && ebmlSize(b, o + id.n);
            if (!id || !sz) { return; }
            var d = o + id.n + sz.n, z = sz.v < 0 ? end - d : Math.min(sz.v, end - d);
            fn(id.v, o, d, z);
            o = d + z;
        }
    }
    // The track list: the others' entries made Void, and the kept subtitle tracks put in the
    // order asked for (keep: your languages first), right after the video and audio, so the TV's
    // first text track is the one wanted (the 2017 TV goes back to its first one now and then).
    // The same entries in another order: the list is as long as it was, nothing after it moves.
    // (A CRC-32 there — seen on an RMTeam file: the order left as it was, so the TV's first text
    // track was the file's first, English, not the Spanish StremioK took it for — is made Void.)
    function tracks(b, abs) {   // abs: where b[0] is in the file
        var subs = 0, auds = 0, parts = [], odd = false, dtsSeen = [];
        children(b, 0, b.length, function (id, st, d, z) {
            var piece = { st: st, end: d + z, sub: -1 };
            parts.push(piece);
            if (id === 0xBF) { piece.crc = true; return; }   // (a CRC-32 of the list, as some muxers write: made Void when reordered — it no longer matches, and readers skip a Void)
            if (id !== 0xAE) { if (id !== EBML_VOID) { odd = true; } else { piece.void = true; } return; }   // (anything else: not reordered)
            piece.d = d; piece.z = z;
            var no = 0, type = 0;
            children(b, d, d + z, function (cid, cst, cd, cz) { if (cid === 0xD7) { no = ebmlUint(b, cd, cz); } else if (cid === 0x83) { type = ebmlUint(b, cd, cz); } });
            if (type === 2) {
                piece.aud = auds++; if (no) { plan.audioNo[no] = 1; }
                if (no && s.drop && s.drop.indexOf(piece.aud) !== -1) { plan.blank[no] = 1; piece.blank = true; plan.blanked++; return; }   // (left out: its entry, blocks and Cues made Void, #53)
                if (s.dts) { var ti = dtsTrackInfo(b, d, z); if (ti.no && (/^A_DTS/.test(ti.codec) || pcmWide(ti))) { dtsSeen.push({ piece: piece, info: ti }); } }
                return;
            }
            if (type !== 17 || !no) { return; }
            if (subs === s.sub2) { plan.cue = cueTrack(b, d, z, no); }
            piece.sub = subs;
            if (!keepAll && !keep[subs]) { plan.blank[no] = 1; piece.blank = true; plan.blanked++; }
            subs++;
        });
        plan.subs = subs;
        var whole = parts.length && parts[0].st === 0 && parts[parts.length - 1].end === b.length;
        // (DTS to convert: the one asked for by its place among the audio tracks, else the first)
        if (s.dts && dtsSeen.length) {
            var pick = dtsSeen.filter(function (x) { return x.piece.aud === s.dtsTrack; })[0] || dtsSeen[0];
            var wide = pcmWide(pick.info);
            if (pick.info.zlib || pick.info.other || (wide && pick.info.strip)) { s.dtsWhy = 'its ' + (wide ? 'PCM' : 'DTS') + ' track is compressed or encrypted (ContentEncoding)'; }
            else if (odd || !whole) { s.dtsWhy = 'its track list has more than track entries in it'; }
            else {
                pick.piece.dts = true;
                plan.dtsCand = { no: pick.info.no, aud: pick.piece.aud, strip: pick.info.strip, channels: pick.info.channels, mode: s.dts };
                if (wide) { plan.dtsCand.src = 'pcm'; plan.dtsCand.bits = pick.info.bits; plan.dtsCand.mode = 'pcm'; plan.dtsCand.srcRate = pick.info.rate; }
            }
        } else if (s.dts) { s.dtsWhy = 'no DTS track in it'; }
        if (odd || !whole) {   // (as it is, only the others' IDs made Void)
            parts.forEach(function (p) { if (p.blank) { plan.patches.push(abs + p.st); } });
            return;
        }
        // (video first as it was; the audio tracks in the order asked for (your language first: no
        // switch to make), the rest after; the kept subtitle tracks; the others)
        var order = parts.filter(function (p) { return p.sub < 0 && p.aud === undefined; });
        s.audio.forEach(function (k) { parts.forEach(function (p) { if (p.aud === k && order.indexOf(p) === -1) { order.push(p); } }); });
        parts.forEach(function (p) { if (p.aud !== undefined && order.indexOf(p) === -1) { order.push(p); } });
        (s.keep || []).forEach(function (k) { parts.forEach(function (p) { if (p.sub === k && !p.blank && order.indexOf(p) === -1) { order.push(p); } }); });
        parts.forEach(function (p) { if (order.indexOf(p) === -1) { order.push(p); } });
        var out = allocBuffer(b.length), at = 0;
        order.forEach(function (p) {
            b.copy(out, at, p.st, p.end);
            if (p.blank || p.crc) { out[at] = EBML_VOID; }
            at += p.end - p.st;
        });
        if (Buffer.compare(out, b) !== 0) { plan.rewrite = { at: abs, bytes: out }; }
        if (plan.dtsCand) { plan.trk = { b: b, abs: abs, parts: parts, order: order }; }
    }
    function cues(b, abs) {
        children(b, 0, b.length, function (id, st, d, z) {
            if (id !== 0xBB) { return; }
            children(b, d, d + z, function (cid, cst, cd, cz) {
                if (cid !== 0xB7) { return; }
                var tr = 0, pos = -1;
                children(b, cd, cd + cz, function (x, xs, xd, xz) { if (x === 0xF7) { tr = ebmlUint(b, xd, xz); } else if (x === 0xF1) { pos = ebmlUint(b, xd, xz); } });
                if (plan.blank[tr]) { plan.patches.push(abs + cst); }
                if (pos >= 0) { plan.clusters.push(plan.segData + pos); }
            });
        });
    }
    function element(at, then) {
        r.get(at, 16, function (e, b) {
            var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
            if (!sz) { then(-1, 0, 0); return; }
            var d = at + id.n + sz.n;
            if (id.v === I.CLUSTER) { then(-1, id.v, d); return; }
            if (sz.v < 0) { then(-1, 0, 0); return; }
            if (id.v === EBML_VOID && plan.trkHead && at === plan.trkHead.end) { plan.trkVoid = { at: at, end: d + sz.v }; }   // (room right after the track list, as mkvmerge leaves: see dtsTracks)
            if (id.v === I.TRACKS) { plan.trkHead = { at: at, hdr: id.n + sz.n, sizeLen: sz.n, end: d + sz.v }; }
            if (id.v === 0x1549A966 && sz.v <= 65536 && (s.delay || s.sub2 >= 0 || s.dts)) {   // (Info: its TimecodeScale, the unit of a block's time)
                r.get(d, sz.v, function (e3, info) {
                    if (!e3) { children(info, 0, info.length, function (cid, st, cd, cz) { if (cid === 0x2AD7B1) { var sc = ebmlUint(info, cd, cz); if (sc >= 1000 && sc <= 1000000000) { plan.scale = sc; } } }); }
                    then(d + sz.v, id.v, d);
                });
                return;
            }
            if ((id.v === I.TRACKS || id.v === I.SEEKHEAD || id.v === I.CUES) && sz.v <= MI_ELEMENT_MAX) {
                r.get(d, sz.v, function (e2, body) {
                    if (!e2) {
                        if (id.v === I.TRACKS) { tracks(body, d); seek.gotTracks = true; }
                        else if (id.v === I.CUES) { cues(body, d); seek.gotCues = true; }
                        else if (!seek.head) {
                            seek.head = true;
                            children(body, 0, body.length, function (cid, st, cd, cz) {
                                if (cid !== I.SEEK) { return; }
                                var sid = 0, pos = -1;
                                children(body, cd, cd + cz, function (x, xs, xd, xz) { if (x === I.SEEKID) { sid = ebmlUint(body, xd, xz); } else if (x === I.SEEKPOS) { pos = ebmlUint(body, xd, xz); } });
                                if (pos < 0) { return; }
                                if (sid === I.TRACKS) { seek.tracks = pos; } else if (sid === I.CUES) { seek.cues = pos; }
                                else if (sid === 0x1254C367 || sid === 0x1043A770 || sid === 0x1941A469) { seek.after = Math.min(seek.after === undefined ? Infinity : seek.after, pos); }
                            });
                        }
                    }
                    then(d + sz.v, id.v, d);
                });
                return;
            }
            then(d + sz.v, id.v, d);
        });
    }
    function walk(at) {
        if (at < 0 || steps++ > 64 || (r.size() !== null && at >= r.size())) { finish(); return; }
        element(at, function (next, id) {
            if (id === I.CLUSTER) { plan.firstCluster = at; finish(); return; }
            walk(next);
        });
    }
    function finish() {
        if (plan.firstCluster < 0) { done(null, null); return; }
        if (!seek.gotTracks && seek.tracks >= 0) { var t = seek.tracks; seek.tracks = -1; element(plan.segData + t, function () { finish(); }); return; }
        if (s.delay) {   // (in the file's own time units; one too big for a block's two time bytes — a file timed in µs — not done)
            plan.shift = Math.round(s.delay * 1000000 / plan.scale);
            if (Math.abs(plan.shift) > 30000) { log('file relay: audio delay ' + s.delay + ' ms not done: the file\'s time unit is ' + plan.scale + ' ns'); plan.shift = 0; }
        }
        if (!seek.gotTracks || (!plan.blanked && !plan.rewrite && !(plan.shift && Object.keys(plan.audioNo).length) && !plan.cue && !plan.dtsCand)) { done(null, null); return; }
        if (!seek.gotCues && seek.cues >= 0) { var c = seek.cues; seek.cues = -1; element(plan.segData + c, function () { finish(); }); return; }
        var ends = [seek.cues >= 0 ? plan.segData + seek.cues : Infinity];
        if (seek.after !== undefined) { ends.push(plan.segData + seek.after); }
        ends.forEach(function (x) { if (x > plan.firstCluster && x < plan.clustersEnd) { plan.clustersEnd = x; } });
        if (seek.cuesAt > plan.firstCluster && seek.cuesAt < plan.clustersEnd) { plan.clustersEnd = seek.cuesAt; }
        plan.clusters.push(plan.firstCluster);
        plan.clusters = plan.clusters.filter(function (x) { return x >= plan.firstCluster && x < plan.clustersEnd; }).sort(function (a, b) { return a - b; });
        plan.patches.sort(function (a, b) { return a - b; });
        if (!plan.dtsCand) { done(null, plan); return; }
        // (DTS: its first blocks read for what it is, then the track list made for what it becomes)
        var dd = plan.dtsCand; plan.dtsCand = null;
        dd.stat = { audioSec: 0, cpuMs: 0, factor: 0, upTo: 0, blocks: 0, errors: 0, short: 0, lastError: '', slow: false, lastReport: Date.now(), requests: 0 };
        if (dd.src === 'pcm') { pcmPlan(dd); }
        else if (!dtsEngine().create) { s.dtsWhy = dtsEngine().why || 'no decoder'; done(null, plan); return; }
        (dd.src === 'pcm' ? function (r0, p0, d0, cb) { cb(null); } : dtsProbe)(r, plan, dd, function (err) {
            if (err) { s.dtsWhy = err.message; dtsLog('not converted: ' + err.message); done(null, plan); return; }
            var t = plan.trk && dtsTracks(plan.trk, dd, plan.trkHead && plan.trkHead.end === plan.trk.abs + plan.trk.b.length ? plan.trkHead : null, plan.trkVoid);
            if (!t) { s.dtsWhy = 'no room in the track list for the new entry'; dtsLog('not converted: ' + s.dtsWhy); done(null, plan); return; }
            plan.rewrite = { at: t.at, bytes: t.bytes };
            plan.dts = dd;
            if (dd.src === 'pcm') { dtsLog('track ' + dd.no + ' (audio ' + (dd.aud + 1) + '): PCM ' + dd.bits + ' bit, ' + dd.srcChannels + ' ch, ' + dd.inRate + ' Hz -> PCM 16 bit, the same channels and rate (its place kept)' + (t.dropped ? ', its entry trimmed (' + t.dropped + ')' : '') + (t.grew ? ', the track list grown into the Void after it' : '')); done(null, plan); return; }
            dtsLog('track ' + dd.no + ' (audio ' + (dd.aud + 1) + '): DTS ' + dd.srcChannels + ' ch, ' + dd.inRate + ' Hz, ' + Math.round(dd.srcBitRate / 1000) + ' kb/s' + (dd.hd ? ' (DTS-HD: its core)' : '') +
                (dd.strip ? ', header removal ' + dd.strip.length + ' bytes' : '') + ', ' + dd.frames + ' frame(s) of ' + dd.spf + ' samples a block, room ' + dd.budget + ' bytes -> ' +
                (dd.mode === 'pcm' ? 'PCM 16 bit stereo ' + dd.outRate + ' Hz' : 'AC-3 ' + (dd.ch === 6 ? '5.1' : 'stereo') + ' ' + dd.outRate + ' Hz ' + dd.kbps + ' kb/s') + (dd.why51 ? ' (not 5.1: ' + dd.why51 + ')' : '') + (t.dropped ? ' (entry trimmed, level ' + t.dropped + ')' : '') + (t.grew ? ' (track list grown into the Void after it)' : '') + '; time unit ' + plan.scale + ' ns');
            done(null, plan);
        });
    }
}
// Only the second subtitle's text read (nothing left out, nothing moved: no byte changes): no
// reading back to a cluster's start for a range from the middle of one — that was read before
// anything was sent, at every request of the player (a jump, buffering, an audio switch), and cut
// the sound short on a 12 Mbps file over SMB (#37). The text is kept from the next cluster on.
function tapOnly(plan) { return !!(plan && plan.cue && noBack(plan)); }
// (nothing in the clusters changes — only the track list reordered (your audio first) and/or the
// second subtitle read: no reading back for a range from the middle of a cluster)
function noBack(plan) { return !!(plan && !plan.blanked && !plan.shift && !plan.dts); }
function nextCluster(plan, x) {
    var lo = 0, hi = plan.clusters.length - 1, best = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (plan.clusters[mid] >= x) { best = plan.clusters[mid]; hi = mid - 1; } else { lo = mid + 1; } }
    return best;
}
// Where to start reading for a range from x: a cluster's start at or before it (the blocks are
// read from there), else as asked (before the clusters, or past them: offsets only); only the
// second subtitle's text read (tapOnly): as asked.
function blankFrom(plan, x) {
    if (noBack(plan)) { return x; }
    if (x < plan.firstCluster || x >= plan.clustersEnd) { return x; }
    var lo = 0, hi = plan.clusters.length - 1, best = plan.firstCluster;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (plan.clusters[mid] <= x) { best = plan.clusters[mid]; lo = mid + 1; } else { hi = mid - 1; } }
    return x - best > BLANK_BACK_MAX ? x : best;   // (DTS converted, further: mkvBlanker's dtsSync)
}
// The bytes from start, blanked as they pass: { push(buf) -> Buffer, end() -> Buffer }, what's
// returned following on from what came before. start: a cluster's start, or anywhere outside
// the clusters (blankFrom); else only the offsets (TrackEntries, Cues) are blanked.
function mkvBlanker(plan, start) {
    var pend = allocBuffer(0), base = start, mode, skipTo = 0, afterSkip = '', clusterEnd = Infinity, pi = 0, ended = false, clusterTc = -1, conv;
    while (pi < plan.patches.length && plan.patches[pi] < start) { pi++; }
    if (start < plan.firstCluster) { mode = 'skip'; skipTo = plan.firstCluster; afterSkip = 'seg'; }
    else if (start >= plan.clustersEnd || plan.clusters.indexOf(start) === -1) {
        var nx = tapOnly(plan) && start < plan.clustersEnd ? nextCluster(plan, start) : -1;   // (in the middle of a cluster, only text read: from the next one on)
        if (nx > start && nx < plan.clustersEnd) { mode = 'skip'; skipTo = nx; afterSkip = 'seg'; }
        else if (plan.dts && start < plan.clustersEnd) { mode = 'dsync'; }   // (DTS converted, in the middle of a cluster not known: see dtsSync)
        else { mode = 'skip'; skipTo = Infinity; afterSkip = ''; }
    }
    else { mode = 'seg'; }
    var out = [];
    var rw = plan.rewrite || null;
    function emit(n) {
        if (n <= 0) { return; }
        var piece = pend.slice(0, n);
        while (pi < plan.patches.length && plan.patches[pi] < base + n) { piece[plan.patches[pi] - base] = EBML_VOID; pi++; }
        if (rw && base < rw.at + rw.bytes.length && base + n > rw.at) {   // (the track list, reordered)
            var from = Math.max(base, rw.at), to = Math.min(base + n, rw.at + rw.bytes.length);
            rw.bytes.copy(piece, from - base, from - rw.at, to - rw.at);
        }
        out.push(piece);
        pend = pend.slice(n); base += n;
    }
    function giveUp() { mode = 'skip'; skipTo = Infinity; afterSkip = ''; }
    // Audio delay (plan.shift, in the file's time units): an audio block's time, two signed bytes
    // after its track number, moved; kept within what two bytes hold. A SimpleBlock's at its start,
    // a BlockGroup's Block inside it (held whole: BLANK_HOLD_MAX at most).
    function shiftBlock(idv, hdr, size) {
        var at = -1;
        if (idv === 0xA3) { var t = ebmlSize(pend, hdr); if (t) { at = hdr + t.n; } }
        else {
            var o = hdr, gEnd = Math.min(hdr + size, pend.length);
            while (o < gEnd) {
                var cid = ebmlId(pend, o), csz = cid && ebmlSize(pend, o + cid.n);
                if (!cid || !csz || csz.v < 0) { break; }
                if (cid.v === 0xA1) { var bt = ebmlSize(pend, o + cid.n + csz.n); if (bt) { at = o + cid.n + csz.n + bt.n; } break; }
                o += cid.n + csz.n + csz.v;
            }
        }
        if (at < 0 || at + 2 > pend.length) { return false; }
        var v = pend.readInt16BE(at) + plan.shift;
        pend.writeInt16BE(Math.max(-32768, Math.min(32767, v)), at);
        return true;
    }
    function step() {   // true: went on; false: needs more bytes
        if (mode === 'skip') {
            var n = Math.min(skipTo - base, pend.length);
            emit(n);
            if (base >= skipTo && afterSkip) { mode = afterSkip; return true; }
            return false;
        }
        if (mode === 'dsync') { return dtsSync(); }
        if (mode === 'clu' && base >= clusterEnd) { mode = 'seg'; }
        if (base >= plan.clustersEnd) { giveUp(); return true; }
        var id = ebmlId(pend, 0), sz = id && ebmlSize(pend, id.n);
        if (!id || !sz) {
            if (pend.length >= 12 || (ended && pend.length)) { giveUp(); return true; }
            return false;
        }
        var hdr = id.n + sz.n;
        if (mode === 'seg' || (clusterEnd === Infinity && MKV_TOP[id.v])) {
            if (id.v === MKV_IDS.CLUSTER) { clusterEnd = sz.v < 0 ? Infinity : base + hdr + sz.v; clusterTc = -1; emit(hdr); mode = 'clu'; return true; }
            if (sz.v < 0) { giveUp(); return true; }
            mode = 'skip'; skipTo = base + hdr + sz.v; afterSkip = 'seg'; return true;
        }
        if (sz.v < 0) { giveUp(); return true; }
        // (the second subtitle's track: the cluster's time, then its blocks read whole as they pass)
        if ((plan.cue || plan.dts) && id.v === 0xE7) {
            if (pend.length < hdr + sz.v) { if (ended) { giveUp(); return true; } return false; }
            clusterTc = ebmlUint(pend, hdr, sz.v);
        }
        var tn = -1;
        if (id.v === 0xA3) {
            var t = ebmlSize(pend, hdr);
            if (!t) { if (ended || pend.length > BLANK_HOLD_MAX) { tn = 0; } else { return false; } } else { tn = t.v; }
        } else if (id.v === 0xA0) {
            var o = hdr, gEnd = hdr + sz.v;
            while (o < gEnd) {
                var cid = ebmlId(pend, o), csz = cid && ebmlSize(pend, o + cid.n);
                if (!cid || !csz) { break; }
                if (cid.v === 0xA1) { var bt = ebmlSize(pend, o + cid.n + csz.n); if (bt) { tn = bt.v; } break; }
                if (csz.v < 0) { tn = 0; break; }
                o += cid.n + csz.n + csz.v;
            }
            if (tn < 0 && o < gEnd) { if (ended || pend.length > BLANK_HOLD_MAX) { tn = 0; } else { return false; } }
        }
        if (tn > 0 && plan.cue && tn === plan.cue.no && clusterTc >= 0 && sz.v <= BLANK_HOLD_MAX) {
            if (pend.length < hdr + sz.v) { if (!ended) { return false; } }
            else { tapCue(id.v, hdr, sz.v); }
        }
        if (tn > 0 && plan.dts && tn === plan.dts.no) {   // (the DTS track's block: read whole, converted in its place)
            if (sz.v > BLANK_HOLD_MAX || clusterTc < 0) { pend[0] = EBML_VOID; }
            else if (pend.length < hdr + sz.v) { if (!ended) { return false; } pend[0] = EBML_VOID; }   // (the answer ends in it: a Void, as the rest of it will be)
            else {
                if (conv === undefined) { conv = dtsConverter(plan); }
                if (conv) { conv.block(pend, id.v, hdr, sz.v, clusterTc); } else { pend[0] = EBML_VOID; }
                var nh = pend[0] === 0xA3 && ebmlSize(pend, 1);
                if (nh && plan.shift && plan.audioNo[tn]) { shiftBlock(0xA3, 1 + nh.n, nh.v); }
            }
        }
        else if (tn > 0 && plan.blank[tn]) { pend[0] = EBML_VOID; }
        else if (tn > 0 && plan.shift && plan.audioNo[tn] && !shiftBlock(id.v, hdr, sz.v) && !ended && pend.length <= BLANK_HOLD_MAX) { return false; }   // (its time not here yet: wait for it)
        mode = 'skip'; skipTo = base + hdr + sz.v; afterSkip = 'clu'; return true;
    }
    // A block of the second subtitle's track (whole in pend): its time (the cluster's, its own two
    // bytes after the track number), its length (a BlockGroup's BlockDuration; none: until the next,
    // CUE_OPEN_S at most) and its text, kept (plan.onCue). Laced blocks (never seen for text) left.
    function tapCue(idv, hdr, size) {
        var blk = -1, blkEnd = -1, dur = -1, o, end = hdr + size;
        if (idv === 0xA3) { blk = hdr; blkEnd = end; }
        else {
            for (o = hdr; o < end;) {
                var cid = ebmlId(pend, o), csz = cid && ebmlSize(pend, o + cid.n);
                if (!cid || !csz || csz.v < 0) { break; }
                var cd = o + cid.n + csz.n;
                if (cid.v === 0xA1) { blk = cd; blkEnd = cd + csz.v; } else if (cid.v === 0x9B) { dur = ebmlUint(pend, cd, csz.v); }
                o = cd + csz.v;
            }
        }
        if (blk < 0 || !plan.onCue) { return; }
        var tv = ebmlSize(pend, blk);
        if (!tv || blk + tv.n + 3 > blkEnd || (pend[blk + tv.n + 2] & 0x06)) { return; }
        var rel = pend.readInt16BE(blk + tv.n), sc = plan.scale / 1e9;
        var st = (clusterTc + rel) * sc, text = cueText(plan.cue, pend.slice(blk + tv.n + 3, blkEnd));
        if (!text || st < 0) { return; }
        plan.onCue({ s: Math.round(st * 1000) / 1000, e: Math.round((st + (dur >= 0 ? dur * sc : CUE_OPEN_S)) * 1000) / 1000, t: text });
    }
    // Read from the middle of a cluster no list has (a file with few Cues, a jump far from the last
    // one): on to the next cluster's start (its ID, its size, its Timecode first), the DTS track's
    // blocks before it (a block's start, its size, the track, a DTS frame's header) made Void:
    // never DTS where the track list says PCM.
    function dtsSync() {
        var dd = plan.dts, keep = ended ? 0 : 40, i, lim = pend.length - keep;
        for (i = 0; i < lim; i++) {
            var c = pend[i];
            if (c === 0x1F && pend[i + 1] === 0x43 && pend[i + 2] === 0xB6 && pend[i + 3] === 0x75) {
                var cs = ebmlSize(pend, i + 4), ci = cs && ebmlId(pend, i + 4 + cs.n);
                if (ci && ci.v === 0xE7) { emit(i); mode = 'seg'; return true; }
            } else if (c === 0xA3) {
                var bz = ebmlSize(pend, i + 1), bt = bz && bz.v > 0 && ebmlSize(pend, i + 1 + bz.n);
                if (bt && bt.v === dd.no && bz.v <= BLANK_HOLD_MAX) {
                    var p = i + 1 + bz.n + bt.n + 3, f = pend.slice(p, p + 16);
                    if (dd.strip) { f = Buffer.concat([dd.strip, f]); }
                    var h = f.length >= 16 && dtsHeader(f, 0);
                    if (h && h.rate === dd.inRate && h.npcm === dd.spf) { pend[i] = EBML_VOID; emit(i); mode = 'skip'; skipTo = base + 1 + bz.n + bz.v; afterSkip = 'dsync'; return true; }
                }
            }
        }
        emit(lim);
        if (ended && pend.length) { emit(pend.length); }
        return false;
    }
    function run() { while (pend.length && step()) { /* on */ } }
    return {
        push: function (buf) { pend = pend.length ? Buffer.concat([pend, buf]) : buf; out = []; run(); return out.length === 1 ? out[0] : Buffer.concat(out); },
        end: function () { ended = true; out = []; run(); if (pend.length) { mode = 'skip'; skipTo = Infinity; emit(pend.length); } if (conv) { conv.close(); } return Buffer.concat(out); },
        close: function () { if (conv) { conv.close(); } }   // (the request over: the DTS decoder free for another)
    };
}
// ---- DTS sound made playable on the TV, as the file passes (/live/file?dts=pcm|ac3) ----
// Samsung's TVs from 2018 on can neither decode DTS nor pass it on. So an MKV's DTS track can come
// through the relay converted: each of its blocks' DTS frames decoded (the core only: a DTS-HD MA
// / HRA frame's extension left out; mixed down to stereo) and written back in the same block's
// place, as PCM (A_PCM/INT/LIT, 16 bit) or AC-3 (A_AC3, stereo), the rest of its room a Void
// element. Nothing changes size: every offset (SeekHead, Cues, cluster sizes, the player's byte
// ranges) stays the file's own, so jumps work as for blanking (mkvBlanker reads from a cluster's
// start). The track list is rewritten to the same length (the track's entry: its codec, rate,
// channels; the converted track first among the audio ones).
// The PCM's rate is what fits in the DTS's room (its bit rate): 48 kHz for a DTS core over
// 1536 kb/s, 44.1 kHz for 1509 kb/s (a Blu-ray's, a DTS-HD MA's core), 22.05 kHz for 768 kb/s.
// AC-3: 48 kHz, 192 kb/s (less only where that doesn't fit), one frame per 1536 samples, in the
// block where its last sample came (its time the first sample's, less the encoder's 256-sample
// delay); the blocks between: Void. AC-3 5.1 ('ac351'): a DTS of 3 channels or more kept as
// 5.1 (L C R Ls Rs LFE, a centre surround in both surrounds), 640, 448 or 384 kb/s, the most that
// fits (a 1536 kb/s DTS, a DTS-HD MA's core: 448); stereo where none does (a 768 kb/s DTS).
// The decoder and encoder: service/vendor (C, from FFmpeg's, LGPL), as WebAssembly where the
// TV's Node has it, else the same code as asm.js (dts.asm.js). Each request its own instance (a
// jump starts the decoder afresh; two requests at once don't mix). Under TizenBrew (index.js
// alone, without service/vendor): not available.
// What it did, for the app (/live/<id>/dts) and Diagnostics' logs: the [dts] lines.
var DTS_PCM_RATES = [48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];
var DTS_MODES = { pcm: 1, ac3: 1, ac351: 1 };
var DTS_AC3_RATES = { 48000: 1, 44100: 1, 32000: 1 }, DTS_AC3_KBPS = [192, 160, 128, 112, 96], DTS_AC3_KBPS_51 = [640, 448, 384];
// An AC-3 frame's bytes at that rate (A/52's frame size table, 44.1 kHz without its padding word)
var DTS_AC3_ALL = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640];
var DTS_AC3_W44 = [69, 87, 104, 121, 139, 174, 208, 243, 278, 348, 417, 487, 557, 696, 835, 975, 1114, 1253, 1393];
function dtsAc3Bytes(rate, kbps) { var i = DTS_AC3_ALL.indexOf(kbps); return i < 0 ? 0 : rate === 48000 ? kbps * 4 : rate === 32000 ? kbps * 6 : DTS_AC3_W44[i] * 2; }
var DTS_LOG_MAX = 400, DTS_REPORT_MS = 30000, DTS_SLOW = 1.2, DTS_SLOW_AFTER_S = 20, DTS_PROBE = 1048576, DTS_PROBE_MAX = 16777216, DTS_POOL = 3, DTS_IDLE_MS = 3000;
var _dtsEngine = null, _dtsLines = [], _dtsSeq = 0, _dtsPool = [];
function dtsLog(text) {
    log('[dts] ' + text);
    _dtsLines.push({ n: ++_dtsSeq, t: Date.now(), text: String(text).slice(0, 4000) });
    if (_dtsLines.length > DTS_LOG_MAX) { _dtsLines.splice(0, _dtsLines.length - DTS_LOG_MAX); }
}
function dtsErr(e) { return (e && e.message ? e.message : String(e)) + (e && e.stack ? '\n' + String(e.stack).split('\n').slice(1, 6).join('\n') : ''); }
// The decoder, loaded once: { kind: 'WebAssembly' | 'asm.js', create() -> its exports } or { why }.
function dtsEngine() {
    if (_dtsEngine) { return _dtsEngine; }
    var e = _dtsEngine = { kind: '', create: null, why: '' }, t0 = Date.now(), path, fs, dir;
    var wasm = typeof WebAssembly === 'object' && !!WebAssembly && typeof WebAssembly.Module === 'function';
    dtsLog('Node ' + process.version + ' (' + process.arch + ', V8 ' + ((process.versions && process.versions.v8) || '?') + '), WebAssembly: ' + (wasm ? 'yes' : 'no') + (UNDER_TIZENBREW ? ', under TizenBrew' : ''));
    if (UNDER_TIZENBREW) { e.why = 'not under TizenBrew (its service has index.js alone, not service/vendor): install the .wgt'; dtsLog('decoder: ' + e.why); return e; }
    try { fs = require('fs'); path = require('path'); dir = path.join(path.dirname(__filename), 'vendor'); } catch (er) { e.why = 'no file access'; dtsLog('decoder: ' + e.why); return e; }
    if (wasm) {
        try {
            var mod = new WebAssembly.Module(fs.readFileSync(path.join(dir, 'dts.wasm')));
            e.create = function () { return new WebAssembly.Instance(mod, {}).exports; };
            var w0 = e.create(); if (w0.dts_init() !== 0) { throw new Error('dts_init failed'); }
            _dtsPool.push({ m: w0, owner: null, used: 0 });   // (the first of the pool: see dtsConverter)
            e.kind = 'WebAssembly';
        } catch (er2) { e.create = null; dtsLog('WebAssembly module didn\'t load (' + dtsErr(er2) + '), the asm.js one instead'); }
    }
    if (!e.create) {
        try {
            var asm = require(path.join(dir, 'dts.asm.js'));
            e.create = asm.create;
            var a0 = e.create(); if (a0.dts_init() !== 0) { throw new Error('dts_init failed'); }
            _dtsPool.length = 0; _dtsPool.push({ m: a0, owner: null, used: 0 });
            e.kind = 'asm.js';
        } catch (er3) { e.create = null; e.why = 'the decoder didn\'t load: ' + dtsErr(er3); dtsLog(e.why); return e; }
    }
    dtsLog('decoder ready: ' + e.kind + ' (' + (Date.now() - t0) + ' ms)');
    return e;
}
// An EBML number (a size: all ones is reserved) in n bytes (0: as few as it takes).
function ebmlVint(v, n) {
    if (!n) { n = 1; while (v >= Math.pow(2, 7 * n) - 1 && n < 8) { n++; } }
    var b = allocBuffer(n);
    for (var i = n - 1; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); }
    b[0] |= 0x80 >> (n - 1);
    return b;
}
function bufFrom(x) { return HAS_BUFFER_FROM ? Buffer.from(x) : new Buffer(x); }   // (a copy: of an array, a Buffer or a Uint8Array)
function ebmlIdBytes(id) { var a = []; while (id > 0) { a.unshift(id % 256); id = Math.floor(id / 256); } return bufFrom(a); }
function ebmlElem(id, body) { return Buffer.concat([ebmlIdBytes(id), ebmlVint(body.length), body]); }
function ebmlUintBytes(v) { var a = []; do { a.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0); return bufFrom(a); }
// A Void element of exactly n bytes (n >= 2) at b[at].
function ebmlVoidAt(b, at, n) {
    for (var k = 1; k <= 8; k++) {
        var d = n - 1 - k;
        if (d >= 0 && d < Math.pow(2, 7 * k) - 1) { b[at] = EBML_VOID; ebmlVint(d, k).copy(b, at + 1); return true; }
    }
    return false;
}
// An audio TrackEntry's details: { no, codec, rate, channels, strip (header-removal bytes) | null, zlib }.
function dtsTrackInfo(b, d, z) {
    var t = { no: 0, codec: '', rate: 0, channels: 0, bits: 0, strip: null, zlib: false, other: false };
    (function walk(o, end, depth) {
        ebmlEach(b, o, end, function (id, cd, cz) {
            if (id === 0xD7) { t.no = ebmlUint(b, cd, cz); }
            else if (id === 0x86) { t.codec = b.toString('binary', cd, cd + cz); }
            else if (id === 0xE1 && depth === 0) { walk(cd, cd + cz, 1); }
            else if (id === 0xB5) { t.rate = ebmlFloat(b, cd, cz); }
            else if (id === 0x9F) { t.channels = ebmlUint(b, cd, cz); }
            else if (id === 0x6264) { t.bits = ebmlUint(b, cd, cz); }
            else if ((id === 0x6D80 || id === 0x6240 || id === 0x5034) && depth < 4) { if (id === 0x5034) { t.zlib = true; } walk(cd, cd + cz, depth + 1); }
            else if (id === 0x4254) { var alg = ebmlUint(b, cd, cz); t.zlib = alg === 0; if (alg === 3) { t.stripped = true; } else if (alg !== 0) { t.other = true; } }
            else if (id === 0x4255) { t.strip = b.slice(cd, cd + cz); }
            else if (id === 0x5035) { t.other = true; }   // (encrypted)
        });
    })(d, d + z, 0);
    if (!t.stripped) { t.strip = null; }
    return t;
}
// The DTS track's entry, rewritten for what it becomes. drop: 0 the codec's own (CodecPrivate,
// ContentEncodings, DefaultDuration, CodecName, CodecDelay, SeekPreRoll); 1 also what has a default
// (FlagLacing, MinCache, MaxCache, CodecDecodeAll, MaxBlockAdditionID, FlagEnabled); 2 its Name;
// 3 its TrackUID (only to make room: nothing in a stream refers to it).
var DTS_DROP = [[0x63A2, 0x6D80, 0x23E383, 0x258688, 0x56AA, 0x56BB, 0x23314F, 0x234E7A], [0x9C, 0x6DE7, 0x6DF8, 0xAA, 0x55EE, 0xB9], [0x536E], [0x73C5]];
function dtsEntry(b, d, z, dd, drop) {
    var gone = {}, parts = [];
    for (var k = 0; k <= drop; k++) { DTS_DROP[k].forEach(function (x) { gone[x] = 1; }); }
    var audio = [ebmlElem(0xB5, (function () { var f = allocBuffer(4); f.writeFloatBE(dd.outRate, 0); return f; })()), ebmlElem(0x9F, ebmlUintBytes(dd.src === 'pcm' ? dd.srcChannels : dd.ch === 6 ? 6 : 2))];
    if (dd.mode === 'pcm') { audio.push(ebmlElem(0x6264, ebmlUintBytes(16))); }
    var prev = d;   // (each child starts where the one before it ended)
    ebmlEach(b, d, d + z, function (id, cd, cz) {
        var st = prev; prev = cd + cz;
        if (gone[id]) { return; }
        if (id === 0x86) { parts.push(ebmlElem(0x86, toBuffer(dd.mode === 'pcm' ? 'A_PCM/INT/LIT' : 'A_AC3'))); return; }
        if (id === 0xE1) { if (audio) { parts.push(ebmlElem(0xE1, Buffer.concat(audio))); audio = null; } return; }
        parts.push(b.slice(st, cd + cz));
    });
    if (audio) { parts.push(ebmlElem(0xE1, Buffer.concat(audio))); }
    return ebmlElem(0xAE, Buffer.concat(parts));
}
// The track list again, the same length: the DTS track's entry rewritten and first among the
// audio ones, the blanked ones and a CRC-32 left out, a Void after them for the room left:
// { at, bytes, dropped, grew }. Too long for that: grown into a Void right after the list, if there
// is one (head: the Tracks element's start and header; after: that Void), its header rewritten,
// the Void shorter; else the entry trimmed further (DTS_DROP). null: it doesn't fit.
function dtsTracks(trk, dd, head, after) {
    var piece = trk.parts.filter(function (p) { return p.dts; })[0];
    if (!piece) { return null; }
    var order = trk.order.slice();   // (a PCM track made 16 bit stays where it was: the TV starts on the order asked for)
    if (dd.src !== 'pcm') {
        order = trk.order.filter(function (p) { return p !== piece; });
        var firstAud = -1;
        for (var i = 0; i < order.length; i++) { if (order[i].aud !== undefined) { firstAud = i; break; } }
        if (firstAud < 0) { firstAud = 0; order.forEach(function (p, k) { if (p.sub < 0 && p.aud === undefined && !p.blank && !p.crc && !p.void) { firstAud = k + 1; } }); }   // (no other audio: after the video)
        order.splice(firstAud, 0, piece);
    }
    function fill(list, size, room) {   // the list then a Void up to room; null: no way
        var left = room - size;
        if (left < 0) { return null; }
        if (left === 1) {   // (no Void is one byte: an entry's size one byte longer instead)
            for (var k = 0; k < list.length; k++) {
                var e = list[k], idl = ebmlId(e, 0), es = idl && ebmlSize(e, idl.n);
                if (!es || es.n >= 8 || es.v < 0) { continue; }
                list[k] = Buffer.concat([e.slice(0, idl.n), ebmlVint(es.v, es.n + 1), e.slice(idl.n + es.n)]); left = 0; break;
            }
            if (left) { return null; }
        }
        var out = Buffer.concat(list);
        if (left) { var v = allocBuffer(left); ebmlVoidAt(v, 0, left); out = Buffer.concat([out, v]); }
        return out;
    }
    for (var drop = 0; drop < DTS_DROP.length; drop++) {
        var entry = dtsEntry(trk.b, piece.d, piece.z, dd, drop), list = [], size = 0;
        order.forEach(function (p) {
            if (p === piece) { list.push(entry); size += entry.length; return; }
            if (p.blank || p.crc || p.void) { return; }   // (left out: room)
            list.push(trk.b.slice(p.st, p.end)); size += p.end - p.st;
        });
        var out = fill(list.slice(), size, trk.b.length);
        if (out) { return { at: trk.abs, bytes: out, dropped: drop, grew: false }; }
        if (head && after && after.at === head.end && size <= Math.pow(2, 7 * head.sizeLen) - 2) {
            var room = after.end - head.at - head.hdr - size;   // (what's left for the Void after the list)
            if (room === 0 || room >= 2) {
                var hb = Buffer.concat([ebmlIdBytes(MKV_IDS.TRACKS), ebmlVint(size, head.sizeLen)]);
                if (hb.length === head.hdr) {
                    var tail = allocBuffer(room);
                    if (room) { ebmlVoidAt(tail, 0, room); }
                    return { at: head.at, bytes: Buffer.concat([hb].concat(list).concat([tail])), dropped: drop, grew: true };
                }
            }
        }
    }
    return null;
}
// A block's frames (its lacing undone): [{ at, len }] within b, or null.
function mkvFrames(b, p, end, flags) {
    var lace = (flags >> 1) & 3;
    if (!lace) { return [{ at: p, len: end - p }]; }
    if (p >= end) { return null; }
    var n = b[p] + 1, sizes = [], i, o = p + 1;
    if (lace === 1) {   // (Xiph)
        for (i = 0; i < n - 1; i++) { var s = 0; while (o < end && b[o] === 255) { s += 255; o++; } if (o >= end) { return null; } s += b[o++]; sizes.push(s); }
    } else if (lace === 3) {   // (EBML)
        var f = ebmlSize(b, o); if (!f) { return null; }
        sizes.push(f.v); o += f.n;
        for (i = 1; i < n - 1; i++) {
            var x = ebmlSize(b, o); if (!x) { return null; }
            var bias = Math.pow(2, 7 * x.n - 1) - 1;
            sizes.push(sizes[i - 1] + (x.v - bias)); o += x.n;
        }
    } else {   // (fixed)
        var each = Math.floor((end - o) / n);
        for (i = 0; i < n - 1; i++) { sizes.push(each); }
    }
    var used = 0; sizes.forEach(function (x) { used += x; });
    sizes.push(end - o - used);
    var out = [];
    for (i = 0; i < n; i++) { if (sizes[i] < 0 || o + sizes[i] > end) { return null; } out.push({ at: o, len: sizes[i] }); o += sizes[i]; }
    return out;
}
// A DTS core frame's header (the sync word first; header-removal bytes put back by the caller):
// { npcm (samples per channel), size, rate, amode, lfe, bitRate } or null.
var DTS_RATES = [0, 8000, 16000, 32000, 0, 0, 11025, 22050, 44100, 0, 0, 12000, 24000, 48000, 96000, 192000];
var DTS_BITRATES = [32000, 56000, 64000, 96000, 112000, 128000, 192000, 224000, 256000, 320000, 384000, 448000, 512000, 576000, 640000, 768000,
    896000, 1024000, 1152000, 1280000, 1344000, 1408000, 1411200, 1472000, 1536000, 1920000, 2048000, 3072000, 3840000, 0, 0, 0];
function dtsHeader(b, o) {
    if (o + 12 > b.length || b.readUInt32BE(o) !== 0x7FFE8001) { return null; }
    var npcm = (((b[o + 4] & 1) << 6) | (b[o + 5] >> 2)) + 1, size = (((b[o + 5] & 3) << 12) | (b[o + 6] << 4) | (b[o + 7] >> 4)) + 1;
    var amode = ((b[o + 7] & 15) << 2) | (b[o + 8] >> 6), sr = (b[o + 8] >> 2) & 15, br = ((b[o + 8] & 3) << 3) | (b[o + 9] >> 5), lfe = (b[o + 10] >> 1) & 3;
    return { npcm: npcm * 32, size: size, rate: DTS_RATES[sr], amode: amode, lfe: lfe, bitRate: DTS_BITRATES[br], channels: [1, 2, 2, 2, 2, 3, 3, 4, 4, 5][amode] + (lfe ? 1 : 0) };
}
var DTS_SYNC_OTHER = { 0xFE7F0180: '16-bit little-endian', 0x1FFFE800: '14-bit big-endian', 0xFF1F00E8: '14-bit little-endian', 0x64582025: 'a DTS-HD stream without a core (DTS Express / lossless only)' };
// The first DTS blocks of the file (DTS_PROBE bytes from the first cluster): what to make of the
// track, the plan's dts: { no, mode, inRate, outRate, kbps, ac3Bytes, spf, frames, budget, ... }; cb(err).
// Read DTS_PROBE at a time, on from where a window stopped: a 4K video's first frames can be over
// 1 MB before any sound (#53) — a block of another track past a window's end is stepped over unread.
function dtsProbe(r, plan, dd, cb) {
    var found = [], why = '', tc = 0, read = 0;
    (function windowAt(at) {
    r.get(at, DTS_PROBE, function (e, b) {
        if (e) { cb(new Error((read ? 'the clusters' : 'the first cluster') + ' couldn\'t be read: ' + e.message)); return; }
        var resume = -1;
        read += DTS_PROBE;
        (function walk(o, end, depth) {
            for (var n = 0; o < end && n < 100000 && found.length < 12 && !why; n++) {
                var id = ebmlId(b, o), sz = id && ebmlSize(b, o + id.n);
                if (!id || !sz) { if (b.length >= DTS_PROBE) { resume = at + o; } return; }
                var d = o + id.n + sz.n, z = sz.v < 0 ? end - d : sz.v;
                if (id.v === MKV_IDS.CLUSTER) { if (depth === 0) { walk(d, Math.min(end, d + z), 1); if (resume >= 0 || why || found.length >= 12) { return; } } o = d + z; continue; }
                if (d + z > end) {
                    if (b.length < DTS_PROBE) { return; }   // (the file's end)
                    // (cut by the window: a block not the DTS track's is stepped over; anything else read again whole)
                    var bt = (id.v === 0xA3 && d < b.length) ? ebmlSize(b, d) : null;
                    resume = at + ((bt && bt.v !== dd.no) ? d + z : o);
                    return;
                }
                if (id.v === 0xE7) { tc = ebmlUint(b, d, z); }
                else if (id.v === 0xA3 || id.v === 0xA0) {
                    var bs = d, be = d + z;
                    if (id.v === 0xA0) { bs = -1; ebmlEach(b, d, d + z, function (cid, cd, cz) { if (cid === 0xA1 && bs < 0) { bs = cd; be = cd + cz; } }); }
                    var tv = bs >= 0 && ebmlSize(b, bs);
                    if (tv && tv.v === dd.no && bs + tv.n + 3 <= be) {
                        var frames = mkvFrames(b, bs + tv.n + 3, be, b[bs + tv.n + 2]);
                        if (frames && frames.length) {
                            var f0 = b.slice(frames[0].at, frames[0].at + Math.min(frames[0].len, 32));
                            if (dd.strip) { f0 = Buffer.concat([dd.strip, f0]); }
                            var h = dtsHeader(f0, 0);
                            if (!h) { var sw = f0.length >= 4 ? f0.readUInt32BE(0) : 0; why = DTS_SYNC_OTHER[sw] ? 'DTS ' + DTS_SYNC_OTHER[sw] + ': not handled' : 'no DTS core frame where one should be'; return; }
                            found.push({ len: o + id.n + sz.n + z - o, frames: frames.length, h: h, flen: frames[0].len, tc: tc, rel: b.readInt16BE(bs + tv.n) });
                        }
                    }
                }
                o = d + z;
            }
        })(0, b.length, 0);
        if (why) { cb(new Error(why)); return; }
        if (found.length < 12 && resume > at && read < DTS_PROBE_MAX) { windowAt(resume); return; }
        if (!found.length) { cb(new Error('no DTS block in the first ' + Math.round(read / 1048576) + ' MB of the clusters')); return; }
        probed();
    });
    })(plan.firstCluster);
    function probed() {
        var h = found[0].h, f = found[0].frames, strip = dd.strip ? dd.strip.length : 0;
        if (!h.rate || h.npcm < 256) { cb(new Error('a DTS core it can\'t decode (' + h.rate + ' Hz, ' + h.npcm + ' samples a frame)')); return; }
        // (the room a block always has: its core frames — a DTS-HD frame's extension can be small)
        var minLen = Infinity; found.forEach(function (x) { minLen = Math.min(minLen, x.len); });
        var budget = Math.min(minLen, f * (h.size - strip) + 7 + (f > 1 ? f : 0)) - (dd.no > 126 ? 1 : 0);
        dd.inRate = h.rate; dd.spf = h.npcm; dd.frames = f; dd.budget = budget; dd.srcChannels = h.channels; dd.srcBitRate = h.bitRate;
        // (the frames' grid: where the first block is on it — a track can start anywhere, 5 ms in say,
        // and its times are rounded to the file's unit: put on a grid from 0, a block near half a
        // frame off came out a frame early or late at random, read as a jump)
        var s0 = Math.round((found[0].tc + found[0].rel) * (plan.scale || 1000000) / 1e9 * h.rate);
        dd.phase = ((s0 % h.npcm) + h.npcm) % h.npcm;
        dd.hd = found.some(function (x) { return x.flen > x.h.size; });
        var samples = f * h.npcm;
        if (dd.mode === 'pcm') {
            dd.outRate = 0;
            for (var i = 0; i < DTS_PCM_RATES.length && !dd.outRate; i++) {
                var R = DTS_PCM_RATES[i];
                if (R > h.rate) { continue; }
                if ((Math.ceil(samples * R / h.rate) + 1) * 4 + 8 <= budget) { dd.outRate = R; }
            }
            if (!dd.outRate) { cb(new Error('no PCM fits in a block of ' + budget + ' bytes')); return; }
        } else {
            if (!DTS_AC3_RATES[h.rate]) { cb(new Error('AC-3 has no ' + h.rate + ' Hz')); return; }
            dd.outRate = h.rate; dd.ch = 2;
            var most = Math.floor((1535 + samples) / 1536);
            function fits(list, ch) {
                for (var k = 0; k < list.length && !dd.kbps; k++) {
                    var fb = dtsAc3Bytes(h.rate, list[k]);
                    if (most * fb + 8 + (most > 1 ? 1 : 0) <= budget) { dd.kbps = list[k]; dd.ac3Bytes = fb; dd.ch = ch; }
                }
            }
            if (dd.mode === 'ac351') {   // (5.1 from a DTS of 3 channels or more, where a frame fits)
                if (h.amode < 5) { dd.why51 = 'the DTS is ' + h.channels + ' ch'; }
                else { fits(DTS_AC3_KBPS_51, 6); if (!dd.kbps) { dd.why51 = 'no 5.1 frame (' + dtsAc3Bytes(h.rate, DTS_AC3_KBPS_51[DTS_AC3_KBPS_51.length - 1]) + ' bytes) fits in a block of ' + budget + ' bytes'; } }
            }
            fits(DTS_AC3_KBPS, 2);
            if (!dd.kbps) { cb(new Error('no AC-3 frame fits in a block of ' + budget + ' bytes')); return; }
        }
        cb(null);
    }
}
// A PCM track of 24 or 32 bit (#53: a trailer's, A_PCM/INT/LIT): Samsung's TVs refuse the whole
// file for it, while 16 bit plays (what DTS becomes). Made 16 bit through the same steps as DTS —
// each sample's top two bytes kept, the rest of its block a Void (it's smaller): no decoder, no
// probe, its channels, rate and place among the audio tracks kept.
function pcmWide(ti) { return /^A_PCM\/INT\/LIT$/.test(ti.codec) && (ti.bits === 24 || ti.bits === 32) && ti.channels >= 1 && ti.channels <= 8 && ti.rate > 0; }
function pcmPlan(dd) {
    dd.inRate = dd.outRate = Math.round(dd.srcRate); dd.srcChannels = dd.ch = dd.channels;
    dd.srcBitRate = dd.inRate * dd.channels * dd.bits; dd.spf = 0; dd.frames = 0; dd.budget = 0; dd.phase = 0;
}
// A block's PCM samples of `bytes` each (little-endian), as 16 bit: their top two bytes.
function pcmTo16(b, at, len, bytes) {
    var n = Math.floor(len / bytes), out = allocBuffer(n * 2), o = at + bytes - 2;
    for (var i = 0; i < n; i++, o += bytes) { out[i * 2] = b[o]; out[i * 2 + 1] = b[o + 1]; }
    return out;
}
// One request's converter (a jump: a new one): its block(b, idv, hdr, size, clusterTc) rewrites a
// DTS block in b[0 .. hdr + size) in place (a wide PCM track's too: pcmWide). null: the decoder isn't there.
function dtsConverter(plan) {
    var dd = plan.dts, pcmIn = dd.src === 'pcm', eng = pcmIn ? {} : dtsEngine(), st = dd.stat, me = {}, slot = null, m = null;
    if (!pcmIn && !eng.create) { return null; }
    // The decoder's instances: DTS_POOL at most, ever, taken in turn by the requests (one not used
    // for DTS_IDLE_MS is free; more requests at once than that share the least used one). A new
    // asm.js instance for every request made Node 4's V8 give up optimizing it after some 35 of them
    // (a jump each): 2× realtime, from 35×.
    function take() {
        var t = Date.now(), i, best = null;
        if (slot && slot.owner === me) { slot.used = t; return true; }
        for (i = 0; i < _dtsPool.length && !best; i++) { if (!_dtsPool[i].owner || t - _dtsPool[i].used > DTS_IDLE_MS) { best = _dtsPool[i]; } }
        if (!best && _dtsPool.length < DTS_POOL) {
            try { best = { m: eng.create(), owner: null, used: 0 }; _dtsPool.push(best); }
            catch (e) { st.errors++; st.lastError = dtsErr(e); dtsLog('decoder instance failed: ' + st.lastError); }
        }
        if (!best) { for (i = 0; i < _dtsPool.length; i++) { if (!best || _dtsPool[i].used < best.used) { best = _dtsPool[i]; } } }
        if (!best) { return false; }
        best.owner = me; best.used = t; slot = best; m = best.m;
        try {
            if (m.dts_layout) { m.dts_layout(dd.ch === 6 ? 6 : 2); }
            if (m.dts_init() !== 0) { throw new Error('dts_init failed'); }
            if (dd.mode === 'pcm') { m.dts_band_limit(Math.max(1, Math.floor(32 * dd.outRate / dd.inRate))); m.rs_reset(dd.inRate, dd.outRate); }
            else { m.dts_band_limit(32); if (m.ac3_init_ch(dd.outRate, dd.kbps, dd.ch) !== dd.ac3Bytes) { throw new Error('ac3_init failed'); } }
        } catch (e2) { st.errors++; st.lastError = dtsErr(e2); dtsLog('converter failed: ' + st.lastError); slot.owner = null; slot = null; m = null; return false; }
        nextS = null;   // (taken afresh: the sound goes on from the next block as after a jump)
        return true;
    }
    function release() { if (slot && slot.owner === me) { slot.owner = null; } slot = null; m = null; }
    var C = dd.ch === 6 ? 6 : 2, nextS = null, fifo = new Int16Array(C * (1536 + 8192)), fill = 0, fifoS = 0;   // (C: AC-3's channels)
    if (!pcmIn && !take()) { return null; }
    var scale = plan.scale || 1000000;
    // (where a block's sound starts, in the source's samples: its time put on the frames' grid, so
    // the same block comes out the same — its size above all — whichever request reads it)
    function startOf(ns) { var p = dd.phase || 0; return p + Math.round((ns / 1e9 * dd.inRate - p) / dd.spf) * dd.spf; }
    st.requests++;
    function now() { var t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }
    function decode(b, at, len) {   // one frame: its samples at dts_out(), how many (0: failed, silence)
        var strip = dd.strip, n = len + (strip ? strip.length : 0);
        if (n > m.dts_in_max() || n < 16) { return 0; }
        var mem = new Uint8Array(m.memory.buffer, m.dts_in(), n), o = 0;
        if (strip) { for (; o < strip.length; o++) { mem[o] = strip[o]; } }
        for (var i = 0; i < len; i++) { mem[o + i] = b[at + i]; }
        var r = m.dts_decode(n);
        if (r < 0) { st.errors++; if (st.errors <= 5 || st.errors % 500 === 0) { dtsLog('a DTS frame didn\'t decode (' + r + '; ' + st.errors + ' so far): silence there'); } return 0; }
        return r;
    }
    // b[at ..at + L): a SimpleBlock (track vint, time, flags, payload), the rest a Void; false: no room.
    function writeBlock(b, at, L, track, rel, payloads, laced) {
        var plen = 0; payloads.forEach(function (p) { plen += p.length; });
        var body = track.length + 3 + (laced ? 1 : 0) + plen, szLen = ebmlVint(body).length, rest = L - 1 - szLen - body;
        if (rest === 1) { szLen++; rest = 0; }
        if (rest < 0 || szLen > 8) { return false; }
        var o = at;
        b[o++] = 0xA3; ebmlVint(body, szLen).copy(b, o); o += szLen;
        track.copy(b, o); o += track.length;
        b.writeInt16BE(rel, o); o += 2;
        b[o++] = 0x80 | (laced ? 0x04 : 0);   // (a keyframe; fixed-size lacing for more than one AC-3 frame)
        if (laced) { b[o++] = payloads.length - 1; }
        payloads.forEach(function (p) { p.copy(b, o); o += p.length; });
        if (rest) { ebmlVoidAt(b, o, rest); }
        return true;
    }
    function voidAll(b, at, L) { if (!ebmlVoidAt(b, at, L)) { b[at] = EBML_VOID; } }
    function report(t) {
        var f = st.cpuMs > 0 ? st.audioSec / (st.cpuMs / 1000) : 0;
        st.factor = Math.round(f * 10) / 10;
        if (t - st.lastReport < DTS_REPORT_MS) { return; }
        st.lastReport = t;
        dtsLog('realtime factor ' + st.factor + '× (' + st.audioSec.toFixed(1) + ' s of sound in ' + (st.cpuMs / 1000).toFixed(2) + ' s), converted up to ' + st.upTo.toFixed(1) + ' s, ' + st.blocks + ' blocks, ' + st.errors + ' errors' + (st.short ? ', ' + st.short + ' cut short' : '') + ', ' + st.requests + ' requests');
        if (!st.slow && st.audioSec >= DTS_SLOW_AFTER_S && f < DTS_SLOW) { st.slow = true; dtsLog('too slow: ' + st.factor + '× (under ' + DTS_SLOW + '×): the app moves on'); }
    }
    return {
        close: release,
        block: function (b, idv, hdr, size, clusterTc) {
            var t0 = now(), L = hdr + size;
            if (!pcmIn && !take()) { voidAll(b, 0, L); return; }
            try {
                var bs = hdr, be = hdr + size;
                if (idv === 0xA0) { bs = -1; ebmlEach(b, hdr, hdr + size, function (cid, cd, cz) { if (cid === 0xA1 && bs < 0) { bs = cd; be = cd + cz; } }); }
                var tv = bs >= 0 && ebmlSize(b, bs);
                if (!tv || bs + tv.n + 3 > be) { voidAll(b, 0, L); return; }
                var track = bufFrom(b.slice(bs, bs + tv.n)), rel = b.readInt16BE(bs + tv.n);
                var frames = mkvFrames(b, bs + tv.n + 3, be, b[bs + tv.n + 2]) || [];
                var ns = (clusterTc + rel) * scale, S = pcmIn ? 0 : startOf(ns), samplesIn = 0;
                st.blocks++;
                if (pcmIn) {   // (each frame's samples made 16 bit, in one SimpleBlock where the block was)
                    var parts16 = [], bytes = dd.bits / 8;
                    frames.forEach(function (f) { parts16.push(pcmTo16(b, f.at, f.len, bytes)); });
                    var d16 = Buffer.concat(parts16);
                    samplesIn = d16.length / 2 / dd.channels;
                    if (!writeBlock(b, 0, L, track, rel, [d16], false)) { voidAll(b, 0, L); st.short++; }
                } else if (dd.mode === 'pcm') {
                    if (S !== nextS) { m.rs_seek(S); }
                    var pcm = [];
                    for (var i = 0; i < frames.length; i++) {
                        var got = decode(b, frames[i].at, frames[i].len);
                        if (got !== dd.spf) { got = dd.spf; var sil = new Int16Array(m.memory.buffer, m.dts_out(), got * 2); for (var y = 0; y < sil.length; y++) { sil[y] = 0; } }
                        samplesIn += got;
                        var k = m.rs_run(got);
                        pcm.push(bufFrom(new Uint8Array(m.memory.buffer, m.rs_out(), k * 4)));
                    }
                    var data = Buffer.concat(pcm), room = L - 1 - 8 - track.length - 3;
                    if (data.length > room) { data = data.slice(0, Math.max(0, room - room % 4)); st.short++; }
                    if (!writeBlock(b, 0, L, track, rel, [data], false)) { voidAll(b, 0, L); st.short++; }
                } else {
                    // AC-3 frame k: the source's samples 1536k .. 1536k + 1535, in the block its last
                    // one is in; samples from before this request: silence (that frame alone)
                    if (S !== nextS) { fifoS = Math.floor(S / 1536) * 1536; fill = S - fifoS; for (var z0 = 0; z0 < fill * C; z0++) { fifo[z0] = 0; } if (nextS !== null) { m.ac3_reset(); } }
                    var made = [];
                    for (var j = 0; j < frames.length; j++) {
                        var n = decode(b, frames[j].at, frames[j].len), out = new Int16Array(m.memory.buffer, m.dts_out(), dd.spf * C);
                        if (n !== dd.spf) { n = dd.spf; for (var z = 0; z < n * C; z++) { fifo[fill * C + z] = 0; } }
                        else { for (var c = 0; c < n * C; c++) { fifo[fill * C + c] = out[c]; } }
                        fill += n; samplesIn += n;
                        while (fill >= 1536) {
                            var ain = new Int16Array(m.memory.buffer, m.ac3_in(), 1536 * C);
                            for (var q = 0; q < 1536 * C; q++) { ain[q] = fifo[q]; }
                            for (q = 1536 * C; q < fill * C; q++) { fifo[q - 1536 * C] = fifo[q]; }
                            fill -= 1536;
                            var r = m.ac3_encode();
                            if (r === dd.ac3Bytes) { made.push({ ns: (fifoS - 256) / dd.outRate * 1e9, bytes: bufFrom(new Uint8Array(m.memory.buffer, m.ac3_out(), r)) }); }
                            else { st.errors++; if (st.errors <= 5) { dtsLog('an AC-3 frame wasn\'t made (' + r + ')'); } }
                            fifoS += 1536;
                        }
                    }
                    if (!made.length) { voidAll(b, 0, L); }
                    else {
                        var at0 = Math.round(made[0].ns / scale) - clusterTc;
                        if (at0 < -32768 || at0 > 32767) { at0 = rel; }
                        if (!writeBlock(b, 0, L, track, at0, made.map(function (x) { return x.bytes; }), made.length > 1)) { voidAll(b, 0, L); st.short++; }
                    }
                }
                nextS = S + samplesIn;
                st.audioSec += samplesIn / dd.inRate;
                st.upTo = Math.max(st.upTo, ns / 1e9 + samplesIn / dd.inRate);
            } catch (e) {
                st.errors++; st.lastError = dtsErr(e);
                if (st.errors <= 5) { dtsLog('a block failed: ' + st.lastError); }
                try { voidAll(b, 0, L); } catch (e2) {}
            }
            var t1 = now();
            st.cpuMs += t1 - t0;
            report(Date.now());
        }
    };
}
// The app's view of a file's conversion (/live/<id>/dts?n=<the last log line it has>).
function dtsState(s, since) {
    var dd = s.plan && s.plan.dts, st = dd ? dd.stat : null, eng = _dtsEngine || {};
    return {
        asked: s.dts || '', ready: s.plan !== undefined, on: !!dd, why: s.dtsWhy || '', engine: eng.kind || '', engineWhy: eng.why || '', node: process.version,
        mode: dd ? dd.mode : '', src: dd ? dd.src || 'dts' : '', bits: dd ? dd.bits || 0 : 0, ch: dd ? dd.ch || 2 : 0, why51: dd ? dd.why51 || '' : '', track: dd ? dd.no : 0, inRate: dd ? dd.inRate : 0, outRate: dd ? dd.outRate : 0, kbps: dd ? dd.kbps || 0 : 0,
        srcChannels: dd ? dd.srcChannels : 0, srcBitRate: dd ? dd.srcBitRate : 0, hd: dd ? !!dd.hd : false,
        audioSec: st ? Math.round(st.audioSec * 10) / 10 : 0, cpuMs: st ? Math.round(st.cpuMs) : 0, factor: st ? st.factor : 0, upTo: st ? Math.round(st.upTo * 10) / 10 : 0,
        blocks: st ? st.blocks : 0, errors: st ? st.errors : 0, short: st ? st.short : 0, lastError: st ? st.lastError : '', slow: !!(st && st.slow), requests: st ? st.requests : 0,
        log: _dtsLines.filter(function (l) { return l.n > since; }), logAt: _dtsSeq
    };
}

// Not on the public internet (as the app's U.isPrivateHost): "this network" 0/8, private 10/8,
// 172.16/12, 192.168/16, carrier-grade NAT 100.64/10, loopback 127/8, link-local 169.254/16, IETF
// 192.0.0/24, documentation 192.0.2/24, 198.51.100/24, 203.0.113/24, benchmarking 198.18/15,
// multicast, reserved and broadcast (224 and up).
function v4Lan(n) {
    var a = Math.floor(n / 16777216), b = Math.floor(n / 65536) % 256, c = Math.floor(n / 256) % 256;
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) ||
        (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224;
}
// An IPv6 address's 8 words: one carrying an IPv4 address (mapped ::ffff:a.b.c.d, translated
// ::ffff:0:a.b.c.d, the old compatible ::a.b.c.d, NAT64, 6to4) judged by that address; unique-local,
// link-local, site-local, multicast, documentation and discard ones are the home network's.
function v6Lan(w) {
    function v4At(i) { return v4Lan(w[i] * 65536 + w[i + 1]); }
    var zero4 = !w[0] && !w[1] && !w[2] && !w[3];
    if (zero4 && !w[4] && !w[5]) { return true; }                     // (::, ::1, ::a.b.c.d)
    if (zero4 && !w[4] && w[5] === 0xffff) { return v4At(6); }         // (IPv4-mapped)
    if (zero4 && w[4] === 0xffff && !w[5]) { return v4At(6); }         // (IPv4-translated)
    if (w[0] === 0x64 && w[1] === 0xff9b) { return w[2] === 1 || v4At(6); }   // (NAT64; 64:ff9b:1::/48 is local)
    if (w[0] === 0x2002) { return v4At(1); }                           // (6to4)
    if (w[0] === 0x100 && !w[1] && !w[2] && !w[3]) { return true; }   // (discard 100::/64)
    if ((w[0] === 0x2001 && w[1] === 0xdb8) || (w[0] === 0x3fff && w[1] < 0x1000)) { return true; }   // (documentation)
    return (w[0] & 0xfe00) === 0xfc00 || (w[0] & 0xffc0) === 0xfe80 || (w[0] & 0xffc0) === 0xfec0 || (w[0] & 0xff00) === 0xff00;
}
// A host in the home network (by its name or address): any address above, a name without a dot,
// or a .local / .lan / .home.arpa / .internal one. An IPv6 address that doesn't parse counts as
// one (never passed unchecked).
function isLanName(host) {
    var h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\.$/, '');
    if (!h) { return false; }
    if (isSelfAddr(h)) { return true; }
    if (h.indexOf(':') !== -1) { var w = ipv6Words(h); return !w || v6Lan(w); }
    var n = ipv4Int(h);
    if (n >= 0) { return v4Lan(n); }
    return h.indexOf('.') === -1 || /\.(local|lan|home\.arpa|internal|home)$/.test(h);
}
// May a redirect go from the file's own host to this one? Not into the home network from a host
// outside it, unless Local-network links from internet addons allows it.
function fileHopOk(firstHost, nextHost, lan) { return lan || isLanName(firstHost) || !isLanName(nextHost); }
// The file relay's connections kept open (an idea sent in for 2016 TVs): its pieces (FILE_WINDOW each)
// and the player's jumps asked of the same host over one connection, not a new one each time — a
// new TLS handshake, and a new secure context built from the whole cacert.pem, slow on a 2016 TV.
var _relayAgents = {};
function relayAgent(proto) {
    if (!_relayAgents[proto]) {
        var o = { keepAlive: true, keepAliveMsecs: 30000, maxFreeSockets: 2 };
        if (proto === 'https:' && caList().length) { o.ca = caList(); }
        _relayAgents[proto] = new (proto === 'https:' ? https : http).Agent(o);
    }
    return _relayAgents[proto];
}
function liveFile(s, req, res) {
    if ((s.keep || s.delay || s.sub2 >= 0 || (s.audio && s.audio.length) || s.dts) && s.plan === undefined) {   // (blanking or the sound moved: the plan first, once; meanwhile the player's requests wait)
        if (s.planWait) { s.planWait.push(function () { liveFile(s, req, res); }); return; }
        s.planWait = [function () { liveFile(s, req, res); }];
        blankPlan(s, function (err, plan) {
            s.plan = err ? null : plan;
            if (err) { log('file relay: the subtitle tracks couldn\'t be read, the file as it is (' + err.message + ')'); }
            else if (plan) { log('file relay: ' + plan.blanked + ' of ' + plan.subs + ' subtitle tracks left out' + (plan.cue ? ', track ' + plan.cue.no + ' (' + plan.cue.codec + ') read for the second subtitle' : '') + (plan.dts ? ', DTS converted (track ' + plan.dts.no + ')' : '')); }
            if (s.dts && !(plan && plan.dts)) { s.dtsWhy = s.dtsWhy || (err ? 'the file couldn\'t be read: ' + err.message : !plan ? 'not an MKV it can rewrite' : 'no DTS track converted'); dtsLog('not converted: ' + s.dtsWhy); }
            if (plan && plan.cue) { plan.onCue = function (c) { addCue(s, c); }; }
            var w = s.planWait; s.planWait = null;
            w.forEach(function (f) { f(); });
        });
        return;
    }
    var r = null, gone = false, hops = 0, firstHost = '';
    var range = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/.test(String(req.headers.range || '')) ? String(req.headers.range) : '';
    // (blanked: one range, read from a cluster's start at or before it: blankFrom)
    var plan = s.plan || null, want = plan ? /^bytes=(\d*)-(\d*)$/.exec(range || 'bytes=0-') : null, x = 0, y = '';
    if (plan && (!want || want[1] === '')) { plan = null; }
    if (plan) { x = +want[1]; y = want[2]; range = 'bytes=' + blankFrom(plan, x) + '-' + (plan.dts && y !== '' ? +y + BLANK_HOLD_MAX : y); }   // (DTS converted: read past the end asked for, a block cut there comes out converted, as it will after it)
    // A range with a start is asked of the host in FILE_WINDOW pieces, one after another (the
    // player still gets one answer): an open-ended request from the TV's service to a debrid host
    // stopped for good at the same place in a file (Real-Debrid, Tizen 6), where bounded ones went
    // through. The pieces after the first go to the link the redirects ended on.
    var win = /^bytes=(\d+)-(\d*)$/.exec(range), wFrom = win ? +win[1] : -1, wTo = win && win[2] !== '' ? +win[2] : -1;
    var finalUrl = '', wEnd = -1, bl = null, at = 0, total = 0, last = 0, expect = -1, open416 = false;   // (expect: where the next piece must start)
    var timer = null;
    function stop() { gone = true; clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} if (bl) { bl.close(); } }
    res.on('close', stop);
    // (once the player has its headers, a failure cuts the answer off: it asks again, rather than
    // waiting for the rest of a Content-Length that won't come)
    function fail(code, why) { if (gone) { return; } if (!res.headersSent) { send(res, code, 'text/plain', 'failed: ' + why); } else { log('file relay: ' + why + ', the answer cut off'); try { res.destroy(); } catch (e) {} } stop(); }
    // Waiting on the host (every piece's answer, and its data as it comes): LIVE_MS without
    // anything, and it's given up. Not while the player is behind (the host paused on purpose).
    function arm() { clearTimeout(timer); timer = setTimeout(function () { fail(504, 'the host stopped answering'); }, LIVE_MS); }
    function rest() { clearTimeout(timer); }
    function windowRange(from) { var to = from + FILE_WINDOW - 1; if (wTo >= 0 && wTo < to) { to = wTo; } if (wEnd >= 0 && wEnd < to) { to = wEnd; } return 'bytes=' + from + '-' + to; }
    function get(url, ask) {
        var pu;
        try { pu = urllib.parse(url); } catch (e) { fail(400, 'bad link'); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { fail(400, 'a link it can\'t follow'); return; }
        if (!hops) { firstHost = pu.hostname; }
        else if (!fileHopOk(firstHost, pu.hostname, s.lan)) { fail(403, 'a link into your home network'); return; }
        var h = liveHeaders(s);
        if (ask) { h.Range = ask; }
        arm();
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, headers: h, agent: relayAgent(pu.protocol) };
        if (pu.auth && pu.hostname === firstHost) { opts.auth = pu.auth; }   // (a WebDAV folder's sign-in in its link: to its own host only, never one it sends us on to)
        try {
            r = (pu.protocol === 'https:' ? https : http).get(opts, function (resp) {
                if (gone) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 5) { resp.resume(); hops++; get(urllib.resolve(url, resp.headers.location), ask); return; }
                // (a window reaching past the file's end, refused — MiniDLNA does, where most hosts
                // cut it short: asked once more to the end, its size then known for the windows after)
                if (sc === 416 && !open416 && !res.headersSent && ask && /^bytes=\d+-\d+$/.test(ask)) { resp.resume(); open416 = true; get(url, ask.replace(/-\d+$/, '-')); return; }
                if (sc !== 200 && sc !== 206) { resp.resume(); fail(sc >= 400 && sc < 600 ? sc : 502, 'HTTP ' + sc); return; }
                // (a web page where the file should be: refused, so the player says so at once
                // rather than waiting on it)
                if (/^\s*(text\/html|application\/xhtml)/i.test(String(resp.headers['content-type'] || ''))) { resp.resume(); log('file relay: a web page, not a video (' + pu.hostname + ')'); fail(502, 'a web page, not a video'); return; }
                if (res.headersSent) { more(resp, sc); return; }   // (a piece after the first)
                finalUrl = url;
                var cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(resp.headers['content-range'] || ''));
                if (win && sc === 206 && cr && +cr[1] === wFrom) { first(resp, +cr[2], +cr[3]); return; }
                if (plan) { blanked(resp, sc); return; }
                var out = { 'Content-Type': String(resp.headers['content-type'] || 'application/octet-stream'), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
                if (resp.headers['content-length']) { out['Content-Length'] = resp.headers['content-length']; }
                if (resp.headers['content-range']) { out['Content-Range'] = resp.headers['content-range']; }
                res.writeHead(sc, out);
                pipe(resp, function () { try { res.end(); } catch (e) {} });
            });
            guardSelf(r, function () { fail(400, 'a link it can\'t follow'); });
            r.on('error', function (e) { fail(502, (e && e.message) || 'network error'); });
        } catch (e) { fail(400, 'bad link'); }
    }
    // The answer passed on as it comes (through give when blanked), the host paused while the
    // player is behind; then done().
    function pipe(resp, done) {
        resp.on('data', function (c) {
            if (gone) { return; }
            s.last = Date.now();
            arm();
            if (!give(bl ? bl.push(c) : c)) { rest(); resp.pause(); res.once('drain', function () { if (!gone) { arm(); resp.resume(); } }); }
        });
        resp.on('end', function () { if (!gone) { rest(); done(); } });
        resp.on('error', function () { fail(502, 'the host stopped sending'); });
    }
    // (what comes before x, read only to follow the blocks: not sent; x is 0 unblanked)
    function give(b) {
        var n = b.length, s0 = at;
        at += n;
        if (at <= x) { return true; }
        var to = plan ? Math.min(n, last + 1 - s0) : n;   // (blanked: not past the end asked for)
        if (s0 < x || to < n) { b = b.slice(Math.max(0, x - s0), Math.max(0, to)); }
        return b.length ? res.write(b) : true;
    }
    // The first piece of a windowed range: the player's headers for the whole of it, then the
    // pieces after it (more) until its end.
    function first(resp, b, size) {
        total = size;
        wEnd = wTo >= 0 ? Math.min(wTo, total - 1) : total - 1;
        if (plan) {
            last = y !== '' ? Math.min(+y, total - 1) : total - 1;
            if (wFrom > x) { resp.resume(); fail(502, 'the host sent another part of the file'); return; }
            bl = mkvBlanker(plan, wFrom);
        } else { x = wFrom; last = wEnd; }
        at = wFrom;
        var out = { 'Content-Type': String(resp.headers['content-type'] || 'application/octet-stream'), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': String(last - x + 1) };
        if (req.headers.range) { out['Content-Range'] = 'bytes ' + x + '-' + last + '/' + total; }
        res.writeHead(req.headers.range ? 206 : 200, out);
        pipe(resp, function () { next(b + 1); });
    }
    function next(from) {
        if (from > wEnd) { if (bl) { give(bl.end()); } try { res.end(); } catch (e) {} return; }
        hops = 0; expect = from;
        get(finalUrl, windowRange(from));
    }
    function more(resp, sc) {
        var cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(resp.headers['content-range'] || ''));
        if (sc !== 206 || !cr || +cr[1] !== expect) { resp.resume(); fail(502, 'the host sent another part of the file'); return; }
        pipe(resp, function () { next(+cr[2] + 1); });
    }
    // Blanked, the host answering without the windows (no byte range: 200): from where it starts.
    function blanked(resp, sc) {
        var cr = /^bytes (\d+)-\d+\/(\d+)$/.exec(String(resp.headers['content-range'] || ''));
        var from = sc === 206 && cr ? +cr[1] : 0;
        total = cr ? +cr[2] : +(resp.headers['content-length'] || 0);
        if (from > x || !(total > 0)) { resp.resume(); fail(502, 'the host sent another part of the file'); return; }
        last = y !== '' ? Math.min(+y, total - 1) : total - 1;
        var out = { 'Content-Type': String(resp.headers['content-type'] || 'application/octet-stream'), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': String(last - x + 1) };
        if (req.headers.range) { out['Content-Range'] = 'bytes ' + x + '-' + last + '/' + total; }
        res.writeHead(req.headers.range ? 206 : 200, out);
        bl = mkvBlanker(plan, from); at = from;
        pipe(resp, function () { give(bl.end()); try { res.end(); } catch (e) {} });
    }
    get(s.file, win ? windowRange(wFrom) : range);
}
function liveHeader(v, max) { v = String(v || ''); return v.length <= (max || 300) && /^[\x20-\x7e]+$/.test(v) ? v : ''; }
function liveWho(q) {   // (a stream's own headers, as the app sends them)
    var origin = liveHeader(q.origin, 2048);
    return { ua: liveHeader(q.ua), ref: liveHeader(q.ref), cookie: liveHeader(q.cookie, 4096), origin: /^https?:\/\/[^\s\/?#]+$/i.test(origin) ? origin : '', accept: liveHeader(q.accept, 512), lang: liveHeader(q.lang, 512) };
}
// The request headers a relay sends: the stream's own (the TV's User-Agent when it has none).
function liveHeaders(who) {
    var h = { 'User-Agent': who.ua || TV_UA };
    if (who.ref) { h.Referer = who.ref; }
    if (who.cookie) { h.Cookie = who.cookie; }
    if (who.origin) { h.Origin = who.origin; }
    if (who.accept) { h.Accept = who.accept; }
    if (who.lang) { h['Accept-Language'] = who.lang; }
    return h;
}
function liveControl(req, res, path, query, leaving) {
    livePurge();
    var q = {};
    (query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    if (path === '/live/master') {   // an HLS stream's quality list (or a DASH manifest), asked with its own User-Agent / Referer (which a web page can't send)
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        var mu = q.u || '';
        if (!/^https?:\/\/[^\s]+$/i.test(mu) || mu.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        leaving.push(liveGet(mu, liveWho(q), HLS_MASTER_MAX, function (err, buf) {
            if (err) { send(res, err.status || 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
            var text = buf.toString('utf8').replace(/^\uFEFF/, '');
            var dash = /<MPD[\s>]/i.test(text.slice(0, 4000));   // (a DASH manifest: is it a film? see the player's manifestVod)
            if (text.replace(/^\s+/, '').indexOf('#EXTM3U') !== 0 && !dash) { send(res, 502, 'text/plain', 'not an HLS playlist'); return; }
            send(res, 200, dash ? 'application/dash+xml' : 'application/vnd.apple.mpegurl', text);
        }));
        return;
    }
    if (path === '/live/open') {
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        var u = q.u || '', who = liveWho(q);
        if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        var cc = ccAsked(q.cc);
        if (q.force === '1') {
            var sf = liveSession(u, who, { fix: q.fix !== '0', cc: cc, film: q.film === '1', raw: q.raw === '1' });
            send(res, 200, 'application/json', JSON.stringify({ fix: true, sure: true, why: 'asked for', url: liveEntry(sf) }));
            return;
        }
        liveProbe(u, who, function (err, v) {
            if (err) { send(res, 200, 'application/json', JSON.stringify({ fix: false, sure: false, why: 'couldn\'t check: ' + (err.message || 'unknown') })); return; }
            if (v.fix) { var s = liveSession(u, who, { fix: true, cc: cc, raw: v.raw }); v.url = liveEntry(s); }
            send(res, 200, 'application/json', JSON.stringify(v));
        }, leaving);
        return;
    }
    if (path === '/live/mi') {   // what's in a source's file, from its header (see mediaInfo)
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        var iu = q.u || '', stops = [];
        if (!/^https?:\/\/[^\s]+$/i.test(iu) || iu.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        var stopMi = mediaInfo(miHttpReader(iu, liveWho(q), q.lan === '1', stops), function (err, r) {
            stops.forEach(function (f) { try { f(); } catch (e) {} });
            if (err) { send(res, err.status && err.status < 600 ? err.status : 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
            send(res, 200, 'application/json', JSON.stringify(r));
        });
        if (stopMi) { leaving.push(stopMi); }
        return;
    }
    if (path === '/live/speed') {   // how fast the TV downloads (see speedTest)
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        speedTest(function (err, r) { send(res, 200, 'application/json', JSON.stringify(r)); });
        return;
    }
    if (path === '/live/probe') {   // does a source's link lead to a video (see linkProbe)
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        var pu0 = q.u || '';
        if (!/^https?:\/\/[^\s]+$/i.test(pu0) || pu0.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        linkProbe(pu0, liveWho(q), q.lan === '1', function (err, r) { send(res, 200, 'application/json', JSON.stringify(r)); });
        return;
    }
    if (path === '/live/where') {   // where a link's redirects end (see linkWhere)
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        var wu = q.u || '';
        if (!/^https?:\/\/[^\s]+$/i.test(wu) || wu.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        linkWhere(wu, liveWho(q), q.lan === '1', function (err, r) { send(res, 200, 'application/json', JSON.stringify(r)); });
        return;
    }
    if (path === '/live/file') {   // a file through the relay (see liveFile)
        if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
        var fu = q.u || '';
        if (!/^https?:\/\/[^\s]+$/i.test(fu) || fu.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        var keep = q.blank === '1' ? String(q.keep || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16) : null;
        var aorder = String(q.audio || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16);   // (your audio first in the track list, the TV starting on it: also without blanking, #40)
        // (delay: the sound moved by that many ms, -1000 to 1000, its blocks' times: see mkvBlanker)
        var dly = /^-?\d{1,4}$/.test(q.delay || '') ? Math.max(-1000, Math.min(1000, +q.delay)) : 0;
        var sub2 = /^\d{1,3}$/.test(q.sub2 || '') ? +q.sub2 : -1;   // (a subtitle track's text kept: the second subtitle, by its place among the file's subtitle tracks)
        // (dts: the DTS track's sound converted, pcm or ac3; dtsTrack: which one, by its place among the audio tracks)
        var dts = DTS_MODES[q.dts] ? q.dts : '', dtsTrack = /^\d{1,3}$/.test(q.dtsTrack || '') ? +q.dtsTrack : -1;
        var fsn = liveFileSession(fu, liveWho(q), q.lan === '1', keep, aorder, dly, sub2, dts, dtsTrack);
        send(res, 200, 'application/json', JSON.stringify({ url: liveBase(fsn) + 'f' }));
        return;
    }
    var rc = /^\/live\/([0-9a-f]{32})\/cues$/.exec(path);
    if (rc) {   // the second subtitle's text read so far, near a time (from: seconds): { ready, codec, cues: [{ s, e, t }] }
        var cs = _live[rc[1]];
        if (!cs || !cs.file || cs.sub2 < 0) { send(res, 404, 'text/plain', 'not found'); return; }
        cs.last = Date.now();
        var from = /^\d{1,6}(\.\d+)?$/.test(q.from || '') ? +q.from : 0;
        send(res, 200, 'application/json', JSON.stringify({ ready: cs.plan !== undefined, codec: cs.plan && cs.plan.cue ? cs.plan.cue.codec : '', cues: cuesNear(cs, from) }));
        return;
    }
    var rd = /^\/live\/([0-9a-f]{32})\/dts$/.exec(path);
    if (rd) {   // how the DTS conversion goes (see dtsState); n: the last [dts] log line the app has
        var ds = _live[rd[1]];
        if (!ds || !ds.file || !ds.dts) { send(res, 404, 'text/plain', 'not found'); return; }
        ds.last = Date.now();
        send(res, 200, 'application/json', JSON.stringify(dtsState(ds, /^\d{1,9}$/.test(q.n || '') ? +q.n : 0)));
        return;
    }
    var rf = /^\/live\/([0-9a-f]{32})\/f$/.exec(path);
    if (rf) {
        var fs0 = _live[rf[1]];
        if (!fs0 || !fs0.file) { send(res, 404, 'text/plain', 'not found'); return; }
        fs0.last = Date.now();
        liveFile(fs0, req, res);
        return;
    }
    // (m: a playlist; p: the top one under its made-up quality list; s: a segment; c: a caption
    // track's playlist; v: a segment's captions)
    var rt = /^\/live\/([0-9a-f]{32})\/t$/.exec(path);
    if (rt) {   // (a raw stream's relay: see liveStream)
        var rs = _live[rt[1]];
        if (!rs || !rs.raw) { send(res, 404, 'text/plain', 'not found'); return; }
        rs.last = Date.now();
        liveStream(rs, req, res);
        return;
    }
    var m = /^\/live\/([0-9a-f]{32})\/(m|p|s|c|v)$/.exec(path), s = m && _live[m[1]], link = s && /^\d+$/.test(q.n || '') ? s.links[+q.n] : null;
    if (!link || link.kind !== m[2]) { send(res, 404, 'text/plain', 'not found'); return; }
    s.last = Date.now();
    var kind = m[2], seg = kind === 's' || kind === 'v';
    function captions(body) {
        try { return ccSegment(s.c, body, link.seq); } catch (e) { log('live captions: ' + (e && e.message)); s.c = ccState(); return null; }
    }
    if (kind === 'v' && s.c.segs[link.seq]) { send(res, 200, 'text/vtt; charset=utf-8', ccVtt(s.c.segs[link.seq], link.ch)); return; }
    var who = link.range ? { ua: s.ua, ref: s.ref, cookie: s.cookie, origin: s.origin, accept: s.accept, lang: s.lang, range: link.range } : s;   // (a byte range: asked as one)
    leaving.push((seg && s.cc ? liveShared : liveGet)(link.url, who, seg ? LIVE_SEG_MAX : LIVE_LIST_MAX, function (err, body, at) {
        if (err) { send(res, err.status || 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
        if (kind === 'v') { var cs = captions(body); send(res, 200, 'text/vtt; charset=utf-8', cs ? ccVtt(cs, link.ch) : 'WEBVTT\n'); return; }
        if (kind === 'c') { send(res, 200, 'application/vnd.apple.mpegurl', ccList(s, body.toString('utf8'), at, link.ch)); return; }
        if (kind !== 's') { send(res, 200, 'application/vnd.apple.mpegurl', s.cc && kind === 'm' && +q.n === s.top ? ccMaster(s, body.toString('utf8'), at) : liveRewrite(s, body.toString('utf8'), at)); return; }
        if (link.raw) { send(res, 200, 'application/octet-stream', body); return; }   // (a film's key, init section or encrypted piece: as it came)
        var out = body;
        if (s.cc) { captions(body); }
        if (s.fix) { try { out = liveFix(s, body, link.seq); } catch (e) { log('live: ' + (e && e.message)); s.a = liveAudio(); } }
        send(res, 200, 'video/mp2t', out);
    }));
}

// ---- AIOManager (/aiom/addons) ----
// The addons of an AIOManager account, read with its Hydra API (GET <base>/hydra/addons, the
// account's API key in X-API-Key) for StremioK's Settings › Addons › Import addons from
// AIOManager; then StremioK registered as a Pull app (POST <base>/hydra/register: its card in
// AIOManager's Connections, with when it last read). Here rather than in the app: an instance
// only answers the web origins it's set to (CORS_ORIGINS). Nothing is written to AIOManager.
var AIOM_MS = 20000, AIOM_MAX = 2 * 1048576;
// A redirect it follows with the key: the same server only (its name and port; plain HTTP may
// move to HTTPS on the default ports, never the other way). The key goes nowhere else.
function sameServerRedirect(from, to) {
    if (!to || (to.protocol !== 'http:' && to.protocol !== 'https:') || String(to.hostname || '').toLowerCase() !== String(from.hostname || '').toLowerCase()) { return false; }
    function port(u) { return +(u.port || (u.protocol === 'https:' ? 443 : 80)); }
    if (from.protocol === to.protocol) { return port(from) === port(to); }
    return from.protocol === 'http:' && to.protocol === 'https:' && !from.port && !to.port;
}
// One request (with its redirects) to an AIOManager instance: one deadline for the whole chain,
// and the abort it returns stops whichever request is under way.
function hydraReq(method, url, key, body, cb) {
    cb = once(cb);
    var ctl = { r: null, done: false }, first = null;
    try { first = urllib.parse(url); } catch (e) { first = null; }
    var timer = setTimeout(function () { finish(upError('AIOManager didn\'t answer', 504)); }, AIOM_MS);
    function finish(err, sc, text) { if (ctl.done) { return; } ctl.done = true; clearTimeout(timer); try { if (ctl.r) { ctl.r.abort(); } } catch (e) {} cb(err, sc, text); }
    function go(u, hops) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { finish(upError('bad address', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { finish(upError('an address it can\'t reach', 400)); return; }
        var h = { 'X-API-Key': key, 'Accept': 'application/json', 'User-Agent': 'StremioK' }, data = body ? toBuffer(JSON.stringify(body)) : null;
        if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = data.length; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: method, headers: h };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        var chunks = [], size = 0;
        try {
            var r = ctl.r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (ctl.done || ctl.r !== r) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && method === 'GET' && hops < 4) {
                    resp.resume();
                    var next = urllib.resolve(u, resp.headers.location), np = null;
                    try { np = urllib.parse(next); } catch (e) { np = null; }
                    if (!sameServerRedirect(first, np)) { finish(upError('AIOManager redirected to another server: not followed (your API key stays with it)', 502)); return; }
                    go(next, hops + 1);
                    return;
                }
                resp.on('data', function (c) { if (ctl.done) { return; } chunks.push(c); size += c.length; if (size > AIOM_MAX) { finish(upError('too large an answer', 502)); } });
                resp.on('end', function () { if (sc !== 200) { finish(upError('HTTP ' + sc, sc === 401 || sc === 403 ? 401 : 502)); return; } finish(null, sc, Buffer.concat(chunks, size).toString('utf8')); });
                resp.on('error', function (e) { finish(e); });
            });
            r.on('error', function (e) { if (ctl.r === r) { finish(upError('couldn\'t reach it (' + (e.code || e.message) + ')', 502)); } });
            guardSelf(r, function () { finish(upError('an address it can\'t reach', 400)); });
            if (data) { r.write(data); }
            r.end();
        } catch (e) { finish(e); }
    }
    go(url, 0);
    return function () { if (!ctl.done) { ctl.done = true; clearTimeout(timer); try { if (ctl.r) { ctl.r.abort(); } } catch (e) {} } };
}
function aiomControl(req, res, query, leaving) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var m = /(?:^|&)base=([^&]*)/.exec(query || ''), base = '';
    try { base = m ? decodeURIComponent(m[1]) : ''; } catch (e) { base = ''; }
    base = base.trim().replace(/\/+$/, '');
    var key = String((req.headers && req.headers['x-aiom-key']) || '');
    if (!/^https?:\/\/[^\s]+$/i.test(base) || base.length > 500) { send(res, 400, 'text/plain', 'bad address'); return; }
    if (!/^[\x21-\x7e]{6,300}$/.test(key)) { send(res, 400, 'text/plain', 'bad key'); return; }
    leaving.push(hydraReq('GET', base + '/hydra/addons', key, null, function (err, sc, text) {
        if (err) { send(res, err.status || 502, 'text/plain', (err.status === 401 ? 'AIOManager refused the API key' : 'failed: ' + (err.message || 'unknown'))); return; }
        var j = null;
        try { j = JSON.parse(text); } catch (e) { j = null; }
        if (!j || !Array.isArray(j.addons)) { send(res, 502, 'text/plain', 'not an AIOManager answer'); return; }
        var seen = {}, out = [];
        j.addons.slice(0, 500).forEach(function (a) {
            var u = a && typeof a.transportUrl === 'string' ? a.transportUrl.trim() : '';
            if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 2000 || seen[u]) { return; }
            seen[u] = 1;
            out.push({ url: u, name: String((a && a.name) || '').slice(0, 80), enabled: a.enabled !== false });
        });
        send(res, 200, 'application/json', JSON.stringify({ addons: out }));
        hydraReq('POST', base + '/hydra/register', key, { name: 'StremioK' }, noop);   // (its Connections card: best effort)
    }));
}

// ---- Network folders (WebDAV: /dav/list, /dav/walk, /dav/sub) ----
// A folder a NAS or computer shares over WebDAV, for the Local tab. Each request names the
// folder's address (?u=, no sign-in in it) and a path under it (&p=), and carries its sign-in
// (X-Dav-Auth: base64 "user:password", sent on as Basic) and a certificate the user trusted
// (X-Dav-Cert: its base64 DER) in headers, never in a link: nothing is kept here. Requests go
// to that server only, below that address (redirects: the same server, still below it), never
// to the TV itself. An https certificate no known authority signed is sent back (why:
// 'untrusted') for the app to ask about; trusted, it's the only one accepted for that folder
// (its name not checked: that certificate or nothing). What the user can fix is answered 200
// { why, message } (the app reads it); a malformed request, 400.
var DAV_MS = 20000, DAV_LIST_MAX = 2 * 1048576, DAV_ENTRIES = 2000;
var DAV_WALK_DIRS = 2000, DAV_WALK_FILES = 20000, DAV_WALK_DEPTH = 12, DAV_WALK_PAR = 4, DAV_WALK_MS = 90000;
var DAV_PROPS = '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/></D:prop></D:propfind>';
var _davWalking = null;
function davQ(query) {
    var q = {};
    String(query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) {} } });
    return q;
}
function davWhy(why, message) { return Object.assign(new Error(message), { why: why }); }
// The folder a request names: { base (its address, ending in /), pu, auth, cert } or null.
function davFolder(req, q) {
    var u = String(q.u || '').trim(), pu;
    if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 1000) { return null; }
    try { pu = urllib.parse(u); } catch (e) { return null; }
    if (!pu.hostname || pu.auth || pu.search || pu.hash || !dlHostOk(pu.hostname)) { return null; }
    var base = pu.protocol + '//' + pu.host + String(pu.pathname || '/').replace(/\/*$/, '/');
    var a = String((req.headers && req.headers['x-dav-auth']) || ''), c = String((req.headers && req.headers['x-dav-cert']) || '');
    if (a && !/^[A-Za-z0-9+\/=]{4,1400}$/.test(a)) { return null; }
    if (c && !/^[A-Za-z0-9+\/=]{200,5000}$/.test(c)) { return null; }
    var pem = c ? '-----BEGIN CERTIFICATE-----\n' + c.replace(/(.{64})/g, '$1\n').replace(/\n$/, '') + '\n-----END CERTIFICATE-----\n' : '';
    var up = a ? fromBase64(a).toString('utf8') : '', colon = up.indexOf(':');
    return { base: base, pu: urllib.parse(base), auth: a ? 'Basic ' + a : '', cert: pem, user: colon === -1 ? up : up.slice(0, colon), pass: colon === -1 ? '' : up.slice(colon + 1) };
}
// Digest sign-in (RFC 7616, MD5 and MD5-sess, qop=auth): a folder whose server asks for it in its
// 401 (some NAS and router firmwares offer nothing else). Its challenge kept here, in memory, per
// folder and sign-in (DAV_DIGEST_MAX), so the next requests send it at once (no 401 round trip
// each); a stale or new challenge replaces it. Adapted from Tessel's (MIT License, Copyright (c)
// 2026 Patrick: github.com/PatrickSt1991/tessel-tizen-tv).
var DAV_DIGEST_MAX = 16, _davDigest = {};
function davDigestKey(f) { return f.base + '\n' + crypto.createHash('sha256').update(f.auth || '').digest('hex'); }
function md5hex(s) { return crypto.createHash('md5').update(toBuffer(String(s), 'utf8')).digest('hex'); }
function davChallenge(h) {
    var m = /(^|[\s,])digest\s+([\s\S]*)/i.exec(String(h || ''));
    if (!m) { return null; }
    var d = {}, re = /([a-z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/gi, p, n = 0;
    while ((p = re.exec(m[2])) && n++ < 20) { d[p[1].toLowerCase()] = (p[2] !== undefined ? p[2].replace(/\\(.)/g, '$1') : p[3]).slice(0, 500); }
    if (d.realm === undefined || !d.nonce) { return null; }
    var alg = String(d.algorithm || 'MD5').toUpperCase();
    if (alg !== 'MD5' && alg !== 'MD5-SESS') { return null; }   // (SHA-256 Digest: not offered by the servers seen)
    return d;
}
function davDigestAuth(f, method, uri) {
    var k = davDigestKey(f), st = _davDigest[k];
    if (!st || !f.auth) { return ''; }
    var ch = st.ch, alg = String(ch.algorithm || 'MD5').toUpperCase(), cnonce = crypto.randomBytes(8).toString('hex');
    st.nc++;
    var ha1 = md5hex(f.user + ':' + ch.realm + ':' + f.pass);
    if (alg === 'MD5-SESS') { ha1 = md5hex(ha1 + ':' + ch.nonce + ':' + cnonce); }
    var ha2 = md5hex(method + ':' + uri), qop = /(^|,)\s*auth\s*(,|$)/i.test(ch.qop || '') ? 'auth' : '';
    var nc = ('00000000' + st.nc.toString(16)).slice(-8);
    var resp = qop ? md5hex(ha1 + ':' + ch.nonce + ':' + nc + ':' + cnonce + ':' + qop + ':' + ha2) : md5hex(ha1 + ':' + ch.nonce + ':' + ha2);
    var q = function (v) { return '"' + String(v).replace(/["\\]/g, '\\$&') + '"'; };
    var out = 'Digest username=' + q(f.user) + ', realm=' + q(ch.realm) + ', nonce=' + q(ch.nonce) + ', uri=' + q(uri) + ', response="' + resp + '", algorithm=' + (alg === 'MD5-SESS' ? 'MD5-sess' : 'MD5');
    if (qop) { out += ', qop=auth, nc=' + nc + ', cnonce="' + cnonce + '"'; }
    if (ch.opaque) { out += ', opaque=' + q(ch.opaque); }
    return out;
}
function davDigestLearn(f, header) {
    var ch = f.auth ? davChallenge(header) : null;
    if (!ch) { return false; }
    var k = davDigestKey(f), keys = Object.keys(_davDigest);
    if (!_davDigest[k] && keys.length >= DAV_DIGEST_MAX) { delete _davDigest[keys[0]]; }
    _davDigest[k] = { ch: ch, nc: 0 };
    return true;
}
function davUsesDigest(f) { return !!_davDigest[davDigestKey(f)]; }
// The sign-in a request to the folder carries: Digest once its server asked for it, else Basic.
function davAuthFor(f, method, path) { return davDigestAuth(f, method, path) || f.auth; }
// A path under the folder (each part %-escaped; '', '.' and '..' refused), or null.
function davUrl(f, rel, dir) {
    rel = String(rel || '').replace(/^\/+|\/+$/g, '');
    if (!rel) { return f.base; }
    if (rel.length > 1024 || rel.indexOf('\0') !== -1) { return null; }
    var segs = rel.split('/');
    if (segs.some(function (s) { return !s || s === '.' || s === '..'; })) { return null; }
    return f.base + segs.map(encodeURIComponent).join('/') + (dir ? '/' : '');
}
function davUnder(f, pu) { return sameServerRedirect(f.pu, pu) && String(pu.pathname || '').indexOf(String(f.pu.pathname || '/')) === 0; }
function davCertProblem(e) { return /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER|Hostname\/IP|altnames|ERR_TLS/i.test(String((e && e.code) || '') + ' ' + String((e && e.message) || '')); }
// One request to the folder's server (with its redirects): one deadline for the whole chain; the
// abort it returns stops it. cb(err, status, body (a 2xx's), final address).
function davReq(f, method, url, headers, body, max, cb) {
    cb = once(cb);
    var ctl = { r: null, done: false };
    var timer = setTimeout(function () { finish(davWhy('unreachable', 'no answer in ' + (DAV_MS / 1000) + ' s')); }, DAV_MS);
    function finish(err, sc, buf, at) { if (ctl.done) { return; } ctl.done = true; clearTimeout(timer); try { if (ctl.r) { ctl.r.abort(); } } catch (e) {} cb(err, sc, buf, at); }
    function go(u, hops) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { finish(upError('bad address', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { finish(upError('an address it can\'t reach', 400)); return; }
        var h = { 'User-Agent': 'StremioK', 'Accept': '*/*' }, data = body ? toBuffer(body) : null;
        Object.keys(headers || {}).forEach(function (k) { h[k] = headers[k]; });
        if (f.auth) { h.Authorization = davAuthFor(f, method, pu.path); }
        if (data) { h['Content-Length'] = data.length; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: method, headers: h };
        if (pu.protocol === 'https:') {
            if (f.cert) { opts.ca = [f.cert]; opts.checkServerIdentity = function () { return undefined; }; opts.agent = false; }
            else if (caList().length) { opts.ca = caList(); }
        }
        var chunks = [], size = 0;
        try {
            var r = ctl.r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (ctl.done || ctl.r !== r) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && sc !== 304 && resp.headers.location && hops < 4) {
                    resp.resume();
                    var np = null;
                    try { np = urllib.parse(urllib.resolve(u, String(resp.headers.location))); } catch (e) { np = null; }
                    if (!np || !davUnder(f, np)) { finish(davWhy('elsewhere', 'it sent StremioK to another address: not followed (the sign-in stays with it)')); return; }
                    go(urllib.format(np), hops + 1);
                    return;
                }
                // (a Digest challenge, new or stale: answered once with it)
                if (sc === 401 && !ctl.digested && davDigestLearn(f, resp.headers['www-authenticate'])) { resp.resume(); ctl.digested = true; go(u, hops); return; }
                if (sc < 200 || sc >= 300) { resp.resume(); finish(null, sc, null, u); return; }
                resp.on('data', function (c) { if (ctl.done) { return; } chunks.push(c); size += c.length; if (size > max) { finish(davWhy('toolarge', 'its answer is over ' + Math.round(max / 1048576) + ' MB')); } });
                resp.on('end', function () { finish(null, sc, Buffer.concat(chunks, size), u); });
                resp.on('error', function (e) { finish(e); });
            });
            r.on('error', function (e) { if (ctl.r === r) { finish(e); } });
            guardSelf(r, function () { finish(upError('an address it can\'t reach', 400)); });
            if (data) { r.write(data); }
            r.end();
        } catch (e) { finish(e); }
    }
    go(url, 0);
    return function () { if (!ctl.done) { ctl.done = true; clearTimeout(timer); try { if (ctl.r) { ctl.r.abort(); } } catch (e) {} } };
}
// The certificate an https folder shows (not trusted): { cert (base64 DER), fp (SHA-256), name,
// until }, or null. Only the handshake: nothing is sent. Checking is off for this one connection
// on purpose (a certificate that fails it can't be read otherwise: Node gives none after the
// failure); it's only shown to you to trust or not, and every request is checked (davReq: the
// bundled authorities, or the one certificate you trusted).
function davCertOf(f, cb) {
    cb = once(cb);
    var pu = f.pu, sock = null, timer = setTimeout(function () { done(null); }, 10000);
    function done(r) { clearTimeout(timer); try { if (sock) { sock.destroy(); } } catch (e) {} cb(r); }
    try {
        var o = { host: pu.hostname, port: +(pu.port || 443), rejectUnauthorized: false };
        if (!/^[\d.]+$/.test(pu.hostname) && String(pu.hostname).indexOf(':') === -1) { o.servername = pu.hostname; }
        sock = tls.connect(o, function () {
            if (isSelfAddr(sock.remoteAddress)) { done(null); return; }
            var c = null;
            try { c = sock.getPeerCertificate(); } catch (e) { c = null; }
            if (!c || !c.raw) { done(null); return; }
            var fp = crypto.createHash('sha256').update(c.raw).digest('hex').toUpperCase().replace(/(..)(?!$)/g, '$1:');
            done({ cert: c.raw.toString('base64'), fp: fp, name: String((c.subject && c.subject.CN) || '').slice(0, 200), until: String(c.valid_to || '').slice(0, 60) });
        });
        sock.on('error', function () { done(null); });
    } catch (e) { done(null); }
}
// What went wrong, as the app shows it: { why, message[, cert, fp, name, until] }.
function davProblem(f, err, cb) {
    if (err && err.why) { cb({ why: err.why, message: err.message }); return; }
    if (f.pu.protocol === 'https:' && davCertProblem(err)) {
        davCertOf(f, function (c) {
            var p = { why: 'untrusted', message: 'its certificate isn\'t from a known authority (' + String((err && (err.code || err.message)) || '') + ')' };
            if (c) { p.cert = c.cert; p.fp = c.fp; p.name = c.name; p.until = c.until; }
            cb(p);
        });
        return;
    }
    var code = String((err && (err.code || err.message)) || 'unknown');
    cb({ why: /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|ECONNRESET|EAI_AGAIN/.test(code) ? 'unreachable' : 'failed', message: 'couldn\'t reach it (' + code + ')' });
}
function xmlText(s) {
    return String(s).replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); })
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&');
}
function davNorm(p) { return String(p || '').replace(/\/+$/, ''); }
// A PROPFIND answer's entries directly in the folder (dirPath: its path, decoded): [{ name, dir,
// size }], the folder itself left out. Any namespace prefix (D:, d:, lp1:, none).
function davEntries(xml, dirPath) {
    var out = [], self = davNorm(dirPath), seen = {};
    var parts = String(xml).split(/<(?:[\w.-]+:)?response(?:\s[^>]*)?>/i).slice(1);
    for (var i = 0; i < parts.length && out.length < DAV_ENTRIES; i++) {
        var x = parts[i], hm = /<(?:[\w.-]+:)?href(?:\s[^>]*)?>([^<]*)</i.exec(x);
        if (!hm) { continue; }
        var href = xmlText(hm[1]).trim(), p;
        try { p = /^https?:\/\//i.test(href) ? String(urllib.parse(href).pathname || '/') : href.split('?')[0]; } catch (e) { continue; }
        try { p = decodeURIComponent(p); } catch (e) {}
        var n = davNorm(p), name;
        if (n === self) { continue; }
        if (n.indexOf(self + '/') === 0) { name = n.slice(self.length + 1); if (name.indexOf('/') !== -1) { continue; } }
        else { name = n.split('/').pop(); }
        if (!name || name.length > 255 || name.indexOf('\0') !== -1 || name === '.' || name === '..' || seen[name]) { continue; }
        seen[name] = 1;
        var dir = /<(?:[\w.-]+:)?collection(?:\s[^>]*)?\/?>/i.test(x);   // (attributes too: TorBox's <D:collection xmlns:D="DAV:">, 2.4.21.5)
        var sm = /<(?:[\w.-]+:)?getcontentlength(?:\s[^>]*)?>\s*(\d+)\s*</i.exec(x);
        out.push({ name: name, dir: dir, size: dir ? 0 : (sm ? +sm[1] : 0) });
    }
    return out;
}
// A folder's listing (one level): cb(err, { entries }).
function davList(f, rel, cb) {
    cb = once(cb);
    var url = davUrl(f, rel, true);
    if (!url) { cb(upError('not a path in the folder', 400)); return noop; }
    return davReq(f, 'PROPFIND', url, { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }, DAV_PROPS, DAV_LIST_MAX, function (err, sc, buf, at) {
        if (err) { cb(err); return; }
        if (sc === 401 || sc === 403) { cb(davWhy('auth', 'it refused the user name or password (HTTP ' + sc + ')')); return; }
        if (sc === 404) { cb(davWhy('missing', 'no such folder there (HTTP 404)')); return; }
        var text = buf ? buf.toString('utf8') : '';
        if (sc !== 207 || !/multistatus/i.test(text)) { cb(davWhy('notdav', 'not a WebDAV folder (HTTP ' + sc + ')')); return; }
        var dirPath = '/';
        try { dirPath = String(urllib.parse(at).pathname || '/'); dirPath = decodeURIComponent(dirPath); } catch (e) {}
        cb(null, { entries: davEntries(text, dirPath), digest: davUsesDigest(f) || undefined });   // (digest: plays through the service, see /net/)
    });
}
// Every video and subtitle file under the folder (the index): cb(err, { files: [{ p, size }],
// dirs, truncated }). Bounded (DAV_WALK_*); a subfolder it can't read is left out (truncated).
function davWalk(f, st, cb) {
    cb = once(cb);
    var files = [], queue = [{ rel: '', depth: 0 }], active = 0, dirs = 0, truncated = false, started = Date.now();
    function end() { if (!active && !queue.length) { cb(null, { files: files, dirs: dirs, truncated: truncated }); } }
    function pump() {
        while (!st.cancelled && active < DAV_WALK_PAR && queue.length) {
            if (dirs >= DAV_WALK_DIRS || files.length >= DAV_WALK_FILES || Date.now() - started > DAV_WALK_MS) { truncated = true; queue = []; break; }
            var d = queue.shift();
            dirs++; active++;
            st.aborts.push(davList(f, d.rel, (function (d) {
                return function (err, r) {
                    active--;
                    if (st.cancelled) { return; }
                    if (err) {
                        if (!d.rel) { st.cancelled = true; cb(err); return; }   // (the folder itself)
                        truncated = true;
                    } else {
                        var names = r.entries.map(function (e) { return e.name; });
                        r.entries.forEach(function (e) {
                            if (HIDDEN_NAME.test(e.name)) { return; }
                            var p = d.rel ? d.rel + '/' + e.name : e.name;
                            if (e.dir) { if (d.depth < DAV_WALK_DEPTH) { queue.push({ rel: p, depth: d.depth + 1 }); } else { truncated = true; } }
                            else if (walkWants(e.name, names)) { if (files.length < DAV_WALK_FILES) { files.push({ p: p, size: e.size || 0 }); } else { truncated = true; } }   // (one too many: the index says it's incomplete)
                        });
                    }
                    pump();
                };
            })(d)));
        }
        end();
    }
    pump();
}
// A subtitle file in the folder, as UTF-8 text (as /fssub: ASS / SSA as SRT).
function davSub(f, rel, cb) {
    cb = once(cb);
    var url = davUrl(f, rel, false);
    if (!url || !SUB_EXT.test(String(rel))) { cb(upError('not a subtitle file in the folder', 400)); return noop; }
    return davReq(f, 'GET', url, null, null, FS_SUB_MAX, function (err, sc, buf) {
        if (err) { cb(err); return; }
        if (sc !== 200 || !buf) { cb(upError('HTTP ' + sc, 502)); return; }
        var text = decodeText(buf);
        cb(null, text);
    });
}
// ---- Windows / NAS shares (SMB): /smb/shares, /smb/list, /smb/walk, /smb/sub, /smb/mi, /smb/open ----
// A share as a network folder: listed, indexed, its subtitle files read and its files played (through
// /net/<ticket>/f: the player's byte ranges as SMB reads). The client: SMB 2.0.2 / 2.1 (no SMB 1, no
// SMB 3 encryption), NTLMv2 sign-in or guest, HMAC-SHA256 signing where the server wants it (or the
// session isn't a guest's), CREATE / QUERY_DIRECTORY / READ / CLOSE, and the share list through
// the srvsvc pipe (NetrShareEnum). Adapted from Tessel's (MIT License, Copyright (c) 2026 Patrick:
// github.com/PatrickSt1991/tessel-tizen-tv, tizen-app/service/service.js), every length and offset a
// server sends checked against what came (a broken or hostile one can't make it throw, allocate or
// wait for ever): SMB_MSG_MAX a message, SMB_REQ_MS a request, SMB_CONN_MAX connections, closed
// SMB_IDLE_MS unused. Only to the home network (a private address, or a name in it: isLanName).
// The sign-in comes with each request (X-Dav-Auth: user:password, "DOMAIN\user" for a domain; none:
// a guest) and is kept only with an open connection or a player's ticket.
var SMB_PORT = 445, SMB_CONNECT_MS = 8000, SMB_REQ_MS = 15000, SMB_IDLE_MS = 120000, SMB_CONN_MAX = 4, SMB_MSG_MAX = 8 * 1048576;
var SMB_READ = 262144, SMB_LIST_MAX = 3000, SMB_WALK_DIRS = 2000, SMB_WALK_FILES = 20000, SMB_WALK_DEPTH = 12, SMB_WALK_MS = 90000, SMB_SUB_MAX = 5 * 1048576;
var SMB2 = { NEGOTIATE: 0, SESSION_SETUP: 1, TREE_CONNECT: 3, CREATE: 5, CLOSE: 6, READ: 8, IOCTL: 0x0B, QUERY_DIRECTORY: 0x0E };
var SMB_ST = { SUCCESS: 0, MORE_PROCESSING: 0xC0000016, NO_MORE_FILES: 0x80000006, END_OF_FILE: 0xC0000011, BUFFER_OVERFLOW: 0x80000005, PENDING: 0x00000103 };
// The statuses a person can do something about: [why (the app's wording), what it means].
var SMB_STATUS = {
    0xc0000022: ['auth', 'this account isn\'t allowed in here'], 0xc0000064: ['auth', 'no such user on the server'], 0xc000006a: ['auth', 'wrong password'],
    0xc000006d: ['auth', 'wrong user name or password'], 0xc000006f: ['auth', 'this account may not sign in at this hour'], 0xc0000070: ['auth', 'the server refuses sign-ins from this device'],
    0xc0000071: ['auth', 'that password has expired'], 0xc0000072: ['auth', 'that account is disabled'], 0xc000015b: ['auth', 'this account may not sign in over the network'],
    0xc0000234: ['auth', 'that account is locked out'], 0xc00000bb: ['smb3', 'the server refused (it may want SMB 3, or NTLM is off)'],
    0xc00000cc: ['missing', 'no share with that name on the server'], 0xc0000034: ['missing', 'no such file or folder'], 0xc000003a: ['missing', 'no such folder'],
    0xc0000043: ['other', 'the file is in use by another program'], 0xc0000203: ['other', 'the server ended the session']
};
function smbErr(status, what) {
    var e = SMB_STATUS[status >>> 0], hex = '0x' + ((status >>> 0).toString(16));
    var err = new Error((what ? what + ': ' : '') + (e ? e[1] : status === -1 ? 'the connection dropped' : 'status ' + hex));
    err.why = e ? e[0] : status === -1 ? 'unreachable' : 'other';
    err.status = e && e[0] === 'missing' ? 404 : 502;
    return err;
}
// Strings and numbers as SMB has them (by hand: the 2017 TV's Buffer lacks some encodings).
function smbU16(str) { str = String(str == null ? '' : str); var b = allocBuffer(str.length * 2); for (var i = 0; i < str.length; i++) { b.writeUInt16LE(str.charCodeAt(i) & 0xFFFF, i * 2); } return b; }
function smbFromU16(buf, start, end) { var s = ''; end = Math.min(end, buf.length); for (var i = start; i + 1 < end; i += 2) { s += String.fromCharCode(buf.readUInt16LE(i)); } return s; }
function smbAscii(str) { var b = allocBuffer(str.length); for (var i = 0; i < str.length; i++) { b[i] = str.charCodeAt(i) & 0xFF; } return b; }
function smbBytes(arr) { var b = allocBuffer(arr.length); for (var i = 0; i < arr.length; i++) { b[i] = arr[i] & 0xFF; } return b; }
function smbW64(b, off, n) { b.writeUInt32LE(n % 4294967296 >>> 0, off); b.writeUInt32LE(Math.floor(n / 4294967296) >>> 0, off + 4); }
function smbR64(b, off) { return b.readUInt32LE(off) + b.readUInt32LE(off + 4) * 4294967296; }
function smbSame(a, b) { if (a.length !== b.length) { return false; } var d = 0; for (var i = 0; i < a.length; i++) { d |= a[i] ^ b[i]; } return d === 0; }
function smbFill(n, v) { var b = allocBuffer(n); b.fill(v || 0); return b; }
// MD4 (RFC 1320), for the NT hash: the TV's OpenSSL may not have it.
function md4(buf) {
    function rol(x, n) { return (x << n) | (x >>> (32 - n)); }
    function F(x, y, z) { return (x & y) | (~x & z); }
    function G(x, y, z) { return (x & y) | (x & z) | (y & z); }
    function Hh(x, y, z) { return x ^ y ^ z; }
    var len = buf.length, withPad = len + 1;
    while (withPad % 64 !== 56) { withPad++; }
    var m = smbFill(withPad + 8);
    buf.copy(m, 0); m[len] = 0x80;
    m.writeUInt32LE((len * 8) >>> 0, withPad); m.writeUInt32LE(Math.floor(len * 8 / 4294967296) >>> 0, withPad + 4);
    var a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476, X = [], i, k, t;
    var R2 = [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15], R3 = [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15];
    var S1 = [3, 7, 11, 19], S2 = [3, 5, 9, 13], S3 = [3, 9, 11, 15];
    for (var off = 0; off < m.length; off += 64) {
        for (i = 0; i < 16; i++) { X[i] = m.readUInt32LE(off + i * 4); }
        var aa = a, bb = b, cc = c, dd = d;
        for (i = 0; i < 48; i++) {
            var r = i >> 4, j = i & 15, f, s;
            if (r === 0) { k = j; s = S1[j & 3]; } else if (r === 1) { k = R2[j]; s = S2[j & 3]; } else { k = R3[j]; s = S3[j & 3]; }
            var add = r === 0 ? 0 : r === 1 ? 0x5a827999 : 0x6ed9eba1;
            var w = j & 3;
            var x0 = w === 0 ? a : w === 1 ? d : w === 2 ? c : b, x1 = w === 0 ? b : w === 1 ? a : w === 2 ? d : c, x2 = w === 0 ? c : w === 1 ? b : w === 2 ? a : d, x3 = w === 0 ? d : w === 1 ? c : w === 2 ? b : a;
            f = r === 0 ? F(x1, x2, x3) : r === 1 ? G(x1, x2, x3) : Hh(x1, x2, x3);
            t = rol((x0 + f + X[k] + add) | 0, s);
            if (w === 0) { a = t; } else if (w === 1) { d = t; } else if (w === 2) { c = t; } else { b = t; }
        }
        a = (a + aa) | 0; b = (b + bb) | 0; c = (c + cc) | 0; d = (d + dd) | 0;
    }
    var out = allocBuffer(16);
    out.writeUInt32LE(a >>> 0, 0); out.writeUInt32LE(b >>> 0, 4); out.writeUInt32LE(c >>> 0, 8); out.writeUInt32LE(d >>> 0, 12);
    return out;
}
function hmacMd5(key, data) { return crypto.createHmac('md5', key).update(data).digest(); }
var NTLM_FLAGS = (0x00000001 | 0x00000004 | 0x00000010 | 0x00000200 | 0x00008000 | 0x00080000 | 0x20000000 | 0x80000000) >>> 0, NTLM_ANON = 0x00000800;
function ntlmNegotiate() { var b = smbFill(32); smbAscii('NTLMSSP\0').copy(b, 0); b.writeUInt32LE(1, 8); b.writeUInt32LE(NTLM_FLAGS, 12); return b; }
function ntlmAvPair(ti, id) {   // an AV pair's value in target info, or null
    for (var p = 0; p + 4 <= ti.length;) {
        var aid = ti.readUInt16LE(p), alen = ti.readUInt16LE(p + 2);
        if (aid === 0 || p + 4 + alen > ti.length) { return null; }
        if (aid === id) { return ti.slice(p + 4, p + 4 + alen); }
        p += 4 + alen;
    }
    return null;
}
function ntlmWithMicFlag(ti) {   // MsvAvFlags with "MIC present" (0x2), added before MsvAvEOL if missing
    var p = 0, eol = ti.length;
    while (p + 4 <= ti.length) {
        var id = ti.readUInt16LE(p), len = ti.readUInt16LE(p + 2);
        if (id === 0 || p + 4 + len > ti.length) { eol = p; break; }
        if (id === 6 && len === 4) { var out = smbFill(ti.length); ti.copy(out); out.writeUInt32LE((out.readUInt32LE(p + 4) | 2) >>> 0, p + 4); return out; }
        p += 4 + len;
    }
    var pair = smbFill(8); pair.writeUInt16LE(6, 0); pair.writeUInt16LE(4, 2); pair.writeUInt32LE(2, 4);
    return Buffer.concat([ti.slice(0, eol), pair, smbFill(4)]);
}
function ntlmField(len, off) { var f = smbFill(8); f.writeUInt16LE(len, 0); f.writeUInt16LE(len, 2); f.writeUInt32LE(off, 4); return f; }
function ntlmAuthenticate(challenge, user, pass, domain) {
    if (challenge.length < 48 || smbAscii('NTLMSSP\0').toString('hex') !== challenge.slice(0, 8).toString('hex') || challenge.readUInt32LE(8) !== 2) { throw new Error('not an NTLM challenge'); }
    var serverChallenge = challenge.slice(24, 32), tiLen = challenge.readUInt16LE(40), tiOff = challenge.readUInt32LE(44);
    if (tiOff + tiLen > challenge.length) { throw new Error('a broken NTLM challenge'); }
    var ti = challenge.slice(tiOff, tiOff + tiLen), ts = ntlmAvPair(ti, 7), haveTs = !!(ts && ts.length === 8);
    var key = hmacMd5(md4(smbU16(pass)), smbU16(String(user).toUpperCase() + domain)), cc = crypto.randomBytes(8);
    var blob = Buffer.concat([smbBytes([1, 1, 0, 0, 0, 0, 0, 0]), haveTs ? ts : smbFill(8), cc, smbFill(4), haveTs ? ntlmWithMicFlag(ti) : ti, smbFill(4)]);
    var proof = hmacMd5(key, Buffer.concat([serverChallenge, blob])), nt = Buffer.concat([proof, blob]);
    var lm = haveTs ? smbFill(24) : Buffer.concat([hmacMd5(key, Buffer.concat([serverChallenge, cc])), cc]);
    var sessionKey = hmacMd5(key, proof), dom = smbU16(domain), usr = smbU16(user), ws = smbU16('STREMIOK');
    var fixed = 88, cur = fixed, lmOff = cur; cur += lm.length;
    var ntOff = cur; cur += nt.length; var domOff = cur; cur += dom.length; var userOff = cur; cur += usr.length; var wsOff = cur; cur += ws.length;
    var hdr = smbFill(fixed);
    smbAscii('NTLMSSP\0').copy(hdr, 0); hdr.writeUInt32LE(3, 8);
    ntlmField(lm.length, lmOff).copy(hdr, 12); ntlmField(nt.length, ntOff).copy(hdr, 20); ntlmField(dom.length, domOff).copy(hdr, 28);
    ntlmField(usr.length, userOff).copy(hdr, 36); ntlmField(ws.length, wsOff).copy(hdr, 44); ntlmField(0, cur).copy(hdr, 52);
    hdr.writeUInt32LE(NTLM_FLAGS, 60);
    var token = Buffer.concat([hdr, lm, nt, dom, usr, ws]);
    if (haveTs) { hmacMd5(sessionKey, Buffer.concat([ntlmNegotiate(), challenge, token])).copy(token, 72); }   // (the MIC: over all three messages)
    return { token: token, sessionKey: sessionKey };
}
function ntlmAnonymous() {
    var ws = smbU16('STREMIOK'), fixed = 72, hdr = smbFill(fixed);
    smbAscii('NTLMSSP\0').copy(hdr, 0); hdr.writeUInt32LE(3, 8);
    ntlmField(1, fixed).copy(hdr, 12); ntlmField(0, fixed + 1).copy(hdr, 20); ntlmField(0, fixed + 1).copy(hdr, 28); ntlmField(0, fixed + 1).copy(hdr, 36);
    ntlmField(ws.length, fixed + 1).copy(hdr, 44); ntlmField(0, fixed + 1 + ws.length).copy(hdr, 52);
    hdr.writeUInt32LE((NTLM_FLAGS | NTLM_ANON) >>> 0, 60);
    return Buffer.concat([hdr, smbBytes([0]), ws]);
}
// One connection to one share (or IPC$, for the share list): requests matched to answers by their
// message id, several at once (the player reads ahead).
function SmbConn(o) {
    this.host = o.host; this.port = o.port || SMB_PORT; this.share = o.share; this.user = o.user || ''; this.pass = o.pass || ''; this.domain = o.domain || '';
    this.guest = !this.user;
    this.sock = null; this.rx = []; this.rxLen = 0; this.msgId = 0; this.sessionId = smbFill(8); this.treeId = 0;
    this.signKey = null; this.signing = false; this.pending = {}; this.dead = false; this.maxRead = 65536; this.last = Date.now(); this.users = 0;
}
SmbConn.prototype._take = function (chunk) {
    this.rx.push(chunk); this.rxLen += chunk.length;
    while (this.rxLen >= 4) {
        var head = this.rx.length === 1 ? this.rx[0] : Buffer.concat(this.rx, this.rxLen);
        this.rx = [head];
        var len = (head[1] << 16) | (head[2] << 8) | head[3];
        if (head[0] !== 0 || len > SMB_MSG_MAX) { this._die('a message that isn\'t SMB, or too large'); return; }
        if (head.length < 4 + len) { return; }
        var msg = head.slice(4, 4 + len), rest = head.slice(4 + len);
        this.rx = rest.length ? [rest] : []; this.rxLen = rest.length;
        this._dispatch(msg);
        if (this.dead) { return; }
    }
};
SmbConn.prototype._dispatch = function (msg) {
    if (msg.length < 64 || msg.readUInt32BE(0) !== 0xFE534D42) { return; }   // (SMB 2 only)
    var status = msg.readUInt32LE(8) >>> 0, mid = smbR64(msg, 24);
    if (status === SMB_ST.PENDING) { return; }   // (the answer follows)
    var p = this.pending[mid];
    if (!p) { return; }
    // A signed request's answer: signed too, and the signature right (else someone on the way
    // changed it, or made it up): the connection dropped. An error alone may come unsigned (a
    // server's "session expired", say): it carries nothing to trust.
    var flagged = !!(msg.readUInt32LE(16) & 0x00000008);
    if ((p.signed || flagged) && this.signKey && (flagged || (status & 0xC0000000) >>> 0 !== 0xC0000000)) {
        var mine = msg.slice(0, 64); mine = Buffer.concat([mine.slice(0, 48), smbFill(16), msg.slice(64)]);
        var want = crypto.createHmac('sha256', this.signKey).update(mine).digest().slice(0, 16);
        if (!flagged || !smbSame(want, msg.slice(48, 64))) { this._die('an answer that isn\'t signed as it should be'); return; }
    }
    delete this.pending[mid];
    clearTimeout(p.timer);
    try { p.cb(status, msg.slice(0, 64), msg.slice(64)); } catch (e) { try { p.cb(-2, null, null); } catch (e2) {} }   // (an answer too short for what it says: as an error)
};
SmbConn.prototype._die = function (why) {
    if (this.dead) { return; }
    this.dead = true;
    var p = this.pending; this.pending = {};
    Object.keys(p).forEach(function (k) { clearTimeout(p[k].timer); try { p[k].cb(-1, null, null); } catch (e) {} });
    try { if (this.sock) { this.sock.destroy(); } } catch (e) {}
    this.why = why;
};
SmbConn.prototype._send = function (command, body, charge, cb) {
    var self = this;
    if (this.dead) { cb(-1, null, null); return; }
    charge = charge || 1;
    var h = smbFill(64), id = this.msgId;
    this.msgId += charge;   // (a request of several credits uses as many message ids)
    h.writeUInt32BE(0xFE534D42, 0); h.writeUInt16LE(64, 4); h.writeUInt16LE(charge, 6); h.writeUInt16LE(command, 12); h.writeUInt16LE(64, 14);
    smbW64(h, 24, id); h.writeUInt32LE(this.treeId >>> 0, 36); this.sessionId.copy(h, 40);
    var signed = !!(this.signing && this.signKey && command !== SMB2.SESSION_SETUP);
    if (signed) {
        h.writeUInt32LE(0x00000008, 16);
        crypto.createHmac('sha256', this.signKey).update(Buffer.concat([h, body])).digest().slice(0, 16).copy(h, 48);
    }
    var packet = Buffer.concat([h, body]), pfx = smbBytes([0, (packet.length >> 16) & 0xFF, (packet.length >> 8) & 0xFF, packet.length & 0xFF]);
    this.pending[id] = { cb: cb, signed: signed, timer: setTimeout(function () { if (self.pending[id]) { delete self.pending[id]; cb(-1, null, null); self._die('no answer in ' + (SMB_REQ_MS / 1000) + ' s'); } }, SMB_REQ_MS) };
    this.last = Date.now();
    try { this.sock.write(Buffer.concat([pfx, packet])); } catch (e) { this._die('write: ' + e.message); }
};
SmbConn.prototype.connect = function (done) {
    var self = this, finished = false;
    function finish(err) { if (finished) { return; } finished = true; clearTimeout(timer); if (err) { self._die(err.message); } done(err || null); }
    var timer = setTimeout(function () { var e = new Error('couldn\'t reach ' + self.host + ' (port ' + self.port + ')'); e.why = 'unreachable'; finish(e); }, SMB_CONNECT_MS);
    try { this.sock = net.connect(this.port, this.host); } catch (e) { var e0 = new Error('couldn\'t reach it: ' + e.message); e0.why = 'unreachable'; finish(e0); return; }
    this.sock.on('connect', function () {
        if (isSelfAddr(self.sock.remoteAddress)) { var es = new Error('not this TV'); es.why = 'unreachable'; finish(es); return; }
        self._negotiate(function (e1) {
            if (e1) { finish(e1); return; }
            self._session(function (e2) { if (e2) { finish(e2); return; } self._tree(finish); });
        });
    });
    this.sock.on('data', function (c) { self._take(c); });
    this.sock.on('error', function (e) { var er = new Error('couldn\'t reach it: ' + (e.code || e.message)); er.why = 'unreachable'; self._die(er.message); finish(er); });
    this.sock.on('close', function () { self._die('closed'); var ec = new Error('the server closed the connection'); ec.why = 'unreachable'; finish(ec); });
    try { this.sock.setNoDelay(true); } catch (e) {}
};
SmbConn.prototype._negotiate = function (cb) {
    var self = this, body = smbFill(40);
    body.writeUInt16LE(36, 0); body.writeUInt16LE(2, 2); body.writeUInt16LE(1, 4); body.writeUInt32LE(4, 8);   // (2 dialects, signing on, large reads)
    crypto.randomBytes(16).copy(body, 12);
    body.writeUInt16LE(0x0202, 36); body.writeUInt16LE(0x0210, 38);
    this._send(SMB2.NEGOTIATE, body, 1, function (st, hdr, r) {
        if (st !== 0) { var e = st === -1 ? smbErr(-1) : new Error('it doesn\'t speak SMB 2 (only SMB 3, or SMB 1?)'); if (st !== -1) { e.why = 'smb3'; } cb(e); return; }
        if (r.length < 40) { cb(smbErr(-2, 'negotiate')); return; }
        self.dialect = r.readUInt16LE(4);
        if (self.dialect !== 0x0202 && self.dialect !== 0x0210) { var e2 = new Error('it doesn\'t speak SMB 2.0 or 2.1'); e2.why = 'smb3'; cb(e2); return; }
        self.signing = !!(r.readUInt16LE(2) & 2);
        self.maxRead = Math.max(65536, Math.min(r.readUInt32LE(32) || 65536, 8388608));
        cb(null);
    });
};
SmbConn.prototype._setup = function (token, cb) {
    var body = smbFill(24 + token.length);
    body.writeUInt16LE(25, 0); body.writeUInt8(this.signing ? 2 : 1, 3); body.writeUInt16LE(88, 12); body.writeUInt16LE(token.length, 14);
    token.copy(body, 24);
    this._send(SMB2.SESSION_SETUP, body, 1, cb);
};
SmbConn.prototype._session = function (done) {
    var self = this;
    this._setup(ntlmNegotiate(), function (st, hdr, r) {
        if (st !== SMB_ST.MORE_PROCESSING) { done(smbErr(st, 'sign-in')); return; }
        hdr.copy(self.sessionId, 0, 40, 48);
        var off = r.readUInt16LE(4) - 64, len = r.readUInt16LE(6);
        if (off < 0 || off + len > r.length) { done(smbErr(-2, 'sign-in')); return; }
        var t3;
        try {
            if (self.guest) { self.signing = false; t3 = { token: ntlmAnonymous() }; }
            else { t3 = ntlmAuthenticate(r.slice(off, off + len), self.user, self.pass, self.domain); self.signKey = t3.sessionKey; }
        } catch (e) { var er = new Error('sign-in: ' + e.message); er.why = 'other'; done(er); return; }
        self._setup(t3.token, function (st2, hdr2, r2) {
            if (st2 !== 0) { done(smbErr(st2, 'sign-in')); return; }
            var flags = r2.length >= 4 ? r2.readUInt16LE(2) : 0;
            if (!self.guest && !(flags & 3) && self.signKey) { self.signing = true; }   // (SMB 2.1 on a real session: signed, as Samba expects)
            if (flags & 3) { self.signing = false; }   // (a guest or null session: no key to sign with)
            done(null);
        });
    });
};
SmbConn.prototype._tree = function (done) {
    var self = this, unc = smbU16('\\\\' + this.host + '\\' + this.share), body = smbFill(8 + unc.length);
    body.writeUInt16LE(9, 0); body.writeUInt16LE(72, 4); body.writeUInt16LE(unc.length, 6); unc.copy(body, 8);
    this._send(SMB2.TREE_CONNECT, body, 1, function (st, hdr) {
        if (st !== 0) { done(smbErr(st, 'the share “' + self.share + '”')); return; }
        self.treeId = hdr.readUInt32LE(36);
        done(null);
    });
};
function smbPath(p) { return String(p || '').replace(/^[\\/]+|[\\/]+$/g, '').replace(/\//g, '\\'); }
SmbConn.prototype.open = function (path, dir, cb, access) {
    var name = smbU16(smbPath(path)), body = smbFill(56 + Math.max(name.length, 1));
    body.writeUInt16LE(57, 0); body.writeUInt32LE(2, 4); body.writeUInt32LE(access || 0x00100081, 24); body.writeUInt32LE(7, 32); body.writeUInt32LE(1, 36);
    body.writeUInt32LE(dir ? 1 : 0x40, 40); body.writeUInt16LE(120, 44); body.writeUInt16LE(name.length, 46);
    name.copy(body, 56);
    this._send(SMB2.CREATE, body, 1, function (st, hdr, r) {
        if (st !== 0) { cb(smbErr(st)); return; }
        if (r.length < 80) { cb(smbErr(-2)); return; }
        cb(null, { id: r.slice(64, 80), size: smbR64(r, 48), dir: !!(r.readUInt32LE(56) & 0x10) });
    });
};
SmbConn.prototype.close = function (id) {
    var body = smbFill(24); body.writeUInt16LE(24, 0); id.copy(body, 8);
    this._send(SMB2.CLOSE, body, 1, function () {});
};
// A folder's entries: [{ name, dir, size }] (SMB_LIST_MAX at most, hidden "." and ".." left out).
SmbConn.prototype.list = function (path, done) {
    var self = this;
    done = once(done);
    this.open(path, true, function (err, d) {
        if (err) { done(err); return; }
        var out = [], pat = smbU16('*'), rounds = 0;
        (function round(first) {
            var body = smbFill(32 + pat.length);
            body.writeUInt16LE(33, 0); body.writeUInt8(1, 2); body.writeUInt8(first ? 1 : 0, 3); d.id.copy(body, 8);
            body.writeUInt16LE(96, 24); body.writeUInt16LE(pat.length, 26); body.writeUInt32LE(65536, 28); pat.copy(body, 32);
            self._send(SMB2.QUERY_DIRECTORY, body, 1, function (st, hdr, r) {
                if (st === SMB_ST.NO_MORE_FILES || out.length >= SMB_LIST_MAX || rounds++ > 200) { self.close(d.id); done(null, out); return; }
                if (st !== 0) { self.close(d.id); done(smbErr(st)); return; }
                var off = r.readUInt16LE(2) - 64, len = r.readUInt32LE(4);
                if (off < 0 || off + len > r.length) { self.close(d.id); done(smbErr(-2)); return; }
                var b = r.slice(off, off + len), p = 0;
                for (var n = 0; p + 64 <= b.length && n < 4096; n++) {
                    var next = b.readUInt32LE(p), nlen = b.readUInt32LE(p + 60), attrs = b.readUInt32LE(p + 56);
                    if (p + 64 + nlen > b.length) { break; }
                    var name = smbFromU16(b, p + 64, p + 64 + nlen), isDir = !!(attrs & 0x10);
                    if (name !== '.' && name !== '..' && name && name.length <= 255 && !/[\0\/\\]/.test(name) && out.length < SMB_LIST_MAX) { out.push({ name: name, dir: isDir, size: isDir ? 0 : smbR64(b, p + 40) }); }
                    if (!next) { break; }
                    p += next;
                }
                round(false);
            });
        })(true);
    });
};
SmbConn.prototype.read = function (id, offset, length, cb) {
    var body = smbFill(49);
    body.writeUInt16LE(49, 0); body.writeUInt32LE(length, 4); smbW64(body, 8, offset); id.copy(body, 16);
    this._send(SMB2.READ, body, Math.max(1, Math.ceil(length / 65536)), function (st, hdr, r) {
        if (st === SMB_ST.END_OF_FILE) { cb(null, allocBuffer(0)); return; }
        if (st !== 0 && st !== SMB_ST.BUFFER_OVERFLOW) { cb(smbErr(st)); return; }
        var off = r.readUInt8(2) - 64, len = r.readUInt32LE(4);
        if (off < 0 || off + len > r.length || len > length) { cb(smbErr(-2)); return; }
        cb(null, r.slice(off, off + len), st === SMB_ST.BUFFER_OVERFLOW);
    });
};
// ---- Writing (#42: the logs to a share) ----
// Only for netLog, on a connection of its own (never one of _smbConns, which reading and playing
// share): create() and write() are new; open(), read(), list() and the connection's set-up are
// reading's, as they were. create: a folder opened or made (FILE_OPEN_IF), or a new file
// (FILE_CREATE: never one that's there) opened to write. cb(err, { id }) or cb(err) with
// err.ntStatus, the server's status.
var SMB2_WRITE = 9, SMB_WRITE_PIECE = 65536;
SmbConn.prototype.create = function (path, dir, cb) {
    var name = smbU16(smbPath(path)), body = smbFill(56 + Math.max(name.length, 1));
    body.writeUInt16LE(57, 0); body.writeUInt32LE(2, 4);
    body.writeUInt32LE(dir ? 0x00100081 : 0x00120196, 24);   // (a folder: list it; a file: write data, its attributes, read them, synchronize)
    body.writeUInt32LE(dir ? 0x10 : 0x80, 28); body.writeUInt32LE(dir ? 7 : 1, 32);
    body.writeUInt32LE(dir ? 3 : 2, 36);   // (FILE_OPEN_IF / FILE_CREATE)
    body.writeUInt32LE(dir ? 1 : 0x40, 40); body.writeUInt16LE(120, 44); body.writeUInt16LE(name.length, 46);
    name.copy(body, 56);
    this._send(SMB2.CREATE, body, 1, function (st, hdr, r) {
        if (st !== 0) { var e = smbErr(st); e.ntStatus = st >>> 0; cb(e); return; }
        if (r.length < 80) { cb(smbErr(-2)); return; }
        if (!!(r.readUInt32LE(56) & 0x10) !== !!dir) { cb(Object.assign(new Error(dir ? 'StremioK is a file there, not a folder' : 'a folder by that name'), { why: 'other' })); return; }
        cb(null, { id: r.slice(64, 80) });
    });
};
// data written at offset, SMB_WRITE_PIECE at a time (every SMB 2 server takes that much): cb(err).
SmbConn.prototype.write = function (id, data, cb) {
    var self = this, at = 0;
    (function next() {
        if (at >= data.length) { cb(null); return; }
        var piece = data.slice(at, Math.min(data.length, at + SMB_WRITE_PIECE)), body = smbFill(48 + piece.length);
        body.writeUInt16LE(49, 0); body.writeUInt16LE(64 + 48, 2); body.writeUInt32LE(piece.length, 4); smbW64(body, 8, at); id.copy(body, 16);
        piece.copy(body, 48);
        self._send(SMB2_WRITE, body, 1, function (st, hdr, r) {
            if (st !== 0) { var e = smbErr(st); e.ntStatus = st >>> 0; cb(e); return; }
            var n = r.length >= 8 ? r.readUInt32LE(4) : 0;
            if (n < 1 || n > piece.length) { cb(smbErr(-2, 'writing')); return; }
            at += n;
            next();
        });
    })();
};
// The share list (connected to IPC$): NetrShareEnum (MS-SRVS) over the \srvsvc pipe, DCE/RPC by
// hand. Disk shares only; hidden and administrative ones (C$, ADMIN$, print$) left out.
function rpcSyntax(uuid, major) {
    var h = uuid.replace(/-/g, ''), b = smbFill(20);
    b.writeUInt32LE(parseInt(h.slice(0, 8), 16), 0); b.writeUInt16LE(parseInt(h.slice(8, 12), 16), 4); b.writeUInt16LE(parseInt(h.slice(12, 16), 16), 6);
    for (var i = 0; i < 8; i++) { b[8 + i] = parseInt(h.slice(16 + i * 2, 18 + i * 2), 16); }
    b.writeUInt16LE(major, 16);
    return b;
}
function rpcPdu(type, callId, body) { var h = smbFill(16); h[0] = 5; h[2] = type; h[3] = 3; h[4] = 0x10; h.writeUInt16LE(16 + body.length, 8); h.writeUInt32LE(callId, 12); return Buffer.concat([h, body]); }
function rpcU32s(list) { var b = smbFill(list.length * 4); list.forEach(function (v, i) { b.writeUInt32LE(v >>> 0, i * 4); }); return b; }
function ndrStr(str) { var ch = smbU16(str + '\0'), n = ch.length / 2, pad = (4 - ch.length % 4) % 4, b = smbFill(12 + ch.length + pad); b.writeUInt32LE(n, 0); b.writeUInt32LE(n, 8); ch.copy(b, 12); return b; }
SmbConn.prototype.pipe = function (id, input, cb) {   // FSCTL_PIPE_TRANSCEIVE, then reads until the reply's last fragment
    var self = this, body = smbFill(56 + input.length), got = [], total = 0;
    body.writeUInt16LE(57, 0); body.writeUInt32LE(0x0011C017, 4); id.copy(body, 8); body.writeUInt32LE(120, 24); body.writeUInt32LE(input.length, 28);
    body.writeUInt32LE(8560, 44); body.writeUInt32LE(1, 48); input.copy(body, 56);
    function more(buf, overflow) {
        got.push(buf); total += buf.length;
        var all = Buffer.concat(got, total), p = 0, last = false;
        while (all.length - p >= 16) { var len = all.readUInt16LE(p + 8); if (len < 16 || all.length - p < len) { break; } if (all[p + 3] & 2) { last = true; } p += len; }
        if ((last && !overflow) || total > 1048576) { cb(null, all); return; }
        self.read(id, 0, 8560, function (e, chunk, ov) { if (e) { cb(e); return; } if (!chunk.length) { cb(null, all); return; } more(chunk, ov || chunk.length >= 8560); });
    }
    this._send(SMB2.IOCTL, body, 1, function (st, hdr, r) {
        if (st !== 0 && st !== SMB_ST.BUFFER_OVERFLOW) { cb(smbErr(st, 'the share list')); return; }
        var off = r.readUInt32LE(32) - 64, len = r.readUInt32LE(36);
        if (off < 0 || off + len > r.length) { cb(smbErr(-2, 'the share list')); return; }
        more(r.slice(off, off + len), st === SMB_ST.BUFFER_OVERFLOW);
    });
};
function rpcStub(all) {   // the reply PDUs' stub data, joined; throws on a fault or a broken one
    var out = [], p = 0;
    while (all.length - p >= 24) {
        var len = all.readUInt16LE(p + 8), auth = all.readUInt16LE(p + 10);
        if (len < 24 || all.length - p < len) { break; }
        if (all[p + 2] === 3) { throw new Error('the server refused the call'); }
        if (all[p + 2] !== 2 || 24 > len - auth) { throw new Error('an answer it didn\'t expect'); }
        out.push(all.slice(p + 24, p + len - auth));
        p += len;
    }
    return Buffer.concat(out);
}
function parseShares(stub) {
    var p = 0;
    function u32() { if (p + 4 > stub.length) { throw new Error('cut short'); } var v = stub.readUInt32LE(p); p += 4; return v; }
    function str() { var max = u32(); u32(); var n = u32(); if (n > max || n > 1024 || p + n * 2 > stub.length) { throw new Error('a broken name'); } var s = smbFromU16(stub, p, p + n * 2).replace(/\0+$/, ''); p += n * 2; p += (4 - p % 4) % 4; return s; }
    u32(); u32();
    if (!u32()) { return []; }
    var count = u32();
    if (!u32() || !count) { return []; }
    if (u32() !== count || count > 1000) { throw new Error('a broken share list'); }
    var rows = [], i;
    for (i = 0; i < count; i++) { rows.push({ np: u32(), type: u32(), rp: u32() }); }
    for (i = 0; i < count; i++) { rows[i].name = rows[i].np ? str() : ''; rows[i].remark = rows[i].rp ? str() : ''; }
    return rows.filter(function (r) { return (r.type & 0x0FFFFFFF) === 0 && !(r.type & 0x80000000) && r.name && !/\$$/.test(r.name); })
        .map(function (r) { return { name: r.name.slice(0, 80), remark: r.remark.slice(0, 120) }; })
        .sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
}
SmbConn.prototype.shares = function (done) {
    var self = this;
    done = once(done);
    this.open('srvsvc', false, function (err, pipeId) {
        if (err) { done(err); return; }
        var id = pipeId.id;
        function fin(e, v) { self.close(id); done(e, v); }
        var bind = smbFill(56);
        bind.writeUInt16LE(4280, 0); bind.writeUInt16LE(4280, 2); bind[8] = 1; bind[14] = 1;
        rpcSyntax('4b324fc8-1670-01d3-1278-5a47bf6ee188', 3).copy(bind, 16); rpcSyntax('8a885d04-1ceb-11c9-9fe8-08002b104860', 2).copy(bind, 36);
        self.pipe(id, rpcPdu(11, 1, bind), function (e1, ack) {
            if (e1) { fin(e1); return; }
            if (ack.length < 16 || ack[2] !== 12) { var eb = new Error('the share list: the server refused'); eb.why = 'other'; fin(eb); return; }
            var stub = Buffer.concat([rpcU32s([0x00020000]), ndrStr('\\\\' + self.host), rpcU32s([1, 1, 0x00020004, 0, 0, 0xFFFFFFFF, 0x00020008, 0])]);
            var hdr = smbFill(8); hdr.writeUInt32LE(stub.length, 0); hdr.writeUInt16LE(15, 6);
            self.pipe(id, rpcPdu(0, 2, Buffer.concat([hdr, stub])), function (e2, reply) {
                if (e2) { fin(e2); return; }
                try {
                    var s = rpcStub(reply), werr = s.length >= 4 ? s.readUInt32LE(s.length - 4) : 0;
                    if (werr) { throw new Error('error 0x' + werr.toString(16)); }
                    fin(null, parseShares(s));
                } catch (e3) { var er = new Error('the share list: ' + e3.message); er.why = 'other'; fin(er); }
            });
        });
    }, 0x0012019F);
};
// A share's folder from the app: smb://host[:port]/share/[path/] (a host in the home network), the
// sign-in from X-Dav-Auth ("DOMAIN\user:password"; none: a guest), or null.
function smbFolder(req, q, noShare) {
    var u = String(q.u || '').trim(), m = /^smb:\/\/([A-Za-z0-9._-]{1,253}|\[[0-9a-fA-F:.]{2,45}\])(?::(\d{1,5}))?\/([^\/\\?#]{0,80})(\/[^?#]*)?$/.exec(u);
    if (!m || u.length > 1000) { return null; }
    var host = m[1].replace(/^\[|\]$/g, ''), port = m[2] ? +m[2] : SMB_PORT, share = m[3];
    if (!isLanName(host) || isSelfAddr(host) || !(port > 0 && port < 65536) || (!share && !noShare)) { return null; }
    if (share && (share === '.' || share === '..' || /[\0"*:<>|]/.test(share))) { return null; }
    var base = String(m[4] || '/').replace(/^\/+|\/+$/g, '');
    if (base && base.split('/').some(function (s) { return !s || s === '.' || s === '..'; })) { return null; }
    var a = String((req.headers && req.headers['x-dav-auth']) || '');
    if (a && !/^[A-Za-z0-9+\/=]{4,1400}$/.test(a)) { return null; }
    var up = a ? fromBase64(a).toString('utf8') : '', colon = up.indexOf(':'), user = colon === -1 ? up : up.slice(0, colon), pass = colon === -1 ? '' : up.slice(colon + 1), domain = '';
    var dm = /^([^\\\/]{1,64})[\\\/](.+)$/.exec(user);
    if (dm) { domain = dm[1]; user = dm[2]; }
    return { host: host, port: port, share: share, base: base, user: user, pass: pass, domain: domain, auth: a };
}
// A path under the folder (its base, then rel), checked as davUrl does; null: not one.
function smbRel(f, rel) {
    rel = String(rel == null ? '' : rel).replace(/^\/+|\/+$/g, '');
    if (rel.length > 1024 || rel.indexOf('\0') !== -1 || /\\/.test(rel)) { return null; }
    if (rel && rel.split('/').some(function (s) { return !s || s === '.' || s === '..'; })) { return null; }
    return [f.base, rel].filter(Boolean).join('/');
}
// Connections kept for reuse (by server, share and sign-in), SMB_CONN_MAX at most, closed unused.
var _smbConns = {};
function smbKey(f, share) { return f.host + '|' + f.port + '|' + share + '|' + crypto.createHash('sha256').update(f.domain + '\\' + f.user + ':' + f.pass).digest('hex'); }
function smbConn(f, share, cb) {
    cb = once(cb);
    var k = smbKey(f, share), c = _smbConns[k];
    if (c && !c.dead) { c.last = Date.now(); cb(null, c); return; }
    if (c && c.waiting) { c.waiting.push(cb); return; }
    var keys = Object.keys(_smbConns);
    if (keys.length >= SMB_CONN_MAX) { keys.sort(function (a, b) { return _smbConns[a].last - _smbConns[b].last; }); _smbConns[keys[0]]._die('too many open'); delete _smbConns[keys[0]]; }
    c = new SmbConn({ host: f.host, port: f.port, share: share, user: f.user, pass: f.pass, domain: f.domain });
    c.waiting = [cb];
    _smbConns[k] = c;
    c.connect(function (err) {
        var w = c.waiting; c.waiting = null;
        if (err) { if (_smbConns[k] === c) { delete _smbConns[k]; } }
        w.forEach(function (fn) { fn(err, err ? null : c); });
    });
}
setInterval(function () {
    var now = Date.now();
    Object.keys(_smbConns).forEach(function (k) { var c = _smbConns[k]; if (c.dead || (!c.waiting && now - c.last > SMB_IDLE_MS && !Object.keys(c.pending).length && !c.users)) { c._die('unused'); delete _smbConns[k]; } });
}, 30000);
function smbList(f, rel, cb) {
    cb = once(cb);
    var p = smbRel(f, rel);
    if (p === null) { cb(upError('not a path in the share', 400)); return; }
    smbConn(f, f.share, function (err, c) {
        if (err) { cb(err); return; }
        c.list(p, function (e, entries) { if (e) { cb(e); return; } cb(null, { entries: entries }); });
    });
}
function smbWalk(f, st, cb) {
    cb = once(cb);
    var files = [], queue = [{ rel: '', depth: 0 }], active = 0, dirs = 0, truncated = false, started = Date.now();
    function end() { if (!active && !queue.length) { cb(null, { files: files, dirs: dirs, truncated: truncated }); } }
    function pump() {
        while (!st.cancelled && active < 2 && queue.length) {
            if (dirs >= SMB_WALK_DIRS || files.length >= SMB_WALK_FILES || Date.now() - started > SMB_WALK_MS) { truncated = true; queue = []; break; }
            var d = queue.shift();
            dirs++; active++;
            (function (d) {
                smbList(f, d.rel, function (err, r) {
                    active--;
                    if (st.cancelled) { return; }
                    if (err) { if (!d.rel) { st.cancelled = true; cb(err); return; } truncated = true; }
                    else {
                        var names = r.entries.map(function (e) { return e.name; });
                        r.entries.forEach(function (e) {
                            if (HIDDEN_NAME.test(e.name)) { return; }
                            var p = d.rel ? d.rel + '/' + e.name : e.name;
                            if (e.dir) { if (d.depth < SMB_WALK_DEPTH) { queue.push({ rel: p, depth: d.depth + 1 }); } else { truncated = true; } }
                            else if (walkWants(e.name, names)) { if (files.length < SMB_WALK_FILES) { files.push({ p: p, size: e.size }); } else { truncated = true; } }   // (one too many: the index says it's incomplete)
                        });
                    }
                    pump();
                });
            })(d);
        }
        end();
    }
    pump();
}
// readAt over a file of the share (mediaInfo, subtitles): its size from the open; done() closes it.
function smbOpenFile(f, rel, cb) {
    var p = smbRel(f, rel);
    if (p === null || !rel) { cb(upError('not a path in the share', 400)); return; }
    smbConn(f, f.share, function (err, c) {
        if (err) { cb(err); return; }
        c.open(p, false, function (e, h) {
            if (e) { cb(e); return; }
            c.users++;
            var closed = false;
            cb(null, function readAt(off, len, rcb) {
                var want = Math.max(0, Math.min(len, h.size - off)), parts = [], got = 0;
                (function next() {
                    if (got >= want) { rcb(null, Buffer.concat(parts, got), h.size); return; }
                    c.read(h.id, off + got, Math.min(SMB_READ, c.maxRead, want - got), function (re, data) {
                        if (re) { rcb(re); return; }
                        if (!data.length) { rcb(null, Buffer.concat(parts, got), h.size); return; }
                        parts.push(data); got += data.length; next();
                    });
                })();
            }, function done() { if (!closed) { closed = true; c.users--; c.close(h.id); } }, h.size);
        });
    });
}
function smbSub(f, rel, cb) {
    cb = once(cb);
    if (!SUB_EXT.test(String(rel))) { cb(upError('not a subtitle file in the share', 400)); return; }
    smbOpenFile(f, rel, function (err, readAt, done, size) {
        if (err) { cb(err); return; }
        if (size > SMB_SUB_MAX) { done(); cb(upError('too large for a subtitle file', 413)); return; }
        readAt(0, size, function (e, buf) { done(); if (e) { cb(e); return; } cb(null, decodeText(buf)); });
    });
}
// A file of the share for the player: its byte range (Range) read and sent on, the server's
// largest read at a time, as fast as the player takes it.
// plan: the second subtitle's track read as the file passes (netCuePlan): read from the cluster at
// or before the range's start (blankFrom), the blocks followed (mkvBlanker, its output unused: no
// change), only the range sent.
function smbFileRelay(f, rel, req, res, plan) {
    var gone = false, tap = null;
    res.on('close', function () { gone = true; if (tap) { tap.close(); } });
    smbOpenFile(f, rel, function (err, readAt, done, size) {
        if (err) { if (!gone) { send(res, err.status === 400 || err.status === 404 ? err.status : 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); } return; }
        if (gone) { done(); return; }
        var start = 0, end = size - 1, partial = false, m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
        if (m && (m[1] !== '' || m[2] !== '')) {
            partial = true;
            if (m[1] === '') { start = Math.max(0, size - (+m[2])); } else { start = +m[1]; if (m[2] !== '') { end = Math.min(+m[2], size - 1); } }
        }
        if (start > end || start >= size) { done(); res.writeHead(416, { 'Content-Range': 'bytes */' + size, 'Cache-Control': 'no-store' }); res.end(); return; }
        var h = { 'Content-Type': 'application/octet-stream', 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
        if (partial) { h['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size; }
        res.writeHead(partial ? 206 : 200, h);
        var pos = plan ? blankFrom(plan, start) : start, outAt = pos;
        tap = plan ? mkvBlanker(plan, pos) : null;
        var readEnd = plan && plan.dts ? Math.min(size - 1, end + BLANK_HOLD_MAX) : end;   // (DTS converted: a block cut by the range's end read whole, as it comes out after it)
        var changes = !!(plan && (plan.rewrite || plan.patches.length));   // (bytes that change: the walker's output sent, not what was read)
        // (one piece read ahead while the one before is sent: the next read already under way, so
        // the file comes steadily — one at a time, each waited for, left little room at 12 Mbps)
        function readFrom(p) {
            var slot = { pos: p, len: Math.min(SMB_READ, readEnd - p + 1), done: false, err: null, data: null, then: null };
            readAt(p, slot.len, function (re, data) { slot.done = true; slot.err = re; slot.data = data; if (slot.then) { var f = slot.then; slot.then = null; f(); } });
            return slot;
        }
        (function pump(slot) {
            if (gone || pos > readEnd || (readEnd > end && outAt > end && pos > end)) { done(); if (!gone) { try { res.end(); } catch (e) {} } return; }
            slot = slot && slot.pos === pos ? slot : readFrom(pos);
            var ahead = slot.pos + slot.len <= readEnd ? readFrom(slot.pos + slot.len) : null;
            function got() {
                var re = slot.err, data = slot.data;
                if (gone) { done(); return; }
                if (re || !data || !data.length) { done(); try { res.destroy(); } catch (e) {} return; }   // (cut short: the connection dropped, so the player knows; ended, it would wait for the rest)
                var from = pos; pos += data.length;
                var nextSlot = ahead && ahead.pos === pos ? ahead : null;   // (a short read: the one ahead no longer follows on, read again)
                if (tap) {
                    var outb;
                    try { outb = tap.push(data); if (pos > readEnd) { outb = Buffer.concat([outb, tap.end()]); } } catch (eT) { tap = null; outb = null; }
                    if (changes && outb) { data = outb; from = outAt; outAt += outb.length; }   // (the track list reordered: what the walker gives, which may hold a few bytes back)
                }
                if (from + data.length <= start) { pump(nextSlot); return; }   // (before the range: read only to follow the blocks)
                if (from < start) { data = data.slice(start - from); }
                if (from + data.length > end + 1) { data = data.slice(0, Math.max(0, end + 1 - Math.max(from, start))); }
                if (res.write(data)) { pump(nextSlot); } else { res.once('drain', function () { pump(nextSlot); }); }
            }
            if (slot.done) { got(); } else { slot.then = got; }
        })(null);
    });
}
function smbProblem(err) { return { why: err.why || 'other', message: String(err.message || 'unknown').slice(0, 300) }; }
function smbControl(req, res, path, query, leaving) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var q = davQ(query), f = smbFolder(req, q, path === '/smb/shares');
    if (!f) { send(res, 400, 'text/plain', 'not a share in the home network'); return; }
    function answer(err, r) {
        if (!err) { send(res, 200, 'application/json', JSON.stringify(r)); return; }
        if (err.status === 400) { send(res, 400, 'text/plain', err.message); return; }
        send(res, 200, 'application/json', JSON.stringify(smbProblem(err)));
    }
    if (path === '/smb/shares') {
        var c = new SmbConn({ host: f.host, port: f.port, share: 'IPC$', user: f.user, pass: f.pass, domain: f.domain });
        leaving.push(function () { c._die('left'); });
        c.connect(function (err) {
            if (err) { answer(err); return; }
            c.shares(function (e, shares) { c._die('done'); if (e) { answer(e); return; } answer(null, { shares: shares }); });
        });
        return;
    }
    if (path === '/smb/list') { smbList(f, q.p, answer); return; }
    if (path === '/smb/walk') {
        var st = { cancelled: false };
        leaving.push(function () { st.cancelled = true; });
        smbWalk(f, st, answer);
        return;
    }
    if (path === '/smb/sub') {
        smbSub(f, q.p, function (err, text) {
            if (err) { send(res, err.status === 400 ? 400 : err.status === 413 ? 413 : 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
            send(res, 200, 'text/plain; charset=utf-8', text);
        });
        return;
    }
    if (path === '/smb/mi') {
        if (!VIDEO_EXT.test(String(q.p || ''))) { send(res, 400, 'text/plain', 'not a video in the share'); return; }
        smbOpenFile(f, q.p, function (err, readAt, done) {
            if (err) { send(res, 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
            var stop = mediaInfo(readAt, function (e, r) {
                done();
                if (e) { send(res, e.status && e.status < 600 ? e.status : 502, 'text/plain', 'failed: ' + (e.message || 'unknown')); return; }
                xaMi(xaSmb(f), String(q.p), r, function (r2) { send(res, 200, 'application/json', JSON.stringify(r2)); });   // (audio files beside it, played as its own: #40)
            });
            if (stop) { leaving.push(stop); }
        });
        return;
    }
    if (path === '/smb/open') { send(res, 200, 'application/json', JSON.stringify({ ticket: netTicket('smb', f) })); return; }
    send(res, 404, 'text/plain', 'not found');
}

// ---- DLNA media servers: /dlna/discover, /dlna/list, /dlna/walk, /dlna/sub, /dlna/mi, /dlna/open ----
// A NAS's or a computer's media server (miniDLNA, Serviio, Windows' media sharing, a router's) as
// a network folder: found on the home network when asked (SSDP: multicast and broadcast, for
// DLNA_SEARCH_MS), listed to add (none added on its own), its folders browsed (ContentDirectory
// Browse over SOAP), its videos played from its own links. A server knows its folders by id, not by
// path: their names are kept here per server (DLNA_SERVERS of them, DLNA_ITEMS names each, in
// memory), so a path in it ("Films/Dune.mkv") finds its id again; a video's title without an
// extension gets one from its type (the name matching needs one). Only servers in the home network;
// no sign-in (DLNA has none). Adapted from Tessel's (MIT License, Copyright (c) 2026 Patrick:
// github.com/PatrickSt1991/tessel-tizen-tv, tizen-app/service/service.js).
var DLNA_SEARCH_MS = 3000, DLNA_HTTP_MS = 8000, DLNA_MAX_BYTES = 8 * 1048576, DLNA_PAGE = 200, DLNA_ENTRIES = 3000, DLNA_SERVERS = 8, DLNA_ITEMS = 40000, DLNA_FOUND_MAX = 32;
var DLNA_WALK_DIRS = 2000, DLNA_WALK_FILES = 20000, DLNA_WALK_DEPTH = 12, DLNA_WALK_MS = 90000;
var DLNA_MIME_EXT = { 'video/x-matroska': 'mkv', 'video/mp4': 'mp4', 'video/x-m4v': 'm4v', 'video/x-msvideo': 'avi', 'video/avi': 'avi', 'video/mpeg': 'mpg', 'video/mp2t': 'ts', 'video/vnd.dlna.mpeg-tts': 'ts',
    'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-ms-wmv': 'wmv', 'video/x-flv': 'flv', 'video/3gpp': '3gp', 'video/ogg': 'ogv' };
function dlnaTag(xml, name) {   // the first <name> (any prefix): its text, unescaped
    var m = new RegExp('<(?:[\\w.-]+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?' + name + '\\s*>', 'i').exec(xml || '');
    return m ? xmlText(m[1]).trim() : '';
}
function dlnaEach(xml, name, max) {   // every <name …>…</name> or <name …/>: [{ attrs, body }]
    var out = [], m, re = new RegExp('<(?:[\\w.-]+:)?' + name + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?' + name + '\\s*>)', 'gi');
    while ((m = re.exec(xml || '')) && out.length < (max || 10000)) { out.push({ attrs: m[1] || '', body: m[2] || '' }); }
    return out;
}
function dlnaAttr(attrs, name) {
    var m = new RegExp('(?:^|\\s)' + name.replace(/[.*+?^${}()|[\]\\:\/-]/g, '\\$&') + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(attrs || '');
    return m ? xmlText(m[1] !== undefined ? m[1] : m[2]) : '';
}
// A link the server may give: http(s), in the home network, not the TV itself.
function dlnaLanUrl(u) {
    var pu;
    try { pu = urllib.parse(String(u || '')); } catch (e) { return null; }
    if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !pu.hostname || !isLanName(pu.hostname) || isSelfAddr(pu.hostname)) { return null; }
    return pu;
}
// One request to a server (description, Browse): cb(err, status, text), DLNA_MAX_BYTES, DLNA_HTTP_MS.
function dlnaHttp(target, method, headers, body, cb) {
    cb = once(cb);
    var pu = dlnaLanUrl(target), r = null;
    if (!pu) { cb(upError('not a server in the home network', 400)); return noop; }
    var timer = setTimeout(function () { try { if (r) { r.abort(); } } catch (e) {} cb(upError('no answer in ' + (DLNA_HTTP_MS / 1000) + ' s', 504)); }, DLNA_HTTP_MS);
    try {
        var data = body ? toBuffer(body) : null, h = { 'User-Agent': 'StremioK' };
        Object.keys(headers || {}).forEach(function (k) { h[k] = headers[k]; });
        if (data) { h['Content-Length'] = data.length; }
        r = (pu.protocol === 'https:' ? https : http).request({ hostname: pu.hostname, port: pu.port, path: pu.path, method: method, headers: h, agent: false }, function (resp) {
            var chunks = [], size = 0;
            resp.on('data', function (c) { size += c.length; if (size > DLNA_MAX_BYTES) { clearTimeout(timer); try { r.abort(); } catch (e) {} cb(upError('its answer is too large', 502)); return; } chunks.push(c); });
            resp.on('end', function () { clearTimeout(timer); cb(null, resp.statusCode, Buffer.concat(chunks, size).toString('utf8')); });
            resp.on('error', function (e) { clearTimeout(timer); cb(e); });
        });
        guardSelf(r, function () { clearTimeout(timer); cb(upError('not a server in the home network', 400)); });
        r.on('error', function (e) { clearTimeout(timer); cb(e); });
        if (data) { r.write(data); }
        r.end();
    } catch (e) { clearTimeout(timer); cb(e); }
    return function () { clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} };
}
// A device description: { id, name, control } of its ContentDirectory, or null (not a media server).
function dlnaDescription(xml, location) {
    var services = dlnaEach(xml, 'service', 50), control = '';
    for (var i = 0; i < services.length && !control; i++) { if (/:ContentDirectory:/i.test(dlnaTag(services[i].body, 'serviceType'))) { control = dlnaTag(services[i].body, 'controlURL'); } }
    if (!control) { return null; }
    var abs;
    try { abs = urllib.resolve(dlnaTag(xml, 'URLBase') || location, control); } catch (e) { return null; }
    var pu = dlnaLanUrl(abs);
    if (!pu) { return null; }
    return { id: (dlnaTag(xml, 'UDN') || location).slice(0, 120), name: (dlnaTag(xml, 'friendlyName') || pu.hostname).slice(0, 80), control: abs };
}
function dlnaBrowseBody(id, start) {
    return '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
        '<s:Body><u:Browse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><ObjectID>' + String(id).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') +
        '</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>' + start + '</StartingIndex><RequestedCount>' + DLNA_PAGE +
        '</RequestedCount><SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>';
}
// A Browse page's DIDL-Lite: folders, and videos with their link, size and subtitle files.
function dlnaDidl(didl) {
    var out = [];
    dlnaEach(didl, 'container', DLNA_ENTRIES).forEach(function (c) { out.push({ id: dlnaAttr(c.attrs, 'id'), title: dlnaTag(c.body, 'title'), dir: true }); });
    dlnaEach(didl, 'item', DLNA_ENTRIES).forEach(function (it) {
        if (!/videoItem/i.test(dlnaTag(it.body, 'class'))) { return; }   // (videos only: Local plays nothing else)
        var res = dlnaEach(it.body, 'res', 20), pick = null, subs = [];
        res.forEach(function (r) {
            var url = xmlText(r.body).trim(), mime = (String(dlnaAttr(r.attrs, 'protocolInfo')).split(':')[2] || '').toLowerCase();
            if (!/^https?:\/\//i.test(url)) { return; }
            if (/^text\/|subrip|x-ssa|x-ass|smi/.test(mime)) { subs.push(url); return; }
            if (!pick && /^http-get:/i.test(dlnaAttr(r.attrs, 'protocolInfo') || 'http-get:')) { pick = { url: url, mime: mime, size: +dlnaAttr(r.attrs, 'size') || 0 }; }
        });
        ['CaptionInfoEx', 'CaptionInfo'].forEach(function (t) { dlnaEach(it.body, t, 10).forEach(function (cp) { var u = xmlText(cp.body).trim(); if (/^https?:\/\//i.test(u)) { subs.push(u); } }); });
        if (pick) { out.push({ id: dlnaAttr(it.attrs, 'id'), title: dlnaTag(it.body, 'title'), dir: false, url: pick.url, mime: pick.mime, size: pick.size, subs: subs.slice(0, 8) }); }
    });
    return out;
}
// The servers' names kept here: per control URL, a path's id (folders) or its link (files).
var _dlna = {};
function dlnaServer(control) {
    var key = 'c:' + control, s = _dlna[key];   // (prefixed: no address can name an object's own properties)
    if (!s) {
        var keys = Object.keys(_dlna);
        if (keys.length >= DLNA_SERVERS) { keys.sort(function (a, b) { return _dlna[a].at - _dlna[b].at; }); delete _dlna[keys[0]]; }
        s = _dlna[key] = { dirs: { '': '0' }, files: {}, n: 0, at: Date.now() };
    }
    s.at = Date.now();
    return s;
}
function dlnaName(title) { return String(title || '?').replace(/[\/\\\0]/g, '-').replace(/^\.+/, '').trim().slice(0, 200) || '?'; }
function dlnaExt(e) {
    var path = '';
    try { path = String(urllib.parse(e.url).pathname || ''); } catch (x) {}
    var m = /\.([a-z0-9]{2,4})$/i.exec(path), ext = m && VIDEO_EXT.test('.' + m[1]) ? m[1].toLowerCase() : '';
    return ext || DLNA_MIME_EXT[e.mime] || 'mkv';
}
function dlnaSubExt(u) { var m = /\.(srt|vtt|ass|ssa|smi)(?:[?#]|$)/i.exec(String(u || '')); return m ? m[1].toLowerCase() : 'srt'; }
// A folder's entries (its id), page by page, named and kept: cb(err, [{ name, dir, size }]).
function dlnaFolder(control, rel, id, cb) {
    cb = once(cb);
    var s = dlnaServer(control), raw = [];
    (function page(start) {
        dlnaHttp(control, 'POST', { 'Content-Type': 'text/xml; charset="utf-8"', 'SOAPACTION': '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"' }, dlnaBrowseBody(id, start), function (err, status, xml) {
            if (err) { cb(err); return; }
            if (status !== 200) { var e = upError('the server refused (' + (dlnaTag(xml, 'errorDescription') || 'HTTP ' + status) + ')', 502); e.why = 'missing'; cb(e); return; }
            var got = dlnaDidl(dlnaTag(xml, 'Result')), returned = +dlnaTag(xml, 'NumberReturned') || 0, total = +dlnaTag(xml, 'TotalMatches') || 0;
            raw = raw.concat(got);
            if (returned > 0 && start + returned < total && raw.length < DLNA_ENTRIES) { page(start + returned); return; }
            var out = [], seen = {};
            function unique(n) { var base = n, i = 2, dot = n.lastIndexOf('.'); while (seen[n.toLowerCase()]) { n = dot > 0 ? base.slice(0, dot) + ' (' + (i++) + ')' + base.slice(dot) : base + ' (' + (i++) + ')'; } seen[n.toLowerCase()] = 1; return n; }
            raw.slice(0, DLNA_ENTRIES).forEach(function (e) {
                var name = dlnaName(e.title), p;
                if (e.dir) { name = unique(name); p = rel ? rel + '/' + name : name; if (s.n < DLNA_ITEMS) { s.dirs[p] = e.id; s.n++; } out.push({ name: name, dir: true, size: 0 }); return; }
                if (!VIDEO_EXT.test(name)) { name += '.' + dlnaExt(e); }
                name = unique(name);
                p = rel ? rel + '/' + name : name;
                if (s.n < DLNA_ITEMS) { s.files[p] = e.url; s.n++; }
                out.push({ name: name, dir: false, size: e.size });
                e.subs.forEach(function (su, k) {   // (its subtitle files, as files beside it: Film.srt, Film.2.srt…)
                    var sn = unique(name.replace(/\.[^.]+$/, '') + (k ? '.' + (k + 1) : '') + '.' + dlnaSubExt(su)), sp = rel ? rel + '/' + sn : sn;
                    if (s.n < DLNA_ITEMS) { s.files[sp] = su; s.n++; }
                    out.push({ name: sn, dir: false, size: 0 });
                });
            });
            cb(null, out);
        });
    })(0);
}
// A path's folder id, its parents browsed for their names when not known yet: cb(err, id).
function dlnaDirId(control, rel, cb) {
    var s = dlnaServer(control);
    if (Object.prototype.hasOwnProperty.call(s.dirs, rel)) { cb(null, s.dirs[rel]); return; }
    var segs = rel.split('/'), parent = segs.slice(0, -1).join('/');
    dlnaDirId(control, parent, function (err, pid) {
        if (err) { cb(err); return; }
        dlnaFolder(control, parent, pid, function (e2) {
            if (e2) { cb(e2); return; }
            if (Object.prototype.hasOwnProperty.call(s.dirs, rel)) { cb(null, s.dirs[rel]); return; }
            var e = upError('no such folder there', 404); e.why = 'missing'; cb(e);
        });
    });
}
// A file's link (video or subtitle file), its folder browsed when not known yet.
function dlnaFileUrl(control, rel, cb) {
    var s = dlnaServer(control);
    if (Object.prototype.hasOwnProperty.call(s.files, rel)) { cb(null, s.files[rel]); return; }
    var parent = rel.split('/').slice(0, -1).join('/');
    dlnaDirId(control, parent, function (err, pid) {
        if (err) { cb(err); return; }
        dlnaFolder(control, parent, pid, function (e2) {
            if (e2) { cb(e2); return; }
            if (Object.prototype.hasOwnProperty.call(s.files, rel)) { cb(null, s.files[rel]); return; }
            var e = upError('no such file there', 404); e.why = 'missing'; cb(e);
        });
    });
}
// A server from the app: its control URL (?u=dlna:<control>), in the home network, or null.
function dlnaOf(q) {
    var u = String(q.u || '');
    if (u.indexOf('dlna:') !== 0 || u.length > 1100) { return null; }
    var control = u.slice(5).replace(/\/+$/, '').replace(/#$/, '');
    return dlnaLanUrl(control) ? { control: control } : null;
}
function dlnaRel(rel) {
    rel = String(rel == null ? '' : rel).replace(/^\/+|\/+$/g, '');
    if (rel.length > 1024 || rel.indexOf('\0') !== -1 || (rel && rel.split('/').some(function (s) { return !s || s === '.' || s === '..'; }))) { return null; }
    return rel;
}
// The media servers on the home network, asked for now: cb([{ id, name, control }]).
function dlnaDiscover(cb) {
    cb = once(cb);
    var dgram = null, locations = [], sockets = [], done = false;
    try { dgram = require('dgram'); } catch (e) { cb([]); return; }
    var msgs = ['urn:schemas-upnp-org:device:MediaServer:1', 'urn:schemas-upnp-org:service:ContentDirectory:1'].map(function (st) {
        return toBuffer('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ' + st + '\r\n\r\n');
    });
    var ifaces = [];
    try {
        var nets = require('os').networkInterfaces();
        Object.keys(nets).forEach(function (n) { (nets[n] || []).forEach(function (a) { if (a && (a.family === 'IPv4' || a.family === 4) && !a.internal && a.address) { ifaces.push(a); } }); });
    } catch (e) {}
    function bcast(a) {   // an interface's broadcast address
        var ip = a.address.split('.').map(Number), m = String(a.netmask || '255.255.255.0').split('.').map(Number);
        return ip.length === 4 && m.length === 4 ? ip.map(function (x, i) { return (x | (~m[i] & 255)) & 255; }).join('.') : '';
    }
    function onMsg(msg, rinfo) {
        var t = String(msg).split(/\r?\n/), h = {};
        if (!/^HTTP\/1\.[01] 200|^NOTIFY /i.test(t[0] || '')) { return; }
        t.slice(1).forEach(function (l) { var i = l.indexOf(':'); if (i > 0) { h[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); } });
        if (h.location && dlnaLanUrl(h.location) && locations.indexOf(h.location) === -1 && locations.length < DLNA_FOUND_MAX && rinfo && isLanName(rinfo.address)) { locations.push(h.location); }
    }
    function open(a) {
        var sock;
        try { sock = dgram.createSocket('udp4'); } catch (e) { return; }
        sockets.push(sock);
        sock.on('message', onMsg);
        sock.on('error', function () { try { sock.close(); } catch (e) {} });
        function ask() {
            msgs.forEach(function (m) {
                var to = ['239.255.255.250'].concat(a ? [bcast(a), '255.255.255.255'].filter(Boolean) : []);
                to.forEach(function (addr) { try { sock.send(m, 0, m.length, 1900, addr, function () {}); } catch (e) {} });
            });
        }
        function ready() { if (a) { try { sock.setBroadcast(true); } catch (e) {} } ask(); setTimeout(function () { if (!done) { ask(); } }, 800); }   // (UDP gets lost: asked twice)
        try { if (a) { sock.bind(0, a.address, ready); } else { sock.bind(ready); } } catch (e) {}
    }
    open(null);
    ifaces.forEach(open);
    setTimeout(function () {
        done = true;
        sockets.forEach(function (s) { try { s.close(); } catch (e) {} });
        var found = [], left = locations.length;
        if (!left) { cb([]); return; }
        locations.forEach(function (loc) {
            dlnaHttp(loc, 'GET', null, null, function (err, status, xml) {
                var d = !err && status === 200 ? dlnaDescription(xml, loc) : null;
                if (d && !found.some(function (x) { return x.id === d.id; })) { found.push(d); }
                if (--left === 0) { cb(found.sort(function (x, y) { return x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1; })); }
            });
        });
    }, DLNA_SEARCH_MS);
}
function dlnaWalk(control, st, cb) {
    cb = once(cb);
    var files = [], queue = [{ rel: '', depth: 0 }], active = 0, dirs = 0, truncated = false, started = Date.now();
    function end() { if (!active && !queue.length) { cb(null, { files: files, dirs: dirs, truncated: truncated }); } }
    function pump() {
        while (!st.cancelled && active < 2 && queue.length) {
            if (dirs >= DLNA_WALK_DIRS || files.length >= DLNA_WALK_FILES || Date.now() - started > DLNA_WALK_MS) { truncated = true; queue = []; break; }
            var d = queue.shift();
            dirs++; active++;
            (function (d) {
                dlnaDirId(control, d.rel, function (err, id) {
                    if (err) { active--; if (!d.rel) { st.cancelled = true; cb(err); return; } truncated = true; pump(); return; }
                    dlnaFolder(control, d.rel, id, function (e2, entries) {
                        active--;
                        if (st.cancelled) { return; }
                        if (e2) { if (!d.rel) { st.cancelled = true; cb(e2); return; } truncated = true; }
                        else {
                            entries.forEach(function (e) {
                                var p = d.rel ? d.rel + '/' + e.name : e.name;
                                if (e.dir) { if (d.depth < DLNA_WALK_DEPTH) { queue.push({ rel: p, depth: d.depth + 1 }); } else { truncated = true; } }
                                else if ((VIDEO_EXT.test(e.name) || SUB_EXT.test(e.name))) { if (files.length < DLNA_WALK_FILES) { files.push({ p: p, size: e.size || 0 }); } else { truncated = true; } }   // (one too many: the index says it's incomplete)
                            });
                        }
                        pump();
                    });
                });
            })(d);
        }
        end();
    }
    pump();
}
// A server's file for the player: sent on to its own link (the same server's, in the home network).
function dlnaFileRedirect(f, rel, res) {
    dlnaFileUrl(f.control, rel, function (err, url) {
        if (err) { send(res, err.status || 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
        var to = dlnaLanUrl(url), from = dlnaLanUrl(f.control);
        if (!to || !from || to.hostname !== from.hostname) { send(res, 403, 'text/plain', 'a link off the server'); return; }
        res.writeHead(302, { Location: url, 'Cache-Control': 'no-store' });
        res.end();
    });
}
function dlnaControl(req, res, path, query, leaving) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    function answer(err, r) {
        if (!err) { send(res, 200, 'application/json', JSON.stringify(r)); return; }
        if (err.status === 400) { send(res, 400, 'text/plain', err.message); return; }
        send(res, 200, 'application/json', JSON.stringify({ why: err.why || (/no answer|ECONN|EHOST|ENET/.test(String(err.message || err.code)) ? 'unreachable' : 'other'), message: String(err.message || err.code || 'unknown').slice(0, 300) }));
    }
    if (path === '/dlna/discover') { dlnaDiscover(function (servers) { answer(null, { servers: servers }); }); return; }
    var q = davQ(query), f = dlnaOf(q), rel = dlnaRel(q.p);
    if (!f || rel === null) { send(res, 400, 'text/plain', 'not a media server in the home network'); return; }
    if (path === '/dlna/list') { dlnaDirId(f.control, rel, function (err, id) { if (err) { answer(err); return; } dlnaFolder(f.control, rel, id, function (e2, entries) { answer(e2, e2 ? null : { entries: entries }); }); }); return; }
    if (path === '/dlna/walk') { var st = { cancelled: false }; leaving.push(function () { st.cancelled = true; }); dlnaWalk(f.control, st, answer); return; }
    if (path === '/dlna/open') { send(res, 200, 'application/json', JSON.stringify({ ticket: netTicket('dlna', f) })); return; }
    if (path === '/dlna/sub' || path === '/dlna/mi') {
        var sub = path === '/dlna/sub';
        if (!(sub ? SUB_EXT : VIDEO_EXT).test(rel)) { send(res, 400, 'text/plain', 'not a ' + (sub ? 'subtitle file' : 'video') + ' on the server'); return; }
        dlnaFileUrl(f.control, rel, function (err, url) {
            if (err || !dlnaLanUrl(url)) { send(res, err && err.status === 404 ? 404 : 502, 'text/plain', 'failed: ' + ((err && err.message) || 'a link off the server')); return; }
            if (sub) {
                leaving.push(liveGet(url, { ua: 'StremioK' }, FS_SUB_MAX, function (e2, buf) {
                    if (e2) { send(res, 502, 'text/plain', 'failed: ' + (e2.message || 'unknown')); return; }
                    send(res, 200, 'text/plain; charset=utf-8', decodeText(buf));
                }));
                return;
            }
            var stops = [], stop = mediaInfo(miHttpReader(url, { ua: 'StremioK' }, true, stops), function (e3, r) {
                stops.forEach(function (x) { try { x(); } catch (e) {} });
                if (e3) { send(res, e3.status && e3.status < 600 ? e3.status : 502, 'text/plain', 'failed: ' + (e3.message || 'unknown')); return; }
                send(res, 200, 'application/json', JSON.stringify(r));
            });
            if (stop) { leaving.push(stop); }
        });
        return;
    }
    send(res, 404, 'text/plain', 'not found');
}

// ---- Network files for the player: /net/<ticket>/f?p=<path> ----
// The TV's player can't send a sign-in a header carries (or a Digest one at all), nor speak SMB:
// such a folder's file plays through the service. StremioK asks for a ticket (/dav/open, with the
// folder and its sign-in in headers as usual) and gives the player /net/<ticket>/f?p=…; the
// ticket, random and kept only in memory, stands for that folder and its sign-in, NET_TICKET_IDLE_MS
// unused at most, NET_TICKETS_MAX of them (the oldest dropped). Nothing else is reachable with
// it: a video file's path under that folder.
var NET_TICKETS_MAX = 16, NET_TICKET_IDLE_MS = 6 * 3600000, _netTickets = {};
function netTicket(kind, f) {
    var now = Date.now(), ids = Object.keys(_netTickets);
    ids.forEach(function (id) { if (now - _netTickets[id].last > NET_TICKET_IDLE_MS) { delete _netTickets[id]; } });
    ids = Object.keys(_netTickets);
    for (var i = 0; i < ids.length; i++) { var t = _netTickets[ids[i]]; if (t.kind === kind && t.key === netKey(kind, f)) { t.f = f; t.last = now; return ids[i].slice(2); } }   // (the same folder and sign-in: its ticket)
    if (ids.length >= NET_TICKETS_MAX) { ids.sort(function (a, b) { return _netTickets[a].last - _netTickets[b].last; }); delete _netTickets[ids[0]]; }
    var id = crypto.randomBytes(16).toString('hex');
    _netTickets['t:' + id] = { kind: kind, f: f, key: netKey(kind, f), last: now };   // (prefixed, as _dlna's)
    return id;
}
function netKey(kind, f) { return kind + '\n' + crypto.createHash('sha256').update(JSON.stringify([f.base || f.host || f.control || '', f.share || '', f.auth || f.user || '', f.pass || '', f.cert || ''])).digest('hex'); }
// The second subtitle for a share's file (/net/<ticket>/f?p=…&sub2=n, #37): as a relayed file's
// (/live/file?sub2=n), its track read from the header once (blankPlan, over SMB), its text kept
// as the player's ranges pass (smbFileRelay with a tap), asked for at /net/<ticket>/cues?p=…&sub2=n.
// One per file and track, NET_CUES_MAX kept, dropped after LIVE_FILM_IDLE_MS unused.
var NET_CUES_MAX = 8, _netCues = {};
// drop: audio tracks left out (by place among them): a PCM track the TV refuses the file for, #53.
function netCueSession(tid, t, rel, sub2, aud, dts, dtsTrack, drop) {
    aud = aud || []; dts = dts || ''; dtsTrack = dtsTrack >= 0 ? dtsTrack : -1; drop = drop || [];
    var now = Date.now(), key = 'c:' + tid + '\n' + rel + '\n' + sub2 + '\n' + aud.join(',') + (dts ? '\n' + dts + dtsTrack : '') + (drop.length ? '\nd' + drop.join(',') : ''), ids = Object.keys(_netCues);
    ids.forEach(function (k) { if (now - _netCues[k].last > LIVE_FILM_IDLE_MS) { delete _netCues[k]; } });
    var cs = _netCues[key];
    if (!cs) {
        ids = Object.keys(_netCues);
        if (ids.length >= NET_CUES_MAX) { ids.sort(function (a, b) { return _netCues[a].last - _netCues[b].last; }); delete _netCues[ids[0]]; }
        cs = _netCues[key] = { sub2: sub2, cues: [], keep: null, audio: aud, delay: 0, last: now, reader: smbLazyReader(t.f, rel), dts: dts, dtsTrack: dtsTrack, dtsWhy: '', drop: drop };
    }
    cs.last = now;
    return cs;
}
// A share's file read where asked, opened on the first read (released through stops).
function smbLazyReader(f, rel) {
    return function (stops) {
        var ra = null, failed = null, opening = false, waiting = [];
        function open(cb) {
            if (ra || failed) { cb(); return; }
            waiting.push(cb);
            if (opening) { return; }
            opening = true;
            smbOpenFile(f, rel, function (err, readAt, done) {
                failed = err || null; ra = err ? null : readAt;
                if (err) { log('share file: couldn\'t open it to read its subtitle tracks (' + (err.message || err) + ')'); }
                if (done) { stops.push(done); }
                waiting.splice(0).forEach(function (w) { w(); });
            });
        }
        return function (off, len, cb) { open(function () { if (!ra) { cb(failed || upError('the file couldn\'t be opened', 502)); return; } ra(off, len, cb); }); };
    };
}
function netCuePlan(cs, then) {
    if (cs.plan !== undefined) { then(); return; }
    if (cs.planWait) { cs.planWait.push(then); return; }
    cs.planWait = [then];
    blankPlan(cs, function (err, plan) {
        cs.plan = err ? null : plan;
        if (plan && plan.cue) { plan.onCue = function (c) { addCue(cs, c); }; log('share file: track ' + plan.cue.no + ' (' + plan.cue.codec + ') read for the second subtitle'); }
        if (plan && plan.rewrite) { log('share file: its audio tracks put in the order asked (' + cs.audio.join(',') + ')' + (plan.dts ? ', DTS converted (track ' + plan.dts.no + ')' : '')); }
        else if (err) { log('share file: its subtitle tracks couldn\'t be read (' + err.message + ')'); }
        if (cs.dts && !(plan && plan.dts)) { cs.dtsWhy = cs.dtsWhy || (err ? 'the file couldn\'t be read: ' + err.message : !plan ? 'not an MKV it can rewrite' : 'no DTS track converted'); dtsLog('not converted: ' + cs.dtsWhy); }
        var w = cs.planWait; cs.planWait = null;
        w.forEach(function (f) { f(); });
    });
}
// A media server's (DLNA) MKV with a second subtitle: not handed to the player at the server's own
// link (dlnaFileRedirect) but through the file relay (liveFile, a home-network link allowed), its
// track read as it passes; one relay session per file and track, kept with the share ones.
function dlnaCueRelay(tid, t, rel, sub2, cues, q, req, res, aud, dts, dtsTrack) {
    aud = aud || []; dts = dts || '';
    var dr = dlnaRel(rel);
    if (dr === null) { send(res, 400, 'text/plain', 'not a path on the server'); return; }
    var key = 'd:' + tid + '\n' + rel + '\n' + sub2 + '\n' + aud.join(',') + (dts ? '\n' + dts + dtsTrack : ''), now = Date.now();
    Object.keys(_netCues).forEach(function (k) { if (now - _netCues[k].last > LIVE_FILM_IDLE_MS) { delete _netCues[k]; } });
    var ent = _netCues[key];
    function go(s) {
        if (cues === 'dts') { send(res, 200, 'application/json', JSON.stringify(dtsState(s, /^\d{1,9}$/.test(q.n || '') ? +q.n : 0))); return; }
        if (cues) {
            var from = /^\d{1,6}(\.\d+)?$/.test(q.from || '') ? +q.from : 0;
            send(res, 200, 'application/json', JSON.stringify({ ready: s.plan !== undefined, codec: s.plan && s.plan.cue ? s.plan.cue.codec : '', cues: cuesNear(s, from) }));
            return;
        }
        s.last = Date.now();
        liveFile(s, req, res);
    }
    if (ent && _live[ent.s.id] === ent.s) { ent.last = now; go(ent.s); return; }
    if (cues === 'dts') { send(res, 404, 'text/plain', 'not found'); return; }
    if (cues) { send(res, sub2 >= 0 ? 200 : 404, 'application/json', JSON.stringify({ ready: false, codec: '', cues: [] })); return; }   // (not played yet)
    dlnaFileUrl(t.f.control, dr, function (err, url) {
        if (err) { send(res, err.status || 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
        var to = dlnaLanUrl(url), from = dlnaLanUrl(t.f.control);
        if (!to || !from || to.hostname !== from.hostname) { send(res, 403, 'text/plain', 'a link off the server'); return; }
        var s = liveFileSession(url, { ua: 'StremioK' }, true, null, aud, 0, sub2, dts, dtsTrack);
        if (Object.keys(_netCues).length >= NET_CUES_MAX * 2) { var ks = Object.keys(_netCues).sort(function (a, b) { return _netCues[a].last - _netCues[b].last; }); delete _netCues[ks[0]]; }
        _netCues[key] = { s: s, last: Date.now() };
        go(s);
    });
}
// ---- Audio files next to an MKV, played as its own tracks (#40) ----
// Film.mkv with Film.ac3 / Film.eng.eac3 / Film.aac / Film.eng.mka (AC-3 or E-AC-3 in it, 2.4.28.1) beside it, on a share (SMB), a WebDAV folder
// or a USB drive (2.4.19.1: WebDAV, USB and AAC too): the player takes one file, so
// the relay makes them one MKV as it passes. The video file's bytes are sent as they are; before
// each stretch of it the Cues mark (a cluster a jump lands on), a cluster of the audio file's frames
// for that stretch's time is put in; the track list gets the audio file as one more audio track,
// and the SeekHead and Cues are written again for the new places (the Cues lead to the inserted
// clusters, so a jump finds the sound before the picture). Nothing is read ahead: where each piece
// of the output comes from is known from the video's header and Cues, and the audio file's frame
// size (AC-3 and E-AC-3 frames of one size: a frame's place is its number times that size; AAC's
// frames vary — ADTS: each says its length —, so its file is read through once for their places).
// Where the files come from: a source { key, list(dir, cb(entries)), open(rel, cb(err, readAt,
// close, size)) } — xaSmb, xaDav, xaUsb.
// /smb/mi lists the audio file after the file's own audio tracks, as the TV does; &audio= orders
// them all (the audio file's place: after the file's own). A file this can't lay out (no Cues,
// frames of varying size, AC-3 at 44.1 kHz): played as it is, the audio file left out (logged).
var _xaWhy = {};   // (a file whose audio files couldn't be laid out as it played: why, for its next /…/mi)
var XA_EXT = /\.(ac3|eac3|ec3|aac|mka)$/i, XA_AAC_MAX = 1610612736, XA_AAC_FRAMES = 4000000, XA_MAX = 4, XA_CLUSTER_FRAMES = 160, XA_IDLE_MS = 30 * 60000, _xa = {};
var AC3_WORDS = { 0: [64, 64, 80, 80, 96, 96, 112, 112, 128, 128, 160, 160, 192, 192, 224, 224, 256, 256, 320, 320, 384, 384, 448, 448, 512, 512, 640, 640, 768, 768, 896, 896, 1024, 1024, 1152, 1152, 1280, 1280],
    2: [96, 96, 120, 120, 144, 144, 168, 168, 192, 192, 240, 240, 288, 288, 336, 336, 384, 384, 480, 480, 576, 576, 672, 672, 768, 768, 960, 960, 1152, 1152, 1344, 1344, 1536, 1536, 1728, 1728, 1920, 1920] };
var AC3_CHANS = [2, 1, 2, 3, 3, 4, 4, 5];
// An AC-3 or E-AC-3 frame's header: { codec, size (bytes), samples, rate, channels } or null.
function ac3Header(b, o) {
    if (!b || b.length < o + 8 || b[o] !== 0x0B || b[o + 1] !== 0x77) { return null; }
    var bsid = b[o + 5] >> 3, rate, acmod, lfe;
    if (bsid <= 10) {
        var fscod = b[o + 4] >> 6, code = b[o + 4] & 0x3F, words = AC3_WORDS[fscod];
        if (!words || code >= words.length) { return null; }   // (44.1 kHz: frames of two sizes)
        rate = fscod === 0 ? 48000 : 32000;
        acmod = b[o + 6] >> 5;
        var bit = 3, x = (b[o + 6] << 8) | b[o + 7];   // (after acmod: the mix levels it has, then lfeon)
        if ((acmod & 1) && acmod !== 1) { bit += 2; }
        if (acmod & 4) { bit += 2; }
        if (acmod === 2) { bit += 2; }
        lfe = (x >> (15 - bit)) & 1;
        return { codec: 'ac3', size: words[code] * 2, samples: 1536, rate: rate, channels: AC3_CHANS[acmod] + lfe };
    }
    if (bsid < 11 || bsid > 16 || (b[o + 2] >> 6) !== 0) { return null; }   // (E-AC-3: an independent stream only)
    var size = ((((b[o + 2] & 7) << 8) | b[o + 3]) + 1) * 2, fs = b[o + 4] >> 6, blocks;
    if (fs === 3) { rate = [24000, 22050, 16000][(b[o + 4] >> 4) & 3]; blocks = 6; if (!rate) { return null; } }
    else { rate = [48000, 44100, 32000][fs]; blocks = [1, 2, 3, 6][(b[o + 4] >> 4) & 3]; }
    acmod = (b[o + 4] >> 1) & 7; lfe = b[o + 4] & 1;
    return { codec: 'eac3', size: size, samples: blocks * 256, rate: rate, channels: AC3_CHANS[acmod] + lfe };
}
// An AAC frame's ADTS header: { codec: 'aac', size (the frame's, header included), hl (the
// header's length), rate, channels, asc (the AudioSpecificConfig the track's CodecPrivate holds) }.
var AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function adtsHeader(b, o) {
    if (!b || b.length < o + 7 || b[o] !== 0xFF || (b[o + 1] & 0xF6) !== 0xF0) { return null; }
    var hl = (b[o + 1] & 1) ? 7 : 9, aot = (b[o + 2] >> 6) + 1, fi = (b[o + 2] >> 2) & 0xF, ch = ((b[o + 2] & 1) << 2) | (b[o + 3] >> 6);
    var size = ((b[o + 3] & 3) << 11) | (b[o + 4] << 3) | (b[o + 5] >> 5);
    if (!AAC_RATES[fi] || !ch || size <= hl || (b[o + 6] & 3) !== 0) { return null; }   // (one raw block a frame only)
    var asc = xaBytes([(aot << 3) | (fi >> 1), ((fi & 1) << 7) | (ch << 3)]);
    return { codec: 'aac', size: size, hl: hl, samples: 1024, rate: AAC_RATES[fi], channels: ch === 7 ? 8 : ch, asc: asc };
}
// An AAC file's frames: { n, off (each frame's place; off[n]: the end), hl, cum (the frames' sound
// bytes before each, headers left out) }, read through once (SMB_READ at a time) and kept for the
// file; null when a frame doesn't follow on.
var _aacIdx = {}, AAC_IDX_KEEP = 4;
function aacIndex(key, readAt, size, cb) {
    if (_aacIdx[key]) { _aacIdx[key].at = Date.now(); cb(_aacIdx[key].x); return; }
    if (!(size > 0) || size > XA_AAC_MAX) { cb(null); return; }
    var cap = Math.min(XA_AAC_FRAMES, Math.ceil(size / 8) + 2), off = new Float64Array(cap + 1), cum = new Float64Array(cap + 1), hls = new Uint8Array(cap), n = 0, pos = 0, sum = 0;
    (function more() {
        if (pos >= size) { done(); return; }
        readAt(pos, Math.min(SMB_READ * 4, size - pos), function (err, b) {
            if (err || !b || !b.length) { cb(null); return; }
            var o = 0;
            while (o + 7 <= b.length) {
                var h = adtsHeader(b, o);
                if (!h || n >= cap) { if (pos + o + 7 <= size && !h) { cb(null); return; } break; }
                if (o + h.size > b.length && pos + o + h.size <= size) { break; }   // (the frame goes on in the next piece: read again from it)
                off[n] = pos + o; hls[n] = h.hl; cum[n] = sum; sum += h.size - h.hl; n++;
                o += h.size;
            }
            if (!o) { cb(null); return; }
            pos += o;
            more();
        });
    })();
    function done() {
        off[n] = pos; cum[n] = sum;
        var x = { n: n, off: off, cum: cum, hls: hls };
        var ks = Object.keys(_aacIdx);
        if (ks.length >= AAC_IDX_KEEP) { ks.sort(function (a, b) { return _aacIdx[a].at - _aacIdx[b].at; }); delete _aacIdx[ks[0]]; }
        _aacIdx[key] = { x: x, at: Date.now() };
        cb(x);
    }
}
// An audio file that's Matroska inside (#53: ffmpeg saving an MKV's E-AC-3 track as Film.eng.eac3
// wrote an audio-only MKV, an .mka, under that name): its frames read through once, as AAC's are —
// { n, off (each frame's SimpleBlock), hls (from there to its sound), cum, first (the first frame's
// bytes, for its header), why (none: why not) }. One frame a SimpleBlock, of its first track (no
// lacing, no BlockGroups: as ffmpeg and mkvmerge write audio).
var MKA_SEGMENT = 0x18538067, MKA_CLUSTER = 0x1F43B675, MKA_TOP = [0x114D9B74, 0x1549A966, 0x1654AE6B, 0x1C53BB6B, 0x1254C367, 0x1043A770, 0x1941A469, MKA_CLUSTER];
function mkaIndex(key, readAt, size, cb, firstOnly) {   // (firstOnly: the first frame only, { n: 1, first }: for /…/mi)
    if (!firstOnly && _aacIdx[key]) { _aacIdx[key].at = Date.now(); cb(_aacIdx[key].x); return; }
    if (!(size > 0) || size > XA_AAC_MAX) { cb({ why: 'too big to read through' }); return; }
    var cap = Math.min(XA_AAC_FRAMES, Math.ceil(size / 64) + 2), off = new Float64Array(cap + 1), cum = new Float64Array(cap + 1), hls = new Uint8Array(cap);
    var n = 0, sum = 0, track = 0, first = null, lastEnd = 0, buf = null, bs = 0, CH = SMB_READ * 4;
    function have(p, len) { return buf && p >= bs && p + len <= bs + buf.length; }
    function fill(p, len, go) {
        readAt(p, Math.max(CH, len), function (err, b) {
            if (err || !b || !b.length) { cb({ why: 'it couldn\'t be read through' }); return; }
            buf = b; bs = p; go();
        });
    }
    // pos: where the next element starts; ends: [segment's end, cluster's end] (-1: unknown)
    var pos = 0, segEnd = size, cluEnd = -1, inSeg = false, inClu = false;
    (function step() {
        for (;;) {
            if (inClu && cluEnd >= 0 && pos >= cluEnd) { inClu = false; }
            if (pos >= Math.min(size, segEnd)) { done(); return; }
            if (!have(pos, 16)) { if (pos + 2 > size) { done(); return; } fill(pos, 16, step); return; }
            var o = pos - bs, id = ebmlId(buf, o), sz = id && ebmlSize(buf, o + id.n);
            if (!id || !sz) { cb({ why: 'its Matroska header couldn\'t be read' }); return; }
            var d = pos + id.n + sz.n;
            if (!inSeg) {
                if (id.v === MKA_SEGMENT) { inSeg = true; segEnd = sz.v < 0 ? size : Math.min(size, d + sz.v); pos = d; continue; }
                if (sz.v < 0) { cb({ why: 'its Matroska header couldn\'t be read' }); return; }
                pos = d + sz.v; continue;
            }
            if (inClu && cluEnd < 0 && MKA_TOP.indexOf(id.v) >= 0) { inClu = false; }   // (a cluster of unknown size: until the next top element)
            if (!inClu) {
                if (id.v === MKA_CLUSTER) { inClu = true; cluEnd = sz.v < 0 ? -1 : d + sz.v; pos = d; continue; }
                if (sz.v < 0) { done(); return; }
                pos = d + sz.v; continue;
            }
            if (id.v === 0xA0) { cb({ why: 'its sound is in BlockGroups' }); return; }
            if (id.v === 0xA3 && sz.v > 4) {
                if (!have(d, 8)) { fill(pos, 16 + 8, step); return; }
                var t = ebmlSize(buf, d - bs);   // (the track number: a vint)
                if (!t) { cb({ why: 'a block couldn\'t be read' }); return; }
                var flags = buf[d - bs + t.n + 2], hl = id.n + sz.n + t.n + 3, len = sz.v - t.n - 3;
                if (!track) { track = t.v; }
                if (t.v === track) {
                    if (flags & 0x06) { cb({ why: 'its frames are laced several to a block' }); return; }
                    if (n >= cap || hl > 255 || len <= 0) { cb({ why: 'too many frames' }); return; }
                    if (!first) {
                        if (!have(pos + hl, 16)) { fill(pos, hl + 16, step); return; }
                        first = buf.slice(pos + hl - bs, pos + hl - bs + 16);
                        if (firstOnly) { cb({ n: 1, first: first }); return; }
                    }
                    off[n] = pos; hls[n] = hl; cum[n] = sum; sum += len; n++; lastEnd = d + sz.v;
                }
            }
            if (sz.v < 0) { cb({ why: 'a block of unknown size' }); return; }
            pos = d + sz.v;
        }
    })();
    function done() {
        if (n < 10) { cb({ why: n ? 'too few frames' : 'no audio frames in it' }); return; }
        off[n] = lastEnd; cum[n] = sum;
        var x = { n: n, off: off, cum: cum, hls: hls, first: first };
        var ks = Object.keys(_aacIdx);
        if (ks.length >= AAC_IDX_KEEP) { ks.sort(function (a, b) { return _aacIdx[a].at - _aacIdx[b].at; }); delete _aacIdx[ks[0]]; }
        _aacIdx[key] = { x: x, at: Date.now() };
        cb(x);
    }
}
// A frame's place in its file, and the sound bytes of frames f0 to f1 (as blocks: no headers).
function xaOff(a, i) { return a.idx ? a.idx.off[i] : (a.start || 0) + i * a.h.size; }   // (start: where its first frame is, past stray bytes)
function xaPay(a, f0, f1) { return a.idx ? a.idx.cum[f1] - a.idx.cum[f0] : (f1 - f0) * a.h.size; }
// Where the files come from (see above): a share, a WebDAV folder, a USB drive.
function xaSmb(f, tid) {
    return { key: 'smb:' + (tid || netKey('smb', f)), list: function (dir, cb) { smbList(f, dir, function (e, r) { cb(e ? [] : r.entries); }); }, open: function (rel, cb) { smbOpenFile(f, rel, cb); } };
}
function xaDav(f, tid) {
    var sizes = {};
    return { key: 'dav:' + (tid || netKey('dav', f)),
        list: function (dir, cb) { davList(f, dir, function (e, r) { var l = e ? [] : r.entries; l.forEach(function (x) { if (!x.dir) { sizes[(dir ? dir + '/' : '') + x.name] = x.size; } }); cb(l); }); },
        open: function (rel, cb) {
            var url = davUrl(f, rel), stops = [];
            if (!url) { cb(upError('not a path in the folder', 400)); return; }
            function go(size) { var ra = miDavReader(f, url, stops); cb(null, function (o, l, rcb) { ra(o, l, function (e, b) { rcb(e, b, size); }); }, function () { stops.forEach(function (x) { try { x(); } catch (e) {} }); }, size); }
            if (sizes[rel] > 0) { go(sizes[rel]); return; }
            var dir = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '';
            this.list(dir, function () { if (!(sizes[rel] > 0)) { cb(upError('its size couldn\'t be read', 502)); return; } go(sizes[rel]); });
        } };
}
function xaUsb() {
    return { key: 'usb',
        list: function (dir, cb) { fsList(dir, function (e, r) { cb(e ? [] : r.entries); }); },
        open: function (p, cb) {
            fsRealOk(p, function (err, real) {
                if (err) { cb(err); return; }
                var fs = require('fs');
                fs.open(real, 'r', function (e, fd) {
                    if (e) { cb({ status: 404, message: e.code || e.message }); return; }
                    fs.fstat(fd, function (e1, st) {
                        var size = !e1 && st ? st.size : 0;
                        cb(null, function (off, len, rcb) {
                            var n = Math.max(0, Math.min(len, size - off)), buf = allocBuffer(n);
                            if (!n) { rcb(null, buf, size); return; }
                            fs.read(fd, buf, 0, n, off, function (e2, got) { if (e2) { rcb({ status: 500, message: e2.code || e2.message }); return; } rcb(null, buf.slice(0, got), size); });
                        }, function () { fs.close(fd, function () {}); }, size);
                    });
                });
            });
        } };
}
// The audio files beside a share's video, named like it: [{ rel, size, lang }] (its language from
// the name: Film.eng.ac3, Film.en.eac3; none: '').
function xaSidecars(src, rel, cb) {
    var dir = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '', name = rel.slice(rel.lastIndexOf('/') + 1), stem = name.replace(/\.[^.]+$/, '').toLowerCase();
    src.list(dir, function (entries) {
        var out = [];
        (entries || []).forEach(function (e) {
            if (e.dir || !XA_EXT.test(e.name) || out.length >= XA_MAX) { return; }
            var low = e.name.toLowerCase().replace(XA_EXT, '');
            if (low !== stem && low.indexOf(stem + '.') !== 0) { return; }
            var rest = low.slice(stem.length).split('.').filter(Boolean), lang = '';
            rest.forEach(function (t) { if (/^[a-z]{2,3}$/.test(t) && t !== 'dd' && t !== 'hd') { lang = t; } });
            out.push({ rel: dir ? dir + '/' + e.name : e.name, size: e.size || 0, lang: lang });
        });
        cb(out);
    });
}
// A raw AC-3 / E-AC-3 file's first frame: cb(start, header) — at 0 (b: its first bytes), else the
// first place in its first XA_SCAN bytes where a frame's header is followed by another's; cb(0, null): none.
var XA_SCAN = 65536;
function xaFirstFrame(readAt, b, size, cb) {
    var h0 = ac3Header(b, 0);
    if (h0) { cb(0, h0); return; }
    readAt(0, Math.min(size, XA_SCAN + 16), function (e, w) {
        if (e || !w) { cb(0, null); return; }
        for (var o = 1; o + 8 <= w.length && o < XA_SCAN; o++) {
            if (w[o] !== 0x0B || w[o + 1] !== 0x77) { continue; }
            var h = ac3Header(w, o);
            if (!h) { continue; }
            if (o + h.size + 8 <= w.length) { var h2 = ac3Header(w, o + h.size); if (h2 && h2.size === h.size) { cb(o, h); return; } continue; }
            cb(o, h); return;   // (its second frame past what was read: the frame-size check that follows decides)
        }
        cb(0, null);
    });
}
// Each one's frames: AC-3 / E-AC-3 checked to be one size all through (its first, second and last
// headers); AAC read through for its frames' places (index: only when it's to be played — /…/mi
// needs its first header only).
// notes (optional): why each one left out goes in it too, for the app's log (#53).
function xaProbe(src, list, cb, index, notes) {
    var out = [];
    function leftOut(a, why) { log('file: ' + a.rel + ' left out (' + why + ')'); if (notes) { notes.push(a.rel.slice(a.rel.lastIndexOf('/') + 1) + ': ' + why); } }
    (function next(i) {
        if (i >= list.length) { cb(out); return; }
        var a = list[i];
        src.open(a.rel, function (err, readAt, done, size) {
            if (err) { leftOut(a, 'it couldn\'t be opened'); next(i + 1); return; }
            readAt(0, 64, function (e, b) {
                if (/\.aac$/i.test(a.rel)) {
                    var ah = !e && adtsHeader(b, 0);
                    if (!ah) { done(); leftOut(a, 'not AAC frames StremioK can place'); next(i + 1); return; }
                    if (!index) { done(); out.push({ rel: a.rel, lang: a.lang, size: size, h: ah, dur: 1024 * 1e9 / ah.rate }); next(i + 1); return; }
                    aacIndex(src.key + '\n' + a.rel + '\n' + size, readAt, size, function (x) {
                        done();
                        if (!x || x.n < 10) { leftOut(a, 'its AAC frames couldn\'t be read through'); next(i + 1); return; }
                        out.push({ rel: a.rel, lang: a.lang, size: size, frames: x.n, idx: x, h: ah, dur: 1024 * 1e9 / ah.rate });
                        next(i + 1);
                    });
                    return;
                }
                if (!e && b && b.length >= 4 && b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) {   // (Matroska inside: an .mka under another name, #53)
                    mkaIndex(src.key + '\n' + a.rel + '\n' + size, readAt, size, function (x) {
                        done();
                        var mh = x && x.first && ac3Header(x.first, 0);
                        if (!x || x.why || !x.n) { leftOut(a, 'a Matroska audio file (.mka) whose frames couldn\'t be read: ' + ((x && x.why) || '?')); next(i + 1); return; }
                        if (!mh) { leftOut(a, 'a Matroska audio file (.mka) whose sound isn\'t AC-3 or E-AC-3 (its first frame starts ' + x.first.slice(0, 4).toString('hex') + ')'); next(i + 1); return; }
                        if (!index) { out.push({ rel: a.rel, lang: a.lang, size: size, h: mh, dur: mh.samples * 1e9 / mh.rate }); next(i + 1); return; }
                        log('file: ' + a.rel + ' is a Matroska audio file (' + mh.codec + ', ' + x.n + ' frames): its frames read from the blocks');
                        out.push({ rel: a.rel, lang: a.lang, size: size, frames: x.n, idx: x, h: mh, dur: mh.samples * 1e9 / mh.rate });
                        next(i + 1);
                    }, !index);
                    return;
                }
                if (e) { done(); leftOut(a, 'it couldn\'t be read (' + (e.message || e.status || 'error') + ')'); next(i + 1); return; }
                // (its first frame: at the start, else within its first XA_SCAN bytes — a few stray
                // bytes before it, #53 — found where two frames follow one another)
                xaFirstFrame(readAt, b, size, function (start, h) {
                    if (!h || !(size - start > h.size * 10)) { done(); leftOut(a, 'not AC-3 / E-AC-3 frames StremioK can place' + (b && b.length >= 4 ? ' (it starts ' + b.slice(0, 4).toString('hex') + ', no frame in its first ' + Math.round(XA_SCAN / 1024) + ' KB)' : '')); next(i + 1); return; }
                    if (start) { log('file: ' + a.rel + ': its first frame ' + start + ' bytes in (what comes before it left out)'); }
                    var n = Math.floor((size - start) / h.size);
                    readAt(start + h.size, 8, function (e2, b2) {
                        readAt(start + (n - 1) * h.size, 8, function (e3, b3) {
                            done();
                            var h2 = !e2 && ac3Header(b2, 0), h3 = !e3 && ac3Header(b3, 0);
                            if (!h2 || !h3 || h2.size !== h.size || h3.size !== h.size) { leftOut(a, 'its frames aren\'t all one size (' + h.size + ', ' + (h2 ? h2.size : '?') + ', ' + (h3 ? h3.size : '?') + ' bytes)'); next(i + 1); return; }
                            out.push({ rel: a.rel, lang: a.lang, size: size, frames: n, h: h, dur: h.samples * 1e9 / h.rate, start: start });
                            next(i + 1);
                        });
                    });
                });
            });
        });
    })(0);
}
function xaBytes(a) { return HAS_BUFFER_FROM ? Buffer.from(a) : new Buffer(a); }
function xaU8(v) { var b = allocBuffer(8); b.writeUInt32BE(Math.floor(v / 4294967296), 0); b.writeUInt32BE(v % 4294967296, 4); return b; }
function xaSize8(v) { var b = xaU8(v); b[0] = 0x01; return b; }   // (an element's size in 8 bytes: v < 2^56)
function xaSizeN(v) { return v < 127 ? xaBytes([0x80 | v]) : v < 16383 ? xaBytes([0x40 | (v >> 8), v & 0xFF]) : xaSize8(v); }
function xaIdBytes(v) { var a = []; while (v > 0) { a.unshift(v % 256); v = Math.floor(v / 256); } return a; }
function xaEl(id, data, big) { return Buffer.concat([xaBytes(typeof id === 'number' ? xaIdBytes(id) : id), big ? xaSize8(data.length) : xaSizeN(data.length), data]); }
function xaKids(b) {   // b's child elements: [{ id, st, d, z, end }]
    var out = [], o = 0;
    while (o < b.length && out.length < 4096) {
        var id = ebmlId(b, o), sz = id && ebmlSize(b, o + id.n);
        if (!id || !sz || sz.v < 0) { break; }
        var dd = o + id.n + sz.n, z = Math.min(sz.v, b.length - dd);
        out.push({ id: id.v, st: o, d: dd, z: z, end: dd + z });
        o = dd + z;
    }
    return out;
}
var XA_LANG3 = { en: 'eng', ru: 'rus', es: 'spa', fr: 'fre', de: 'ger', it: 'ita', pt: 'por', ja: 'jpn', zh: 'chi', ko: 'kor', ar: 'ara', he: 'heb', hi: 'hin', pl: 'pol', tr: 'tur',
    nl: 'dut', sv: 'swe', fi: 'fin', ca: 'cat', uk: 'ukr', cs: 'cze', el: 'gre', hu: 'hun', ro: 'rum', da: 'dan', no: 'nor', th: 'tha', vi: 'vie', id: 'ind', fa: 'per' };
// The layout: cb({ size, pieces: [{ at (in the output), len, src (the video's offset) | buf | aud }] })
// or cb(null). aud: { a (which audio file), f0, f1 (its frames), tc (the cluster's time) }.
// order: the audio tracks' order asked (the file's own, then the audio files).
function xaPlan(readAt, vsize, auds, order, cb) {
    cb = once(cb);
    var r = miReader(readAt), I = MKV_IDS, ebmlEnd = 0, segData = 0, top = [], tail = [], firstCluster = -1, scale = 1000000, tracksBody = null, cuesBody = null, seekPos = {};
    function fail(why) { log('share file: its audio file left out (' + why + ')'); cb(null, why); }
    r.get(0, 64, function (e, b) {
        var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
        if (!sz || sz.v < 0 || id.v !== 0x1A45DFA3) { fail('not an MKV'); return; }
        ebmlEnd = id.n + sz.n + sz.v;
        r.get(ebmlEnd, 16, function (e2, b2) {
            var sid = !e2 && ebmlId(b2, 0), ssz = sid && ebmlSize(b2, sid.n);
            if (!ssz || sid.v !== I.SEGMENT) { fail('no segment'); return; }
            segData = ebmlEnd + sid.n + ssz.n;
            walk(segData, 0);
        });
    });
    function body(id, b) {
        if (id === I.TRACKS) { tracksBody = b; }
        else if (id === I.CUES) { cuesBody = b; }
        else if (id === I.INFO) { xaKids(b).forEach(function (k) { if (k.id === I.SCALE) { var sc = ebmlUint(b, k.d, k.z); if (sc >= 1000 && sc <= 1000000000) { scale = sc; } } }); }
        else if (id === I.SEEKHEAD) {
            xaKids(b).forEach(function (k) {
                if (k.id !== I.SEEK) { return; }
                var sid = 0, pos = -1;
                xaKids(b.slice(k.d, k.end)).forEach(function (x) { var xb = b.slice(k.d, k.end); if (x.id === I.SEEKID) { sid = ebmlUint(xb, x.d, x.z); } else if (x.id === I.SEEKPOS) { pos = ebmlUint(xb, x.d, x.z); } });
                if (pos >= 0 && seekPos[sid] === undefined) { seekPos[sid] = segData + pos; }
            });
        }
    }
    function walk(at, steps) {
        if (steps > 64 || at >= vsize) { fail('no clusters found'); return; }
        r.get(at, 16, function (e, b) {
            var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
            if (!sz) { fail('a broken header'); return; }
            var d = at + id.n + sz.n;
            if (id.v === I.CLUSTER) { firstCluster = at; after(); return; }
            if (sz.v < 0) { fail('a header element of unknown size'); return; }
            var el = { id: id.v, st: at, end: d + sz.v };
            top.push(el);
            if ((id.v === I.TRACKS || id.v === I.SEEKHEAD || id.v === I.CUES || id.v === I.INFO) && sz.v <= MI_ELEMENT_MAX) {
                r.get(d, sz.v, function (e2, bb) { if (e2) { fail('the header couldn\'t be read'); return; } body(id.v, bb); walk(el.end, steps + 1); });
                return;
            }
            walk(el.end, steps + 1);
        });
    }
    function after() {   // (the elements after the clusters the SeekHead names: their places and sizes; the Cues read)
        if (!tracksBody) { fail('no track list'); return; }
        var ids = Object.keys(seekPos).map(Number).filter(function (k) { return seekPos[k] > firstCluster && k !== I.SEEKHEAD && k !== I.CLUSTER; });
        (function next(i) {
            if (i >= ids.length) { layout(); return; }
            var at = seekPos[ids[i]];
            r.get(at, 16, function (e, b) {
                var id = !e && ebmlId(b, 0), sz = id && ebmlSize(b, id.n);
                if (!sz || sz.v < 0 || id.v !== ids[i]) { next(i + 1); return; }
                tail.push({ id: id.v, st: at, end: at + id.n + sz.n + sz.v });
                if (id.v === I.CUES && !cuesBody && sz.v <= MI_ELEMENT_MAX) { r.get(at + id.n + sz.n, sz.v, function (e2, bb) { if (!e2) { cuesBody = bb; } next(i + 1); }); return; }
                next(i + 1);
            });
        })(0);
    }
    function layout() {
        if (!cuesBody) { fail('no Cues to place the sound by'); return; }
        tail.sort(function (a, b) { return a.st - b.st; });
        var clustersEnd = tail.length ? Math.min(tail[0].st, vsize) : vsize;
        // (the Cues: each cluster a jump lands on, by place, with its time; the track most of them name: the video)
        var byPos = {}, trackCount = {};
        xaKids(cuesBody).forEach(function (pt) {
            if (pt.id !== 0xBB) { return; }
            var pb = cuesBody.slice(pt.d, pt.end), t = -1;
            xaKids(pb).forEach(function (k) {
                if (k.id === 0xB3) { t = ebmlUint(pb, k.d, k.z); return; }
                if (k.id !== 0xB7) { return; }
                var tb = pb.slice(k.d, k.end), tr = 0, pos = -1;
                xaKids(tb).forEach(function (x) { if (x.id === 0xF7) { tr = ebmlUint(tb, x.d, x.z); } else if (x.id === 0xF1) { pos = ebmlUint(tb, x.d, x.z); } });
                if (pos < 0 || t < 0) { return; }
                trackCount[tr] = (trackCount[tr] || 0) + 1;
                var abs = segData + pos;
                if (abs >= firstCluster && abs < clustersEnd && (byPos[abs] === undefined || t < byPos[abs])) { byPos[abs] = t; }
            });
        });
        var groups = Object.keys(byPos).map(Number).sort(function (a, b) { return a - b; }).map(function (p) { return { pos: p, t: byPos[p] }; });
        if (!groups.length) { fail('no Cues to place the sound by'); return; }
        if (groups[0].pos > firstCluster) { groups.unshift({ pos: firstCluster, t: 0 }); }
        for (var g = 1; g < groups.length; g++) { if (groups[g].t < groups[g - 1].t) { fail('Cues out of time order'); return; } }
        var vTrack = 1, most = -1;
        Object.keys(trackCount).forEach(function (k) { if (trackCount[k] > most) { most = trackCount[k]; vTrack = +k; } });
        if (vTrack > 126) { fail('its track numbers are too high'); return; }
        // (the track list: the file's own entries, the audio files' after its audio, all audio in the order asked)
        var entries = [], maxNo = 0;
        xaKids(tracksBody).forEach(function (k) {
            if (k.id !== 0xAE) { return; }
            var eb = tracksBody.slice(k.d, k.end), no = 0, type = 0;
            xaKids(eb).forEach(function (x) { if (x.id === 0xD7) { no = ebmlUint(eb, x.d, x.z); } else if (x.id === 0x83) { type = ebmlUint(eb, x.d, x.z); } });
            entries.push({ no: no, type: type, bytes: tracksBody.slice(k.st, k.end) });
            if (no > maxNo) { maxNo = no; }
        });
        if (!entries.length || maxNo + auds.length > 126) { fail('its track list couldn\'t be read'); return; }
        var own = entries.filter(function (x) { return x.type === 2; });
        auds.forEach(function (a) {
            a.no = maxNo + 1 + auds.indexOf(a);
            var lang = toBuffer(/^[a-z]{3}$/.test(a.lang) ? a.lang : XA_LANG3[a.lang] || 'und'), name = toBuffer('Next to the file');
            var rate = allocBuffer(8); rate.writeDoubleBE(a.h.rate, 0);
            var dd = allocBuffer(4); dd.writeUInt32BE(Math.round(a.dur), 0);
            var uid = crypto.randomBytes(8); uid[0] = uid[0] | 1;
            var codec = toBuffer(a.h.codec === 'eac3' ? 'A_EAC3' : a.h.codec === 'aac' ? 'A_AAC' : 'A_AC3');
            var tb = Buffer.concat([xaBytes([0xD7, 0x81, a.no, 0x73, 0xC5, 0x88]), uid, xaBytes([0x83, 0x81, 0x02, 0x9C, 0x81, 0x00, 0x88, 0x81, 0x00]),
                xaEl([0x86], codec), a.h.asc ? xaEl([0x63, 0xA2], a.h.asc) : xaBytes([]), xaEl([0x23, 0xE3, 0x83], dd), xaEl([0x22, 0xB5, 0x9C], lang), xaEl([0x53, 0x6E], name),
                xaEl([0xE1], Buffer.concat([xaEl([0xB5], rate), xaEl([0x9F], xaBytes([a.h.channels]))]))]);
            own.push({ no: a.no, type: 2, bytes: xaEl([0xAE], tb) });
        });
        var aOrder = [];
        (order || []).forEach(function (k) { if (own[k] && aOrder.indexOf(own[k]) === -1) { aOrder.push(own[k]); } });
        own.forEach(function (x) { if (aOrder.indexOf(x) === -1) { aOrder.push(x); } });
        var list = entries.filter(function (x) { return x.type !== 2 && x.type !== 17; }).concat(aOrder, entries.filter(function (x) { return x.type === 17; }));
        var newTracks = xaEl(I.TRACKS, Buffer.concat(list.map(function (x) { return x.bytes; })), true);
        // (the pieces, at their places in the output: the head (the EBML header, the segment's ID and
        // size), a new SeekHead, the header elements, each stretch's sound before it, the elements
        // after the clusters, the new Cues)
        var headLen = ebmlEnd + 12, at = headLen, pieces = [], cuePts = [], seekOut = [];
        function put(p) { p.at = at; at += p.len; pieces.push(p); return p; }
        function named(id) { return id >= 0x10000000; }   // (a top-level element the SeekHead lists: a four-byte ID — not a Void or CRC-32)
        var seekCount = top.filter(function (x) { return named(x.id) && x.id !== I.SEEKHEAD && x.id !== I.CUES; }).length + tail.filter(function (x) { return named(x.id) && x.id !== I.CUES; }).length + 1;
        var seekPiece = put({ buf: null, len: 12 + 21 * seekCount });   // (each Seek: 21 bytes, its position in 8)
        top.forEach(function (x) {
            if (x.id === I.SEEKHEAD || x.id === I.CUES) { return; }
            if (named(x.id)) { seekOut.push({ id: x.id, at: at }); }
            if (x.id === I.TRACKS) { put({ buf: newTracks, len: newTracks.length }); return; }
            put({ src: x.st, len: x.end - x.st });
        });
        groups.forEach(function (gr, gi) {
            var end = gi + 1 < groups.length ? groups[gi + 1].pos : clustersEnd, tEnd = gi + 1 < groups.length ? groups[gi + 1].t : -1, first = -1;
            auds.forEach(function (a, ai) {
                var f0 = gi === 0 ? 0 : Math.min(a.frames, Math.ceil(gr.t * scale / a.dur)), f1 = tEnd < 0 ? a.frames : Math.min(a.frames, Math.ceil(tEnd * scale / a.dur)), s = f0;
                while (s < f1) {
                    var e = Math.min(f1, s + XA_CLUSTER_FRAMES), tc = Math.round(s * a.dur / scale);
                    while (e - 1 > s && Math.round((e - 1) * a.dur / scale) - tc > 30000) { e--; }   // (a block's time from its cluster's: two bytes)
                    var p = put({ aud: { a: ai, f0: s, f1: e, tc: tc }, len: 22 + (e - s) * 13 + xaPay(a, s, e) });
                    if (first < 0) { first = p.at; }
                    s = e;
                }
            });
            var vp = put({ src: gr.pos, len: end - gr.pos });
            cuePts.push({ t: gr.t, at: first >= 0 ? first : vp.at });
        });
        tail.forEach(function (x) { if (x.id === I.CUES) { return; } if (named(x.id)) { seekOut.push({ id: x.id, at: at }); } put({ src: x.st, len: x.end - x.st }); });
        var cues = xaEl(I.CUES, Buffer.concat(cuePts.map(function (c) {
            return xaEl([0xBB], Buffer.concat([xaBytes([0xB3, 0x88]), xaU8(c.t), xaEl([0xB7], Buffer.concat([xaBytes([0xF7, 0x81, vTrack, 0xF1, 0x88]), xaU8(c.at - headLen)]))]));
        })), true);
        seekOut.push({ id: I.CUES, at: at });
        put({ buf: cues, len: cues.length });
        var seeks = seekOut.map(function (x) { return xaEl([0x4D, 0xBB], Buffer.concat([xaEl([0x53, 0xAB], xaBytes(xaIdBytes(x.id))), xaBytes([0x53, 0xAC, 0x88]), xaU8(x.at - headLen)])); });
        seekPiece.buf = xaEl(I.SEEKHEAD, Buffer.concat(seeks), true);
        if (seekPiece.buf.length !== seekPiece.len) { fail('its header couldn\'t be laid out'); return; }
        r.get(0, ebmlEnd, function (e, eb) {
            if (e || eb.length < ebmlEnd) { fail('the header couldn\'t be read'); return; }
            var head = Buffer.concat([eb.slice(0, ebmlEnd), xaBytes([0x18, 0x53, 0x80, 0x67]), xaSize8(at - headLen)]);
            pieces.unshift({ buf: head, len: head.length, at: 0 });
            cb({ size: at, pieces: pieces, auds: auds, scale: scale, groups: groups.length });
        });
    }
}
// An inserted cluster's bytes: its time, then each frame as a SimpleBlock (a keyframe, no lacing;
// AAC's without its ADTS header). raw: the audio file's bytes from frame f0's start to f1's.
function xaCluster(a, aud, raw) {
    var parts = [xaBytes([0x1F, 0x43, 0xB6, 0x75]), xaSize8(10 + (aud.f1 - aud.f0) * 13 + xaPay(a, aud.f0, aud.f1)), xaBytes([0xE7, 0x88]), xaU8(aud.tc)], base = xaOff(a, aud.f0);
    for (var i = aud.f0; i < aud.f1; i++) {
        var st = xaOff(a, i) - base + (a.idx ? a.idx.hls[i] : 0), len = xaPay(a, i, i + 1);
        var rel = Math.round(i * a.dur / a.scale) - aud.tc, hd = allocBuffer(13);
        hd[0] = 0xA3; xaSize8(4 + len).copy(hd, 1); hd[9] = 0x80 | a.no; hd.writeInt16BE(rel, 10); hd[12] = 0x80;
        parts.push(hd, raw.slice(st, st + len));
    }
    return Buffer.concat(parts);
}
// One session per file: its audio files and the layout, found once (null: none, or not laid out).
function xaSession(src, rel, aud, cb) {
    var key = src.key + '\n' + rel + '\n' + aud.join(','), now = Date.now();
    Object.keys(_xa).forEach(function (k) { if (now - _xa[k].last > XA_IDLE_MS) { delete _xa[k]; } });
    var x = _xa[key];
    if (x) { x.last = now; if (x.wait) { x.wait.push(cb); } else { cb(x.plan); } return; }
    if (Object.keys(_xa).length >= NET_CUES_MAX) { var old = Object.keys(_xa).sort(function (a, b) { return _xa[a].last - _xa[b].last; })[0]; delete _xa[old]; }
    x = _xa[key] = { last: now, plan: null, wait: [cb] };
    function done(plan) { x.plan = plan; var w = x.wait; x.wait = null; w.forEach(function (f) { f(plan); }); }
    xaSidecars(src, rel, function (list) {
        if (!list.length) { done(null); return; }
        xaProbe(src, list, function (auds) {
            if (!auds.length) { done(null); return; }
            src.open(rel, function (err, readAt, close, size) {
                if (err) { done(null); return; }
                xaPlan(readAt, size, auds, aud, function (plan, why) {
                    close();
                    if (!plan) { if (Object.keys(_xaWhy).length > 100) { _xaWhy = {}; } _xaWhy[src.key + '\n' + rel] = auds.map(function (a) { return a.rel.slice(a.rel.lastIndexOf('/') + 1); }).join(', ') + ': left out when it played (' + (why || 'not laid out') + ')'; }
                    if (plan) { auds.forEach(function (a) { a.scale = plan.scale; }); log('file: ' + auds.map(function (a) { return a.rel.slice(a.rel.lastIndexOf('/') + 1); }).join(', ') + ' played as its own audio track' + (auds.length > 1 ? 's' : '') + ' (' + plan.groups + ' places to jump to)'); }
                    done(plan);
                });
            });
        }, true);
    });
}
// The audio files for a folder's /…/mi: as the file's own audio tracks there, after them.
// notes: why one found was left out.
function xaInfo(src, rel, cb, notes) {
    xaSidecars(src, rel, function (list) {
        if (!list.length) { cb([], list); return; }
        xaProbe(src, list, function (auds) { cb(auds.map(function (a) { return { codec: a.h.codec, channels: a.h.channels, lang: a.lang, name: 'Next to the file', default: false, forced: false, commentary: false, sidecar: true }; }), list); }, false, notes);
    });
}
// /…/mi's answer with them: an MKV's (with Cues: else they can't be placed) gets them after its own.
// r.xaNotes: why an audio file named like it isn't there, for the app's log (#53).
function xaMi(src, rel, r, cb) {
    if (!r || r.container !== 'mkv') { cb(r); return; }
    var notes = [];
    if (!r.cues) {   // (only to say why: the files beside it looked for)
        xaSidecars(src, rel, function (list) {
            if (list.length) { r.xaNotes = [list.map(function (a) { return a.rel.slice(a.rel.lastIndexOf('/') + 1); }).join(', ') + ': left out (the MKV has no index, Cues, to place its sound by)']; }
            cb(r);
        });
        return;
    }
    xaInfo(src, rel, function (more) {
        if (more.length) { r.audio = (r.audio || []).concat(more); }
        var late = _xaWhy[src.key + '\n' + rel];
        if (late) { notes.push(late); }
        if (notes.length) { r.xaNotes = notes; }
        cb(r);
    }, notes);
}
// The output's range, piece by piece: the video's bytes as they are (a second subtitle's text read
// from them as they pass: tap), the inserted clusters made from the audio file's frames.
function xaRelay(src, rel, plan, req, res, tapPlan) {
    var gone = false;
    res.on('close', function () { gone = true; });
    var size = plan.size, start = 0, end = size - 1, partial = false, m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (m && (m[1] !== '' || m[2] !== '')) {
        partial = true;
        if (m[1] === '') { start = Math.max(0, size - (+m[2])); } else { start = +m[1]; if (m[2] !== '') { end = Math.min(+m[2], size - 1); } }
    }
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size, 'Cache-Control': 'no-store' }); res.end(); return; }
    var opens = {}, closes = [];
    function reader(key, path, cb) {   // (each file opened once for this request, closed at its end)
        if (opens[key]) { if (opens[key].ra) { cb(null, opens[key].ra); } else { opens[key].w.push(cb); } return; }
        opens[key] = { ra: null, w: [cb] };
        src.open(path, function (err, readAt, close) {
            if (close) { closes.push(close); }
            var o = opens[key], w = o.w; o.w = [];
            if (err) { delete opens[key]; w.forEach(function (f) { f(err); }); return; }
            o.ra = readAt;
            w.forEach(function (f) { f(null, readAt); });
        });
    }
    function finish(bad) { closes.forEach(function (f) { try { f(); } catch (e) {} }); closes = []; if (gone) { return; } if (bad) { try { res.destroy(); } catch (e) {} } else { try { res.end(); } catch (e2) {} } }
    var h = { 'Content-Type': 'video/x-matroska', 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (partial) { h['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size; }
    res.writeHead(partial ? 206 : 200, h);
    var ps = plan.pieces, lo = 0, hi = ps.length - 1, pi = 0, pos = start, tap = null;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (ps[mid].at <= start) { pi = mid; lo = mid + 1; } else { hi = mid - 1; } }
    function send(buf, next) { if (gone) { finish(); return; } if (res.write(buf)) { next(); } else { res.once('drain', next); } }
    (function piece() {
        if (gone || pos > end || pi >= ps.length) { finish(); return; }
        var p = ps[pi], off = pos - p.at, take = Math.min(p.len - off, end - pos + 1);
        if (take <= 0) { pi++; piece(); return; }
        function onward() { pos += take; pi++; piece(); }
        if (p.buf) { send(p.buf.slice(off, off + take), onward); return; }
        if (p.aud) {
            var a = plan.auds[p.aud.a], from = xaOff(a, p.aud.f0), want = xaOff(a, p.aud.f1) - from;
            reader('a' + p.aud.a, a.rel, function (err, ra) {
                if (err || gone) { finish(true); return; }
                ra(from, want, function (re, raw) {
                    if (re || !raw || raw.length < want) { finish(true); return; }
                    send(xaCluster(a, p.aud, raw).slice(off, off + take), onward);
                });
            });
            return;
        }
        reader('v', rel, function (err, ra) {   // (the video's bytes, a piece at a time, the next one read while this one goes)
            if (err || gone) { finish(true); return; }
            var at = p.src + off, stop = at + take;
            if (tapPlan && !tap) { tap = mkvBlanker(tapPlan, at); }
            function readFrom(x) { var sl = { x: x, len: Math.min(SMB_READ, stop - x), done: false, data: null, then: null }; ra(x, sl.len, function (re, d) { sl.done = true; sl.data = re ? null : d; if (sl.then) { sl.then(); } }); return sl; }
            (function chunk(sl) {
                if (gone) { finish(); return; }
                if (at >= stop) { onward(); return; }
                sl = sl || readFrom(at);
                var ahead = sl.x + sl.len < stop ? readFrom(sl.x + sl.len) : null;
                function got() {
                    var d = sl.data;
                    if (!d || !d.length) { finish(true); return; }
                    if (tap) { try { tap.push(d); } catch (eT) { tap = null; } }
                    at += d.length;
                    send(d, function () { chunk(ahead && ahead.x === at ? ahead : null); });
                }
                if (sl.done) { got(); } else { sl.then = got; }
            })(null);
        });
    })();
}
function netControl(req, res, path, query) {
    var m = /^\/net\/([0-9a-f]{32})\/(f|cues|dts|xa)$/.exec(path), t = m && Object.prototype.hasOwnProperty.call(_netTickets, 't:' + m[1]) ? _netTickets['t:' + m[1]] : null;
    if (!t || Date.now() - t.last > NET_TICKET_IDLE_MS) { send(res, 404, 'text/plain', 'not found'); return; }
    t.last = Date.now();
    var q = davQ(query), rel = String(q.p || '');
    if (!VIDEO_EXT.test(rel)) { send(res, 400, 'text/plain', 'not a video in the folder'); return; }
    var mkvNet = (t.kind === 'smb' || t.kind === 'dlna') && /\.mkv$/i.test(rel);
    var sub2 = mkvNet && /^\d{1,3}$/.test(q.sub2 || '') ? +q.sub2 : -1;   // (a share's or a media server's MKV: its second subtitle's track read as it passes)
    var aud = mkvNet ? String(q.audio || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16) : [];   // (its audio tracks in that order, yours first: the TV starts on it, #40)
    // (a share's or a media server's MKV: its DTS track converted, dts=pcm|ac3: see dtsConverter)
    var dts = mkvNet && DTS_MODES[q.dts] ? q.dts : '', dtsTrack = /^\d{1,3}$/.test(q.dtsTrack || '') ? +q.dtsTrack : -1;
    // (a share's MKV: audio tracks left out, by place — a PCM one the TV refuses the whole file for, #53)
    var drop = mkvNet && t.kind === 'smb' ? String(q.drop || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16) : [];
    // (the audio files beside it read through now, before it opens — an .mka's or AAC's frames take
    // a while over the network the first time (#53: some 20 s), and the TV gave up on the file meanwhile;
    // kept, so its opening then is quick: { tracks: how many go with it, ms })
    if (m[2] === 'xa') {
        var xsrc = t.kind === 'smb' && mkvNet ? xaSmb(t.f, m[1]) : t.kind === 'dav' && /\.mkv$/i.test(rel) ? xaDav(t.f, m[1]) : null, xt0 = Date.now();
        if (!xsrc || q.xa === '0') { send(res, 200, 'application/json', JSON.stringify({ tracks: 0, ms: 0 })); return; }
        var xAud = String(q.audio || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16);
        xaSession(xsrc, rel, xAud, function (plan) { if (!res.headersSent) { send(res, 200, 'application/json', JSON.stringify({ tracks: plan ? plan.auds.length : 0, ms: Date.now() - xt0 })); } });
        return;
    }
    if (t.kind === 'dlna' && (sub2 >= 0 || aud.length || dts)) { dlnaCueRelay(m[1], t, rel, sub2, m[2] === 'f' ? false : m[2], q, req, res, aud, dts, dtsTrack); return; }
    if (m[2] === 'dts') {
        if (!dts || t.kind !== 'smb') { send(res, 404, 'text/plain', 'not found'); return; }
        var csd = netCueSession(m[1], t, rel, sub2, aud, dts, dtsTrack, drop);
        send(res, 200, 'application/json', JSON.stringify(dtsState(csd, /^\d{1,9}$/.test(q.n || '') ? +q.n : 0)));
        return;
    }
    if (m[2] === 'cues') {
        if (sub2 < 0) { send(res, 404, 'text/plain', 'not found'); return; }
        var cs0 = netCueSession(m[1], t, rel, sub2, aud, dts, dtsTrack, drop), from = /^\d{1,6}(\.\d+)?$/.test(q.from || '') ? +q.from : 0;
        send(res, 200, 'application/json', JSON.stringify({ ready: cs0.plan !== undefined, codec: cs0.plan && cs0.plan.cue ? cs0.plan.cue.codec : '', cues: cuesNear(cs0, from) }));
        return;
    }
    function plain() {
        if (sub2 >= 0 || aud.length || dts || drop.length) {
            var cs = netCueSession(m[1], t, rel, sub2, aud, dts, dtsTrack, drop);
            netCuePlan(cs, function () { smbFileRelay(t.f, rel, req, res, cs.plan || null); });
            return;
        }
        smbFileRelay(t.f, rel, req, res);
    }
    if (t.kind === 'smb' && mkvNet && q.xa !== '0' && !dts && !drop.length) {   // (audio files beside it: one more audio track each, #40; not with DTS converted)
        var xs = xaSmb(t.f, m[1]);
        xaSession(xs, rel, aud, function (plan) {
            if (!plan) { plain(); return; }
            if (sub2 < 0) { xaRelay(xs, rel, plan, req, res, null); return; }
            var cs2 = netCueSession(m[1], t, rel, sub2, aud);
            netCuePlan(cs2, function () { xaRelay(xs, rel, plan, req, res, cs2.plan && cs2.plan.cue ? cs2.plan : null); });
        });
        return;
    }
    if (t.kind === 'dav' && /\.mkv$/i.test(rel) && q.xa !== '0') {   // (a WebDAV folder's MKV, audio files beside it: the same)
        var xd = xaDav(t.f, m[1]), dAud = String(q.audio || '').split(',').filter(function (k) { return /^\d{1,3}$/.test(k); }).map(Number).slice(0, 16);
        xaSession(xd, rel, dAud, function (plan) {
            if (plan) { xaRelay(xd, rel, plan, req, res, null); return; }
            var url0 = davUrl(t.f, rel);
            if (!url0) { send(res, 400, 'text/plain', 'not a path in the folder'); return; }
            davFileRelay(t.f, url0, req, res);
        });
        return;
    }
    if (sub2 >= 0 || aud.length || drop.length || (dts && t.kind === 'smb')) { plain(); return; }
    if (t.kind === 'dav') {
        var url = davUrl(t.f, rel);
        if (!url) { send(res, 400, 'text/plain', 'not a path in the folder'); return; }
        davFileRelay(t.f, url, req, res);
        return;
    }
    if (t.kind === 'smb') { smbFileRelay(t.f, rel, req, res); return; }
    if (t.kind === 'dlna') { var dr = dlnaRel(rel); if (dr === null) { send(res, 400, 'text/plain', 'not a path on the server'); return; } dlnaFileRedirect(t.f, dr, res); return; }
    send(res, 404, 'text/plain', 'not found');
}
// A file in a WebDAV folder, relayed to the player: its byte range asked for with the folder's
// sign-in (Basic or Digest), redirects on the same server only, its certificate as trusted.
var DAV_FILE_MS = 20000;
function davFileRelay(f, url, req, res) {
    var range = /^bytes=\d*-\d*$/.test(String(req.headers.range || '')) ? String(req.headers.range) : '';
    var r = null, gone = false, digested = false;
    function stop() { gone = true; clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} }
    res.on('close', stop);
    function fail(code, why) { if (gone) { return; } if (!res.headersSent) { send(res, code, 'text/plain', 'failed: ' + why); } else { try { res.end(); } catch (e) {} } stop(); }
    var timer = setTimeout(function () { if (!res.headersSent) { fail(504, 'no answer in ' + (DAV_FILE_MS / 1000) + ' s'); } }, DAV_FILE_MS);
    function go(u, hops) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { fail(400, 'bad address'); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { fail(400, 'an address it can\'t reach'); return; }
        var h = { 'User-Agent': 'StremioK', 'Accept': '*/*' };
        if (range) { h.Range = range; }
        if (f.auth) { h.Authorization = davAuthFor(f, 'GET', pu.path); }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: 'GET', headers: h };
        if (pu.protocol === 'https:') {
            if (f.cert) { opts.ca = [f.cert]; opts.checkServerIdentity = function () { return undefined; }; opts.agent = false; }
            else if (caList().length) { opts.ca = caList(); }
        }
        try {
            r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (gone) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 4) {
                    resp.resume();
                    var np = null;
                    try { np = urllib.parse(urllib.resolve(u, String(resp.headers.location))); } catch (e) { np = null; }
                    if (!np || !davUnder(f, np)) { fail(502, 'it sent StremioK to another address: not followed'); return; }
                    go(urllib.format(np), hops + 1);
                    return;
                }
                if (sc === 401 && !digested && davDigestLearn(f, resp.headers['www-authenticate'])) { resp.resume(); digested = true; go(u, hops); return; }
                if (sc !== 200 && sc !== 206) { resp.resume(); fail(sc >= 400 && sc < 600 ? sc : 502, 'HTTP ' + sc); return; }
                clearTimeout(timer);
                var out = { 'Content-Type': String(resp.headers['content-type'] || 'application/octet-stream'), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
                if (resp.headers['content-length']) { out['Content-Length'] = resp.headers['content-length']; }
                if (resp.headers['content-range']) { out['Content-Range'] = resp.headers['content-range']; }
                res.writeHead(sc, out);
                resp.on('data', function (c) {
                    if (gone) { return; }
                    if (!res.write(c)) { resp.pause(); res.once('drain', function () { if (!gone) { resp.resume(); } }); }
                });
                resp.on('end', function () { if (!gone) { try { res.end(); } catch (e) {} } });
                resp.on('error', function () { fail(502, 'the folder stopped sending'); });
            });
            guardSelf(r, function () { fail(400, 'an address it can\'t reach'); });
            r.on('error', function (e) { fail(502, (e && e.message) || 'network error'); });
            r.end();
        } catch (e) { fail(400, 'bad address'); }
    }
    go(url, 0);
}
function davControl(req, res, path, query, leaving) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var q = davQ(query), f = davFolder(req, q);
    if (!f) { send(res, 400, 'text/plain', 'bad folder'); return; }
    function answer(err, r) {
        if (!err) { send(res, 200, 'application/json', JSON.stringify(r)); return; }
        if (err.status === 400) { send(res, 400, 'text/plain', err.message); return; }
        davProblem(f, err, function (p) { send(res, 200, 'application/json', JSON.stringify(p)); });
    }
    if (path === '/dav/list') { leaving.push(davList(f, q.p, answer)); return; }
    if (path === '/dav/open') {   // a ticket the player's link carries (see /net/)
        send(res, 200, 'application/json', JSON.stringify({ ticket: netTicket('dav', f) }));
        return;
    }
    if (path === '/dav/mi') {   // what's in a file there, from its header (see mediaInfo)
        var mu = davUrl(f, q.p), mstops = [];
        if (!mu || !VIDEO_EXT.test(String(q.p || ''))) { send(res, 400, 'text/plain', 'not a video in the folder'); return; }
        var stopDm = mediaInfo(miDavReader(f, mu, mstops), function (err, r) {
            mstops.forEach(function (x) { try { x(); } catch (e) {} });
            if (err) { send(res, err.status === 400 ? 400 : 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
            xaMi(xaDav(f), String(q.p), r, function (r2) { send(res, 200, 'application/json', JSON.stringify(r2)); });   // (audio files beside it: #40)
        });
        if (stopDm) { leaving.push(stopDm); }
        return;
    }
    if (path === '/dav/sub') {
        leaving.push(davSub(f, q.p, function (err, text) {
            if (err) { send(res, err.status === 400 ? 400 : 502, 'text/plain', 'failed: ' + (err.message || 'unknown')); return; }
            send(res, 200, 'text/plain; charset=utf-8', text);
        }));
        return;
    }
    if (path === '/dav/walk') {
        if (_davWalking) { send(res, 200, 'application/json', JSON.stringify({ why: 'busy', message: 'another folder is being indexed' })); return; }
        var st = _davWalking = { cancelled: false, aborts: [] };
        leaving.push(function () { st.cancelled = true; st.aborts.forEach(function (a) { try { a(); } catch (e) {} }); if (_davWalking === st) { _davWalking = null; } });
        davWalk(f, st, function (err, r) { if (_davWalking === st) { _davWalking = null; } answer(err, r); });
        return;
    }
    send(res, 404, 'text/plain', 'not found');
}

// ---- Xtream films and series (/xtvod/list, /xtvod/find) ----
// An Xtream account's whole list of films (get_vod_streams) and series (get_series), read a piece
// at a time (xtvItems: one title parsed at a time, never the whole answer) into a small record each
// ({ i: id, n: name, k: name to match, y: year, t: TMDB id, c: category, a: added, e: file type,
// p: picture, r: rating }), up to XTV_MAX bytes, XTV_MS and XTV_ITEMS titles. Kept XTV_KEEP accounts
// and types at once; on the sideloaded app saved in its folder (xtvSave), read again after
// XTV_FRESH_MS. While it's read again, what's asked is answered with the old list. One download at
// a time.
var XTV_SLICE = 2000, XTV_IDLE_MS = 30 * 60000, XTV_FILE_MS = 3 * 86400000;
var XTV_MAX = 150 * 1048576, XTV_MS = 6 * 60000, XTV_ITEMS = 100000, XTV_FRESH_MS = 86400000, XTV_RETRY_MS = 10 * 60000, XTV_KEEP = 4, XTV_NEWEST = 200, XTV_FOUND = 100;
var _xtv = Object.create(null), _xtvQueue = [], _xtvBusy = false;
// A name to match: no language tag (EN - , |EN|, [EN]), brackets, year, quality words or accents.
var XTV_WORDS = /\b(4k|uhd|fhd|hd|sd|hdr|hevc|x265|h265|1080p|720p|2160p|multi|multisub|vostfr|vost|dual|sub|subs|dub|dubbed|latino|castellano|vf|vo)\b/g;
function xtvKey(name) {
    var s = String(name || '').toLowerCase().replace(/[áàâäãåéèêëíìîïóòôöõúùûüñç]/g, function (c) { return EPG_ACCENTS[c]; });
    for (var i = 0; i < 3; i++) { s = s.replace(/^\s*(\|[^|]{1,12}\||\[[^\]]{1,12}\]|[a-z]{2,3}\s*[-:|]\s+)\s*/, ''); }
    return s.replace(/\([^()]*\)|\[[^\[\]]*\]/g, ' ').replace(XTV_WORDS, ' ').trim().replace(/\b(19|20)\d{2}$/, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}
function xtvYear(o, name) {
    var y = parseInt(o.year, 10) || parseInt(String(o.releaseDate || o.release_date || '').slice(0, 4), 10);
    if (!(y > 1880 && y < 2100)) { var n = String(name || '').trim(), m = /[(\s\[](19\d{2}|20\d{2})[)\]]?$/.exec(n) || /\((19\d{2}|20\d{2})\)/.exec(n); y = m ? +m[1] : 0; }
    return y > 1880 && y < 2100 ? y : 0;
}
function xtvRecord(o, type) {
    if (!o || typeof o !== 'object') { return null; }
    var id = type === 'movie' ? o.stream_id : o.series_id, name = String(o.name || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!(+id > 0) || !name) { return null; }
    var r = { i: +id, n: name, k: xtvKey(name), y: xtvYear(o, name), c: String(o.category_id || '').slice(0, 20), a: +(o.added || o.last_modified || 0) || 0 };
    var t = parseInt(o.tmdb || o.tmdb_id, 10);
    if (t > 0) { r.t = t; }
    if (type === 'movie' && /^[a-z0-9]{2,5}$/i.test(String(o.container_extension || ''))) { r.e = String(o.container_extension).toLowerCase(); }
    var pic = String(o.stream_icon || o.cover || '');
    if (/^https?:\/\//i.test(pic) && pic.length < 600) { r.p = pic; }
    var rating = parseFloat(o.rating_5based ? o.rating_5based * 2 : o.rating);
    if (rating > 0 && rating <= 10) { r.r = Math.round(rating * 10) / 10; }
    return r;
}
// The titles in a JSON array, one at a time: feed(text) as it comes; onItem(each object directly
// in the array). A title bigger than 1 MB is skipped.
function xtvItems(onItem) {
    var depth = 0, inStr = false, esc = false, inItem = false, carry = '', skip = false;
    return function (text) {
        var start = inItem ? 0 : -1;
        for (var i = 0; i < text.length; i++) {
            var ch = text.charCodeAt(i);
            if (inStr) { if (esc) { esc = false; } else if (ch === 92) { esc = true; } else if (ch === 34) { inStr = false; } continue; }
            if (ch === 34) { inStr = true; }
            else if (ch === 123 || ch === 91) { depth++; if (depth === 2 && ch === 123 && !inItem) { inItem = true; start = i; carry = ''; skip = false; } }
            else if (ch === 125 || ch === 93) {
                if (depth === 2 && inItem) {
                    var piece = carry + text.slice(start, i + 1);
                    inItem = false; carry = '';
                    if (!skip) { try { onItem(JSON.parse(piece)); } catch (e) {} }
                }
                depth--;
            }
        }
        if (inItem && !skip) { carry += text.slice(start); if (carry.length > 1048576) { skip = true; carry = ''; } }
    };
}
// A GET read as it comes (onText each piece, as text): redirects on the same server, XTV_MAX bytes,
// XTV_MS in all. cb(err) once it's done.
function xtvGet(url, onText, cb) {
    cb = once(cb);
    var first = null, r = null, size = 0, done = false;
    try { first = urllib.parse(url); } catch (e) { first = null; }
    var timer = setTimeout(function () { finish(upError('took too long', 504)); }, XTV_MS);
    function finish(err) { if (done) { return; } done = true; clearTimeout(timer); try { if (err && r) { r.abort(); } } catch (e) {} cb(err); }
    function go(u, hops) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { finish(upError('bad address', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { finish(upError('an address it can\'t reach', 400)); return; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: 'GET', headers: { 'User-Agent': TV_UA, 'Accept': 'application/json', 'Accept-Encoding': 'identity' } };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        try {
            r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (done) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 4) {
                    resp.resume();
                    var next = urllib.resolve(u, resp.headers.location), np = null;
                    try { np = urllib.parse(next); } catch (e) { np = null; }
                    if (!sameServerRedirect(first, np)) { finish(upError('redirected to another server: not followed (your login stays with it)', 502)); return; }
                    go(next, hops + 1);
                    return;
                }
                if (sc !== 200) { resp.resume(); finish(upError('HTTP ' + sc, sc === 401 || sc === 403 ? 401 : 502)); return; }
                var dec = new StringDecoder('utf8');
                resp.on('data', function (c) {
                    if (done) { return; }
                    size += c.length;
                    if (size > XTV_MAX) { finish(upError('too large', 502)); return; }
                    try { onText(dec.write(c)); } catch (e) { finish(e); }
                });
                resp.on('end', function () { if (!done) { try { onText(dec.end()); } catch (e) {} finish(null); } });
                resp.on('error', function (e) { finish(e); });
            });
            r.on('error', function (e) { finish(upError('couldn\'t reach it (' + (e.code || e.message) + ')', 502)); });
            guardSelf(r, function () { finish(upError('an address it can\'t reach', 400)); });
            r.end();
        } catch (e) { finish(e); }
    }
    go(url, 0);
}
// The saved list: xtv-<hash>.jsonl in the app's folder, a line for its key and date, then a line a
// title, written and read in small pieces (the service also relays live channels, YouTube and
// guides: nothing here holds it up for long). Saved lists not used for XTV_FILE_MS are deleted.
function xtvFile(key) { var d = saveDir(); return d ? d + '/xtv-' + epgHash(key).toString(36) + '.jsonl' : null; }
var _xtvSwept = false, XTV_FILES = /^xtv-[0-9a-z]+\.jsonl?(\.part)?$/;
function xtvSweep() {
    if (_xtvSwept) { return; }
    _xtvSwept = true;
    var d = saveDir(), fs = require('fs');
    if (!d) { return; }
    fs.readdir(d, function (err, names) {
        (err ? [] : names).filter(function (n) { return XTV_FILES.test(n); }).forEach(function (n) {
            if (/\.json$/.test(n)) { fs.unlink(d + '/' + n, noop); return; }   // (the first version's)
            fs.stat(d + '/' + n, function (e, st) { if (!e && st && Date.now() - st.mtime.getTime() > XTV_FILE_MS) { fs.unlink(d + '/' + n, noop); } });
        });
    });
}
function xtvSave(x) {
    var f = xtvFile(x.key), fs = require('fs'), items = x.items, at = 0, failed = false, s;
    if (!f) { return; }
    try { s = fs.createWriteStream(f + '.part', { mode: 384 }); } catch (e) { return; }
    s.on('error', function (e) { failed = true; log('Xtream list not saved (' + (e.code || e.message) + ')'); });
    s.write(JSON.stringify({ key: x.key, at: x.at }) + '\n');
    (function more() {
        if (failed) { return; }
        var lines = [], end = Math.min(items.length, at + XTV_SLICE);
        for (; at < end; at++) { lines.push(JSON.stringify(items[at])); }
        var room = s.write(lines.length ? lines.join('\n') + '\n' : '');
        if (at >= items.length) {
            s.end(function () {
                if (failed) { return; }
                if (_xtv[x.key] !== x) { fs.unlink(f + '.part', noop); return; }   // (cleared meanwhile: Clear saved copies)
                fs.rename(f + '.part', f, function (e) { if (!e && x.items === items) { x.saved = true; xtvIdle(x); } });
            });
            return;
        }
        if (room) { setTimeout(more, 0); } else { s.once('drain', more); }
    })();
}
// cb(items, at): the saved list, or nothing (none, another's, unreadable).
function xtvLoad(x, cb) {
    var f = xtvFile(x.key), fs = require('fs'), items = [], at = 0, first = true, rest = '', dec = new StringDecoder('utf8'), s;
    cb = once(cb);
    try { s = fs.createReadStream(f, { highWaterMark: 65536 }); } catch (e) { cb(); return; }
    function line(l) {
        if (!l) { return; }
        var o = null;
        try { o = JSON.parse(l); } catch (e) { o = null; }
        if (first) {
            first = false;
            if (!o || o.key !== x.key) { items = null; try { s.destroy(); } catch (e2) {} cb(); return; }
            at = +o.at || 0;
        } else if (o && items) { items.push(o); }
    }
    s.on('data', function (c) {
        var ls = (rest + dec.write(c)).split('\n');
        rest = ls.pop();
        ls.forEach(line);
    });
    s.on('end', function () { line(rest); if (items && items.length) { cb(items, at); } else { cb(); } });
    s.on('error', function () { cb(); });
}
// The newest titles, without sorting the whole list: the XTV_NEWEST latest kept in order.
function xtvNewestOf(items) {
    var top = [];
    items.forEach(function (r) {
        if (top.length >= XTV_NEWEST && r.a <= top[top.length - 1].a) { return; }
        var lo = 0, hi = top.length;
        while (lo < hi) { var mid = (lo + hi) >> 1; if (top[mid].a >= r.a) { lo = mid + 1; } else { hi = mid; } }
        top.splice(lo, 0, r);
        if (top.length > XTV_NEWEST) { top.pop(); }
    });
    return top;
}
function xtvHave(x, items, at) {
    x.items = items; x.at = at; x.newest = xtvNewestOf(items); x.state = 'ready'; x.error = '';
    xtvIdle(x);
}
// Unused for XTV_IDLE_MS, a list that's saved leaves memory (its newest titles stay: Home's row),
// and comes back from the file when it's asked for.
function xtvIdle(x) {
    if (x.idleTimer) { return; }
    x.idleTimer = setTimeout(function () {
        x.idleTimer = null;
        if (_xtv[x.key] !== x || !x.items) { return; }
        if (!x.saved || x.busy || Date.now() - x.used < XTV_IDLE_MS) { xtvIdle(x); return; }
        x.items = null; x.triedFile = false; x.state = 'new';
    }, XTV_IDLE_MS);
    if (x.idleTimer.unref) { x.idleTimer.unref(); }
}
// What it needs now: its saved list read (at once: one account's download doesn't hold up
// another's file), or its list downloaded (queued, one at a time). Those waiting for the file are
// answered when it's read.
function xtvDue(x, force) {
    if (force) { x.force = true; }
    if (x.busy || _xtvQueue.indexOf(x) !== -1) { return; }
    if (!x.items && !x.triedFile && xtvFile(x.key)) {
        x.triedFile = true; x.busy = true; x.loading = true; x.state = 'reading';
        xtvLoad(x, function (items, at) {
            x.busy = false; x.loading = false;
            if (items) { x.saved = true; xtvHave(x, items, at); } else { x.state = 'new'; }
            xtvDue(x);
            var w = x.waiters; x.waiters = [];
            w.forEach(function (fn) { try { fn(); } catch (e) {} });
        });
        return;
    }
    var stale = x.force || !x.at || Date.now() - x.at > XTV_FRESH_MS, retry = x.force || Date.now() - (x.failedAt || 0) > XTV_RETRY_MS;
    if (!stale || !retry) { return; }
    if (!x.items) { x.state = 'queued'; }
    _xtvQueue.push(x);
    xtvPump();
}
// The list of this account and type: kept, saved, or read (queued); x.state 'ready' with x.items.
function xtvList(base, user, pass, type, force) {
    var key = base + '|' + user + '|' + type, x = _xtv[key];
    xtvSweep();
    if (!x) {
        var keys = Object.keys(_xtv);
        if (keys.length >= XTV_KEEP) { keys.sort(function (a, b) { return _xtv[a].used - _xtv[b].used; }); delete _xtv[keys[0]]; }
        x = _xtv[key] = { key: key, base: base, user: user, pass: pass, type: type, state: 'new', items: null, newest: null, at: 0, waiters: [] };
    }
    x.pass = pass; x.used = Date.now();
    xtvDue(x, force);
    return x;
}
function xtvPump() {
    if (_xtvBusy || !_xtvQueue.length) { return; }
    var x = _xtvQueue.shift();
    if (_xtv[x.key] !== x) { xtvPump(); return; }
    _xtvBusy = true; x.busy = true; x.force = false;
    if (!x.items) { x.state = 'reading'; }
    var items = [], url = x.base + '/player_api.php?username=' + encodeURIComponent(x.user) + '&password=' + encodeURIComponent(x.pass) + '&action=' + (x.type === 'movie' ? 'get_vod_streams' : 'get_series');
    var feed = xtvItems(function (o) { if (items.length < XTV_ITEMS) { var r = xtvRecord(o, x.type); if (r) { items.push(r); } } });
    xtvGet(url, feed, function (err) {
        _xtvBusy = false; x.busy = false;
        try {
            if (err || (!items.length && !x.items)) {
                x.failedAt = Date.now(); x.error = err ? (err.message || 'failed') : 'no titles in its answer';
                if (!x.items) { x.state = 'failed'; }
                log('Xtream ' + x.type + ' list not read: ' + x.error);
            } else if (_xtv[x.key] === x) {
                xtvHave(x, items, Date.now());
                x.failedAt = 0;
                xtvSave(x);
            }
        } catch (e) { x.state = x.items ? 'ready' : 'failed'; }
        xtvPump();
    });
}
function xtvOut(r) { var o = { id: r.i, name: r.n, year: r.y || 0, cat: r.c }; if (r.t) { o.tmdb = r.t; } if (r.e) { o.ext = r.e; } if (r.p) { o.pic = r.p; } if (r.r) { o.rating = r.r; } return o; }
function xtvControl(req, res, path, query) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var q = {};
    (query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    var base = String(q.base || '').replace(/\/+$/, ''), type = q.type === 'series' ? 'series' : 'movie';
    if (!/^https?:\/\/[^\s]+$/i.test(base) || base.length > 500 || !q.user || !q.pass || q.user.length > 200 || q.pass.length > 200) { send(res, 400, 'text/plain', 'bad account'); return; }
    var x = xtvList(base, String(q.user), String(q.pass), type, q.force === '1');
    function answer() {
        var items = x.items || [], out = [], i;
        if (path === '/xtvod/find') {
            var tmdb = parseInt(q.tmdb, 10) || 0, k = xtvKey(q.name), y = parseInt(q.year, 10) || 0;
            for (i = 0; i < items.length && out.length < 12; i++) {
                var r = items[i];
                if (tmdb && r.t) { if (r.t === tmdb) { out.push(r); } continue; }
                if (k && r.k === k && (!y || !r.y || Math.abs(r.y - y) <= (type === 'series' ? 0 : 1))) { out.push(r); }
            }
        } else if (q.q) {
            var words = xtvKey(q.q).split(' ').filter(Boolean), first = [], rest = [], whole = words.join(' ');
            for (i = 0; words.length && i < items.length && first.length + rest.length < XTV_FOUND * 3; i++) {
                var t = items[i], all = true;
                for (var w = 0; all && w < words.length; w++) { var at = t.k.indexOf(words[w]); all = at === 0 || (at > 0 && t.k.indexOf(' ' + words[w]) !== -1); }
                if (all) { (t.k.indexOf(whole) === 0 ? first : rest).push(t); }
            }
            out = first.concat(rest).slice(0, XTV_FOUND);
        } else {
            out = x.newest || [];
        }
        var skip = parseInt(q.skip, 10) || 0;
        if (skip > 0) { out = out.slice(skip); }
        send(res, 200, 'application/json', JSON.stringify({ state: x.state, at: x.at, error: x.error || '', items: out.map(xtvOut) }));
    }
    // (its saved list on its way: a moment; the newest row doesn't need it)
    if (x.loading && !(path === '/xtvod/list' && !q.q && x.newest)) { x.waiters.push(answer); return; }
    answer();
}

// ---- Stalker portals (/stalker/list, /stalker/link, /stalker/genres; films and series below) ----
// A Stalker (Ministra) portal, asked as a MAG box asks: its MAC address in a cookie, a MAG
// User-Agent, a session token from a handshake (none of which a web page can send). Its API at
// <address>/portal.php, else /server/load.php (the address's /c/ left out). list: its genres and
// channels (get_all_channels, else get_ordered_list a page at a time, STALKER_PAGES at most; all=1:
// the whole portal, up to STALKER_CHANNELS within STALKER_WHOLE_MS, a failed page tried again after
// each of STALKER_WAITS, the rest then read STALKER_PACE_MS apart; genres=: only those genres, read
// the same way; cut: it stopped short) as an
// M3U playlist, genres as groups, xmltv_id as tvg-id, each channel's link the one in its cmd (often
// a stand-in, http://localhost/ch/123_), kept STALKER_LIST_MS (adding a portal just checked reads it
// once). link: the link to play now (create_link, with the channel's own cmd). A session whose
// token the portal no longer takes is opened again, once. Redirects only on the same server.
var STALKER_UA = 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';
var STALKER_MS = 20000, STALKER_MAX = 16 * 1048576, STALKER_PAGES = 100, STALKER_CHANNELS = 30000, STALKER_LIST_MS = 2 * 60000, STALKER_KEEP = 4;
var STALKER_GENRES = 1000, STALKER_WAITS = [3000, 10000, 30000, 60000, 120000], STALKER_PACE_MS = 1000, STALKER_WHOLE_MS = 17 * 60000;   // (the app waits 20 minutes: what was read gets there)
var _stalker = Object.create(null);   // portal|mac -> { api, base, mac, token, cmds: { link: cmd }, list: { at, m3u, count }, used }
function stalkerKeep(key) {
    var s = _stalker[key];
    if (!s) {
        var keys = Object.keys(_stalker);
        if (keys.length >= STALKER_KEEP) { keys.sort(function (a, b) { return _stalker[a].used - _stalker[b].used; }); delete _stalker[keys[0]]; }
        s = _stalker[key] = { token: '', cmds: {}, list: null };
    }
    s.used = Date.now();
    return s;
}
function stalkerApis(portal) {
    var b = portal.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/(portal|load)\.php$/i, '').replace(/\/(c|server)$/i, '').replace(/\/+$/, '');
    var apis = [b + '/portal.php', b + '/server/load.php'];
    if (!/\/stalker_portal$/i.test(b)) { apis.push(b + '/stalker_portal/server/load.php'); }
    return { base: b, apis: apis };
}
// One GET to the portal: cb(err, js) with its answer's "js"; an answer that isn't JSON (a portal
// that refuses the session says "Authorization failed.") is an error, err.auth when it says so.
function stalkerAsk(s, params, ctl, cb) {
    cb = once(cb);
    var url = s.api + '?' + params + '&JsHttpRequest=1-xml', first = null, done = false;
    try { first = urllib.parse(url); } catch (e) { first = null; }
    var h = { 'User-Agent': STALKER_UA, 'X-User-Agent': 'Model: MAG250; Link: WiFi', 'Accept': '*/*', 'Accept-Encoding': 'gzip',
        'Cookie': 'mac=' + s.mac + '; stb_lang=en; timezone=UTC', 'Referer': s.base + '/c/' };
    if (s.token) { h.Authorization = 'Bearer ' + s.token; }
    var timer = setTimeout(function () { finish(upError('the portal didn\'t answer', 504)); }, STALKER_MS), r = null;
    function finish(err, js) { if (done) { return; } done = true; clearTimeout(timer); if (ctl.abort === abort) { ctl.abort = null; } if (err) { try { if (r) { r.abort(); } } catch (e) {} } cb(err, js); }
    function abort() { finish(upError('stopped', 499)); }
    if (ctl.gone) { finish(upError('stopped', 499)); return; }
    ctl.abort = abort;
    function go(u, hops) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { finish(upError('bad address', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { finish(upError('an address it can\'t reach', 400)); return; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: 'GET', headers: h };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        var chunks = [], size = 0;
        try {
            r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
                if (done) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 4) {
                    resp.resume();
                    var next = urllib.resolve(u, resp.headers.location), np = null;
                    try { np = urllib.parse(next); } catch (e) { np = null; }
                    if (!sameServerRedirect(first, np)) { finish(upError('the portal redirected to another server: not followed (your MAC address stays with it)', 502)); return; }
                    go(next, hops + 1);
                    return;
                }
                resp.on('data', function (c) { if (done) { return; } chunks.push(c); size += c.length; if (size > STALKER_MAX) { finish(upError('too large an answer', 502)); } });
                resp.on('end', function () {
                    if (done) { return; }
                    if (sc !== 200) { finish(upError('HTTP ' + sc, sc === 401 || sc === 403 ? 401 : 502)); return; }
                    decompress(Buffer.concat(chunks, size), resp.headers['content-encoding'], function (e, buf) {
                        if (e) { finish(e); return; }
                        var text = buf.toString('utf8').replace(/^﻿/, ''), j = null;
                        try { j = JSON.parse(text); } catch (e2) { j = null; }
                        if (!j || typeof j !== 'object') {
                            var err = upError('not a Stalker answer' + (text.trim() ? ' (' + text.trim().slice(0, 80) + ')' : ''), 502);
                            err.auth = /authori[sz]ation|unauthori[sz]ed|access denied/i.test(text);
                            finish(err);
                            return;
                        }
                        finish(null, j.js);
                    });
                });
                resp.on('error', function (e) { finish(e); });
            });
            r.on('error', function (e) { finish(upError('couldn\'t reach it (' + (e.code || e.message) + ')', 502)); });
            guardSelf(r, function () { finish(upError('an address it can\'t reach', 400)); });
            r.end();
        } catch (e) { finish(e); }
    }
    go(url, 0);
}
// A MAG box's profile request: its serial number and device id made from the MAC, as other
// players do (some portals check that they're there).
function stalkerProfile(mac) {
    var sn = crypto.createHash('md5').update(mac).digest('hex').toUpperCase().slice(0, 13);
    var id = crypto.createHash('sha256').update(mac).digest('hex').toUpperCase();
    return 'type=stb&action=get_profile&hd=1&ver=' + encodeURIComponent('ImageDescription: 0.2.18-r23-250; PORTAL version: 5.6.2; API Version: JS API version: 343; STB API version: 146') +
        '&num_banks=2&sn=' + sn + '&stb_type=MAG250&client_type=STB&image_version=218&video_out=hdmi&device_id=' + id + '&device_id2=' + id +
        '&signature=&auth_second_step=1&hw_version=1.7-BD-00&not_valid_token=0&api_signature=262&prehash=';
}
// The session: its API found (the first that answers a handshake with a token), its profile asked.
function stalkerOpen(s, portal, mac, ctl, cb) {
    var p = stalkerApis(portal), i = 0, why = null;
    s.base = p.base; s.mac = mac; s.token = '';
    (function next() {
        if (i >= p.apis.length) { cb(why || upError('not a Stalker portal at that address', 502)); return; }
        s.api = p.apis[i++];
        stalkerAsk(s, 'type=stb&action=handshake&token=&prehash=0', ctl, function (err, js) {
            if (ctl.gone) { cb(upError('stopped', 499)); return; }
            if (err || !js || !js.token) { if (!why || /couldn.t reach/.test(why.message)) { why = err || upError('not a Stalker portal at that address', 502); } next(); return; }
            s.token = String(js.token).slice(0, 200);
            stalkerAsk(s, stalkerProfile(mac), ctl, function (e2, prof) {
                if (e2) { s.token = ''; cb(e2); return; }
                s.block = prof && typeof prof === 'object' && prof.block_msg ? String(prof.block_msg).slice(0, 120) : '';
                cb(null, s);
            });
        });
    })();
}
// job(s, done) with the session open; done(err) with err.auth: opened again and job run once more.
function stalkerWith(s, portal, mac, ctl, job, cb) {
    function run(again) {
        job(s, function (err, v) {
            if (err && err.auth && !again && !ctl.gone) { s.token = ''; open(true); return; }
            cb(err, v);
        });
    }
    function open(again) { stalkerOpen(s, portal, mac, ctl, function (err) { if (err) { cb(err); return; } run(again); }); }
    if (s.token && s.api) { run(false); } else { open(false); }
}
function stalkerSlim(c) {   // (a page's channel: what the playlist takes; thousands of them are held meanwhile)
    if (!c || typeof c !== 'object') { return null; }
    return { id: c.id, name: c.name, cmd: c.cmd, cmds: Array.isArray(c.cmds) ? c.cmds.slice(0, 1) : null, logo: c.logo, xmltv_id: c.xmltv_id, number: c.number, tv_genre_id: c.tv_genre_id,
        archive: +c.tv_archive === 1 || +c.enable_tv_archive === 1 || +c.archive === 1, archiveLen: +c.tv_archive_duration || 0 };
}
// picks: the genres to read (their ids), or none: all of them.
function stalkerChannels(s, ctl, whole, picks, cb) {
    stalkerAsk(s, 'type=itv&action=get_genres', ctl, function (e0, genres) {
        if (e0 && e0.auth) { cb(e0); return; }
        var g = {};
        if (Array.isArray(genres)) { genres.forEach(function (x) { if (x && x.id != null && x.title) { g[String(x.id)] = String(x.title); } }); }
        stalkerAsk(s, 'type=itv&action=get_all_channels', ctl, function (e1, js) {
            if (e1 && e1.auth) { cb(e1); return; }
            var all = js && Array.isArray(js.data) ? js.data : Array.isArray(js) ? js : [];
            if (all.length && picks.length) { all = all.filter(function (c) { return c && picks.indexOf(String(c.tv_genre_id)) !== -1; }); cb(null, all.slice(0, STALKER_CHANNELS), g, all.length > STALKER_CHANNELS ? { total: all.length } : null); return; }
            if (all.length) { cb(null, all.slice(0, STALKER_CHANNELS), g, all.length > STALKER_CHANNELS ? { total: all.length } : null); return; }
            var todo = picks.length ? picks : ['*'], at = 0, page = 1, tries = 0, pace = 0, from = 0, known = 0, began = Date.now();
            (function more() {
                stalkerAsk(s, 'type=itv&action=get_ordered_list&genre=' + encodeURIComponent(todo[at]) + '&fav=0&sortby=number&hd=0&p=' + page, ctl, function (e2, o) {
                    if (e2 && (!all.length || (whole && e2.auth))) { cb(e2); return; }   // (whole: a session gone midway read again, once: stalkerWith)
                    var late = whole && Date.now() - began > STALKER_WHOLE_MS;
                    if (e2 && whole && !ctl.gone && !late && tries < STALKER_WAITS.length) { pace = STALKER_PACE_MS; setTimeout(more, STALKER_WAITS[tries++]); return; }
                    tries = 0;
                    var d = !e2 && o && Array.isArray(o.data) ? o.data : [], total = +(o && o.total_items) || 0, room = STALKER_CHANNELS - all.length;
                    d.slice(0, room).forEach(function (c) { var x = stalkerSlim(c); if (x) { if (picks.length) { x.tv_genre_id = todo[at]; } all.push(x); } });
                    if (total) { known = total; }
                    var ended = !d.length || (total && all.length - from >= total), lastOne = at + 1 >= todo.length;   // (this genre's all read; no other to read)
                    var full = all.length >= STALKER_CHANNELS, last = !whole && page >= STALKER_PAGES;
                    if (e2 || full || last || late || (ended && lastOne)) {
                        var cut = e2 || ((!ended || !lastOne) && (full || last || late)) ? { total: picks.length ? 0 : known, why: e2 ? (e2.message || 'failed') : late ? 'it took too long' : '' } : null;
                        cb(null, all, g, cut);
                        return;
                    }
                    if (ended) { at++; page = 1; from = all.length; } else { page++; }
                    if (pace) { setTimeout(more, pace); } else { more(); }
                });
            })();
        });
    });
}
function stalkerM3u(s, list, genres) {
    function clean(v) { return String(v == null ? '' : v).replace(/[\r\n"]+/g, ' ').trim().slice(0, 300); }
    var out = ['#EXTM3U'], cmds = {}, n = 0;
    list.forEach(function (c) {
        if (!c || typeof c !== 'object') { return; }
        var cmd = String(c.cmd || (Array.isArray(c.cmds) && c.cmds[0] && c.cmds[0].url) || ''), m = /(https?:\/\/[^\s"]+)/i.exec(cmd);
        if (!m || m[1].length > 1000) { return; }
        cmds[m[1]] = cmd.slice(0, 2000);
        var logo = clean(c.logo);
        if (logo && !/^https?:\/\//i.test(logo)) { logo = s.base + '/misc/logos/320/' + logo.replace(/^\/+/, ''); }
        // (its recordings: catchup="stalker", the channel's id; tv_archive_duration in hours on most
        // portals, days on a few: up to 31 taken as days)
        var cid = String(c.id == null ? '' : c.id), len = +(c.archiveLen || c.tv_archive_duration) || 0, days = len > 31 ? Math.ceil(len / 24) : len || 3;
        var arch = c.archive === true || +c.archive === 1 || +c.tv_archive === 1 || +c.enable_tv_archive === 1;
        var cu = arch && /^[\w-]{1,40}$/.test(cid) ? ' catchup="stalker" catchup-days="' + Math.min(days, 31) + '" catchup-source="' + cid + '"' : '';
        out.push('#EXTINF:-1' + (c.xmltv_id ? ' tvg-id="' + clean(c.xmltv_id) + '"' : '') + (logo ? ' tvg-logo="' + logo + '"' : '') + (c.number ? ' tvg-chno="' + clean(c.number) + '"' : '') + cu +
            ' group-title="' + clean(genres[String(c.tv_genre_id)] || 'Live TV') + '",' + (clean(c.name).replace(/,/g, ' ·') || 'Channel'));
        out.push(m[1]);
        n++;
    });
    s.cmds = cmds;
    return { m3u: out.join('\n') + '\n', count: n };
}

// ---- A Stalker portal's films and series (/stalker/vod, /stalker/play) ----
// Asked as they're shown, never read whole: cats (a type's categories: films type=vod, series
// type=series, a portal without that module none), list (a category's titles, newest first, or
// those a search finds: STALKER_VOD_TAKE from skip, STALKER_VOD_PAGES of the portal's pages at
// most; a film that's a series, is_series, marked so), seasons (a series' seasons and their
// episodes: a season's cmd and its episodes' numbers, or each episode's own cmd) and play (a film's
// or an episode's link asked now, create_link, and sent there: what's saved to resume stays good).
var STALKER_VOD_TAKE = 42, STALKER_VOD_PAGES = 4, STALKER_VOD_CATS_MS = 10 * 60000, STALKER_SEASONS = 60, STALKER_EPISODES = 500;
// What a portal answered (a list from a position, a search, a series' seasons): kept
// STALKER_VOD_KEEP_MS, the last STALKER_VOD_KEEP a portal, so a row or category shown again isn't
// asked again (a portal may stop answering many quick asks); fresh=1 (Reload) lets it all go.
// &keep=: the app's Stalker films and series setting, in minutes (0: not kept; up to 10).
var STALKER_VOD_KEEP_MS = 10 * 60000, STALKER_VOD_KEEP = 40;
function stalkerKeepMs(q) { var m = /^\d{1,2}$/.test(q.keep || '') ? +q.keep : 10; return Math.min(m, 10) * 60000; }
function stalkerKept(s, key, ms) { var k = s.vodKept && s.vodKept[key]; return k && Date.now() - k.at < Math.min(ms, STALKER_VOD_KEEP_MS) ? k.v : null; }
function stalkerKeepVod(s, key, v) {
    if (!s.vodKept) { s.vodKept = Object.create(null); s.vodOrder = []; }
    if (!s.vodKept[key]) { s.vodOrder.push(key); while (s.vodOrder.length > STALKER_VOD_KEEP) { delete s.vodKept[s.vodOrder.shift()]; } }
    s.vodKept[key] = { at: Date.now(), v: v };
}
function stalkerText(v, n) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n); }
// A channel's recording on a Stalker portal: the program at `start` (seconds) found in the
// portal's guide (get_simple_data_table, that day's pages, then the days either side), its link
// asked for (tv_archive create_link, "auto /media/<program>.mpg", as the portals' own players do).
// cb(err, link): 404 no program then, 403 the portal gave no recording.
var STALKER_ARCHIVE_PAGES = 12;
function stalkerArchiveLink(s, ch, start, ctl, cb) {
    var days = [], best = null;
    [start, start - 86400, start + 86400].forEach(function (t) { var d = new Date(t * 1000).toISOString().slice(0, 10); if (days.indexOf(d) === -1) { days.push(d); } });
    function day(i) { if (i >= days.length) { finish(); return; } page(i, 1); }
    function page(i, p) {
        stalkerAsk(s, 'type=epg&action=get_simple_data_table&ch_id=' + encodeURIComponent(ch) + '&date=' + days[i] + '&p=' + p, ctl, function (err, js) {
            if (err) { cb(err); return; }
            var data = js && Array.isArray(js.data) ? js.data : [];
            data.forEach(function (e) {
                var a = +(e && e.start_timestamp), b = +(e && e.stop_timestamp), d = Math.abs(a - start);
                if (!(a > 0) || e.id == null || !/^[\w-]{1,40}$/.test(String(e.id))) { return; }
                if ((a <= start + 120 && b > start) || d < 120) { if (!best || d < best.d) { best = { id: String(e.id), d: d }; } }
            });
            if (best && best.d < 120) { finish(); return; }
            var total = +(js && js.total_items) || 0, per = +(js && js.max_page_items) || data.length || 1;
            if (data.length && p * per < total && p < STALKER_ARCHIVE_PAGES) { page(i, p + 1); return; }
            day(i + 1);
        });
    }
    function finish() {
        if (!best) { cb(upError('no program at that time in the portal’s guide', 404)); return; }
        stalkerAsk(s, 'type=tv_archive&action=create_link&cmd=' + encodeURIComponent('auto /media/' + best.id + '.mpg') + '&series=&forced_storage=&disable_ad=0&download=0&force_ch_link_check=0', ctl, function (err, js) {
            if (err) { cb(err); return; }
            var m = /(https?:\/\/[^\s"]+)/i.exec(String((js && js.cmd) || ''));
            cb(m ? null : upError('the portal gave no recording', 403), m ? m[1] : null);
        });
    }
    day(0);
}
function stalkerCmdOk(cmd) { return !!cmd && cmd.length <= 2000 && !/[\r\n]/.test(cmd); }
function stalkerVodItem(s, o) {
    if (!o || typeof o !== 'object' || o.id == null) { return null; }
    var id = String(o.id), name = stalkerText(o.name || o.o_name, 200);
    if (!/^[\w-]{1,40}$/.test(id) || !name) { return null; }
    var it = { id: id, name: name }, y = parseInt(o.year, 10), pic = String(o.screenshot_uri || o.cover || ''), r = parseFloat(o.rating_imdb) || parseFloat(o.rating_kinopoisk), t = parseInt(o.time, 10), cmd = String(o.cmd || '');
    if (y > 1880 && y < 2100) { it.year = y; }
    if (/^\//.test(pic)) { var b = urllib.parse(s.base); pic = b.protocol + '//' + b.host + pic; }   // (a picture on the portal's own server)
    if (/^https?:\/\//i.test(pic) && pic.length < 600) { it.pic = pic; }
    if (r > 0 && r <= 10) { it.rating = Math.round(r * 10) / 10; }
    if (stalkerText(o.description, 1)) { it.desc = stalkerText(o.description, 2000); }
    if (stalkerText(o.director, 1)) { it.director = stalkerText(o.director, 200); }
    if (stalkerText(o.actors, 1)) { it.cast = stalkerText(o.actors, 400); }
    if (stalkerText(o.genres_str, 1)) { it.genres = stalkerText(o.genres_str, 200); }
    if (t > 0 && t < 1000) { it.mins = t; }
    if (stalkerCmdOk(cmd)) { it.cmd = cmd; }
    if (+o.is_series === 1 || o.is_series === true) { it.series = true; }
    return it;
}
function stalkerVodCats(s, type, ctl, cb) {
    var kept = s.vodCats && s.vodCats[type];
    if (kept && Date.now() - kept.at < STALKER_VOD_CATS_MS) { cb(null, kept.list); return; }
    stalkerAsk(s, 'type=' + (type === 'movie' ? 'vod' : 'series') + '&action=get_categories', ctl, function (err, js) {
        if (err && (err.auth || type === 'movie')) { cb(err); return; }   // (no series module: no series)
        var list = (Array.isArray(js) ? js : []).filter(function (x) { return x && x.id != null && String(x.id) !== '*' && x.title; }).slice(0, STALKER_GENRES)
            .map(function (x) { return { id: String(x.id).slice(0, 40), title: stalkerText(x.title, 100) }; });
        s.vodCats = s.vodCats || {};
        s.vodCats[type] = { at: Date.now(), list: list };
        cb(null, list);
    });
}
// cb(err, { items, more }): from skip on, in the portal's pages (s.vodSize titles each, learned
// from its first answer: a page asked for that first, once, when skip is past it).
function stalkerVodList(s, type, cat, words, skip, ctl, cb) {
    var params = 'type=' + (type === 'movie' ? 'vod' : 'series') + '&action=get_ordered_list&category=' + encodeURIComponent(cat || '*') + '&genre=*&sortby=added&hd=0&not_ended=0&fav=0' +
        (words ? '&search=' + encodeURIComponent(words) : '');
    function page(p, done) {
        stalkerAsk(s, params + '&p=' + p, ctl, function (err, o) {
            if (err) { done(err); return; }
            var d = o && Array.isArray(o.data) ? o.data : [], total = +(o && o.total_items) || 0;
            if (!s.vodSize && d.length && total > d.length) { s.vodSize = d.length; }
            done(null, d, total);
        });
    }
    function from() {
        var size = s.vodSize || STALKER_VOD_TAKE, p = Math.floor(skip / size) + 1, drop = skip % size, out = [], asked = 0;
        (function more() {
            page(p, function (err, d, total) {
                if (err) { if (out.length) { cb(null, { items: out, more: true }); } else { cb(err); } return; }
                asked++;
                d.slice(drop).forEach(function (o) { var it = stalkerVodItem(s, o); if (it) { out.push(it); } });
                drop = 0;
                var left = d.length && (!total || p * (s.vodSize || d.length) < total);
                if (!left || out.length >= STALKER_VOD_TAKE || asked >= STALKER_VOD_PAGES) { cb(null, { items: out.slice(0, STALKER_VOD_TAKE * 2), more: !!left }); return; }
                p++;
                more();
            });
        })();
    }
    if (skip > 0 && !s.vodSize) {
        page(1, function (err, d) {
            if (err) { cb(err); return; }
            if (s.vodSize) { from(); return; }
            var out = [];   // (one page held all there is)
            d.slice(skip).forEach(function (o) { var it = stalkerVodItem(s, o); if (it) { out.push(it); } });
            cb(null, { items: out, more: false });
        });
        return;
    }
    from();
}
// A series' seasons: { season, name, cmd, eps: [{ n, cmd?, name? }] }. viaVod: a film that's a
// series (is_series), its seasons asked of the films (type=vod).
function stalkerSeasonNo(o, at) {
    var n = parseInt(o.season_number, 10), m = /(\d+)/.exec(String(o.name || ''));
    return n >= 0 ? n : m ? +m[1] : at;
}
function stalkerSeasons(s, id, viaVod, ctl, cb) {
    var base = viaVod ? 'type=vod&action=get_ordered_list&movie_id=' + encodeURIComponent(id) : 'type=series&action=get_ordered_list&movie_id=' + encodeURIComponent(id) + '&season_id=0&episode_id=0';
    var out = [], p = 1;
    function all(params, each, done) {   // (every page of an answer, 10 at most)
        var page = 1, got = 0;
        (function more() {
            stalkerAsk(s, params + '&p=' + page, ctl, function (err, o) {
                if (err) { done(err); return; }
                var d = o && Array.isArray(o.data) ? o.data : [], total = +(o && o.total_items) || 0;
                d.forEach(function (x, i) { each(x, got + i + 1); });
                got += d.length;
                if (d.length && page < 10 && total > got) { page++; more(); } else { done(null); }
            });
        })();
    }
    all(base, function (x, at) {
        if (!x || typeof x !== 'object' || out.length >= STALKER_SEASONS) { return; }
        var cmd = String(x.cmd || ''), eps = Array.isArray(x.series) ? x.series.map(function (n) { return parseInt(n, 10); }).filter(function (n) { return n >= 0; }).slice(0, STALKER_EPISODES) : null;
        out.push({ season: stalkerSeasonNo(x, at), name: stalkerText(x.name, 100), cmd: stalkerCmdOk(cmd) ? cmd : '', id: String(x.id == null ? '' : x.id).slice(0, 60), eps: eps ? eps.map(function (n) { return { n: n }; }) : null });
    }, function (err) {
        if (err && !out.length) { cb(err); return; }
        (function next(i) {   // (seasons that don't list their episodes: asked for them, each with its own cmd)
            while (i < out.length && out[i].eps) { i++; }
            if (i >= out.length || viaVod) { cb(null, out.filter(function (x) { return x.eps && x.eps.length; }).map(function (x) { delete x.id; return x; })); return; }
            var se = out[i];
            se.eps = [];
            all('type=series&action=get_ordered_list&movie_id=' + encodeURIComponent(id) + '&season_id=' + encodeURIComponent(se.id) + '&episode_id=0', function (e, at) {
                var cmd = String((e && e.cmd) || '');
                if (!e || !stalkerCmdOk(cmd) || se.eps.length >= STALKER_EPISODES) { return; }
                var n = parseInt(e.series_number, 10), m = /(\d+)/.exec(String(e.name || ''));
                se.eps.push({ n: n >= 0 ? n : m ? +m[1] : at, cmd: cmd, name: stalkerText(e.name, 120) });
            }, function () { next(i + 1); });
        })(0);
    });
}
// A film's or an episode's link to play now: cmd (an episode of a season's cmd: ep, its number).
function stalkerVodLink(s, cmd, ep, ctl, cb) {
    stalkerAsk(s, 'type=vod&action=create_link&cmd=' + encodeURIComponent(cmd) + '&series=' + (ep >= 0 ? ep : '') + '&forced_storage=undefined&disable_ad=0&download=0&force_ch_link_check=0', ctl, function (err, js) {
        if (err) { cb(err); return; }
        var m = /(https?:\/\/[^\s"]+)/i.exec(String((js && js.cmd) || ''));
        cb(m ? null : upError('the portal gave no link for this title', 502), m ? m[1] : null);
    });
}
function stalkerControl(req, res, path, query, leaving) {
    if (!entryAllowed(req, query) && !(path === '/stalker/play' && hasTicket(query))) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }   // (play: the player asks, without the header)
    var q = {};
    (query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    var portal = String(q.portal || '').trim(), mac = String(q.mac || '').toUpperCase();
    if (!/^https?:\/\/[^\s]+$/i.test(portal) || portal.length > 500) { send(res, 400, 'text/plain', 'bad address'); return; }
    if (!/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/.test(mac)) { send(res, 400, 'text/plain', 'bad MAC address'); return; }
    var key = portal + '|' + mac, s = stalkerKeep(key), ctl = { gone: false, abort: null };
    leaving.push(function () { ctl.gone = true; if (ctl.abort) { ctl.abort(); } });
    function json(o) { send(res, 200, 'application/json', JSON.stringify(o)); }
    if (path === '/stalker/link') {
        var u = String(q.u || '');
        if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
        stalkerWith(s, portal, mac, ctl, function (ss, done) {
            var cmd = ss.cmds[u] || 'ffmpeg ' + u;   // (a session opened after a restart: as most portals write it)
            stalkerAsk(ss, 'type=itv&action=create_link&cmd=' + encodeURIComponent(cmd) + '&series=&forced_storage=0&disable_ad=0&download=0&force_ch_link_check=0', ctl, function (err, js) {
                if (err) { done(err); return; }
                var m = /(https?:\/\/[^\s"]+)/i.exec(String((js && js.cmd) || ''));
                done(m ? null : upError('the portal gave no link for this channel', 502), m ? m[1] : null);
            });
        }, function (err, link) { json(err ? { why: err.message || 'failed' } : { url: link }); });
        return;
    }
    if (path === '/stalker/archive') {   // (a channel's recording: its program found in the portal's guide, its link asked now, and sent there)
        var ach = String(q.ch || ''), ast = parseInt(q.start, 10);
        if (!/^[\w-]{1,40}$/.test(ach) || !(ast > 0)) { send(res, 400, 'text/plain', 'bad program'); return; }
        stalkerWith(s, portal, mac, ctl, function (ss, done) { stalkerArchiveLink(ss, ach, ast, ctl, done); }, function (err, link) {
            if (err) { log('Stalker: no recording (' + (err.message || 'failed') + ')'); send(res, err.status === 404 ? 404 : 403, 'text/plain', err.message || 'failed'); return; }
            res.writeHead(302, { 'Location': link, 'Cache-Control': 'no-store' });
            res.end();
        });
        return;
    }
    if (path === '/stalker/play') {   // (a film's or episode's link: asked now, and sent there)
        var cmd = String(q.cmd || ''), ep = /^\d{1,4}$/.test(q.ep || '') ? +q.ep : -1;
        if (!stalkerCmdOk(cmd)) { send(res, 400, 'text/plain', 'bad title'); return; }
        stalkerWith(s, portal, mac, ctl, function (ss, done) { stalkerVodLink(ss, cmd, ep, ctl, done); }, function (err, link) {
            if (err) { log('Stalker: no link for a title (' + (err.message || 'failed') + ')'); send(res, 502, 'text/plain', err.message || 'failed'); return; }
            res.writeHead(302, { 'Location': link, 'Cache-Control': 'no-store' });
            res.end();
        });
        return;
    }
    if (path === '/stalker/vod') {
        var type = q.type === 'series' ? 'series' : 'movie', what = String(q.do || '');
        if (q.fresh === '1') { s.vodCats = null; s.vodKept = null; s.vodOrder = null; }   // (Reload: all of it read again)
        var vkey = what === 'list' || what === 'seasons' ? [what, type, q.cat || '*', String(q.q || '').trim().slice(0, 120), parseInt(q.skip, 10) || 0, q.id || '', q.via || ''].join('|') : '';
        var keepMs = stalkerKeepMs(q);
        if (!keepMs) { vkey = ''; }   // (not kept: asked each time)
        var kept = vkey && stalkerKept(s, vkey, keepMs);
        if (kept) { json(kept); return; }
        stalkerWith(s, portal, mac, ctl, function (ss, done) {
            if (what === 'cats') { stalkerVodCats(ss, type, ctl, function (err, list) { done(err, { cats: list }); }); return; }
            if (what === 'list') {
                var cat = /^[\w.-]{1,40}$/.test(q.cat || '') ? q.cat : '*', words = String(q.q || '').trim().slice(0, 120), skip = Math.min(parseInt(q.skip, 10) || 0, 100000);
                stalkerVodList(ss, type, cat, words, skip, ctl, done);
                return;
            }
            if (what === 'seasons' && /^[\w-]{1,40}$/.test(q.id || '')) { stalkerSeasons(ss, q.id, q.via === 'vod', ctl, function (err, l) { done(err, { seasons: l }); }); return; }
            done(upError('bad request', 400));
        }, function (err, r) {
            if (!err && vkey) { stalkerKeepVod(s, vkey, r); }   // (an error isn't kept: asked again next time)
            json(err ? { why: err.message || 'failed' } : r);
        });
        return;
    }
    if (path === '/stalker/genres') {
        stalkerWith(s, portal, mac, ctl, function (ss, done) { stalkerAsk(ss, 'type=itv&action=get_genres', ctl, done); }, function (err, js) {
            if (err) { json({ why: err.message || 'failed' }); return; }
            json({ genres: (Array.isArray(js) ? js : []).filter(function (x) { return x && x.id != null && x.id !== '*' && x.title; }).slice(0, STALKER_GENRES).map(function (x) { return { id: String(x.id).slice(0, 40), title: String(x.title).slice(0, 100) }; }) });
        });
        return;
    }
    var picks = String(q.genres || '').split(',').filter(function (x) { return /^[\w.-]{1,40}$/.test(x); }).slice(0, STALKER_GENRES), wanted = picks.join(',');
    var whole = q.all === '1', sock = req.socket;
    if (whole && sock && sock.setTimeout) {   // (a read of many minutes: Node's two idle minutes would end it)
        sock.setTimeout(0);
        if (res.on) { res.on('finish', function () { sock.setTimeout(120000); }); }
    }
    function listed(l) { var o = { m3u: l.m3u, count: l.count }; if (l.cut) { o.cut = l.cut; } return o; }
    if (s.list && Date.now() - s.list.at < STALKER_LIST_MS && s.list.genres === wanted && (s.list.whole || !whole)) { json(listed(s.list)); return; }
    stalkerWith(s, portal, mac, ctl, function (ss, done) {
        stalkerChannels(ss, ctl, whole, picks, function (err, list, genres, cut) {
            var m = err ? null : stalkerM3u(ss, list, genres);
            if (m && cut) { m.cut = cut; }
            done(err, m);
        });
    }, function (err, r) {
        if (err) {
            var refused = err.auth || err.status === 401 || /^not a Stalker answer/.test(err.message || '') && !!s.token;
            json(refused ? { refused: true, why: s.block || 'the portal refused that MAC address' } : { unreachable: true, why: err.message || 'failed' });
            return;
        }
        if (!r.count) { json({ refused: true, why: s.block || (picks.length ? 'the portal listed no channels in the groups you chose' : 'the portal listed no channels for that MAC address') }); return; }
        s.list = { at: Date.now(), m3u: r.m3u, count: r.count, cut: r.cut || null, whole: whole, genres: wanted };
        json(listed(s.list));
    });
}

// ---- A DRM channel's license (/drm/license) ----
// A Widevine channel's license request, posted to the license server its playlist names, with the
// playlist's headers for it (a web page can't send a User-Agent, a Cookie…, and some servers refuse
// its origin), its answer sent back in base64. The player hands over the request and installs the
// answer (see js/player-core.js, drmSetup). POSTed: { u: the license server, h: { name: value },
// c: the request, base64, b64: the answer is base64 already }; the token, or the guide ticket.
var DRM_BODY_MAX = 65536, DRM_MS = 15000, DRM_MAX = 1048576;
var DRM_NOT = /^(host|content-length|connection|transfer-encoding|keep-alive|upgrade|te|trailer|proxy-.*)$/i;
function drmControl(req, res, query, body, leaving) {
    if (!entryAllowed(req, query) && !hasTicket(query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var o = null;
    try { o = JSON.parse(body); } catch (e) { o = null; }
    function json(x) { send(res, 200, 'application/json', JSON.stringify(x)); }
    var u = o && typeof o.u === 'string' ? o.u : '', c = o && typeof o.c === 'string' ? o.c : '', pu = null;
    try { pu = urllib.parse(u); } catch (e) { pu = null; }
    if (!pu || (pu.protocol !== 'http:' && pu.protocol !== 'https:') || u.length > 2000 || !dlHostOk(pu.hostname)) { json({ why: 'not a license server StremioK can reach' }); return; }
    if (!c || !/^[A-Za-z0-9+\/=]+$/.test(c)) { json({ why: 'no license request' }); return; }
    var data = HAS_BUFFER_FROM ? Buffer.from(c, 'base64') : new Buffer(c, 'base64'), h = { 'Content-Type': 'application/octet-stream', 'User-Agent': TV_UA, 'Accept': '*/*' };
    Object.keys((o.h && typeof o.h === 'object') ? o.h : {}).slice(0, 16).forEach(function (k) {
        var v = o.h[k];
        if (/^[A-Za-z0-9-]{1,40}$/.test(k) && !DRM_NOT.test(k) && typeof v === 'string' && v.length <= 1000 && !/[\r\n]/.test(v)) { h[k] = v; }
    });
    h['Content-Length'] = data.length;
    var done = false, r = null, chunks = [], size = 0;
    var timer = setTimeout(function () { finish({ why: 'the license server didn\'t answer' }); }, DRM_MS);
    function finish(x) { if (done) { return; } done = true; clearTimeout(timer); try { if (x.why && r) { r.abort(); } } catch (e) {} if (x.why) { log('DRM: no license (' + x.why + ')'); } json(x); }
    leaving.push(function () { done = true; clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} });
    var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: 'POST', headers: h };
    if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
    try {
        r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
            var sc = resp.statusCode;
            resp.on('data', function (b) { if (done) { return; } chunks.push(b); size += b.length; if (size > DRM_MAX) { finish({ why: 'too large an answer' }); } });
            resp.on('end', function () {
                if (done) { return; }
                var all = Buffer.concat(chunks, size);
                if (sc !== 200) { finish({ why: 'HTTP ' + sc + (all.length && all.length < 200 ? ': ' + all.toString('utf8').replace(/\s+/g, ' ').trim().slice(0, 120) : '') }); return; }
                if (!all.length) { finish({ why: 'an empty answer' }); return; }
                finish({ license: o.b64 ? all.toString('utf8').trim() : all.toString('base64') });
            });
            resp.on('error', function (e) { finish({ why: e.message || 'failed' }); });
        });
        r.on('error', function (e) { finish({ why: 'couldn\'t reach it (' + (e.code || e.message) + ')' }); });
        guardSelf(r, function () { finish({ why: 'an address it can\'t reach' }); });
        r.end(data);
    } catch (e) { finish({ why: e.message || 'failed' }); }
}

// ---- Download client (/dlc/ask) ----
// A torrent source sent to the user's qBittorrent or Transmission (Settings › Content › Download
// client, a source's menu: Send to …), as a magnet link; the client downloads it to its own
// folders. Here rather than in the app: qBittorrent refuses another site's requests unless they
// carry its own address as Referer and Origin (a page can't set them), Transmission wants its
// session id (a 409 first), and neither answers a page's cross-origin requests. The sign-in comes
// with each request (in the body, never a link) and isn't kept here. The client's address: any
// but the TV's own; its redirects aren't followed (the password stays with it).
// What the user can fix is answered 200 { why }; done, { ok: true, text }.
var DLC_BODY_MAX = 16384, DLC_MS = 15000, DLC_MAX = 262144;
function dlcReq(method, url, h, data, cb) {
    cb = once(cb);
    var pu = null, r = null, done = false;
    try { pu = urllib.parse(url); } catch (e) { pu = null; }
    if (!pu || (pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { cb(new Error('an address it can\'t reach')); return noop; }
    var timer = setTimeout(function () { finish(new Error('it didn\'t answer')); }, DLC_MS);
    function finish(err, resp, text) { if (done) { return; } done = true; clearTimeout(timer); try { if (err && r) { r.abort(); } } catch (e) {} cb(err, resp, text); }
    h['User-Agent'] = 'StremioK';
    if (data) { data = toBuffer(data); h['Content-Length'] = data.length; }
    var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, method: method, headers: h };
    if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
    try {
        r = (pu.protocol === 'https:' ? https : http).request(opts, function (resp) {
            var chunks = [], size = 0;
            resp.on('data', function (b) { if (done) { return; } chunks.push(b); size += b.length; if (size > DLC_MAX) { finish(new Error('too large an answer')); } });
            resp.on('end', function () { finish(null, resp, Buffer.concat(chunks, size).toString('utf8')); });
            resp.on('error', function (e) { finish(e); });
        });
        r.on('error', function (e) { finish(new Error('couldn\'t reach it (' + (e.code || e.message) + ')')); });
        guardSelf(r, function () { finish(new Error('an address it can\'t reach')); });
        r.end(data || undefined);
    } catch (e) { finish(e); }
    return function () { if (!done) { done = true; clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} } };
}
function dlcShort(t) { return String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); }
// qBittorrent's Web API (v2): signed in (its cookie; without a password set or from an address it
// lets in, the cookie may not come: asked without), then its version or the magnet added.
function dlcQbit(o, json, leaving) {
    var base = o.u, h0 = { 'Referer': base + '/', 'Origin': base };
    function hs(more) { var h = { 'Referer': h0.Referer, 'Origin': h0.Origin }; Object.keys(more || {}).forEach(function (k) { h[k] = more[k]; }); return h; }
    var login = 'username=' + encodeURIComponent(o.user) + '&password=' + encodeURIComponent(o.pass);
    leaving.push(dlcReq('POST', base + '/api/v2/auth/login', hs({ 'Content-Type': 'application/x-www-form-urlencoded' }), login, function (err, resp, text) {
        if (err) { json({ why: err.message }); return; }
        if (resp.statusCode === 403) { json({ why: 'qBittorrent refused StremioK (too many failed sign-ins: it bans the address for a while)' }); return; }
        if (resp.statusCode === 404) { json({ why: 'not a qBittorrent Web UI (HTTP 404)' }); return; }
        if (resp.statusCode < 200 || resp.statusCode > 299) { json({ why: 'HTTP ' + resp.statusCode + (text ? ': ' + dlcShort(text) : '') }); return; }   // (5.x: 204 when signed in, "Ok." before)
        if (/^\s*Fails\.?\s*$/i.test(text)) { json({ why: 'qBittorrent refused the user name or password' }); return; }
        var cookie = [].concat(resp.headers['set-cookie'] || []).map(function (c) { return String(c).split(';')[0].trim(); }).filter(function (c) { return /^[^=\s]+=/.test(c); }).join('; ');
        var h = cookie ? { 'Cookie': cookie } : {};
        if (o.do === 'test') {
            leaving.push(dlcReq('GET', base + '/api/v2/app/version', hs(h), null, function (err2, r2, t2) {
                if (err2) { json({ why: err2.message }); return; }
                if (r2.statusCode === 403) { json({ why: 'qBittorrent refused the user name or password' }); return; }
                if (r2.statusCode < 200 || r2.statusCode > 299) { json({ why: 'HTTP ' + r2.statusCode }); return; }
                json({ ok: true, text: 'qBittorrent ' + dlcShort(t2).slice(0, 30) });
            }));
            return;
        }
        var bound = 'StremioK' + crypto.randomBytes(12).toString('hex'), body = '';
        function part(name, v) { body += '--' + bound + '\r\nContent-Disposition: form-data; name="' + name + '"\r\n\r\n' + v + '\r\n'; }
        part('urls', o.magnet);
        if (o.cat) { part('category', o.cat); }
        body += '--' + bound + '--\r\n';
        leaving.push(dlcReq('POST', base + '/api/v2/torrents/add', hs(Object.assign({ 'Content-Type': 'multipart/form-data; boundary=' + bound }, h)), body, function (err3, r3, t3) {
            if (err3) { json({ why: err3.message }); return; }
            if (r3.statusCode === 403) { json({ why: 'qBittorrent refused the user name or password' }); return; }
            if (r3.statusCode === 409) { json({ why: 'qBittorrent already has this torrent' }); return; }
            var ok3 = r3.statusCode >= 200 && r3.statusCode <= 299, j3 = null;
            try { j3 = /^\s*\{/.test(t3) ? JSON.parse(t3) : null; } catch (e) { j3 = null; }   // (5.x: { success_count, failure_count, pending_count }, "Ok." before)
            if (ok3 && j3 && +j3.success_count === 0 && +j3.pending_count === 0 && +j3.failure_count > 0) { json({ why: 'qBittorrent didn\'t add it (already there, or not a torrent it takes)' }); return; }
            if (!ok3 || /^\s*Fails\.?\s*$/i.test(t3)) { json({ why: 'qBittorrent didn\'t add it' + (!ok3 ? ' (HTTP ' + r3.statusCode + ')' : ' (already there, or not a torrent it takes)') }); return; }
            json({ ok: true, text: 'added' });
        }));
    }));
}
// Transmission's RPC: its session id first (a 409 gives it), the sign-in as Basic.
function dlcTrans(o, json, leaving) {
    var url = /\/rpc$/.test(o.u) ? o.u : o.u.replace(/\/transmission(\/web)?$/, '') + '/transmission/rpc';
    var ask = o.do === 'test' ? { method: 'session-get', arguments: { fields: ['version'] } }
        : { method: 'torrent-add', arguments: o.dir ? { filename: o.magnet, 'download-dir': o.dir } : { filename: o.magnet } };
    function go(sid, tries) {
        var h = { 'Content-Type': 'application/json' };
        if (o.user || o.pass) { h.Authorization = 'Basic ' + toBuffer(o.user + ':' + o.pass).toString('base64'); }
        if (sid) { h['X-Transmission-Session-Id'] = sid; }
        leaving.push(dlcReq('POST', url, h, JSON.stringify(ask), function (err, resp, text) {
            if (err) { json({ why: err.message }); return; }
            var sc = resp.statusCode, id = String(resp.headers['x-transmission-session-id'] || '');
            if (sc === 409 && id && tries < 2 && /^[\x21-\x7e]{1,200}$/.test(id)) { go(id, tries + 1); return; }
            if (sc === 401) { json({ why: 'Transmission refused the user name or password' }); return; }
            if (sc === 403) { json({ why: 'Transmission refused StremioK’s address (its RPC whitelist: add the TV’s address there)' }); return; }
            if (sc === 404) { json({ why: 'not a Transmission RPC address (HTTP 404)' }); return; }
            if (sc !== 200) { json({ why: 'HTTP ' + sc }); return; }
            var j = null;
            try { j = JSON.parse(text); } catch (e) { j = null; }
            if (!j || typeof j.result !== 'string') { json({ why: 'not a Transmission answer' }); return; }
            if (j.result !== 'success') { json({ why: 'Transmission: ' + dlcShort(j.result) }); return; }
            var a = j.arguments || {};
            if (o.do === 'test') { json({ ok: true, text: 'Transmission ' + dlcShort(a.version).slice(0, 30) }); return; }
            json({ ok: true, text: a['torrent-duplicate'] ? 'already there' : 'added' });
        }));
    }
    go('', 0);
}
function dlcControl(req, res, query, body, leaving) {
    if (!entryAllowed(req, query) && !hasTicket(query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var o = null;
    try { o = JSON.parse(body); } catch (e) { o = null; }
    function json(x) { if (!res.headersSent) { send(res, 200, 'application/json', JSON.stringify(x)); } }
    function str(v, max) { return typeof v === 'string' && v.length <= max && !/[\r\n\0]/.test(v) ? v : null; }
    if (!o || typeof o !== 'object') { send(res, 400, 'text/plain', 'bad request'); return; }
    var u = str(o.u, 500), user = str(o.user || '', 200), pass = str(o.pass || '', 200), cat = str(o.cat || '', 100), dir = str(o.dir || '', 500), magnet = str(o.magnet || '', 8000);
    u = u ? u.trim().replace(/\/+$/, '') : '';
    if (!/^https?:\/\/[^\s\/?#]+(\/[^\s?#]*)?$/i.test(u)) { json({ why: 'not an address StremioK can use' }); return; }
    if (user === null || pass === null || cat === null || dir === null) { send(res, 400, 'text/plain', 'bad request'); return; }
    if (o.do !== 'test' && o.do !== 'add') { send(res, 400, 'text/plain', 'bad request'); return; }
    if (o.do === 'add' && !(magnet && /^magnet:\?xt=urn:btih:[0-9a-f]{40}(&[^\s]*)?$/i.test(magnet))) { send(res, 400, 'text/plain', 'not a magnet link'); return; }
    var x = { u: u, user: user, pass: pass, cat: cat.trim(), dir: dir.trim(), magnet: magnet, do: o.do };
    if (o.kind === 'qbit') { dlcQbit(x, json, leaving); }
    else if (o.kind === 'trans') { dlcTrans(x, json, leaving); }
    else { send(res, 400, 'text/plain', 'bad request'); }
}

// ---- TV guide (/epg/load, /epg/get) ----
// A playlist's XMLTV guide, read for StremioK's channels only. The app sends their keys (epgKey:
// "i:" and a tvg-id, "n:" and a name without capitals, accents, spaces or HD / FHD / 4K tags) as
// a bitset (k: base64url; a key's FNV-1a hash picks its bit), and a guide's channel is kept when
// its id or one of its names is in it (a few others may slip through: harmless). Downloaded
// (gzipped or not) up to EPG_MAX, read a piece at a time up to EPG_XML_MAX unpacked, within
// EPG_MS (past a limit: what was read, "partial"); programs from EPG_BEFORE ago to EPG_AFTER
// ahead, EPG_PER a channel, EPG_TOTAL in all (shared: past it, each channel's cut to its share,
// down to EPG_PER_MIN, before later ones are dropped). One guide read at a time, EPG_GUIDES kept. On the
// sideloaded app saved in its folder (epg-<hash>.json), read again after EPG_FRESH_MS; under
// TizenBrew (no folder) kept in memory. While a guide is read again, the last one still answers.
// (2.4.6, after ediziks' fork, #29: bigger guides read whole, matched by country, extra guides)
var EPG_MAX = 200 * 1048576, EPG_XML_MAX = 400 * 1048576, EPG_MS = 5 * 60000, EPG_BEFORE = 2 * 3600, EPG_AFTER = 30 * 3600;
var EPG_GET_BYTES = 2 * 1048576, EPG_BODY_MAX = 262144, EPG_FORMAT = 4, EPG_ASK_KEYS = 2000, EPG_K_MAX = 180000;   // (an /epg/get answer; a POST's body: the channels' keys; their bitset, base64: js/epg.js's bitsFor, 1,048,576 bits at most)
var EPG_PER = 150, EPG_PER_MIN = 4, EPG_TOTAL = 120000, EPG_TITLE = 120, EPG_DESC = 200, EPG_GUIDES = 4, EPG_FRESH_MS = 6 * 3600000, EPG_RETRY_MS = 10 * 60000;
var _epg = Object.create(null), _epgQueue = [], _epgBusy = false;
var EPG_ACCENTS = { 'á': 'a', 'à': 'a', 'â': 'a', 'ä': 'a', 'ã': 'a', 'å': 'a', 'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e', 'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
    'ó': 'o', 'ò': 'o', 'ô': 'o', 'ö': 'o', 'õ': 'o', 'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ñ': 'n', 'ç': 'c' };
// A channel's key (the same as js/epg.js's EPG.key, see there): a tvg-id ("i:", iptv-org's feed
// after an @ left out) or a name ("n:", no capitals, accents, spaces, "TV" or HD tags), a country
// (".tr", " MX" at the end, "TR:" / "|UK|" at the start) kept apart after a dot. A guide's
// channel answers with it in its country and without one (epgGuideKeys).
var EPG_COUNTRY = { ar: 'ar', arg: 'ar', mx: 'mx', mex: 'mx', us: 'us', usa: 'us', uk: 'uk', gb: 'uk', gbr: 'uk', eng: 'uk', es: 'es', esp: 'es', br: 'br', cl: 'cl', co: 'co', pe: 'pe',
    uy: 'uy', py: 'py', ve: 've', ec: 'ec', bo: 'bo', ca: 'ca', fr: 'fr', fra: 'fr', de: 'de', ger: 'de', deu: 'de', it: 'it', ita: 'it', pt: 'pt', por: 'pt',
    tr: 'tr', tur: 'tr', nl: 'nl', ned: 'nl', nld: 'nl', be: 'be', bel: 'be', pl: 'pl', pol: 'pl', at: 'at', aut: 'at', ch: 'ch', se: 'se', swe: 'se',
    no: 'no', dk: 'dk', fi: 'fi', gr: 'gr', gre: 'gr', ro: 'ro', hu: 'hu', cz: 'cz', sk: 'sk', ru: 'ru', rus: 'ru', ua: 'ua', 'in': 'in', au: 'au', aus: 'au',
    ie: 'ie', irl: 'ie', al: 'al', rs: 'rs', hr: 'hr', ba: 'ba', bg: 'bg', si: 'si', il: 'il', ae: 'ae', sa: 'sa', eg: 'eg', ma: 'ma', za: 'za', nz: 'nz', ir: 'ir', irn: 'ir', pk: 'pk', pak: 'pk', bd: 'bd', cn: 'cn', chn: 'cn', 'do': 'do', afg: 'af', sw: 'se', jp: 'jp', kr: 'kr', ph: 'ph', th: 'th', vn: 'vn', my: 'my',
    id: 'id', lk: 'lk', np: 'np', qa: 'qa', kw: 'kw', iq: 'iq', jo: 'jo', lb: 'lb', sy: 'sy', ps: 'ps', om: 'om', bh: 'bh', ye: 'ye', tn: 'tn', dz: 'dz', ly: 'ly',
    ng: 'ng', gh: 'gh', ke: 'ke', mk: 'mk', me: 'me', xk: 'xk', lt: 'lt', lv: 'lv', ee: 'ee', is: 'is', lu: 'lu', cy: 'cy', mt: 'mt', cr: 'cr', gt: 'gt', hn: 'hn',
    sv: 'sv', ni: 'ni', pa: 'pa', pr: 'pr', jm: 'jm', tt: 'tt', cu: 'cu' };
var EPG_SUFFIX_SKIP = { 'in': 1, at: 1, no: 1, be: 1, ba: 1, ma: 1, sa: 1, si: 1, por: 1, aus: 1, 'do': 1, is: 1, me: 1, my: 1, id: 1, pa: 1, pr: 1, sv: 1, ni: 1, om: 1, cu: 1, ke: 1, ye: 1, ps: 1, tt: 1, gt: 1, cr: 1, lb: 1, jo: 1, np: 1, sw: 1 }, EPG_NOT_CC = { hd: 1, sd: 1, tv: 1, fm: 1, hq: 1 };
var EPG_PREFIX = /^[\s|\[(│┃]*([a-z]{2,3})(?:\s*[:|\])│┃]+|\s+-+)\s*/;
function epgParts(kind, s) {
    var t = String(s || '').toLowerCase().replace(/[áàâäãåéèêëíìîïóòôöõúùûüñç]/g, function (c) { return EPG_ACCENTS[c]; }).trim(), cc = '', m;
    if (kind === 'i') { t = t.replace(/@.*$/, ''); }
    if (kind === 'n' && (m = EPG_PREFIX.exec(t)) && EPG_COUNTRY[m[1]] && t.length > m[0].length) { cc = EPG_COUNTRY[m[1]]; t = t.slice(m[0].length); }
    if ((m = /\.([a-z]{2})$/.exec(t)) && !EPG_NOT_CC[m[1]]) { cc = cc || EPG_COUNTRY[m[1]] || m[1]; t = t.slice(0, -3); }
    else if (kind === 'n' && (m = /[\s_-]+([a-z]{2,3})$/.exec(t)) && EPG_COUNTRY[m[1]] && !EPG_SUFFIX_SKIP[m[1]] && t.length > m[0].length) { cc = cc || EPG_COUNTRY[m[1]]; t = t.slice(0, -m[0].length); }
    if (kind === 'n') { t = t.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\b(hd|fhd|uhd|sd|hq|4k|8k|hevc|h265|1080p?|720p?|tv)\b/g, ' '); }
    t = t.replace(/[^a-z0-9]+/g, '');
    if (kind === 'n' && t.length > 4) { t = t.replace(/tv$/, ''); }
    return { base: t.slice(0, 60), cc: cc };
}
function epgKey(kind, s) { var p = epgParts(kind, s); return p.base ? kind + ':' + p.base + (p.cc ? '.' + p.cc : '') : ''; }
// A guide's channel's keys (the same as js/epg.js's EPG.guideKeys): its id and display names,
// each without a country and in the channel's (its id's, else a name's; ".~" when neither says).
// Guides' other name forms (2.4.4.7, Settings › Content › IPTV › TV guide names: "loose", the
// guide link's "#names=loose"): a name in gatotv's form, as epgshare01's Latin American guides
// have it, also read as a playlist names it ("Canal Telefé (Argentina)" as "Telefé", "Canal 13
// de Argentina (El Trece)" as "El Trece", "Canal 2 de México (Canal Las Estrellas - XEW)" as
// "Las Estrellas"); a country in brackets is the channel's (EPG_PLACE: AR1 marks "Canal ESPN 2
// (Bolivia)" .ar too), a region ("Latinoamérica") none.
var EPG_PLACE = { argentina: 'ar', colombia: 'co', bolivia: 'bo', paraguay: 'py', chile: 'cl', uruguay: 'uy', peru: 'pe', mexico: 'mx', espana: 'es', spain: 'es', brasil: 'br', brazil: 'br',
    venezuela: 've', ecuador: 'ec', usa: 'us', eeuu: 'us', 'estados unidos': 'us', 'united states': 'us', 'united kingdom': 'uk', england: 'uk', turkey: 'tr', turkiye: 'tr', germany: 'de',
    deutschland: 'de', france: 'fr', italy: 'it', italia: 'it', portugal: 'pt', canada: 'ca', 'costa rica': 'cr', guatemala: 'gt', honduras: 'hn', 'el salvador': 'sv', nicaragua: 'ni',
    panama: 'pa', 'puerto rico': 'pr', 'republica dominicana': 'do', cuba: 'cu', latinoamerica: '', latam: '', internacional: '', international: '' };
function epgPlace(s) {
    var k = String(s || '').toLowerCase().replace(/[áàâäãåéèêëíìîïóòôöõúùûüñç]/g, function (c) { return EPG_ACCENTS[c]; }).replace(/[^a-z ]+/g, '').replace(/\s+/g, ' ').trim();
    return Object.prototype.hasOwnProperty.call(EPG_PLACE, k) ? EPG_PLACE[k] : null;
}
function epgNameForms(n) {
    var out = [String(n || '')], cc = '', m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(out[0]);
    if (m) { var pl = epgPlace(m[2]); if (pl === null) { out.push(m[2].split(/\s+-\s+/)[0]); } else { cc = pl; } }
    out.slice().forEach(function (x) { var c = /^\s*canal\s+(.*[A-Za-zÀ-ɏ].*)$/i.exec(x); if (c) { out.push(c[1]); } });
    return { forms: out, cc: cc };
}
function epgGuideKeys(id, names, loose) {
    var all = [], place = '';
    (names || []).forEach(function (n) { if (!loose) { all.push(n); return; } var f = epgNameForms(n); if (f.cc && !place) { place = f.cc; } f.forms.forEach(function (x) { all.push(x); }); });
    var ip = epgParts('i', id), np = all.map(function (n) { return epgParts('n', n); }), cc = place || ip.cc, out = [];
    np.forEach(function (q) { if (!cc && q.cc) { cc = q.cc; } });
    function add(kind, q) { if (q.base) { out.push(kind + ':' + q.base, kind + ':' + q.base + '.' + (cc || '~')); } }
    add('i', ip);
    np.forEach(function (q) { add('n', q); });
    return { keys: out, cc: cc };
}
function epgHash(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return h;
}
function epgHas(bits, key) {
    if (!bits || !bits.length || !key) { return false; }
    var n = bits.length * 8, i = epgHash(key) % n, j = epgHash('~' + key) % n;   // (two bits a key: js/epg.js's bitsFor)
    return !!(bits[i >> 3] & (1 << (i & 7))) && !!(bits[j >> 3] & (1 << (j & 7)));
}
function epgBits(k) {   // base64url -> bytes
    var b64 = String(k || '').replace(/-/g, '+').replace(/_/g, '/');
    try { return HAS_BUFFER_FROM ? Buffer.from(b64, 'base64') : new Buffer(b64, 'base64'); } catch (e) { return null; }
}
function epgTime(s) {   // "20261021203000 -0300" -> seconds
    var m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(String(s || '').trim());
    if (!m) { return 0; }
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 1000;
    if (m[7]) { t -= (m[7].charAt(0) === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 3600 + +m[7].slice(3, 5) * 60); }
    return Math.floor(t);
}
function epgText(s) {   // an element's text, or an attribute's: entities read, white space folded
    return noTags(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (all, e) {
        var l = e.toLowerCase();
        if (l.charAt(0) !== '#') { return { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }[l]; }
        var n = l.charAt(1) === 'x' ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
        if (!(n > 0 && n < 0x110000)) { return ''; }
        if (n < 0x10000) { return String.fromCharCode(n); }
        n -= 0x10000;
        return String.fromCharCode(0xd800 + (n >> 10), 0xdc00 + (n & 0x3ff));
    }).replace(/\s+/g, ' ').trim();
}
function epgAttr(tag, name) {
    var m = new RegExp('\\s' + name + '\\s*=\\s*"([^"]*)"').exec(tag) || new RegExp('\\s' + name + '\\s*=\\s*\'([^\']*)\'').exec(tag);
    return m ? epgText(m[1]) : '';
}
function epgInner(el, name, all) {   // the text of a child element (all: of each one)
    var re = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'g'), out = [], m;
    while ((m = re.exec(el))) { out.push(epgText(m[1])); if (!all) { break; } }
    return all ? out : (out[0] || '');
}
// What a program is, from its <category>s: { m: 'movie' | 'series', o: its original title, y:
// its year } (what's known), or null. A film's often reads "The Book ThiefDrama / 2013 / 7.6":
// the original title with the genre stuck on, the year, a rating ("Acción / 2015": no title).
var EPG_GENRES = ['Ciencia ficción', 'C.Ficción', 'Acción', 'Animación', 'Aventura', 'Biográfico', 'Bélica', 'Comedia', 'Crimen', 'Deportivo',
    'Documental', 'Drama', 'Familiar', 'Fantasía', 'Ficción', 'Histórico', 'Infantil', 'Misterio', 'Musical', 'Policial', 'Romance',
    'Romántica', 'Suspenso', 'Terror', 'Thriller', 'Western'];
function epgAbout(cats) {
    var out = null;
    (cats || []).forEach(function (c) {
        var parts = String(c).split(' / '), y = parts.length > 1 && /^(19|20)\d\d$/.test(parts[1].trim()) ? +parts[1].trim() : 0;
        if (y) {
            var t = parts[0].trim();
            for (var i = 0; i < EPG_GENRES.length; i++) {
                var g = EPG_GENRES[i];
                if (t.length > g.length && t.slice(-g.length).toLowerCase() === g.toLowerCase()) { t = t.slice(0, -g.length).trim(); break; }
                if (t.toLowerCase() === g.toLowerCase()) { t = ''; break; }
            }
            out = { m: 'movie', y: y };
            if (t) { out.o = t.slice(0, EPG_TITLE); }
        } else if (!out && /^(temporada \d+ episodio \d+|series|episode)$/i.test(String(c).trim())) {
            out = { m: 'series' };
        } else if (!out && /^(movie|feature film|película|pelicula|cine)$/i.test(String(c).trim())) {
            out = { m: 'movie' };
        }
    });
    return out;
}
// The reader: text in, a piece at a time (feed); <channel> and <programme> elements read as
// they complete.
function epgParser(want, now, loose) {
    var p = { buf: '', channels: Object.create(null), keys: Object.create(null), progs: Object.create(null), icons: Object.create(null), count: 0, partial: false, isGuide: false, per: EPG_PER };   // (no prototype: a channel id like "__proto__" or "constructor" is just a name)
    var from = now - EPG_BEFORE, to = now + EPG_AFTER, kcc = Object.create(null), ksrc = Object.create(null), idKeys = Object.create(null);   // (each key's channel's country and source, each channel's keys, while it's read)
    p.src = 0;   // (the source being read: 0 the playlist's guide, then your extra ones, see epgSources)
    function srcId(id) { return p.src ? 'x' + p.src + ':' + id : id; }   // (an extra guide's channel ids kept apart from the others')
    // (a key an earlier source gave a channel with no programs: an extra guide's channel takes it)
    function emptyKey(k) { var old = p.keys[k]; return !!old && ksrc[k] < p.src && !(p.progs[old] && p.progs[old].length); }
    function channel(el) {
        var raw = epgAttr(el.slice(0, el.indexOf('>') + 1), 'id');
        if (!raw) { return; }
        var gk = epgGuideKeys(raw, epgInner(el, 'display-name', true), loose), id = srcId(raw);
        if (!gk.keys.some(function (k) { return epgHas(want, k) && (!p.src || !(k in p.keys) || emptyKey(k)); })) { return; }   // (an extra guide's channel only where it adds one)
        p.channels[id] = 1;
        // (a key without a country that two countries' channels share answers neither: 0, unclear,
        // rather than the first one listed; in one country, the first one keeps it)
        var olds = [];
        function take(k) { p.keys[k] = id; kcc[k] = gk.cc; ksrc[k] = p.src; (idKeys[id] = idKeys[id] || []).push(k); }
        gk.keys.forEach(function (k) {
            if (!(k in p.keys)) { take(k); }
            else if (emptyKey(k)) { if (olds.indexOf(p.keys[k]) === -1) { olds.push(p.keys[k]); } take(k); }
            else if (p.keys[k] && p.keys[k] !== id && ksrc[k] === p.src && k.indexOf('.') === -1 && kcc[k] !== gk.cc) { p.keys[k] = 0; }
        });
        // (an empty channel an extra guide's replaces: all its keys to this one, its tvg-id's too)
        olds.forEach(function (old) { (idKeys[old] || []).forEach(function (k) { if (p.keys[k] === old) { take(k); } }); });
        var icon = /<icon\s[^>]*\bsrc\s*=\s*["']([^"']{1,1000})["']/i.exec(el);   // (its logo: for a channel the playlist gives none)
        if (icon && /^https?:\/\/[^\s]+$/i.test(epgText(icon[1]))) { p.icons[id] = epgText(icon[1]); }
    }
    function programme(el) {
        var tag = el.slice(0, el.indexOf('>') + 1), ch = epgAttr(tag, 'channel');
        if (!ch || !p.channels[ch = srcId(ch)]) { return; }
        var start = epgTime(epgAttr(tag, 'start')), stop = epgTime(epgAttr(tag, 'stop')) || start + 1800;
        if (!start || stop <= from || start >= to || stop <= start) { return; }
        if (p.count >= EPG_TOTAL) { p.partial = true; return; }   // (each channel down to EPG_PER_MIN and still too many)
        var row = [start, stop, epgInner(el, 'title').slice(0, EPG_TITLE) || '?', epgInner(el, 'desc').slice(0, EPG_DESC)];
        var pic = /<icon\s[^>]*\bsrc\s*=\s*["']([^"']{1,1000})["']/i.exec(el);   // (its picture)
        if (pic && /^https?:\/\/[^\s]+$/i.test(epgText(pic[1]))) { row.push(epgText(pic[1])); }
        var about = epgAbout(epgInner(el, 'category', true));
        if (about) { if (row.length < 5) { row.push(''); } row.push(about); }
        var l = p.progs[ch] = p.progs[ch] || [];
        l.push(row);
        p.count++;
        if (l.length > (p.per < EPG_PER ? p.per : 2 * p.per)) { cut(l); }   // (held to p.per as it's read: a feed may list one channel's programs out of order)
        if (p.count >= EPG_TOTAL && p.per > EPG_PER_MIN) {   // (a big guide: EPG_TOTAL shared by its channels, not the first ones' alone)
            p.per = Math.max(EPG_PER_MIN, Math.min(p.per - 1, Math.floor(EPG_TOTAL * 0.8 / Math.max(1, Object.keys(p.channels).length))));
            Object.keys(p.progs).forEach(function (c) { if (p.progs[c].length > p.per) { cut(p.progs[c]); } });
        }
    }
    function cut(l) {   // (a channel's programs to p.per: what's on now first, then what's next; of the past only the one before)
        l.sort(function (a, b) { return a[0] - b[0]; });
        var i = 0;
        while (i < l.length && l[i][1] <= now) { i++; }
        i = Math.max(0, Math.min(i - 1, l.length - p.per));
        var keep = l.slice(i, i + p.per);
        p.count -= l.length - keep.length;
        l.length = 0;
        l.push.apply(l, keep);
    }
    p.feed = function (text) {
        if (!text) { return; }
        var b = p.buf + text, at = 0;
        if (!p.isGuide && /<tv[\s>]/.test(b)) { p.isGuide = true; }
        for (;;) {
            var c = b.indexOf('<channel', at), g = b.indexOf('<programme', at);
            var i = c === -1 ? g : g === -1 ? c : Math.min(c, g);
            if (i === -1) { at = Math.max(at, b.length - 16); break; }   // (an element's start may be split: kept)
            var isCh = i === c, gt = b.indexOf('>', i);
            if (gt === -1) { at = i; break; }
            if (b.charAt(gt - 1) === '/') { at = gt + 1; continue; }   // (<channel id="…"/>: nothing in it)
            var close = isCh ? '</channel>' : '</programme>', j = b.indexOf(close, gt);
            if (j === -1) { at = i; break; }
            if (isCh) { channel(b.slice(i, j)); } else { programme(b.slice(i, j)); }
            at = j + close.length;
        }
        p.buf = b.slice(at);
        if (p.buf.length > 4 * 1048576) { p.buf = p.buf.slice(-16); }   // (an element that never ends: not a guide's)
    };
    p.finish = function () {
        var total = 0;
        Object.keys(p.progs).forEach(function (ch) {
            var l = p.progs[ch].sort(function (a, b) { return a[0] - b[0]; });
            if (l.length > p.per) { cut(l); }
            total += l.length;
        });
        p.count = total;
    };
    return p;
}
// The guide's download, unpacked if it's gzipped, its text handed to onText as it comes; past
// EPG_MAX / EPG_XML_MAX it stops there (cb(null, why): what was read is kept; and { got, unpacked,
// ms }: what it took). lim: other limits
// ({ max, unpacked, ms }: an IPTV playlist's, see m3uFetchSrc).
function epgFetch(url, onText, cb, lim) {
    cb = once(cb);
    lim = lim || {};
    var maxGot = lim.max || EPG_MAX, maxText = lim.unpacked || EPG_XML_MAX;
    var hops = 0, r = null, done = false, got = 0, unpacked = 0, stopGz = null;
    var t0 = Date.now(), timer = setTimeout(function () { end(null, 'took over ' + Math.round((lim.ms || EPG_MS) / 60000) + ' min'); }, lim.ms || EPG_MS);
    function end(err, partial) { if (done) { return; } done = true; clearTimeout(timer); try { if (r) { r.abort(); } } catch (e) {} if (stopGz) { stopGz(); } cb(err, partial || '', { got: got, unpacked: unpacked, ms: Date.now() - t0 }); }
    function get(u) {
        var pu;
        try { pu = urllib.parse(u); } catch (e) { end(upError('a bad link', 400)); return; }
        if ((pu.protocol !== 'http:' && pu.protocol !== 'https:') || !dlHostOk(pu.hostname)) { end(upError('a link it can\'t follow', 400)); return; }
        var opts = { hostname: pu.hostname, port: pu.port, path: pu.path, headers: { 'User-Agent': TV_UA, 'Accept-Encoding': 'gzip' } };
        if (pu.protocol === 'https:' && caList().length) { opts.ca = caList(); }
        try {
            r = (pu.protocol === 'https:' ? https : http).get(opts, function (resp) {
                if (done) { resp.resume(); return; }
                var sc = resp.statusCode;
                if (sc >= 300 && sc < 400 && resp.headers.location && hops < 5) { resp.resume(); hops++; get(urllib.resolve(u, resp.headers.location)); return; }
                if (sc !== 200) { resp.resume(); end(upError('HTTP ' + sc, 502)); return; }
                var dec = new StringDecoder('utf8'), gz = null, head = null;   // (head: the first bytes, until there are two to tell gzip by)
                function text(buf) {
                    if (done) { return; }
                    unpacked += buf.length;
                    try { onText(dec.write(buf)); } catch (e) { end(e); return; }
                    if (unpacked > maxText) { end(null, 'over ' + Math.round(maxText / 1048576) + ' MB unpacked'); }
                }
                var told = /gzip/i.test(String(resp.headers['content-encoding'] || '')), decided = false;
                function decide(b) {   // gzip (its header said so, or 1f 8b) or text
                    decided = true;
                    if (told || (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b)) {
                        gz = zlib.createGunzip();
                        gz.on('data', text);
                        gz.on('error', function () { end(upError('the guide couldn\'t be unpacked', 502)); });
                        gz.on('end', function () { if (!done) { try { onText(dec.end()); } catch (e) {} end(null); } });
                        stopGz = function () { try { gz.removeAllListeners('data'); if (gz.close) { gz.close(); } } catch (e) {} };
                    }
                }
                function feed(b) {
                    if (gz) { if (gz.write(b) === false && resp.pause) { resp.pause(); gz.once('drain', function () { if (!done && resp.resume) { resp.resume(); } }); } }
                    else { text(b); }
                }
                resp.on('data', function (chunk) {
                    if (done) { return; }
                    got += chunk.length;
                    if (!decided) {
                        head = head ? Buffer.concat([head, chunk]) : chunk;
                        if (head.length < 2 && !told) { return; }
                        decide(head);
                        chunk = head; head = null;
                    }
                    feed(chunk);
                    if (got > maxGot) { end(null, 'a download over ' + Math.round(maxGot / 1048576) + ' MB'); }
                });
                resp.on('end', function () {
                    if (done) { return; }
                    if (!decided && head) { decide(head); feed(head); head = null; }
                    if (gz) { gz.end(); } else { try { onText(dec.end()); } catch (e) {} end(null); }
                });
                resp.on('error', function (e) { end(e); });
            });
            r.on('error', function (e) { end(upError('couldn\'t reach it (' + (e.code || e.message) + ')', 502)); });
            guardSelf(r, function () { end(upError('a link it can\'t follow', 400)); });
        } catch (e) { end(e); }
    }
    get(url);
}
// ---- IPTV playlists read here (2.4.5, after ediziks' fork: #29) ----
// An M3U playlist (u: its link) or an Xtream account's live channels (base, user, pass, fmt: from
// its player_api.php, written out as the M3U its get.php gives) downloaded here, up to M3U_MAX,
// and kept on disk: m3u-<hash>.m3u, each channel after a "#G:<its group's key>" line, and
// m3u-<hash>.json, its groups (key, name, channels) and when it was read. StremioK is handed only
// the groups picked (Channel groups), up to the bytes the TV can hold, and reads it as any
// playlist: one reader, the same channels. A group's key: an M3U's, its name's hash (the TV's
// own, js/iptv.js hash); an Xtream account's, its category's number. A copy is used for
// M3U_FRESH_MS unless asked again (Reload); kept when a new read fails (said: stale); one not
// used for M3U_KEEP_MS is deleted.
var M3U_MAX = 250 * 1048576, M3U_MS = 12 * 60000, M3U_FRESH_MS = 86400000, M3U_RETRY_MS = 60000, M3U_KEEP_MS = 14 * 86400000, M3U_GROUPS = 5000, M3U_KEYS = 3000;
var M3U_FILES = /^m3u-[0-9a-z]+\.(m3u|json)(\.\d+)?(\.part)?$/, _m3u = Object.create(null), _m3uSwept = false, _m3uPart = 0;
function m3uHash(s) {
    var h = 0x811c9dc5, t = '' + s;
    for (var i = 0; i < t.length; i++) {
        h ^= t.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h.toString(36);
}
// What's asked about: { kind, key, … } or null (a link or an account that can't be).
function m3uSrc(q) {
    if (q.u) {
        var u = String(q.u).trim();
        return (/^https?:\/\/[^\s]+$/i.test(u) && u.length <= 2000) ? { kind: 'm3u', u: u, key: 'u|' + u } : null;
    }
    var base = String(q.base || '').replace(/\/+$/, ''), fmt = q.fmt === 'hls' ? 'hls' : 'ts';
    if (!/^https?:\/\/[^\s]+$/i.test(base) || base.length > 500 || !q.user || !q.pass || String(q.user).length > 200 || String(q.pass).length > 200) { return null; }
    return { kind: 'xt', base: base, user: String(q.user), pass: String(q.pass), fmt: fmt, key: 'x|' + base + '|' + q.user + '|' + q.pass + '|' + fmt };
}
function m3uHost(u) { try { return urllib.parse(u).hostname || '?'; } catch (e) { return '?'; } }   // (never the link: an account's login is in it)
function m3uFile(key, ext) { var d = saveDir(); return d ? d + '/m3u-' + epgHash(key).toString(36) + '.' + ext : null; }
function m3uSweep() {
    if (_m3uSwept) { return; }
    _m3uSwept = true;
    var d = saveDir(), fs = require('fs');
    if (!d) { return; }
    fs.readdir(d, function (err, names) {
        (err ? [] : names).filter(function (n) { return M3U_FILES.test(n); }).forEach(function (n) {
            fs.stat(d + '/' + n, function (e, st) { if (!e && st && Date.now() - st.mtime.getTime() > (/\.part$/.test(n) ? 3600000 : M3U_KEEP_MS)) { fs.unlink(d + '/' + n, noop); } });
        });
    });
}
function m3uTouch(x) {
    var fs = require('fs'), now = new Date();
    [m3uFile(x.key, 'm3u'), m3uFile(x.key, 'json')].forEach(function (f) { if (f) { fs.utimes(f, now, now, noop); } });
}
// Its state: { state: 'new' | 'loading' | 'ready' | 'failed', at, read (bytes so far), total,
// groups: { key: { name, n } }, header, partial, stale, error }; from its saved file at first.
function m3uState(src, force) {
    m3uSweep();
    var x = _m3u[src.key];
    if (!x) {
        x = _m3u[src.key] = { key: src.key, state: 'new', at: 0, read: 0, total: 0, groups: {}, header: '' };
        try {
            var m = JSON.parse(require('fs').readFileSync(m3uFile(src.key, 'json'), 'utf8'));
            if (m && m.key === src.key && m.at > 0 && require('fs').existsSync(m3uFile(src.key, 'm3u'))) {
                x.state = 'ready'; x.at = m.at; x.total = +m.total || 0; x.groups = m.groups || {}; x.header = m.header || ''; x.partial = !!m.partial;
            }
        } catch (e) {}
    }
    var again = Date.now() - (x.failedAt || 0) > M3U_RETRY_MS, due = x.state === 'new' || (x.state === 'ready' && Date.now() - x.at > M3U_FRESH_MS && again) || (x.state === 'failed' && again);   // (a read that failed: tried again a minute later, or when asked again)
    if (x.state !== 'loading' && !x.refreshing && (force || due)) { m3uFetch(x, src); }
    return x;
}
function m3uFetch(x, src) {
    var fs = require('fs'), f = m3uFile(x.key, 'm3u'), out, failed = false, groups = {}, ng = 0, total = 0, header = '';
    if (!f) { x.state = 'failed'; x.error = 'no folder to keep it in'; return; }
    // A copy read before keeps answering while it's read again (x.refreshing), until the new one
    // is swapped in; each read writes its own .part (one cleared meanwhile can't remove the next's).
    var had = x.state === 'ready', part = f + '.' + (++_m3uPart) + '.part';
    if (had) { x.refreshing = true; } else { x.state = 'loading'; x.read = 0; }
    x.error = ''; x.refused = false;
    // (why it couldn't be kept: the system's error and where, for Diagnostics)
    function why(e) { return 'couldn\'t keep it (' + ((e && (e.code || e.message)) || 'failed') + ', ' + f.replace(/\/[^\/]*$/, '') + ')'; }
    try { out = fs.createWriteStream(part, { mode: 384 }); } catch (e) { x.refreshing = false; x.state = had ? 'ready' : 'failed'; x.error = why(e); x.failedAt = Date.now(); log('IPTV playlist not kept: ' + x.error); return; }
    out.on('error', function (e) { failed = e || true; });
    function put(key, name, text) {   // (a channel, under its group)
        if (!groups[key]) { if (ng >= M3U_GROUPS) { key = '_more'; name = '…'; } if (!groups[key]) { groups[key] = { name: name, n: 0 }; ng++; } }
        groups[key].n++; total++;
        if (!had) { x.read += text.length; }
        out.write('#G:' + key + '\n' + text);
    }
    function end(err, partial) {
        out.end(function () {
            x.refreshing = false;
            if (_m3u[x.key] !== x) { fs.unlink(part, noop); return; }   // (cleared meanwhile: Clear saved copies)
            if (err || failed || !total) {
                fs.unlink(part, noop);
                x.error = err ? (err.message || 'failed') : failed ? why(failed) : (src.kind === 'xt' ? 'no live channels' : 'no channels in it (is it an M3U playlist?)');
                if (err && err.status === 401) { x.refused = true; }
                x.failedAt = Date.now();
                if (had) { x.state = 'ready'; x.stale = true; } else { x.state = 'failed'; }
                log('IPTV playlist (' + m3uHost(src.kind === 'xt' ? src.base : src.u) + ') not read: ' + x.error);
                return;
            }
            fs.rename(part, f, function (e) {
                if (e) { fs.unlink(part, noop); x.state = had ? 'ready' : 'failed'; x.stale = had; x.error = why(e); x.failedAt = Date.now(); log('IPTV playlist not kept: ' + x.error); return; }
                x.state = 'ready'; x.at = Date.now(); x.total = total; x.groups = groups; x.header = header; x.partial = !!partial; x.stale = false; x.refused = false;
                try { fs.writeFileSync(m3uFile(x.key, 'json'), JSON.stringify({ key: x.key, at: x.at, total: total, groups: groups, header: header, partial: x.partial }), { mode: 384 }); } catch (e2) {}
            });
        });
    }
    if (src.kind === 'xt') { m3uXtream(src, put, end, function (h) { header = h; }); return; }
    var split = m3uSplitter(function (block, group) { put(m3uHash(group), group, block); }, function (h) { if (!header) { header = h.slice(0, 8000); } });
    epgFetch(src.u, split, function (err, partial) { if (!err) { split(null); } end(err, partial); }, { max: M3U_MAX, unpacked: M3U_MAX, ms: M3U_MS });
}
function m3uAttr(line, name) { var m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"', 'i').exec(line); return m ? m[1] : ''; }
// An M3U's text, as it comes (null: the end), in channels: onBlock(its lines, its group-title)
// for each #EXTINF with the lines about it (options before or after it, then its link); the
// #EXTM3U line to onHeader. A link without an #EXTINF is left out, as the TV's reader does.
function m3uSplitter(onBlock, onHeader) {
    var carry = '', block = [], inf = false, group = '';
    function flush() { if (inf) { onBlock(block.join('\n') + '\n', group); } block = []; inf = false; group = ''; }
    function line(raw) {
        var t = raw.replace(/\r$/, '').replace(/^\s+/, '');
        if (!t) { return; }
        if (t.indexOf('#EXTM3U') === 0) { onHeader(t); return; }
        if (t.indexOf('#EXTINF') === 0) { if (inf) { flush(); } inf = true; group = m3uAttr(t, 'group-title'); block.push(t); return; }
        if (t.charAt(0) === '#') { if (block.length < 60) { block.push(t); } return; }
        if (inf) { block.push(t); flush(); } else { block = []; }
    }
    return function (text) {
        if (text === null) { if (carry) { line(carry); carry = ''; } flush(); return; }
        var parts = (carry + text).split('\n');
        carry = parts.pop();
        if (carry.length > 1048576) { carry = ''; }   // (not a playlist's line)
        for (var i = 0; i < parts.length; i++) { line(parts[i]); }
    };
}
// An Xtream account's live channels (its categories, then its streams, read as they come), each
// as the M3U line get.php gives: the same names and guide ids (the same channels on the TV);
// radio="true" for its radio streams; catchup="xc" and catchup-days for those it keeps.
// (2.4.6: the server's clock first, from its account answer: how far its time is from UTC, in
// minutes, written in the header (x-tz-offset): its catch-up links are in its own time. Not
// answered: none, and the read goes on.)
function m3uXtream(src, put, end, setHeader) {
    var api = src.base + '/player_api.php?username=' + encodeURIComponent(src.user) + '&password=' + encodeURIComponent(src.pass) + '&action=';
    var cats = '', names = Object.create(null), ext = src.fmt === 'hls' ? 'm3u8' : 'ts', acct = '';
    function clean(v) { return String(v == null ? '' : v).replace(/["\r\n]+/g, ' ').trim(); }
    xtvGet(api.replace(/&action=$/, ''), function (t) { if (acct.length < 65536) { acct += t; } }, function () {
        var o = null;
        try { o = JSON.parse(acct); } catch (e) { o = null; }
        var si = o && o.server_info, ts = si && +si.timestamp_now, local = si && Date.parse(String(si.time_now || '').replace(' ', 'T') + 'Z');
        // (2.5.4.5: an account that allows only MPEG-TS (allowed_output_formats ["ts"]) answers HLS
        // links with 403: its channels as MPEG-TS, whatever its Format says)
        var fmts = o && o.user_info && o.user_info.allowed_output_formats;
        if (ext === 'm3u8' && Array.isArray(fmts) && fmts.length && fmts.indexOf('m3u8') === -1 && fmts.indexOf('ts') !== -1) { ext = 'ts'; log('iptv: this Xtream account allows only MPEG-TS: its channels as MPEG-TS'); }
        if (ts > 0 && local > 0) {
            var mins = Math.round((local / 1000 - ts) / 900) * 15;
            if (mins >= -720 && mins <= 840) { setHeader('#EXTM3U x-tz-offset="' + mins + '"'); }
        }
        live();
    });
    function live() {
    xtvGet(api + 'get_live_categories', function (t) { if (cats.length < 4194304) { cats += t; } }, function (err) {
        if (err) { end(err); return; }
        var list = null;
        try { list = JSON.parse(cats); } catch (e) { list = null; }
        if (!Array.isArray(list)) { end(upError(list && list.user_info ? 'the server refused the login' : 'not an Xtream server\'s answer', list && list.user_info ? 401 : 502)); return; }
        list.forEach(function (c) { if (c && c.category_id != null) { names[String(c.category_id)] = clean(c.category_name); } });
        var feed = xtvItems(function (o) {
            var sid = parseInt(o && o.stream_id, 10);
            if (!(sid > 0)) { return; }
            var name = String(o.name == null ? '' : o.name).replace(/[\r\n]+/g, ' ').trim() || 'Channel ' + sid;
            var cid = String(o.category_id == null ? '' : o.category_id), days = +o.tv_archive_duration || 0;
            put(cid || '_none', names[cid] || '', '#EXTINF:-1 tvg-id="' + clean(o.epg_channel_id) + '" tvg-name="' + clean(name) + '" tvg-logo="' + clean(o.stream_icon) + '" group-title="' + (names[cid] || '') + '"' +
                (parseInt(o.num, 10) > 0 ? ' tvg-chno="' + parseInt(o.num, 10) + '"' : '') +   // (its number: the player's number keys)
                (o.stream_type === 'radio_streams' ? ' radio="true"' : '') + (+o.tv_archive === 1 && days > 0 ? ' catchup="xc" catchup-days="' + Math.min(days, 365) + '"' : '') + ',' + name + '\n' +
                src.base + '/live/' + encodeURIComponent(src.user) + '/' + encodeURIComponent(src.pass) + '/' + sid + '.' + ext + '\n');
        });
        xtvGet(api + 'get_live_streams', feed, function (e) { end(e); });
    });
    }
}
// The kept copy to res: its #EXTM3U line, the channels of the groups asked (keys; none: all),
// until max bytes (whole channels), then "#STREMIOK-READ:{ total, kept, cut, at, stale, partial }"
// (total: the channels of those groups; cut: stopped short at max).
function m3uServe(res, x, keys, max) {
    var fs = require('fs'), want = null, total = x.total, kept = 0, bytes = 0, cut = false, rs;
    if (keys.length) {
        want = Object.create(null); total = 0;
        keys.forEach(function (k) { want[k] = true; if (x.groups[k]) { total += x.groups[k].n; } });
    }
    try { rs = fs.createReadStream(m3uFile(x.key, 'm3u'), { highWaterMark: 65536 }); } catch (e) { send(res, 500, 'text/plain', 'not kept'); return; }
    m3uTouch(x);
    var dec = new StringDecoder('utf8'), carry = '', on = false, block = '', done = false;
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' });
    res.write((x.header || '#EXTM3U') + '\n');
    function emit() {
        if (!on || !block) { block = ''; return true; }
        var n = Buffer.byteLength(block);
        if (max && bytes + n > max) { cut = true; return false; }
        bytes += n; kept++;
        var room = res.write(block);
        block = '';
        if (!room) { rs.pause(); res.once('drain', function () { if (!done) { rs.resume(); } }); }
        return true;
    }
    function finish() {
        if (done) { return; }
        done = true;
        try { rs.destroy(); } catch (e) {}
        res.end('#STREMIOK-READ:' + JSON.stringify({ total: total, kept: kept, cut: cut, at: x.at, stale: !!x.stale, partial: !!x.partial }) + '\n');
    }
    function line(l) {
        if (l.indexOf('#G:') === 0) {
            if (!emit()) { finish(); return false; }
            var k = l.slice(3);
            on = !want || !!want[k];
            return true;
        }
        if (on) { block += l + '\n'; }
        return true;
    }
    rs.on('data', function (c) {
        if (done) { return; }
        var parts = (carry + dec.write(c)).split('\n');
        carry = parts.pop();
        for (var i = 0; i < parts.length; i++) { if (!line(parts[i])) { return; } }
    });
    rs.on('end', function () { if (done) { return; } if (carry) { line(carry); } if (!done && emit()) { finish(); } else { finish(); } });
    rs.on('error', function () { finish(); });
    res.on('close', function () { if (!done) { done = true; try { rs.destroy(); } catch (e) {} } });
}
function m3uView(x, full) {
    var o = { state: x.state, at: x.at, read: x.read, total: x.total, stale: !!x.stale, partial: !!x.partial, error: x.error || '', refused: !!x.refused, refreshing: !!x.refreshing };   // (refreshing: read again, this copy answering meanwhile)
    if (full && x.state === 'ready') {
        o.groups = Object.keys(x.groups).map(function (k) { return { k: k, name: x.groups[k].name, n: x.groups[k].n }; });
    }
    return o;
}
// GET /iptv/read: start (force=1: read it again) or look at a read: m3uView (full=1: its groups);
// /iptv/m3u: the kept copy (groups=keys, max=bytes: see m3uServe); /iptv/forget: its copies
// deleted (a playlist removed or its link changed: its login is in them).
function iptvControl(req, res, path, query) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var q = {};
    String(query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    var src = m3uSrc(q);
    if (!src) { send(res, 400, 'text/plain', 'bad playlist'); return; }
    if (path === '/iptv/forget') {
        var fs = require('fs'), keys = src.kind === 'xt' ? ['ts', 'hls'].map(function (f) { return 'x|' + src.base + '|' + src.user + '|' + src.pass + '|' + f; }) : [src.key];
        keys.forEach(function (k) { delete _m3u[k]; ['m3u', 'json', 'm3u.part'].forEach(function (e) { var f = m3uFile(k, e); if (f) { fs.unlink(f, noop); } }); });
        send(res, 200, 'application/json', '{"ok":true}');
        return;
    }
    if (path === '/iptv/read') { send(res, 200, 'application/json', JSON.stringify(m3uView(m3uState(src, q.force === '1'), q.full === '1'))); return; }
    var x = _m3u[src.key] || m3uState(src, false);
    if (x.state !== 'ready') { send(res, 409, 'application/json', JSON.stringify(m3uView(x, false))); return; }
    var ks = String(q.groups || '').split(',').filter(function (k) { return /^[\w.-]{1,40}$/.test(k); }).slice(0, M3U_KEYS);
    m3uServe(res, x, ks, Math.max(0, Math.min(+q.max || 0, M3U_MAX)));
}
function epgFile(url) { var d = saveDir(); return d ? d + '/epg-' + epgHash(url).toString(36) + '.json' : null; }
// A saved guide is read only up to EPG_FILE_MAX (a bigger one is deleted); one saved more than
// EPG_KEEP_MS ago, of any guide, is deleted (looked at once, as the first guide is asked for).
var EPG_FILE_MAX = 32 * 1048576, EPG_KEEP_MS = 2 * 86400000, _epgSwept = false;
function epgSweep() {
    xtvSweep();
    if (_epgSwept) { return; }
    _epgSwept = true;
    var d = saveDir(), fs = require('fs');
    if (!d) { return; }
    fs.readdir(d, function (err, names) {
        (err ? [] : names).filter(function (n) { return /^epg-[0-9a-z]+\.json(\.part)?$/.test(n); }).forEach(function (n) {
            fs.stat(d + '/' + n, function (e, st) { if (!e && st && Date.now() - st.mtime.getTime() > EPG_KEEP_MS) { fs.unlink(d + '/' + n, function () {}); } });
        });
    });
}
function epgSaved(url) {
    var f = epgFile(url), fs = require('fs');
    if (!f) { return null; }
    try {
        var st = fs.statSync(f);
        if (st.size > EPG_FILE_MAX) { fs.unlink(f, function () {}); return null; }
        var g = JSON.parse(String(fs.readFileSync(f, 'utf8')));
        if (!g || g.v !== EPG_FORMAT || g.url !== url || typeof g.k !== 'string' || !g.keys || !g.progs) { return null; }   // (saved by an older StremioK: its keys are made another way)
        g.state = 'ready';
        return g;
    } catch (e) { return null; }
}
// A guide's sources: its link, and after "#extra=" your extra TV guides (js/epg.js: Settings ›
// Content › IPTV › Extra TV guides), read after the playlist's own, for the channels it gives no
// programs. The part after # is never sent.
var EPG_EXTRAS = 6;
// (the part after #: "extra=<links, %-encoded, by |>" and "names=loose", by &)
function epgFrag(url, name) {
    var i = String(url).indexOf('#'), m = i === -1 ? null : new RegExp('(?:^|&)' + name + '=([^&]*)').exec(String(url).slice(i + 1));
    if (!m) { return ''; }
    try { return decodeURIComponent(m[1]); } catch (e) { return ''; }
}
function epgSources(url) {
    var i = String(url).indexOf('#'), out = [i === -1 ? String(url) : String(url).slice(0, i)];
    epgFrag(url, 'extra').split('|').forEach(function (u) { if (/^https?:\/\/[^\s|]+$/i.test(u) && out.length <= EPG_EXTRAS && out.indexOf(u) === -1) { out.push(u); } });
    return out;
}
function epgHost(u) { try { return urllib.parse(u).hostname || '?'; } catch (e) { return '?'; } }   // (never the link: an Xtream guide's has the login)
function epgView(g) { return { state: g.state, at: g.at || 0, channels: g.channels || 0, programmes: g.programmes || 0, partial: !!g.partial, error: g.error || '' }; }
function epgStart(url, k, force) {
    epgSweep();
    var g = _epg[url], now = Date.now();
    if (!g || g.k !== k) {   // (not read here yet, or for other channels: the saved copy, if it's for these)
        var saved = epgSaved(url);
        if (saved && saved.k === k) { g = _epg[url] = saved; }
    }
    if (g && g.k === k && !force) {
        if (g.state === 'loading') { return g; }
        if (g.state === 'ready' && now - g.at < EPG_FRESH_MS) { return g; }
        if (g.failedAt && now - g.failedAt < EPG_RETRY_MS) { return g; }   // (failed lately: not again yet)
    }
    var next = { url: url, k: k, state: 'loading', at: g ? g.at : 0, keys: g && g.keys, progs: g && g.progs, icons: g && g.icons, channels: g && g.channels, programmes: g && g.programmes };
    _epg[url] = next;
    var urls = Object.keys(_epg);
    if (urls.length > EPG_GUIDES) {   // (the oldest others dropped, their saved files too: the one just asked for stays)
        urls.filter(function (u) { return u !== url; }).sort(function (a, b) { return (_epg[a].at || 0) - (_epg[b].at || 0); }).slice(0, urls.length - EPG_GUIDES).forEach(function (u) {
            delete _epg[u];
            var f = epgFile(u);
            if (f) { require('fs').unlink(f, function () {}); }
        });
    }
    _epgQueue.push(next);
    epgPump();
    return next;
}
function epgPump() {
    if (_epgBusy || !_epgQueue.length) { return; }
    var g = _epgQueue.shift();
    if (_epg[g.url] !== g) { epgPump(); return; }   // (replaced meanwhile)
    _epgBusy = true;
    var p = epgParser(epgBits(g.k), Math.floor(Date.now() / 1000), epgFrag(g.url, 'names') === 'loose'), srcs = epgSources(g.url), firstErr = null, cutWhy = '', notes = [];
    (function next(i) {
        if (i < srcs.length) {
            p.src = i; p.buf = '';
            var before = Object.keys(p.channels).length;
            epgFetch(srcs[i], p.feed, function (e, why, size) {
                if (e) { if (!i) { firstErr = e; } else { log('Extra TV guide not read (' + epgHost(srcs[i]) + '): ' + (e.message || 'failed')); } }
                if (why && !cutWhy) { cutWhy = (i ? epgHost(srcs[i]) + ': ' : '') + why; }
                notes.push((i ? epgHost(srcs[i]) + ' ' : '') + Math.round(size.got / 1048576) + ' MB (' + Math.round(size.unpacked / 1048576) + ' MB unpacked) in ' + Math.round(size.ms / 1000) + ' s' + (i ? ', ' + (Object.keys(p.channels).length - before) + ' channels added' : ''));
                next(i + 1);
            });
            return;
        }
        done(srcs.length > 1 && Object.keys(p.channels).length ? null : firstErr, cutWhy);
    })(0);
    function done(err, partial) {
        _epgBusy = false;
        try {
            p.finish();
            var kept = Object.keys(p.channels).length;
            if (err || (!p.isGuide && !kept)) {
                g.state = g.keys ? 'ready' : 'failed';   // (the last one read still answers)
                g.error = err ? (err.message || 'failed') : 'not a TV guide (XMLTV)';
                g.failedAt = Date.now();
                if (!g.keys) { g.at = g.failedAt; }
                log('TV guide not read: ' + g.error);
            } else if (_epg[g.url] === g && firstErr && g.keys) {   // (its own guide failed, an earlier read of it here: that one stays, not the extra guides alone)
                g.state = 'ready'; g.error = firstErr.message || 'failed'; g.failedAt = Date.now();
                log('TV guide not read again (' + g.error + '): the one read before stays');
            } else if (_epg[g.url] === g) {   // (still wanted: not cleared, nor dropped, meanwhile)
                g.keys = p.keys; g.progs = p.progs; g.icons = p.icons; g.channels = kept; g.programmes = p.count;
                g.partial = !!(partial || p.partial); g.error = ''; g.state = 'ready'; g.at = Date.now();
                log('TV guide read: ' + kept + ' channels, ' + p.count + ' programs; ' + notes.join('; ') + (firstErr ? '; its own guide failed: ' + (firstErr.message || 'failed') : '') + (partial ? '; cut: ' + partial : p.partial ? '; cut: over ' + EPG_TOTAL + ' programs' : '') + (p.per < EPG_PER ? '; ' + p.per + ' programs a channel' : ''));
                if (firstErr) { g.partial = true; g.at = Date.now() - EPG_FRESH_MS + EPG_RETRY_MS; }   // (the extra guides alone: its own asked again in EPG_RETRY_MS, and not saved over a whole one)
                var f = firstErr ? null : epgFile(g.url);
                if (f) {
                    var keep = { v: EPG_FORMAT, url: g.url, k: g.k, at: g.at, keys: g.keys, progs: g.progs, icons: g.icons, channels: g.channels, programmes: g.programmes, partial: g.partial };
                    require('fs').writeFile(f + '.part', JSON.stringify(keep), { mode: 384 }, function (e) {   // (written whole, then swapped in)
                        if (e) { log('TV guide not saved (' + (e.code || e.message) + ')'); return; }
                        require('fs').rename(f + '.part', f, function (e2) { if (e2) { log('TV guide not saved (' + (e2.code || e2.message) + ')'); } });
                    });
                }
            }
        } catch (e) { g.state = 'failed'; g.error = 'failed'; g.at = Date.now(); }
        epgPump();
    }
}
// The guide ticket: for an app that can't read the service's token (its header instead), asked
// for once (/epg/ticket, a GET with the header: what that app reaches everything with; a web page,
// which sends an Origin, can't), then given with its guide POSTs. Made anew each time the service starts.
var _epgTicket = crypto.randomBytes(24).toString('hex');
function hasTicket(query) {
    var m = /(?:^|&)ticket=([0-9a-f]{48})(?:&|$)/.exec(query || '');
    return !!(m && sameToken(m[1], _epgTicket));
}
// Settings › Storage: the saved guides (/epg/files: how many, their size), and Clear saved
// copies (/epg/clear, a POST: every saved guide deleted, and those kept here let go).
function epgSavedFiles(re) {
    var d = saveDir(), fs = require('fs'), out = { count: 0, bytes: 0 };
    if (!d) { return out; }
    try {
        fs.readdirSync(d).filter(function (n) { return (re || /^epg-[0-9a-z]+\.json(\.part)?$/).test(n); }).forEach(function (n) {
            try { var st = fs.statSync(d + '/' + n); out.count++; out.bytes += st.size; out.names = (out.names || []).concat(n); } catch (e) {}
        });
    } catch (e) {}
    return out;
}
function epgClear() {
    var d = saveDir(), files = epgSavedFiles(), lists = epgSavedFiles(XTV_FILES), m3us = epgSavedFiles(M3U_FILES);
    (files.names || []).concat(lists.names || [], m3us.names || []).forEach(function (n) { try { require('fs').unlinkSync(d + '/' + n); } catch (e) {} });
    _m3u = Object.create(null);   // (IPTV playlists read here: read again when asked for)
    _epg = Object.create(null); _epgQueue = [];   // (one being read: not saved, see epgPump)
    _xtv = Object.create(null); _xtvQueue = [];   // (the Xtream lists: read again when asked for)
    return files.count + lists.count + m3us.count;
}
function epgControl(req, res, path, query) {
    if (!entryAllowed(req, query) && !(req.method === 'POST' && hasTicket(query))) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }   // (the guide ticket: its POSTs, see hasTicket)
    if (path === '/epg/ticket') {
        if (req.method !== 'GET' || (req.headers && req.headers.origin !== undefined)) { send(res, 403, 'text/plain', 'not allowed'); return; }
        send(res, 200, 'application/json', JSON.stringify({ ticket: _epgTicket }));
        return;
    }
    if (path === '/epg/files') { var sf = epgSavedFiles(), xf = epgSavedFiles(XTV_FILES), mf = epgSavedFiles(M3U_FILES); send(res, 200, 'application/json', JSON.stringify({ count: sf.count, bytes: sf.bytes, xtv: { count: xf.count + mf.count, bytes: xf.bytes + mf.bytes }, dir: dirCheck() })); return; }   // (IPTV playlists read here: with the Xtream lists)
    if (path === '/epg/clear') {
        if (req.method !== 'POST') { send(res, 405, 'text/plain', 'POST only'); return; }
        send(res, 200, 'application/json', JSON.stringify({ cleared: epgClear() }));
        return;
    }
    var q = {};
    String(query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    var u = String(q.u || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 2000) { send(res, 400, 'text/plain', 'bad guide link'); return; }
    if (path === '/epg/load') {
        if (!/^[A-Za-z0-9_-]{4,}$/.test(q.k || '') || q.k.length > EPG_K_MAX) { send(res, 400, 'text/plain', 'bad channels'); return; }
        send(res, 200, 'application/json', JSON.stringify(epgView(epgStart(u, q.k, q.force === '1'))));
        return;
    }
    if (path === '/epg/get') {
        // Each key asked: its programs; [] for a channel in the guide with none then; nothing for one
        // not in it; _cut: those not looked at (past EPG_GET_BYTES); _unread: no guide here to ask.
        var g = _epg[u], now = Math.floor(Date.now() / 1000), out = Object.create(null);
        var from = +q.from || now - EPG_BEFORE, to = +q.to || now + EPG_AFTER, max = Math.min(EPG_PER, Math.max(1, +q.max || EPG_PER));
        if (!(g && g.keys)) { out._unread = true; }
        else {
            var icons = {}, bytes = 0;   // (an answer kept to EPG_GET_BYTES: past it, said to be partial)
            var asked = String(q.ids || '').split('|');
            if (asked.length > EPG_ASK_KEYS) { out._cut = asked.slice(EPG_ASK_KEYS); }   // (past the limit: not looked at, so asked again, never taken as none)
            asked.slice(0, EPG_ASK_KEYS).forEach(function (key) {
                var own = Object.prototype.hasOwnProperty;   // (a saved guide's tables have a prototype: own entries only, of the right kind)
                var id = key && own.call(g.keys, key) && typeof g.keys[key] === 'string' ? g.keys[key] : null;
                if (!id && key && own.call(g.keys, key) && g.keys[key] === 0) { (out._amb = out._amb || []).push(key); }   // (two countries' channels: neither)
                if (id && q.match === '1') { (out._ids = out._ids || Object.create(null))[key] = id; }   // (Diagnostics › TV guide matches: which channel answered)
                var l = id && own.call(g.progs, id) && Array.isArray(g.progs[id]) ? g.progs[id] : null;
                if (id && g.icons && own.call(g.icons, id) && typeof g.icons[id] === 'string') { icons[key] = g.icons[id]; }
                if (!id) { return; }
                if (out._partial) { (out._cut = out._cut || []).push(key); return; }
                var sel = [];
                for (var i = 0; l && i < l.length && sel.length < max; i++) {
                    if (!(l[i][1] > from && l[i][0] < to)) { continue; }
                    bytes += JSON.stringify(l[i]).length + 1;
                    if (bytes > EPG_GET_BYTES) { out._partial = true; break; }
                    sel.push(l[i]);
                }
                if (out._partial) { (out._cut = out._cut || []).push(key); return; }   // (this one too: looked at in part)
                out[key] = sel;
            });
            if (Object.keys(icons).length) { out._icons = icons; }
        }
        send(res, 200, 'application/json', JSON.stringify(out));
        return;
    }
    send(res, 404, 'text/plain', 'not found');
}

// ---- Entering text from the phone ----
// While the TV shows its QR code, a one-time page on the home network (ENTRY_PORT, on the
// TV's home-network address only): one field, one entry, behind a random code in its address.
// StremioK opens it (/entry/open → its address), collects what was sent (/entry/poll) and
// closes it (/entry/close): those answer StremioK alone (see entryAllowed). A page closes
// after ENTRY_MS, or ENTRY_IDLE_MS after the TV last asked for it (StremioK closed, or in the
// background); at most ENTRY_OPEN_MAX are open (another closes the oldest), ENTRY_OPENS a
// minute. The port is open only while one is: ENTRY_CONNECTIONS at a time, each given
// ENTRY_VISIT_MS (ENTRY_QUIET_MS of silence). It's plain HTTP: the page says so.
var ENTRY_PORT = PORT + 10, ENTRY_MS = 5 * 60 * 1000, ENTRY_IDLE_MS = 30000, ENTRY_MAX = 8192;
var PICTURE_PX = 240, PICTURE_MAX = 262144;   // (a profile picture from the phone: made that small there, sent as a JPEG data: link)
// A configuration file: pasted on the import's page (CONFIG_MAX, sent %-encoded: 3 times that), or
// given by the TV to the export's page (GIVE_MAX, POSTed to /entry/give), shown to copy or download.
var CONFIG_MAX = 1572864, GIVE_MAX = 1572864;
// A list to tick on the phone (a playlist's Channel groups: /entry/give?kind=groups, JSON
// { title, items: [{ k, name, n, on }] }, PICK_ITEMS at most): what's ticked comes back as its keys.
var PICK_ITEMS = 3000, PICK_KEY = /^[\w.-]{1,40}$/, PICK_MAX = PICK_ITEMS * 41 * 3 + 64;   // (1.5 MB: a file with your history too; the page reads it as JSON, 2 MB at most)
var ENTRY_OPEN_MAX = 2, ENTRY_OPENS = 12, ENTRY_CONNECTIONS = 8, ENTRY_VISIT_MS = 20000, ENTRY_QUIET_MS = 10000;
var ENTRY_TITLES = { link: 'Play a link on StremioK', addon: 'Add an addon to StremioK', playlist: 'Add an IPTV playlist to StremioK', config: 'Import a configuration file into StremioK', give: 'Your StremioK configuration', givelog: 'Your StremioK logs', giveguide: 'StremioK’s TV guide matches', pick: 'Channel groups for StremioK',
    search: 'Search on StremioK', youtube: 'Add a YouTube catalog to StremioK', aiom: 'Your AIOManager address for StremioK', aiomkey: 'Your AIOManager API key for StremioK',
    server: 'Your streaming server’s address for StremioK', dlclient: 'Your download client’s address for StremioK', mac: 'Your Stalker portal’s MAC address for StremioK', webdav: 'Your network folder’s address for StremioK',
    jellyfin: 'Your media server’s address for StremioK', plugins: 'Add a Nuvio plugin repository to StremioK', picture: 'A profile picture for StremioK' };
var ENTRY_TEXT = { search: 'Words to search for', youtube: 'A channel, a playlist link, or words to search YouTube for', aiomkey: 'Your account API key', mac: 'Its MAC address (00:1A:79:…)' };   // (plain text, not a link)
var _entries = Object.create(null), _entryServer = null, _entrySockets = [], _entryOpened = [];
function lanAddress() {
    try {
        var nets = require('os').networkInterfaces(), names = Object.keys(nets), i, j;
        for (i = 0; i < names.length; i++) {
            for (j = 0; j < nets[names[i]].length; j++) {
                var a = nets[names[i]][j];
                if (a && a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) { return a.address; }
            }
        }
    } catch (e) {}
    return null;
}
// StremioK itself (callerProblem, checked in handle), with the token from its private
// folder, or, where it can't read it (TizenBrew has nowhere private to keep one; on Tizen 6
// the service's folder isn't the app's), an X-StremioK header: a web page can't send one
// without a pre-check naming where it comes from, and that's refused.
// ---- An image's link, for a profile picture (/img?u=) ----
// StremioK only (its token or header). The image downloaded (the downloads' host rule, redirects
// followed: liveGet), IMG_MAX at most, and passed on only if it is one (JPEG, PNG, GIF, WebP,
// BMP: by its first bytes); the app makes it small and keeps that, never the link.
var IMG_MAX = 8 * 1048576;
function imgType(b) {
    if (!b || b.length < 12) { return ''; }
    if (b[0] === 0xFF && b[1] === 0xD8) { return 'image/jpeg'; }
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) { return 'image/png'; }
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) { return 'image/gif'; }
    if (b.toString('binary', 0, 4) === 'RIFF' && b.toString('binary', 8, 12) === 'WEBP') { return 'image/webp'; }
    if (b[0] === 0x42 && b[1] === 0x4D) { return 'image/bmp'; }
    return '';
}
function imgControl(req, res, query, leaving) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed (token)'); return; }
    var m = /(?:^|&)u=([^&]*)/.exec(query || ''), u = '';
    try { u = m ? decodeURIComponent(m[1]) : ''; } catch (e) { u = ''; }
    if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 2000) { send(res, 400, 'text/plain', 'bad link'); return; }
    var stop = liveGet(u, { ua: '' }, IMG_MAX, function (err, body) {
        if (err) { send(res, err.status || 502, 'text/plain', 'failed: ' + err.message); return; }
        var type = imgType(body);
        if (!type) { send(res, 415, 'text/plain', 'not an image'); return; }
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(body);
    });
    if (leaving && stop) { leaving.push(stop); }
}
function entryAllowed(req, query) {
    return hasToken(query) || !!(req.headers && req.headers['x-stremiok']);
}
function entryDrop(token, keepPort) {
    var e = _entries[token];
    if (e) { clearTimeout(e.timer); clearTimeout(e.idle); delete _entries[token]; }
    if (!keepPort && !Object.keys(_entries).length && _entryServer) {   // (none open: the port closes, its connections too)
        var s = _entryServer; _entryServer = null;
        try { s.close(); } catch (e2) {}
        _entrySockets.forEach(function (k) { try { k.destroy(); } catch (e3) {} });
        _entrySockets = [];
    }
}
function entryIdle(token) {
    var e = _entries[token];
    if (!e) { return; }
    clearTimeout(e.idle);
    e.idle = setTimeout(function () { entryDrop(token); }, ENTRY_IDLE_MS);
}
// ---- Home Assistant over MQTT (Settings › Content › Integrations › Home Assistant) ----
// The app hands its settings (/ha { op: 'config' }) and what it's doing (/ha { op: 'state' }); this
// keeps one connection to the MQTT broker (Mosquitto, the Home Assistant add-on: port 1883, a
// user or none) and publishes, retained, under stremiok/<id>/: status (online / offline, also
// the connection's last will, so Home Assistant shows offline the moment it drops), state (JSON:
// what's playing, where, how far), poster (its picture's address). And Home Assistant's device
// discovery (homeassistant/device/stremiok_<id>/config): one device (named as set: StremioK unless changed), its sensors and picture,
// published again when Home Assistant says it's back (homeassistant/status online).
// The app quiet for HA_QUIET_MS (closed, or in the background where the TV stops its timers):
// offline, until it says something again. A small MQTT 3.1.1 client of its own (QoS 0, no
// packages: the 2016 TVs' Node 4 too).
var HA_BODY_MAX = 16384, HA_KEEPALIVE = 30, HA_QUIET_MS = 90000, HA_CONNECT_MS = 10000, HA_RETRY_MIN = 5000, HA_RETRY_MAX = 60000;
var _ha = { cfg: null, sock: null, up: false, why: '', retry: HA_RETRY_MIN, timer: null, ping: null, quiet: null, state: null, poster: '', online: false, buf: null, at: 0,
    tracks: null, cmds: [], waiter: null, waitTimer: null, waitAt: 0, shown: true, frontAt: 0 };
// Commands (phase 2, Accept commands on): Home Assistant's buttons, selects and text publish to
// stremiok/<id>/cmd/<what>; kept here (HA_CMD_MAX, each for HA_CMD_MS) until the app takes them
// (/ha { op: 'wait' }, held open HA_WAIT_MS). StremioK hidden, or not waiting (closed): brought
// to the front first (haFront), the commands taken once it's back.
var HA_WAIT_MS = 25000, HA_CMD_MAX = 8, HA_CMD_MS = 60000, HA_KEYS = ['PLAYPAUSE', 'STOP', 'BACK', 'PREV', 'NEXT', 'REW', 'FF', 'RED', 'GREEN', 'YELLOW', 'BLUE', 'HOME'];
var HA_BUTTONS = [['PLAYPAUSE', 'Play/Pause', 'mdi:play-pause'], ['STOP', 'Stop', 'mdi:stop'], ['BACK', 'Back', 'mdi:arrow-left'], ['HOME', 'Home', 'mdi:home'],
    ['PREV', 'Previous', 'mdi:skip-previous'], ['NEXT', 'Next', 'mdi:skip-next'], ['REW', 'Rewind', 'mdi:rewind'], ['FF', 'Fast forward', 'mdi:fast-forward'],
    ['RED', 'Red', 'mdi:circle'], ['GREEN', 'Green', 'mdi:circle'], ['YELLOW', 'Yellow', 'mdi:circle'], ['BLUE', 'Blue', 'mdi:circle']];
var HA_NONE = '—';   // (a select with nothing to choose: nothing playing)
// status: online (the app's there), standby (the app quiet: hidden or closed, the service still
// connected), offline (the service gone: its last will). The sensors are there only with the app,
// the commands as long as the service is (to bring StremioK forward).
var HA_AVAIL_APP = '{{ \'online\' if value == \'online\' else \'offline\' }}', HA_AVAIL_SVC = '{{ \'offline\' if value == \'offline\' else \'online\' }}';
function haStr(x) { var b = toBuffer(String(x)); var l = allocBuffer(2); l.writeUInt16BE(b.length, 0); return Buffer.concat([l, b]); }
function haLen(n) { var out = []; do { var d = n % 128; n = Math.floor(n / 128); if (n > 0) { d |= 128; } out.push(d); } while (n > 0); return bufFrom(out); }
function haPacket(type, body) { return Buffer.concat([bufFrom([type]), haLen(body.length), body]); }
function haTopic(c, x) { return 'stremiok/' + c.id + '/' + x; }
function haSend(pkt) { if (!_ha.sock) { return false; } try { _ha.sock.write(pkt); return true; } catch (e) { return false; } }
function haPublish(topic, payload, retain) { return _ha.up && haSend(haPacket(0x30 | (retain ? 1 : 0), Buffer.concat([haStr(topic), toBuffer(String(payload))]))); }
// The device and its entities, for Home Assistant's discovery (one message, its components).
function haDiscovery(c) {
    var st = haTopic(c, 'state'), uid = 'stremiok_' + c.id;
    function sensor(name, key, extra) { var x = { p: 'sensor', name: name, unique_id: uid + '_' + key, value_template: '{{ value_json.' + key + ' | default(\'\') }}' }; for (var k in extra || {}) { x[k] = extra[k]; } return x; }
    var d = {
        dev: { ids: [uid], name: c.name, mf: 'StremioK', mdl: c.model || 'Samsung TV', sw: c.version || '' },
        o: { name: 'StremioK', sw: c.version || '', url: 'https://github.com/Kepler75/StremioK' },
        cmps: {
            state: sensor('State', 'state', { json_attributes_topic: st, icon: 'mdi:television-play' }),
            title: sensor('Title', 'title', { icon: 'mdi:movie-open' }),
            screen: sensor('Screen', 'screen', { icon: 'mdi:page-layout-body' }),
            position: sensor('Position', 'position', { unit_of_measurement: 's', icon: 'mdi:timer-outline' }),
            video: sensor('Video', 'video', { icon: 'mdi:video' }),   // (the stream info, BLUE: the rest are the State's attributes)
            audio: sensor('Audio', 'audio', { icon: 'mdi:volume-high' }),
            subtitles: sensor('Subtitles', 'subtitles', { icon: 'mdi:subtitles' }),
            source: sensor('Source', 'source', { icon: 'mdi:download-network' }),
            poster: { p: 'image', name: 'Poster', unique_id: uid + '_poster', url_topic: haTopic(c, 'poster') }
        },
        state_topic: st
    };
    for (var k in d.cmps) { d.cmps[k].availability = [{ topic: haTopic(c, 'status'), value_template: HA_AVAIL_APP }]; }
    return d;
}
function haCommands(c, cmps) {   // (Accept commands on: the buttons, the two track selects, Open)
    var uid = 'stremiok_' + c.id, t = _ha.tracks || {};
    HA_BUTTONS.forEach(function (b) { cmps['key_' + b[0].toLowerCase()] = { p: 'button', name: b[1], unique_id: uid + '_key_' + b[0].toLowerCase(), command_topic: haTopic(c, 'cmd/key'), payload_press: b[0], icon: b[2] }; });
    function svc(x) { x.availability = [{ topic: haTopic(c, 'status'), value_template: HA_AVAIL_SVC }]; return x; }
    [['audio', 'Audio track', 'mdi:account-voice'], ['subtitles', 'Subtitle language', 'mdi:subtitles-outline']].forEach(function (x) {
        var opts = t[x[0]] && t[x[0]].length ? t[x[0]] : [HA_NONE];
        cmps['pick_' + x[0]] = { p: 'select', name: x[1], unique_id: uid + '_pick_' + x[0], command_topic: haTopic(c, 'cmd/' + x[0]), state_topic: haTopic(c, 'tracks'),
            value_template: '{{ value_json.' + x[0] + '_now | default(\'' + HA_NONE + '\') }}', options: opts, icon: x[2], availability: [{ topic: haTopic(c, 'status'), value_template: HA_AVAIL_APP }] };   // (only with the app: its tracks)
    });
    cmps.pick_screen = svc({ p: 'select', name: 'Go to', unique_id: uid + '_pick_screen', command_topic: haTopic(c, 'cmd/screen'), state_topic: haTopic(c, 'tracks'),   // (usable while quiet: it brings StremioK forward)
        value_template: '{{ value_json.screen_now | default(\'None\') }}', options: t.screens && t.screens.length ? t.screens : [HA_NONE], icon: 'mdi:television-guide' });
    cmps.open = svc({ p: 'text', name: 'Open', unique_id: uid + '_open', command_topic: haTopic(c, 'cmd/open'), max: 255, icon: 'mdi:magnify' });
    HA_BUTTONS.forEach(function (b) { svc(cmps['key_' + b[0].toLowerCase()]); });
}
function haAnnounce() {
    var c = _ha.cfg;
    if (!c || !_ha.up) { return; }
    var d = haDiscovery(c);
    if (c.cmd) { haCommands(c, d.cmps); }
    haPublish('homeassistant/device/stremiok_' + c.id + '/config', JSON.stringify(d), true);
    if (c.cmd) { haPublish(haTopic(c, 'tracks'), JSON.stringify(haTracksNow()), true); }
    haPublish(haTopic(c, 'status'), _ha.online ? 'online' : 'standby', true);
    if (_ha.state) { haPublish(haTopic(c, 'state'), JSON.stringify(_ha.state), true); }
    if (_ha.poster) { haPublish(haTopic(c, 'poster'), _ha.poster, true); }
}
function haSetOnline(on) {
    if (_ha.online === on) { return; }
    _ha.online = on;
    if (_ha.cfg && _ha.up) { haPublish(haTopic(_ha.cfg, 'status'), on ? 'online' : 'standby', true); }
}
function haDrop(why, again) {
    clearInterval(_ha.ping); _ha.ping = null; clearTimeout(_ha.timer); _ha.timer = null;
    var s0 = _ha.sock; _ha.sock = null; _ha.up = false; _ha.buf = null;
    if (s0) { try { s0.removeAllListeners(); s0.on('error', function () {}); s0.destroy(); } catch (e) {} }
    if (why) { _ha.why = why; log('Home Assistant: ' + why); }
    if (again && _ha.cfg && _ha.cfg.on) {
        _ha.timer = setTimeout(haConnect, _ha.retry);
        _ha.retry = Math.min(HA_RETRY_MAX, _ha.retry * 2);
    }
}
function haConnect() {
    var c = _ha.cfg;
    clearTimeout(_ha.timer); _ha.timer = null;
    if (!c || !c.on || _ha.sock) { return; }
    var flags = 0x02 | 0x04 | 0x20 | (c.user ? 0x80 : 0) | (c.user && c.pass ? 0x40 : 0);   // (clean session; a will, retained)
    var keep = allocBuffer(2); keep.writeUInt16BE(HA_KEEPALIVE, 0);
    var body = Buffer.concat([haStr('MQTT'), bufFrom([4, flags]), keep, haStr('stremiok-' + c.id), haStr(haTopic(c, 'status')), haStr('offline')]
        .concat(c.user ? [haStr(c.user)] : []).concat(c.user && c.pass ? [haStr(c.pass)] : []));
    var sock = _ha.sock = net.createConnection({ host: c.host, port: c.port });
    _ha.buf = allocBuffer(0);
    var giveUp = setTimeout(function () { if (_ha.sock === sock && !_ha.up) { haDrop('no answer from ' + c.host + ':' + c.port + ' in ' + (HA_CONNECT_MS / 1000) + ' s', true); } }, HA_CONNECT_MS);
    sock.setNoDelay(true);
    sock.on('connect', function () { if (_ha.sock === sock) { sock.write(haPacket(0x10, body)); } });
    sock.on('data', function (d) { if (_ha.sock === sock) { _ha.heard = Date.now(); _ha.buf = Buffer.concat([_ha.buf, d]); haRead(sock, giveUp); } });
    sock.on('error', function (e) { if (_ha.sock === sock) { clearTimeout(giveUp); haDrop('can\'t reach ' + c.host + ':' + c.port + ' (' + (e.code || e.message) + ')', true); } });
    sock.on('close', function () { if (_ha.sock === sock) { clearTimeout(giveUp); haDrop(_ha.up ? 'the broker closed the connection' : _ha.why || 'the broker closed the connection', true); } });
}
var HA_REFUSED = { 1: 'it doesn\'t speak this MQTT (3.1.1)', 2: 'it refused the client name', 3: 'it isn\'t taking connections', 4: 'wrong user or password', 5: 'not allowed: it wants a user and password' };
function haRead(sock, giveUp) {
    for (;;) {
        var b = _ha.buf;
        if (b.length < 2) { return; }
        var len = 0, mul = 1, i = 1;
        for (; i < 5; i++) { if (i >= b.length) { return; } len += (b[i] & 127) * mul; mul *= 128; if (!(b[i] & 128)) { break; } }
        if (i >= 5) { haDrop('a broken packet from the broker', true); return; }
        var end = i + 1 + len;
        if (b.length < end) { return; }
        var type = b[0] >> 4, body = b.slice(i + 1, end);
        _ha.buf = b.slice(end);
        if (type === 2) {   // CONNACK
            clearTimeout(giveUp);
            if (body[1] !== 0) { haDrop('the broker refused: ' + (HA_REFUSED[body[1]] || 'code ' + body[1]), true); return; }
            _ha.up = true; _ha.why = ''; _ha.retry = HA_RETRY_MIN; _ha.at = Date.now();
            log('Home Assistant: connected to ' + _ha.cfg.host + ':' + _ha.cfg.port);
            var sid = allocBuffer(2); sid.writeUInt16BE(1, 0);
            haSend(haPacket(0x82, Buffer.concat([sid, haStr('homeassistant/status'), bufFrom([0])].concat(_ha.cfg.cmd ? [haStr(haTopic(_ha.cfg, 'cmd/+')), bufFrom([0])] : []))));
            _ha.heard = Date.now();
            _ha.ping = setInterval(function () {   // (a ping; nothing heard for 2.5 keep-alives: gone without a word, connected again)
                if (Date.now() - _ha.heard > HA_KEEPALIVE * 2500) { haDrop('no answer from the broker for ' + Math.round((Date.now() - _ha.heard) / 1000) + ' s', true); return; }
                haSend(bufFrom([0xC0, 0]));
            }, HA_KEEPALIVE * 1000 * 0.8);
            haAnnounce();
        } else if (type === 3) {   // PUBLISH (QoS 0: subscribed so)
            var tl = body.readUInt16BE(0), topic = body.slice(2, 2 + tl).toString('utf8'), msg = body.slice(2 + tl).toString('utf8');
            if (topic === 'homeassistant/status' && msg === 'online') { haAnnounce(); }   // (Home Assistant started again: everything once more)
            else if (_ha.cfg && _ha.cfg.cmd && topic.indexOf(haTopic(_ha.cfg, 'cmd/')) === 0) { haCommand(topic.slice(haTopic(_ha.cfg, 'cmd/').length), msg); }
        }
    }
}
function haQuietLater() {
    clearTimeout(_ha.quiet);
    _ha.quiet = setTimeout(function () { haSetOnline(false); }, HA_QUIET_MS);
}
// A command from Home Assistant (cmd/<what>): checked, kept for the app; StremioK brought
// forward when it's hidden or not waiting.
function haCommand(what, msg) {
    msg = String(msg || '').slice(0, 1000);
    var cmd = null;
    if (what === 'key' && HA_KEYS.indexOf(msg) !== -1) { cmd = { key: msg }; }
    else if ((what === 'audio' || what === 'subtitles') && msg && msg !== HA_NONE) { cmd = { pick: what, label: msg }; }
    else if (what === 'open' && msg.trim()) { cmd = { open: msg.trim() }; }
    else if (what === 'screen' && msg && msg !== HA_NONE) { cmd = { go: msg.slice(0, 40) }; }
    if (!cmd) { log('Home Assistant: a command left out (' + what + ')'); return; }
    cmd.at = Date.now();
    _ha.cmds.push(cmd);
    while (_ha.cmds.length > HA_CMD_MAX) { _ha.cmds.shift(); }
    if (_ha.waiter && _ha.shown) { haFlush(); return; }
    if (Date.now() - _ha.frontAt > 5000) {   // (once for a burst of them)
        _ha.frontAt = Date.now();
        haFront(_ha.cfg && _ha.cfg.app, function (r) { log('Home Assistant: StremioK brought forward: ' + (r.ok ? 'yes' : r.why)); });
    }
}
function haFlush() {
    var now = Date.now();
    _ha.cmds = _ha.cmds.filter(function (c) { return now - c.at < HA_CMD_MS; });
    if (_ha.waiter && _ha.cmds.length) { var out = _ha.cmds; _ha.cmds = []; haAnswerWait(out); }
}
function haAnswerWait(cmds) {
    var w = _ha.waiter;
    clearTimeout(_ha.waitTimer); _ha.waiter = null;
    if (w) { try { send(w, 200, 'application/json', JSON.stringify({ cmds: cmds })); } catch (e) {} }
}
// The playing video's audio tracks and subtitle languages, from the app ({ audio: [..], audio_now,
// subtitles: [..], subtitles_now }): their selects' options (the discovery again when they change), and what's chosen.
function haTracks(t) {
    function list(x) { return Array.isArray(x) ? x.slice(0, 40).map(function (v) { return String(v).slice(0, 100); }).filter(function (v) { return v; }) : []; }
    var nt = { audio: list(t.audio), subtitles: list(t.subtitles), audio_now: String(t.audio_now || '').slice(0, 100), subtitles_now: String(t.subtitles_now || '').slice(0, 100),
        screens: list(t.screens), screen_now: String(t.screen_now || '').slice(0, 40) };
    var old = _ha.tracks || { audio: [], subtitles: [], screens: [] }, lists = JSON.stringify([nt.audio, nt.subtitles, nt.screens]) !== JSON.stringify([old.audio, old.subtitles, old.screens || []]);
    if (JSON.stringify(nt) === JSON.stringify(_ha.tracks)) { return; }
    _ha.tracks = nt;
    if (!_ha.cfg || !_ha.cfg.cmd) { return; }
    if (lists) { haAnnounce(); } else { haPublish(haTopic(_ha.cfg, 'tracks'), JSON.stringify(haTracksNow()), true); }
}
function haTracksNow() { var t = _ha.tracks || {}; return { audio_now: t.audio_now || HA_NONE, subtitles_now: t.subtitles_now || HA_NONE, screen_now: t.screen_now || undefined }; }   // (no screen of its list (a title page, the player): None, unknown to Home Assistant)
// StremioK brought to the front by its service (a command while it's in the background):
// Tizen's application API in the service's own runtime -> { ok, how, why }
function haFront(appId, cb) {
    var t = typeof tizen !== 'undefined' ? tizen : null;
    if (!t || !t.application) { cb({ ok: false, why: 'no tizen.application here (' + typeof tizen + ')' }); return; }
    var id = /^[A-Za-z0-9]{10}\.[A-Za-z0-9_]{1,50}$/.test(appId) ? appId : '';
    if (!id) { try { id = t.application.getCurrentApplication().appInfo.packageId + '.StremioK'; } catch (e) { cb({ ok: false, why: 'no app id: ' + e.message }); return; } }
    try { t.application.launch(id, function () { cb({ ok: true, how: 'launch', id: id }); }, function (e) { cb({ ok: false, why: 'launch: ' + (e && (e.name + ' ' + e.message)), id: id }); }); }
    catch (e2) { cb({ ok: false, why: 'launch threw: ' + e2.message, id: id }); }
}
var HA_HOST = /^[A-Za-z0-9]([A-Za-z0-9.\-]{0,252})$|^\[?[0-9A-Fa-f:]{2,39}\]?$/;
function haControl(res, body) {
    var q = null;
    try { q = JSON.parse(body); } catch (e) {}
    if (!q || typeof q !== 'object') { send(res, 400, 'text/plain', 'not JSON'); return; }
    function answer() { send(res, 200, 'application/json', JSON.stringify({ on: !!(_ha.cfg && _ha.cfg.on), connected: _ha.up, why: _ha.why, since: _ha.up ? _ha.at : 0, config: !!_ha.cfg })); }
    if (q.op === 'config') {
        var c = q.cfg || {}, port = +c.port || 1883;
        var nc = { on: !!c.on, host: String(c.host || '').trim(), port: port, user: String(c.user || ''), pass: String(c.pass || ''), cmd: !!c.cmd, app: String(c.app || ''),
            id: String(c.id || ''), name: String(c.name || 'StremioK').slice(0, 40), model: String(c.model || '').slice(0, 40), version: String(c.version || '').slice(0, 20) };
        if (nc.on && (!HA_HOST.test(nc.host) || !(port >= 1 && port <= 65535) || !/^[a-z0-9]{4,16}$/.test(nc.id))) { send(res, 400, 'text/plain', 'bad settings'); return; }
        var old = _ha.cfg, same = old && JSON.stringify(old) === JSON.stringify(nc);
        if (!same) {
            if (old && _ha.up) { haPublish(haTopic(old, 'status'), 'offline', true); try { _ha.sock.write(bufFrom([0xE0, 0])); } catch (e) {} }   // (a clean goodbye: offline)
            haDrop('', false);
            _ha.cfg = nc; _ha.why = ''; _ha.retry = HA_RETRY_MIN;
            if (nc.on) { _ha.online = true; haQuietLater(); haConnect(); }
        }
        answer();
        return;
    }
    if (q.op === 'state') {
        if (!_ha.cfg) { answer(); return; }   // (the service started again: the app sends its settings first)
        var st = q.state && typeof q.state === 'object' ? q.state : {};
        var poster = /^https?:\/\/[^\s]{1,1500}$/.test(String(st.poster || '')) ? String(st.poster) : '';
        delete st.poster;
        haSetOnline(true); haQuietLater(); _ha.shown = true;   // (its timers run: it's in front)
        var js = JSON.stringify(st);
        if (js !== JSON.stringify(_ha.state)) { _ha.state = st; haPublish(haTopic(_ha.cfg, 'state'), js, true); }
        if (poster && poster !== _ha.poster) { _ha.poster = poster; haPublish(haTopic(_ha.cfg, 'poster'), poster, true); }
        if (q.tracks && typeof q.tracks === 'object') { haTracks(q.tracks); }
        answer();
        return;
    }
    if (q.op === 'status') { answer(); return; }
    if (q.op === 'wait') {   // (the app waiting for Home Assistant's commands: answered with them, or none after HA_WAIT_MS)
        if (_ha.waiter) { haAnswerWait([]); }
        _ha.waiter = res; _ha.waitAt = Date.now(); _ha.shown = true;
        _ha.waitTimer = setTimeout(function () { haAnswerWait([]); }, HA_WAIT_MS);
        res.on('close', function () { if (_ha.waiter === res) { clearTimeout(_ha.waitTimer); _ha.waiter = null; } });
        haFlush();
        return;
    }
    if (q.op === 'shown') { _ha.shown = !!q.visible; if (!_ha.shown) { haAnswerWait([]); } answer(); return; }   // (hidden: commands bring it forward first)
    send(res, 400, 'text/plain', 'unknown op');
}

function entryControl(req, res, path, query, body) {
    if (!entryAllowed(req, query) && !(path === '/entry/give' && hasTicket(query))) { send(res, 403, 'text/plain', 'not allowed'); return; }   // (the export's POST: the guide ticket too)
    var tm = /(?:^|&)t=([0-9a-f]{32})(?:&|$)/.exec(query || ''), token = tm ? tm[1] : '';
    if (path === '/entry/open' || path === '/entry/give') {
        if (path === '/entry/give' && !String(body || '').trim()) { send(res, 400, 'text/plain', 'nothing to give'); return; }
        var now = Date.now();
        _entryOpened = _entryOpened.filter(function (x) { return now - x < 60000; });
        if (_entryOpened.length >= ENTRY_OPENS) { send(res, 429, 'text/plain', 'too many, try again in a minute'); return; }
        var wm = /(?:^|&)what=([a-z]{1,12})(?:&|$)/.exec(query || ''), km = /(?:^|&)kind=(logs|groups|guide)(?:&|$)/.exec(query || ''),
            what = path === '/entry/give' ? (km ? (km[1] === 'logs' ? 'givelog' : km[1] === 'guide' ? 'giveguide' : 'pick') : 'give') : wm && ENTRY_TITLES[wm[1]] && !/^give/.test(wm[1]) && wm[1] !== 'pick' ? wm[1] : 'link';   // (an export: a configuration, or the logs; or a list to tick)
        var pick = null;
        if (what === 'pick') { pick = pickList(body); if (!pick) { send(res, 400, 'text/plain', 'bad list'); return; } }
        var ip = lanAddress();
        if (!ip) { send(res, 503, 'text/plain', 'no home network address'); return; }
        _entryOpened.push(now);
        var open = Object.keys(_entries).sort(function (a, b) { return _entries[a].at - _entries[b].at; });
        while (open.length >= ENTRY_OPEN_MAX) { entryDrop(open.shift(), true); }   // (the oldest goes)
        var t = crypto.randomBytes(16).toString('hex');
        _entries[t] = { what: what, text: null, sent: false, at: now, timer: setTimeout(function () { entryDrop(t); }, ENTRY_MS), idle: null, give: /^give/.test(what) ? String(body) : null, pick: pick, seen: false };
        entryIdle(t);
        var opened = function () { send(res, 200, 'application/json', JSON.stringify({ url: 'http://' + ip + ':' + ENTRY_PORT + '/e/' + t, token: t, expires: ENTRY_MS })); };
        if (_entryServer) { opened(); return; }
        _entryServer = http.createServer(entryPage);
        _entryServer.maxConnections = ENTRY_CONNECTIONS;
        _entryServer.timeout = ENTRY_QUIET_MS;
        _entryServer.on('clientError', function (err, socket) { try { socket.destroy(); } catch (e) {} });
        _entryServer.on('connection', function (k) {
            _entrySockets.push(k);
            var visit = setTimeout(function () { try { k.destroy(); } catch (e) {} }, ENTRY_VISIT_MS);
            k.on('close', function () { clearTimeout(visit); var i = _entrySockets.indexOf(k); if (i !== -1) { _entrySockets.splice(i, 1); } });
        });
        _entryServer.on('error', function (err) {
            log('phone page: ' + (err && (err.code || err.message)));
            _entryServer = null; entryDrop(t);
            if (!res.headersSent) { send(res, 503, 'text/plain', 'could not open the phone page'); }
        });
        _entryServer.listen(ENTRY_PORT, ip, opened);
        return;
    }
    var e = token && _entries[token];
    if (!e) { send(res, 404, 'text/plain', 'not open'); return; }
    if (path === '/entry/poll') {
        var text = e.text;
        if (e.sent) { entryDrop(token); } else { entryIdle(token); }   // (collected: the page and its code go)
        send(res, 200, 'application/json', JSON.stringify(e.give !== null ? { seen: e.seen } : e.pick ? { text: text, seen: e.seen } : { text: text }));   // (an export: whether the phone has it)
        return;
    }
    if (path === '/entry/close') { entryDrop(token); send(res, 200, 'text/plain', 'closed'); return; }
    send(res, 404, 'text/plain', 'not found');
}
// The list given (pickList: checked, the bad ones dropped) and its page: a tick per item, a
// filter box, Select all / none (of those shown), and Send to the TV (the keys ticked, by commas).
function pickList(body) {
    var o = null;
    try { o = JSON.parse(String(body || '')); } catch (e) { return null; }
    if (!o || !Array.isArray(o.items) || !o.items.length) { return null; }
    var seen = Object.create(null), items = [];
    o.items.slice(0, PICK_ITEMS).forEach(function (it) {
        if (!it || typeof it.k !== 'string' || !PICK_KEY.test(it.k) || seen[it.k]) { return; }
        seen[it.k] = true;
        items.push({ k: it.k, name: String(it.name == null ? '' : it.name).slice(0, 200), n: Math.max(0, parseInt(it.n, 10) || 0), on: !!it.on });
    });
    return items.length ? { title: String(o.title || '').slice(0, 200), items: items } : null;
}
function htmlEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function pickPage(title, pick) {
    var rows = pick.items.map(function (it) {
        return '<label class="r"><input type="checkbox" value="' + htmlEsc(it.k) + '"' + (it.on ? ' checked' : '') + '> <span>' + htmlEsc(it.name) + '</span>' + (it.n ? ' <i>' + it.n + '</i>' : '') + '</label>';
    }).join('');
    return entryHtml(title, (pick.title ? '<p>' + htmlEsc(pick.title) + '</p>' : '') +
        '<style>.r{display:flex;gap:10px;align-items:center;padding:10px 4px;border-bottom:1px solid #1f2633;font-size:17px}.r input{width:22px;height:22px;flex:none}.r span{flex:1}.r i{color:#9aa3b5;font-style:normal;font-size:14px}' +
        '.bar{display:flex;gap:8px;margin:12px 0}.bar button{margin:0;flex:1;background:#2a3346;color:#e6e9ef}#go{position:sticky;bottom:12px}</style>' +
        '<input id="q" type="search" autocomplete="off" placeholder="Filter"><div class="bar"><button type="button" id="all">Select all</button><button type="button" id="none">Select none</button></div>' +
        '<form method="post" id="fm"><div id="l">' + rows + '</div><input type="hidden" name="text" id="t"><button type="submit" id="go">Send to the TV</button></form>' +
        '<p>None ticked reads every group. It goes straight to your TV over your home network, <b>unencrypted</b>. This page stops working once it has been sent.</p>' +
        '<script>var L=[].slice.call(document.querySelectorAll(".r")),go=document.getElementById("go");' +
        'function n(){var c=L.filter(function(r){return r.firstChild.checked;}).length;go.textContent=c?"Send to the TV ("+c+")":"Send to the TV (every group)";}' +
        'function shown(){return L.filter(function(r){return r.style.display!=="none";});}' +
        'document.getElementById("q").oninput=function(){var q=this.value.toLowerCase();L.forEach(function(r){r.style.display=r.textContent.toLowerCase().indexOf(q)===-1?"none":"";});};' +
        'document.getElementById("all").onclick=function(){shown().forEach(function(r){r.firstChild.checked=true;});n();};' +
        'document.getElementById("none").onclick=function(){shown().forEach(function(r){r.firstChild.checked=false;});n();};' +
        'document.getElementById("l").onchange=n;n();' +
        'document.getElementById("fm").onsubmit=function(){document.getElementById("t").value=L.filter(function(r){return r.firstChild.checked;}).map(function(r){return r.firstChild.value;}).join(",")||"-";};</script>');
}
function entryHtml(title, body) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>' + title + '</title><style>body{font-family:-apple-system,Roboto,sans-serif;background:#0e1117;color:#e6e9ef;margin:0;padding:24px}' +
        'h1{font-size:22px;margin:0 0 16px}input,textarea{width:100%;box-sizing:border-box;font-size:17px;padding:12px;border-radius:10px;border:1px solid #2a3346;background:#161b26;color:#e6e9ef}' +
        'button{margin-top:14px;width:100%;font-size:17px;padding:12px;border:0;border-radius:10px;background:#818cf8;color:#0e1117;font-weight:600}p{color:#9aa3b5;font-size:15px}</style></head><body>' +
        '<h1>' + title + '</h1>' + body + '</body></html>';
}
function entryPage(req, res) {
    try {
        res.setHeader('Cache-Control', 'no-store');
        var m = /^\/e\/([0-9a-f]{32})(\/stremiok(?:-logs|-guide)?\.txt)?$/.exec(String(req.url || '')), e = m && _entries[m[1]];
        if (!e || e.sent) { send(res, 404, 'text/plain', 'Not here (it was used, or the TV closed it)'); return; }
        var title = ENTRY_TITLES[e.what];
        if (e.give !== null) {   // (an export: the file to copy, or download)
            if (req.method !== 'GET') { send(res, 405, 'text/plain', 'GET only'); return; }
            e.seen = true;
            var logs = e.what === 'givelog', guide = e.what === 'giveguide', fname = logs ? 'stremiok-logs.txt' : guide ? 'stremiok-guide.txt' : 'stremiok.txt';
            if (m[2]) { if (m[2] !== '/' + fname) { send(res, 404, 'text/plain', 'Not here'); return; } res.setHeader('Content-Disposition', 'attachment; filename="' + fname + '"'); send(res, 200, 'text/plain; charset=utf-8', e.give); return; }
            var esc = e.give.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            send(res, 200, 'text/html; charset=utf-8', entryHtml(title, (guide ? '<p>Each IPTV channel, its group, how it matched (ok, empty, unclear, none, noguide, failed), the TV guide and guide channel it got, and what was on, separated by tabs.</p>' : logs ? '<p>StremioK\'s recent problems and how long it took to start, with its version and the TV\'s. Keys and passwords are masked; still, look it over before sharing it publicly.</p>' +
                '<p>To report a problem: open an issue at <a href="https://github.com/Kepler75/StremioK/issues">github.com/Kepler75/StremioK/issues</a>, say what you did, what you expected and what happened instead, and attach this file (Download).</p>'
                : '<p>It holds your addon links, playlist logins, API keys and MAC addresses: keep it somewhere private. To restore it: Settings › Content › Import configuration file, ▣ From your phone, then choose this file there (or paste it).</p>') +
                '<textarea id="f" readonly rows="12">' + esc + '</textarea><button type="button" onclick="var f=document.getElementById(\'f\');f.focus();f.select();try{document.execCommand(\'copy\');this.textContent=\'Copied\';}catch(x){}">Copy</button>' +
                '<a href="/e/' + m[1] + '/' + fname + '" download="' + fname + '"><button type="button">Download</button></a><p>It came over your home network <b>unencrypted</b>. This page closes when the TV stops showing its code.</p>'));
            return;
        }
        if (m[2]) { send(res, 404, 'text/plain', 'Not here'); return; }
        if (req.method === 'GET' && e.pick) { e.seen = true; send(res, 200, 'text/html; charset=utf-8', pickPage(title, e.pick)); return; }
        var config = e.what === 'config', max = config ? CONFIG_MAX * 3 : e.what === 'picture' ? PICTURE_MAX : e.pick ? PICK_MAX : ENTRY_MAX;   // (a pasted file: its lines kept, %-encoded as sent)
        if (req.method === 'GET' && e.what === 'picture') {   // (a photo from the phone, made small here, on the phone: or an image's link)
            send(res, 200, 'text/html; charset=utf-8', entryHtml(title, '<form method="post" id="fm"><p>A photo from this phone</p><input id="pick" type="file" accept="image/*">' +
                '<img id="pv" alt="" style="display:none;width:120px;height:120px;border-radius:50%;margin:8px 0;object-fit:cover">' +
                '<p>Or an image\'s link</p><input id="ln" type="url" autocomplete="off" placeholder="https://…/picture.jpg">' +
                '<input type="hidden" name="text" id="t"><button type="submit">Send to the TV</button></form>' +
                '<p>A photo is cut to a square and made small (' + PICTURE_PX + ' × ' + PICTURE_PX + ') on this phone before it goes. It goes straight to your TV over your home network, <b>unencrypted</b>. This page stops working once it has been sent.</p>' +
                '<script>var t=document.getElementById("t");document.getElementById("pick").onchange=function(){var f=this.files&&this.files[0];if(!f){return;}var r=new FileReader();' +
                'r.onload=function(){var i=new Image();i.onload=function(){var s=Math.min(i.naturalWidth,i.naturalHeight),c=document.createElement("canvas");c.width=c.height=' + PICTURE_PX + ';' +
                'c.getContext("2d").drawImage(i,(i.naturalWidth-s)/2,(i.naturalHeight-s)/2,s,s,0,0,' + PICTURE_PX + ',' + PICTURE_PX + ');t.value=c.toDataURL("image/jpeg",0.85);var p=document.getElementById("pv");p.src=t.value;p.style.display="block";};i.src=r.result;};r.readAsDataURL(f);};' +
                'document.getElementById("fm").onsubmit=function(){if(!t.value){t.value=document.getElementById("ln").value.trim();}if(!t.value){return false;}};</script>'));
            return;
        }
        if (req.method === 'GET' && config) {   // (its link, as before; or the file itself, chosen from the phone's files or pasted)
            send(res, 200, 'text/html; charset=utf-8', entryHtml(title, '<form method="post"><p>A link to the file</p><input name="link" type="url" autocomplete="off" placeholder="https://…">' +
                '<p>Or the file itself (an export\'s stremiok.txt)</p><input id="pick" type="file" accept=".txt,.cfg,.conf,text/plain">' +
                '<textarea id="f" name="text" rows="8" autocomplete="off" placeholder="…or paste it here"></textarea>' +
                '<button type="submit">Send to the TV</button></form><p>It goes straight to your TV over your home network, <b>unencrypted</b>: use this only on a network you trust (a configuration file holds your tokens, passwords and keys). This page stops working once it has been sent.</p>' +
                '<script>document.getElementById("pick").onchange=function(){var f=this.files&&this.files[0];if(!f){return;}var r=new FileReader();r.onload=function(){document.getElementById("f").value=r.result;};r.readAsText(f);};</script>'));
            return;
        }
        if (req.method === 'GET') {
            var plain = ENTRY_TEXT[e.what];
            send(res, 200, 'text/html; charset=utf-8', entryHtml(title, '<form method="post"><input name="text" type="' + (plain ? 'text' : 'url') + '" autofocus autocomplete="off" placeholder="' + (plain || 'https://…') + '" required>' +
                '<button type="submit">Send to the TV</button></form><p>It goes straight to your TV over your home network, <b>unencrypted</b>: use this only on a network you trust' +
                (plain ? '' : ' (links to addons and playlists often carry your tokens or passwords)') + '. This page stops working once it has been sent.</p>'));
            return;
        }
        if (req.method !== 'POST') { send(res, 405, 'text/plain', 'GET or POST only'); return; }
        var body = '', size = 0, done = false;
        req.on('data', function (c) {
            if (done) { return; }
            size += c.length;
            if (size > max) { done = true; send(res, 413, 'text/plain', 'Too long'); return; }   // (the rest read and dropped: the connection stays usable)
            body += c;
        });
        req.on('end', function () {
            if (done) { return; }
            done = true;
            var tm = /(?:^|&)text=([^&]*)/.exec(body), lm = config && /(?:^|&)link=([^&]*)/.exec(body), text = '';
            try { text = tm ? decodeURIComponent(tm[1].replace(/\+/g, ' ')) : ''; } catch (e3) { text = ''; }
            if (!text.trim() && lm) { try { text = decodeURIComponent(lm[1].replace(/\+/g, ' ')); } catch (e4) { text = ''; } }   // (a link to the file, as before)
            text = config ? text.replace(/\r\n?/g, '\n').trim().slice(0, CONFIG_MAX) : text.replace(/[\r\n\t]+/g, ' ').trim();
            if (e.pick) {   // (the keys ticked, by commas: only those in the list; '-' for none)
                var known = Object.create(null); e.pick.items.forEach(function (it) { known[it.k] = true; });
                text = text === '-' ? '-' : text.split(',').filter(function (k) { return known[k]; }).join(',') || '-';
            }
            if (!text || !_entries[m[1]] || e.sent) { send(res, 400, 'text/plain', 'Nothing sent'); return; }
            e.text = text; e.sent = true;
            send(res, 200, 'text/html; charset=utf-8', entryHtml(title, '<p>Sent to your TV.</p>'));
        });
    } catch (err) { send(res, 500, 'text/plain', 'error'); }
}

// ---------- In-place updates (dev 2.5.4.4) ----------
// The installed .wgt stays as it is (its config.xml, its signature); a newer StremioK, from npm
// through jsDelivr, runs instead of its code: this service checks it, downloads it whole into
// <app data>/update/<version>/ and, from its next start, hands over to that copy's service
// (updHandoff, at the end of this file); index.html's boot writes that copy's page in, its files
// served from /app/<version>/. Only what the maintainer signed is used: update.json (every file's
// SHA-256 and size, the oldest installed version it runs on: minShell) and update.sig (its RSA
// signature, checked with service/update-key.pem). What needs a new .wgt (config.xml changed:
// a privilege, a service) says so and is left to your computer. A copy that doesn't start (its
// service three times, its page twice) is set aside; a newer .wgt installed by hand always wins.
// Only the sideloaded .wgt (TizenBrew updates itself). Nothing about you is sent.
var UPD_LATEST = ['https://data.jsdelivr.com/v1/packages/npm/stremiok/resolved?specifier=latest', 'https://registry.npmjs.org/stremiok/latest'];
var UPD_CDN = 'https://cdn.jsdelivr.net/npm/stremiok@{v}/';
var UPD_TRIES = 3, UPD_STALL_MS = 30000, UPD_PARALLEL = 2, UPD_MAX_FILES = 3000, UPD_MAX_BYTES = 200 * 1048576, UPD_SPARE = 16 * 1048576;
var _upd = { state: 'idle', why: '', latest: '', minShell: '', total: 0, done: 0, bytes: 0, size: 0, checkedAt: 0 };
var _updAgent = null;
function updNewer(a, b) {   // (is version a newer than b: "2.5.10" > "2.5.9")
    var x = String(a || '').split('.'), y = String(b || '').split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (+x[i] || 0) - (+y[i] || 0); if (d) { return d > 0; } }
    return false;
}
function updVersionOk(v) { return typeof v === 'string' && /^\d{1,4}(\.\d{1,4}){2,3}$/.test(v); }
// The version a config.xml next to a service file names (its <widget version="…">)
function updConfigVersion(serviceFile) {
    try {
        var t = String(require('fs').readFileSync(require('path').join(require('path').dirname(serviceFile), '..', 'config.xml'), 'utf8'));
        var m = /<widget\b[^>]*\sversion="([^"]+)"/.exec(t);
        return m && updVersionOk(m[1]) ? m[1] : '';
    } catch (e) { return ''; }
}
// What runs here (this file's version), and the installed .wgt's (the shell's: what an update must fit)
function updOwn() { return typeof __filename === 'string' ? updConfigVersion(__filename) : ''; }
function updShell() { return (typeof global !== 'undefined' && global.__stremiokUpd && global.__stremiokUpd.shell) || updOwn(); }
function updShellFile() { return (typeof global !== 'undefined' && global.__stremiokUpd && global.__stremiokUpd.shellFile) || (typeof __filename === 'string' ? __filename : ''); }
// Where updates are kept: the app's own folder (never the system's temporary one: emptied on a
// restart), null when there's none (or under TizenBrew)
function updDir() {
    if (UNDER_TIZENBREW || typeof __filename !== 'string') { return null; }
    var d = saveDir();
    if (!d || /\/stremiok-(app|tb)$/.test(d)) { return null; }
    return d + '/update';
}
function updKey() {
    try {
        var k = String(require('fs').readFileSync(require('path').join(require('path').dirname(updShellFile()), 'update-key.pem'), 'utf8'));
        return /-----BEGIN PUBLIC KEY-----/.test(k) ? k : '';
    } catch (e) { return ''; }
}
function updRead() {
    var s = null, d = updDir();
    try { s = JSON.parse(String(require('fs').readFileSync(d + '/state.json', 'utf8'))); } catch (e) {}
    s = s && typeof s === 'object' ? s : {};
    if (!s.bad || typeof s.bad !== 'object') { s.bad = {}; }
    return s;
}
function updWrite(s) {
    var d = updDir();
    if (!d) { return; }
    try { updMkdirs(d); require('fs').writeFileSync(d + '/state.json.tmp', JSON.stringify(s), { mode: 384 }); require('fs').renameSync(d + '/state.json.tmp', d + '/state.json'); } catch (e) { log('update: state not saved: ' + e.message); }
}
function updMkdirs(p) {
    var parts = p.split('/'), cur = '', fs = require('fs');
    for (var i = 1; i < parts.length; i++) { cur += '/' + parts[i]; try { fs.mkdirSync(cur, 448); } catch (e) {} }
}
function updRemove(p) {   // (a folder and what's in it)
    var fs = require('fs');
    try {
        if (fs.lstatSync(p).isDirectory()) { fs.readdirSync(p).forEach(function (n) { updRemove(p + '/' + n); }); fs.rmdirSync(p); }
        else { fs.unlinkSync(p); }
    } catch (e) {}
}
// A manifest checked: signed with the key, this version, safe paths, sizes in bounds -> it, or why not
function updManifest(text, sig, key, version) {
    var ok = false;
    try { var v = crypto.createVerify('RSA-SHA256'); v.update(text); ok = v.verify(key, String(sig || '').trim(), 'base64'); } catch (e) { ok = false; }
    if (!ok) { return { why: 'its signature isn’t StremioK’s' }; }
    var m = null;
    try { m = JSON.parse(text); } catch (e) { return { why: 'unreadable' }; }
    if (!m || m.version !== version || !updVersionOk(m.minShell || '') || !m.files || typeof m.files !== 'object') { return { why: 'not this version’s' }; }
    var names = Object.keys(m.files), total = 0;
    if (!names.length || names.length > UPD_MAX_FILES || !m.files['index.html'] || !m.files['service/index.js']) { return { why: 'incomplete' }; }
    for (var i = 0; i < names.length; i++) {
        var f = m.files[names[i]];
        if (!/^[A-Za-z0-9_][A-Za-z0-9_.\-]*(\/[A-Za-z0-9_][A-Za-z0-9_.\-]*)*$/.test(names[i]) || /(^|\/)\.\.?(\/|$)/.test(names[i]) || !f || !/^[0-9a-f]{64}$/.test(f[0]) || !(f[1] >= 0)) { return { why: 'a file it names isn’t safe: ' + names[i].slice(0, 80) }; }
        total += f[1];
    }
    if (total > UPD_MAX_BYTES) { return { why: 'too large' }; }
    m.size = total;
    return { manifest: m };
}
function updAgent() {
    if (!_updAgent) {
        var o = { keepAlive: true, maxSockets: UPD_PARALLEL };
        if (caList().length) { o.ca = caList(); }
        _updAgent = new https.Agent(o);
    }
    return _updAgent;
}
// One answer over https (redirects followed), at most max bytes -> cb(err, Buffer)
function updGet(url, max, cb, hops) {
    cb = once(cb);
    try {
        var pu = urllib.parse(url), sec = pu.protocol === 'https:';
        if (!sec && !(pu.protocol === 'http:' && updSource())) { cb(new Error('not https')); return; }
        var rq = (sec ? https : http).get({ hostname: pu.hostname, port: pu.port || (sec ? 443 : 80), path: pu.path, agent: sec ? updAgent() : undefined, headers: { 'User-Agent': 'StremioK' } }, function (r) {
            if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && (hops || 0) < 3) { r.resume(); updGet(urllib.resolve(url, r.headers.location), max, cb, (hops || 0) + 1); return; }
            if (r.statusCode !== 200) { r.resume(); cb(new Error('HTTP ' + r.statusCode)); return; }
            var parts = [], n = 0;
            r.on('data', function (c) { n += c.length; if (n > max) { rq.abort(); cb(new Error('too large')); return; } parts.push(c); });
            r.on('end', function () { cb(null, Buffer.concat(parts)); });
            r.on('error', function (e) { cb(e); });
        });
        rq.on('error', function (e) { cb(e); });
        rq.setTimeout(20000, function () { rq.abort(); cb(new Error('timed out')); });
    } catch (e) { cb(e); }
}
// One file, streamed into <file>.part, its SHA-256 worked out as it comes; stalled 30 s: given up
function updFetchTo(url, file, cb, hops) {
    cb = once(cb);
    var fs = require('fs'), h = crypto.createHash('sha256'), n = 0, out = null, last = Date.now(), stall = null, rq = null;
    function end(e, hex) { clearInterval(stall); if (out && e) { try { out.end(); } catch (x) {} } cb(e, hex, n); }
    try {
        var pu = urllib.parse(url), sec = pu.protocol === 'https:';
        if (!sec && !(pu.protocol === 'http:' && updSource())) { end(new Error('not https')); return; }
        rq = (sec ? https : http).get({ hostname: pu.hostname, port: pu.port || (sec ? 443 : 80), path: pu.path, agent: sec ? updAgent() : undefined, headers: { 'User-Agent': 'StremioK' } }, function (r) {
            if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && (hops || 0) < 3) { r.resume(); clearInterval(stall); updFetchTo(urllib.resolve(url, r.headers.location), file, cb, (hops || 0) + 1); return; }
            if (r.statusCode !== 200) { r.resume(); end(new Error('HTTP ' + r.statusCode)); return; }
            out = fs.createWriteStream(file + '.part', { mode: 420 });
            out.on('error', function (e) { end(e); });
            r.on('data', function (c) { last = Date.now(); h.update(c); n += c.length; out.write(c); });
            r.on('error', function (e) { end(e); });
            r.on('aborted', function () { end(new Error('cut off')); });
            r.on('end', function () { clearInterval(stall); out.end(function () { cb(null, h.digest('hex'), n); }); });
        });
        rq.on('error', function (e) { end(e); });
        stall = setInterval(function () { if (Date.now() - last > UPD_STALL_MS) { try { rq.abort(); } catch (e) {} end(new Error('nothing for 30 s')); } }, 5000);
    } catch (e) { end(e); }
}
function updFileHex(p) { try { return crypto.createHash('sha256').update(require('fs').readFileSync(p)).digest('hex'); } catch (e) { return ''; } }
// A test source, for trying an update on a TV before it's public: <app data>/update/source.json,
// { "latest": "<version>", "base": "http(s)://<host>/…/" } (put there by hand). What it offers is
// still checked with the installed key.
function updSource() {
    var o = null;
    try { o = JSON.parse(String(require('fs').readFileSync(updDir() + '/source.json', 'utf8'))); } catch (e) { return null; }
    return o && updVersionOk(o.latest) && /^https?:\/\/[^\s]+\/$/.test(o.base || '') ? o : null;
}
function updBase(v) { var src = updSource(); return src ? src.base + v + '/' : UPD_CDN.replace('{v}', v); }
function updLatest(i, cb) {
    var src = i === 0 ? updSource() : null;
    if (src) { log('update: test source ' + src.base + ', latest ' + src.latest); cb(null, src.latest); return; }
    if (i >= UPD_LATEST.length) { cb(new Error('no answer')); return; }
    updGet(UPD_LATEST[i], 65536, function (err, b) {
        var v = '';
        if (!err) { try { v = JSON.parse(b.toString('utf8')).version; } catch (e) {} }
        if (updVersionOk(v)) { cb(null, v); } else { updLatest(i + 1, cb); }
    });
}
function updSet(state, why) { _upd.state = state; _upd.why = why || ''; if (why) { log('update: ' + state + ': ' + why); } }
// Asks for the latest version; download: true fetches it too (Automatic, or asked in Settings)
function updCheck(download, cb) {
    cb = once(cb || function () {});
    if (/^(checking|downloading)$/.test(_upd.state)) { cb(); return; }
    var key = updKey();
    if (!updDir()) { updSet('off', 'nowhere to keep it'); cb(); return; }
    if (!key) { updSet('off', 'this version has no update key'); cb(); return; }
    updSet('checking');
    updLatest(0, function (err, latest) {
        _upd.checkedAt = Date.now();
        if (err) { updSet('failed', 'the latest version couldn’t be asked: ' + err.message); cb(); return; }
        _upd.latest = latest;
        var s = updRead(), own = updOwn();
        if (!updNewer(latest, own)) { updSet('current'); cb(); return; }
        if (s.ready === latest && updHas(latest)) { updSet('ready'); cb(); return; }
        if (s.bad[latest]) { updSet('bad', s.bad[latest]); cb(); return; }
        var base = updBase(latest);
        updGet(base + 'update.json', 1048576, function (e1, text) {
            if (e1) { updSet('noupdate', 'StremioK ' + latest + ' has no update package (' + e1.message + ')'); cb(); return; }
            updGet(base + 'update.sig', 8192, function (e2, sig) {
                var r = e2 ? { why: 'no signature' } : updManifest(text.toString('utf8'), sig.toString('utf8'), key, latest);
                if (!r.manifest) { updSet('failed', 'StremioK ' + latest + '’s update package: ' + r.why); cb(); return; }
                _upd.minShell = r.manifest.minShell; _upd.size = r.manifest.size;
                if (updNewer(r.manifest.minShell, updShell())) { updSet('reinstall', 'StremioK ' + latest + ' needs ' + r.manifest.minShell + ' or newer installed'); cb(); return; }
                if (!download) { updSet('available'); cb(); return; }
                updDownload(r.manifest, cb);
            });
        });
    });
}
function updHas(v) {   // (a version kept here, whole)
    try { return require('fs').statSync(updDir() + '/' + v + '/index.html').isFile() && require('fs').statSync(updDir() + '/' + v + '/service/index.js').isFile(); } catch (e) { return false; }
}
function updDownload(m, cb) {
    var fs = require('fs'), d = updDir(), part = d + '/' + m.version + '.part', names = Object.keys(m.files), next = 0, running = 0, failed = '', t0 = Date.now();
    dfOf(updDir().replace(/\/update$/, ''), function (df) {
        if (df && df.free < m.size * 2 + UPD_SPARE) { updSet('failed', 'not enough room: ' + Math.round(df.free / 1048576) + ' MB free, ' + Math.round((m.size * 2 + UPD_SPARE) / 1048576) + ' MB needed'); cb(); return; }
        updMkdirs(part);
        _upd.total = names.length; _upd.done = 0; _upd.bytes = 0;
        updSet('downloading');
        log('update: downloading StremioK ' + m.version + ', ' + names.length + ' files');
        function one() {
            if (failed) { if (!running) { updSet('failed', failed); cb(); } return; }
            if (next >= names.length) {
                if (running) { return; }
                try {
                    fs.writeFileSync(part + '/update.json', JSON.stringify(m));
                    updRemove(d + '/' + m.version);
                    fs.renameSync(part, d + '/' + m.version);
                } catch (e) { updSet('failed', 'not kept: ' + e.message); cb(); return; }
                var s = updRead();
                if (s.ready && s.ready !== m.version) { s.prev = s.ready; }
                s.ready = m.version; s.tries = 0;
                updWrite(s);
                updTidy(s);
                log('update: StremioK ' + m.version + ' ready (' + names.length + ' files, ' + Math.round(_upd.bytes / 1024) + ' KB in ' + (Date.now() - t0) + ' ms)');
                updSet('ready'); cb(); return;
            }
            var name = names[next++], f = m.files[name], p = part + '/' + name;
            try { if (fs.statSync(p).size === f[1] && updFileHex(p) === f[0]) { _upd.done++; one(); return; } } catch (e) {}   // (from a run cut short)
            running++;
            updMkdirs(p.split('/').slice(0, -1).join('/'));
            updFetchTo(updBase(m.version) + name, p, function (err, hex, n) {
                running--;
                if (err) { failed = failed || name + ': ' + err.message; }
                else if (hex !== f[0] || n !== f[1]) { failed = failed || name + ': not the file that was signed'; try { fs.unlinkSync(p + '.part'); } catch (e) {} }
                else { try { fs.renameSync(p + '.part', p); _upd.done++; _upd.bytes += n; } catch (e) { failed = failed || name + ': ' + e.message; } }
                one();
            });
        }
        for (var k = 0; k < UPD_PARALLEL; k++) { one(); }
    });
}
// Only the ready version, the one before it (to go back to) and the one running are kept
function updTidy(s) {
    var d = updDir(), keep = {}, fs = require('fs');
    if (!d) { return; }
    [s.ready, s.prev, typeof global !== 'undefined' && global.__stremiokUpd && global.__stremiokUpd.ver].forEach(function (v) { if (v) { keep[v] = true; } });
    try { fs.readdirSync(d).forEach(function (n) { if (/^\d/.test(n) && !keep[n] && n.indexOf('.part') === -1) { updRemove(d + '/' + n); } }); } catch (e) {}
}
// /app/<version>/<file>: a kept version's files, for the page (index.html's boot). Read-only,
// public code: no token needed (only the host is checked).
var UPD_TYPES = { js: 'application/javascript', css: 'text/css', html: 'text/html; charset=utf-8', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', md: 'text/plain; charset=utf-8', xml: 'text/xml' };
function updServe(path, res) {
    var m = /^\/app\/(\d{1,4}(?:\.\d{1,4}){2,3})\/(.+)$/.exec(path), d = updDir(), rel = '';
    try { rel = m ? decodeURIComponent(m[2]) : ''; } catch (e) { rel = ''; }
    var running = typeof global !== 'undefined' && global.__stremiokUpd && global.__stremiokUpd.ver;
    if (!m || !d || !rel || /(^|\/)\.\.?(\/|$)/.test(rel) || /[\x00\\]/.test(rel) || rel.charAt(0) === '/' || !(m[1] === updRead().ready || m[1] === running) || !updHas(m[1])) { send(res, 404, 'text/plain', 'not found'); return; }   // (the version ready, or the one running: not one set aside)
    require('fs').readFile(d + '/' + m[1] + '/' + rel, function (err, b) {
        if (err) { send(res, 404, 'text/plain', 'not found'); return; }
        send(res, 200, UPD_TYPES[rel.split('.').pop().toLowerCase()] || 'application/octet-stream', b);
    });
}
function updStatus() {
    var s = updRead();
    return { state: _upd.state, why: _upd.why, own: updOwn(), shell: updShell(), latest: _upd.latest, ready: s.ready && updHas(s.ready) ? s.ready : '', prev: s.prev || '',
        bad: s.bad, minShell: _upd.minShell, total: _upd.total, done: _upd.done, bytes: _upd.bytes, size: _upd.size, checkedAt: _upd.checkedAt, keyed: !!updKey(), dir: !!updDir() };
}
// /update/status, /update/check?get=1 (asks; get: downloads too), /update/ok (StremioK reached its
// Home: its tries counted again from 0), /update/bad?v= (its page didn't start: set aside),
// /update/installed (back to the installed .wgt), /update/source?latest=&base= (a test source,
// see updSource; none: cleared), /update/restart (this service stops; StremioK
// starts it again, which hands over to the version ready). StremioK only (entryAllowed).
function updControl(req, res, path, query) {
    if (!entryAllowed(req, query)) { send(res, 403, 'text/plain', 'not allowed'); return; }
    var q = {};
    String(query || '').split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
    var s;
    if (path === '/update/status') { send(res, 200, 'application/json', JSON.stringify(updStatus())); return; }
    if (path === '/update/check') {
        if (q.get === '1') { updCheck(true); setTimeout(function () { send(res, 200, 'application/json', JSON.stringify(updStatus())); }, 50); return; }
        updCheck(false, function () { send(res, 200, 'application/json', JSON.stringify(updStatus())); });
        return;
    }
    if (path === '/update/ok') { s = updRead(); if (s.tries) { s.tries = 0; updWrite(s); } send(res, 200, 'application/json', JSON.stringify(updStatus())); return; }
    if (path === '/update/bad' && updVersionOk(q.v || '')) {
        s = updRead(); s.bad[q.v] = String(q.why || 'it didn’t start').slice(0, 200);
        if (s.ready === q.v) { s.ready = ''; }
        updWrite(s); updSet('bad', s.bad[q.v]); log('update: StremioK ' + q.v + ' set aside: ' + s.bad[q.v]);
        send(res, 200, 'application/json', JSON.stringify(updStatus())); return;
    }
    if (path === '/update/source') {   // (the test source set, or cleared: see updSource)
        try {
            if (q.latest && q.base) { updMkdirs(updDir()); require('fs').writeFileSync(updDir() + '/source.json', JSON.stringify({ latest: q.latest, base: q.base }), { mode: 384 }); }
            else { require('fs').unlinkSync(updDir() + '/source.json'); }
        } catch (e) {}
        send(res, 200, 'application/json', JSON.stringify({ source: updSource() })); return;
    }
    if (path === '/update/installed') { s = updRead(); s.ready = ''; updWrite(s); if (_upd.state === 'ready') { updSet('idle'); } send(res, 200, 'application/json', JSON.stringify(updStatus())); return; }
    if (path === '/update/restart') {
        send(res, 200, 'text/plain', 'restarting');
        log('update: restarting, as StremioK asked');
        setTimeout(function () { try { process.exit(0); } catch (e) {} }, 300);
        return;
    }
    send(res, 404, 'text/plain', 'not found');
}
// At start: the version ready runs instead of this one, its service from its folder in this
// process (its data where this one's is: STREMIOK_DATA). Not when this already is that copy, a
// newer .wgt was installed by hand since, or it failed to start UPD_TRIES times. -> true: handed over.
function updHandoff() {
    if (UNDER_TIZENBREW || typeof __filename !== 'string' || typeof global === 'undefined' || global.__stremiokUpd) { return false; }
    if (typeof process !== 'undefined' && process.env && process.env.STREMIOK_DATA) { return false; }   // (Android: its own)
    var d = updDir();
    if (!d) { return false; }
    var s = updRead(), v = s.ready, own = updOwn();
    if (!v) { return false; }
    if (!updNewer(v, own) || !updHas(v)) { if (!updNewer(v, own)) { s.ready = ''; updWrite(s); log('update: StremioK ' + own + ' installed, newer than ' + v + ': that one put aside'); } return false; }
    if ((s.tries || 0) >= UPD_TRIES) { s.bad[v] = 'its service didn’t keep running'; s.ready = ''; s.tries = 0; updWrite(s); log('update: StremioK ' + v + ' set aside: its service stopped ' + UPD_TRIES + ' times'); return false; }
    var file = d + '/' + v + '/service/index.js', m = null;
    try { m = JSON.parse(String(require('fs').readFileSync(d + '/' + v + '/update.json', 'utf8'))); } catch (e) {}
    if (!m || !m.files || !m.files['service/index.js'] || updFileHex(file) !== m.files['service/index.js'][0]) { s.bad[v] = 'its files changed on the TV'; s.ready = ''; updWrite(s); log('update: StremioK ' + v + ' set aside: its service isn’t the one checked'); return false; }
    s.tries = (s.tries || 0) + 1; updWrite(s);
    try {
        process.env.STREMIOK_DATA = saveDir();
        global.__stremiokUpd = { ver: v, shell: own, shellFile: __filename };
        log('update: StremioK ' + v + ' runs instead of the installed ' + own);
        require(file);
        return true;
    } catch (e) {
        try { delete global.__stremiokUpd; delete process.env.STREMIOK_DATA; } catch (e2) {}
        s = updRead(); s.bad[v] = 'its service failed: ' + String(e && e.message).slice(0, 120); s.ready = ''; updWrite(s);
        log('update: StremioK ' + v + ' set aside: ' + s.bad[v]);
        return false;
    }
}

var server = http.createServer(handle);
server.maxConnections = MAX_CONNECTIONS;
server.on('error', function (err) { log('listen error: ' + (err && (err.code || err.message))); });
server.on('clientError', function (err, socket) { try { socket.destroy(); } catch (e) {} });
// ---------- YouTube on 2016 TVs (Tizen 2.4) ----------
// Their player (tried there, probes 7b and 7c) plays YouTube's H.264 versions but not its VP9 ones,
// and freezes or closes on YouTube's sound playlists: their segments are HLS "packed audio" (an ID3
// tag with the start time, then raw AAC ADTS frames), which it doesn't take, while it plays a
// separate sound playlist of MPEG-TS. So for such a TV (/yt?…&old=1, from the app) the master keeps
// its H.264 versions only (all of them when it has none), and its sound playlist comes through here
// (/yta), each segment rewrapped as MPEG-TS as it passes (/yts, packedToTs). YouTube's own links
// only; no token, as /yt (nothing but YouTube's files is fetched).
function avcOnly(text) {
    var lines = text.split(/\r?\n/), out = [], kept = 0, i = 0;
    while (i < lines.length) {
        if (lines[i].indexOf('#EXT-X-STREAM-INF') === 0) { if (/CODECS="avc1/.test(lines[i])) { out.push(lines[i], lines[i + 1] || ''); kept++; } i += 2; continue; }
        out.push(lines[i]); i++;
    }
    return kept ? out.join('\n') : text;
}
function oldTvMaster(text) {
    return text.split('\n').map(function (l) {   // (YouTube puts URI= before TYPE=)
        if (l.indexOf('#EXT-X-MEDIA:') !== 0 || !/TYPE=AUDIO/.test(l)) { return l; }
        return l.replace(/URI="([^"]+)"/, function (all, u) { return 'URI="http://127.0.0.1:' + PORT + '/yta?u=' + encodeURIComponent(u) + '"'; });
    }).join('\n');
}
function oldTvSound(res, path, query) {
    var u = '';
    (query || '').split('&').forEach(function (kv) { if (kv.indexOf('u=') === 0) { try { u = decodeURIComponent(kv.slice(2)); } catch (e) {} } });
    if (!/^https:\/\/[a-z0-9.-]+\.(googlevideo|youtube)\.com\//.test(u)) { send(res, 400, 'text/plain', 'not YouTube\'s'); return; }
    if (path === '/yta') {   // the sound playlist: its segments through /yts
        liveGet(u, { ua: TV_UA }, 2097152, function (err, body, at) {
            if (err || !body) { send(res, (err && err.status) || 502, 'text/plain', 'playlist: ' + ((err && err.message) || 'empty')); return; }
            send(res, 200, 'application/vnd.apple.mpegurl', body.toString('utf8').split(/\r?\n/).map(function (l) {
                if (!l || l.charAt(0) === '#') { return l; }
                return 'http://127.0.0.1:' + PORT + '/yts?u=' + encodeURIComponent(urllib.resolve(at || u, l));
            }).join('\n'));
        });
        return;
    }
    liveGet(u, { ua: TV_UA }, 16777216, function (err, body) {
        if (err || !body) { send(res, (err && err.status) || 502, 'text/plain', 'segment: ' + ((err && err.message) || 'empty')); return; }
        var ts = body[0] === 0x47 ? body : packedToTs(body);   // (already TS: as it is)
        if (!ts) { send(res, 502, 'text/plain', 'not packed audio'); return; }
        send(res, 200, 'video/mp2t', ts);
    });
}
// Packed audio -> MPEG-TS: PAT, PMT (one AAC ADTS stream, PID 0x101, its PCR), PES packets of up to
// 4 frames each, timed from the ID3 timestamp (com.apple.streaming.transportStreamTimestamp, 90 kHz).
var ATS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function atsCrc(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
        c ^= bytes[i] << 24;
        for (var k = 0; k < 8; k++) { c = (c & 0x80000000) ? ((c << 1) ^ 0x04C11DB7) : (c << 1); }
        c >>>= 0;
    }
    return [(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255, c & 255];
}
function atsId3(b) {   // -> { end: where the frames start, pts: the 90 kHz start or null }
    if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) { return { end: 0, pts: null }; }
    var ver = b[3], size = ((b[6] & 127) << 21) | ((b[7] & 127) << 14) | ((b[8] & 127) << 7) | (b[9] & 127), end = 10 + size, pts = null, o = 10;
    while (o + 10 <= end && o + 10 <= b.length) {
        var id = b.toString('binary', o, o + 4);
        var fs = ver === 4 ? ((b[o + 4] & 127) << 21) | ((b[o + 5] & 127) << 14) | ((b[o + 6] & 127) << 7) | (b[o + 7] & 127) : b.readUInt32BE(o + 4);
        if (!fs || /\0/.test(id)) { break; }
        if (id === 'PRIV') {
            var body = b.slice(o + 10, Math.min(o + 10 + fs, b.length)), z = -1;
            for (var i = 0; i < body.length; i++) { if (body[i] === 0) { z = i; break; } }
            if (z > 0 && body.toString('binary', 0, z) === 'com.apple.streaming.transportStreamTimestamp' && body.length >= z + 9) {
                pts = (body[z + 4] & 1) * 4294967296 + body.readUInt32BE(z + 5);
            }
        }
        o += 10 + fs;
    }
    return { end: end, pts: pts };
}
function atsPts(p, mark) {   // 5 bytes: '0010' (PTS only), 33 bits with markers
    var hi = Math.floor(p / 1073741824) % 8, mid = Math.floor(p / 32768) % 32768, lo = p % 32768;
    return [mark | (hi << 1) | 1, (mid >> 7) & 255, ((mid & 127) << 1) | 1, (lo >> 7) & 255, ((lo & 127) << 1) | 1];
}
function atsPcr(p) {
    return [Math.floor(p / 33554432) % 256, Math.floor(p / 131072) % 256, Math.floor(p / 512) % 256, Math.floor(p / 2) % 256, ((p % 2) << 7) | 0x7E, 0];
}
function atsPacket(pid, pusi, cc, chunk, pcr) {
    var p = allocBuffer(188), i;
    p.fill(0xFF);
    p[0] = 0x47; p[1] = (pusi ? 0x40 : 0) | ((pid >> 8) & 31); p[2] = pid & 255;
    var af = pcr !== null && pcr !== undefined ? [0x10].concat(atsPcr(pcr)) : [];
    if (!af.length && chunk.length >= 184) { p[3] = 0x10 | (cc & 15); chunk.copy(p, 4, 0, 184); return p; }
    var afLen = 183 - chunk.length;   // (the payload fills the rest exactly)
    p[3] = 0x30 | (cc & 15); p[4] = afLen;
    if (afLen > 0) { p[5] = 0; for (i = 0; i < af.length; i++) { p[5 + i] = af[i]; } }
    chunk.copy(p, 5 + afLen);
    return p;
}
function atsSection(bytes) { var b = bytes.concat(atsCrc(bytes)); var out = bufFrom([0].concat(b)); return out; }
// buf: one packed-audio segment -> a TS segment (null when it isn't packed audio)
function packedToTs(buf) {
    var id3 = atsId3(buf), o = id3.end, frames = [], rate = 0;
    while (o + 7 <= buf.length) {
        if (buf[o] !== 0xFF || (buf[o + 1] & 0xF0) !== 0xF0) { o++; continue; }
        var flen = ((buf[o + 3] & 3) << 11) | (buf[o + 4] << 3) | (buf[o + 5] >> 5);
        if (flen < 7 || o + flen > buf.length) { break; }
        if (!rate) { rate = ATS_RATES[(buf[o + 2] >> 2) & 15] || 0; }
        frames.push(buf.slice(o, o + flen));
        o += flen;
    }
    if (!frames.length || !rate) { return null; }
    var base = id3.pts !== null ? id3.pts : 0, out = [], cc = 0;
    out.push(atsPacket(0, true, 0, atsSection([0x00, 0xB0, 0x0D, 0x00, 0x01, 0xC1, 0x00, 0x00, 0x00, 0x01, 0xF0, 0x00]), null));
    out.push(atsPacket(0x1000, true, 0, atsSection([0x02, 0xB0, 0x12, 0x00, 0x01, 0xC1, 0x00, 0x00, 0xE1, 0x01, 0xF0, 0x00, 0x0F, 0xE1, 0x01, 0xF0, 0x00]), null));
    for (var f = 0; f < frames.length; f += 4) {
        var group = frames.slice(f, f + 4), data = Buffer.concat(group);
        var pts = Math.round(base + f * 1024 * 90000 / rate) % 8589934592;
        var hdr = [0, 0, 1, 0xC0, 0, 0, 0x80, 0x80, 5].concat(atsPts(pts, 0x20));
        var len = 3 + 5 + data.length;   // (after the length field: flags, header length, PTS, data)
        if (len <= 65535) { hdr[4] = len >> 8; hdr[5] = len & 255; }
        var pes = Buffer.concat([bufFrom(hdr), data]), at = 0, first = true;
        while (at < pes.length) {
            var max = first ? 176 : 184, take = Math.min(max, pes.length - at);
            out.push(atsPacket(0x101, first, cc++, pes.slice(at, at + take), first ? pts : null));
            at += take; first = false;
        }
    }
    return Buffer.concat(out);
}

// (a newer version downloaded and ready runs instead: its own service listens; see updHandoff)
if (!updHandoff()) {
    server.listen(PORT, '127.0.0.1', function () {
        log('YouTube resolver on 127.0.0.1:' + PORT + (UNDER_TIZENBREW ? ' (TizenBrew)' : '') + (typeof global !== 'undefined' && global.__stremiokUpd ? ' (StremioK ' + global.__stremiokUpd.ver + ', downloaded)' : ''));
    });
}
