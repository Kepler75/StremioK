/* Player, part 6 of 7 — audio tracks: the remembered or preferred one picked once playback
   runs, switching, and the audio menu.
   Parts share one namespace, PlayerParts (P): see js/player-core.js. */
(function (P) {
    'use strict';
    var S = P.S;
    var avplay = P.avplay;   // (P.useAV: the TV's player's playback or the page's, as it is now: see player-core's engineFor)

    // ----- from the other parts -----
    function doAVSeek() { return P.doAVSeek.apply(null, arguments); }   // core
    function getAudioCfg() { return P.getAudioCfg.apply(null, arguments); }   // store
    function recallAudio() { return P.recallAudio.apply(null, arguments); }   // store
    function rememberAudio() { return P.rememberAudio.apply(null, arguments); }   // store
    function infoLang() { return P.infoLang.apply(null, arguments); }   // lang
    function langKey() { return P.langKey.apply(null, arguments); }   // lang
    function langMatches() { return P.langMatches.apply(null, arguments); }   // lang
    function langName() { return P.langName.apply(null, arguments); }   // lang
    function langRank() { return P.langRank.apply(null, arguments); }   // lang
    function trackInfo() { return P.trackInfo.apply(null, arguments); }   // lang
    function trackLang() { return P.trackLang.apply(null, arguments); }   // lang
    function closeMenu() { return P.closeMenu.apply(null, arguments); }   // controls

    var _audioIdx = null;    // currently selected audio track index
    var _audioPending = false; // apply the remembered/preferred track once playback is running
    var _audioSteadySince = 0; // when playback was last seen running without buffering/seeking
    // The automatic pick (Safe) waits for playback to settle, but only briefly (1.2.5: it
    // used to be 1.5 s after a seek plus 1.5 s steady, 3-4 s of the wrong language on a
    // resume; 1.6.1: 600 + 700 ms, about 1.5 s): the second steady play-time report.
    var AUDIO_QUIET_MS = 300;    // after a seek (the resume one) before counting
    var AUDIO_STEADY_MS = 400;   // then this long playing without buffering
    var AUDIO_REWIND_S = 6;      // a switch's reload starts this far back (see selectAudio)
    // The 2017 TV's player crashes on a jump made within a few seconds of the resume one (an
    // audio switch's reload 3 s after a resume: StremioK gone; 10 s or 20 s in: fine). So the
    // reload never comes within SETTLE_MS of the start / resume or of a jump: the track
    // switches at once, its reload waits (_reseek), and is dropped if you jump meanwhile.
    // How long is yours (Settings › Audio › Wait after a start or jump): 0, 3, 6 or 10 s (the
    // default: what the 2017 TV needed; a newer TV may do with less).
    function settleMs() { return getAudioCfg().wait * 1000; }
    var _reseek = null;          // { at, mark: S.lastSeekAt when it was asked }

    function resetAudio() { _audioIdx = null; _audioPending = false; _reseek = null; _held = null; }
    // Playback is starting. The track is picked only once it's running (play-time ticks):
    // selected before play(), the TV records the choice but keeps decoding the default
    // track, and then ignores re-selecting it.
    // (Not on a YouTube video: its stream's own audio plays, the original, see the service's
    // keepOriginalAudio; switching tracks on one right after it starts can hang the 2017
    // TV's player. The menu still offers the others.)
    function audioOnStart() { _audioPending = !(S.ctx && S.ctx.yt); _audioSteadySince = 0; _reseek = null; }   // (a reload still due was the last open's)
    // The sound may still be switched or reloaded (a seek) on its own: a built-in subtitle waits (player-subs).
    P.audioSettling = function () { return !!(_audioPending || _reseek || _held || S.buffering || S.pendingSeek != null || Date.now() - S.lastSeekAt < AUDIO_QUIET_MS); };
    function audioOnTick() {
        if (_held) { _audioPending = false; }   // (your pick, waiting: not the automatic one over it)
        if (_held && !busyWhy()) { makeHeld(); }   // (a switch held: made now it plays)
        if (_audioPending) { maybeApplyAudio(); }
        if (_reseek && Date.now() >= _reseek.at) {
            var r = _reseek; _reseek = null;
            if (S.lastSeekAt === r.mark) { reloadAudio(); }   // (a jump of yours since: it reloaded the audio)
        }
    }
    // Quick (1.6.1, Settings › Audio › Switching): the track is picked as soon as the stream
    // is ready, before it plays, and the opening seek (the resume one, or to the start) makes
    // the player load its audio from that track: no wrong language first, no second
    // buffering. true: picked (the caller seeks). Safe: once it plays, as before. Not on
    // live streams (nothing to seek) or YouTube videos.
    function audioOnReady() {
        if (!P.useAV || S.isLive || (S.ctx && S.ctx.yt) || getAudioCfg().switch === 'safe') { return false; }
        var tracks = getAudioTracks();
        _audioIdx = playingAudioIndex(tracks);
        _audioPending = false;   // (decided here: not again once it plays)
        // (the service already put the track to play first — your pick, your languages, or a DTS /
        // PCM track converted on the TV — #53: a switch then was refused, and the menu ticked
        // the AC-3 track while the converted one played)
        var c = S.ctx;
        if (c && ((c._audioOrder && c._audioOrder.length) || (c._dts && c._dtsTrack >= 0))) { return false; }
        var pos = preferredPos(tracks);
        if (pos < 0 || tracks[pos].index === _audioIdx) { return false; }
        if (!setAudioTrack(tracks[pos].index)) { return false; }   // (refused: the menu keeps the one playing)
        _audioIdx = tracks[pos].index;
        U.log('player', 'Audio picked before playback (Quick): ' + audioLabel(tracks[pos], pos));
        U.toast(U.t('Audio: {track}', { track: audioLabel(tracks[pos], pos) }));
        return true;
    }

    function getAudioTracks() {
        if (P.useAV) {
            try {
                var all = avplay.getTotalTrackInfo() || [];
                var out = [];
                for (var i = 0; i < all.length; i++) {
                    if (('' + all[i].type).toUpperCase() === 'AUDIO') { out.push(all[i]); }
                }
                return out;
            } catch (e) { return []; }
        }
        try {
            var at = S.videoEl.audioTracks, arr = [];
            if (at) {
                for (var j = 0; j < at.length; j++) {
                    arr.push({ index: j, extra_info: JSON.stringify({ language: at[j].language || at[j].label }) });
                }
            }
            return arr;
        } catch (e2) { return []; }
    }

    // Position in `tracks` of a remembered choice, or -1: the same track on the same
    // source, else a track in the same language (same channel count preferred).
    function rememberedAudioPos(tracks, mem) {
        var i, info, lang = langKey(mem.lang), own = P.fileTracks ? P.fileTracks('audio', tracks) : null;
        var ownOf = function (k) { return own ? own[k] || null : null; };   // (the file's header: a 2016 TV names no language)
        if (mem.url === (S.ctx && S.ctx.url)) {
            for (i = 0; i < tracks.length; i++) {
                info = trackInfo(tracks[i]);
                if (tracks[i].index === mem.index && langKey(trackLangOf(info, ownOf(i))) === lang) { return i; }
            }
        }
        if (!lang || lang === 'und') { return -1; }
        var sameLang = -1;
        for (i = 0; i < tracks.length; i++) {
            info = trackInfo(tracks[i]);
            if (langKey(trackLangOf(info, ownOf(i))) !== lang) { continue; }
            if ('' + (trackChOf(info, ownOf(i)) || '') === '' + (mem.ch || '')) { return i; }
            if (sameLang < 0) { sameLang = i; }
        }
        return sameLang;
    }

    // The TV can accept an audio switch made while playback is still starting (right after
    // the first frame, or around the resume seek) without its decoder following: it then
    // reports the new track while the old one keeps playing, and ignores picking the new
    // one again. So the automatic pick waits until playback has run steadily for a moment.
    function maybeApplyAudio() {
        var now = Date.now();
        if (S.buffering || S.pendingSeek != null || now - S.lastSeekAt < AUDIO_QUIET_MS) { _audioSteadySince = 0; return; }
        if (!_audioSteadySince) { _audioSteadySince = now; return; }
        if (now - _audioSteadySince < AUDIO_STEADY_MS) { return; }
        _audioPending = false;
        try { applyPreferredAudio(); } catch (e) {}
    }

    // Once a stream is ready, pick the audio track: the one last chosen for this title,
    // else one in the preferred language, else leave the first track (the stream's
    // default) playing.
    function applyPreferredAudio() {
        var tracks = getAudioTracks();
        _audioIdx = playingAudioIndex(tracks);
        // (opened with a DTS track converted, #53: that's the choice, first in the file — not picked
        // again by language and channels, which chose the 6-channel AC-3 over the stereo PCM, the TV
        // refused the switch, and the menu marked a track that wasn't playing)
        if (P.dtsLabel && P.dtsLabel()) { U.log('player', 'Audio: the converted DTS track kept (it plays first), not picked again'); return; }
        var pos = preferredPos(tracks);
        if (pos >= 0 && tracks[pos].index !== _audioIdx) { selectAudio(tracks[pos].index, U.t('Audio: {track}', { track: audioLabel(tracks[pos], pos) })); }
    }
    // The track to play (its position in tracks), or -1: leave the one playing.
    function preferredPos(tracks) {
        if (tracks.length < 2) { return -1; }
        // (an episode: its own choice, else the one made last in the series — by its language)
        var pos = -1, mem = (S.ctx && S.ctx._audio) || recallAudio(S.ctx && S.ctx.id) || (seriesOf(S.ctx) && recallAudio(seriesOf(S.ctx)));
        if (mem) { pos = rememberedAudioPos(tracks, mem); }
        if (pos < 0) {
            // preferred language, then the second choice ("Default" = first track, no preference)
            var cfg = getAudioCfg();
            var prefs = cfg.lang === 'default' ? [] : [cfg.lang];
            if (prefs.length && cfg.lang2 !== 'none' && cfg.lang2 !== cfg.lang) { prefs.push(cfg.lang2); }
            // (the track playing already in that language: kept, not swapped for another
            // track in it, e.g. the first English one when the file plays its second)
            // (a commentary track, by the file's header, only when the language has nothing else)
            var playing = -1, own = P.fileTracks ? P.fileTracks('audio', tracks) : null;
            var talk = function (i) { return !!(own && own[i] && own[i].commentary); };
            for (var k = 0; k < tracks.length; k++) { if (tracks[k].index === _audioIdx) { playing = k; break; } }
            // (a variant chosen, English (UK): its tracks first, by the TV's language or the file's tag / name)
            var vr = function (pref, i) { var f = (own && own[i]) || {}; return P.variantRank(pref, { lang: infoLang(trackInfo(tracks[i])), bcp: f.bcp, name: f.name }); };
            // (a track's language: the file's own when its header names it — a TV can label them all
            // wrongly, Tizen 8 said "rus" for an English one, #37 / #40 — else the TV's)
            var langOf = function (i) { var f = own && own[i]; return (f && f.lang && f.lang !== 'und') ? f.lang : infoLang(trackInfo(tracks[i])); };
            // (DTS / TrueHD on a TV that can't play them — Samsung's from 2018, Tizen 4 on: another track
            // in the language first, #40)
            var unplayable = function (i) { return noDts() && DTS_LIKE.test(((own && own[i] && own[i].codec) || '') + ' ' + (trackInfo(tracks[i]).fourCC || '')); };
            for (var p = 0; p < prefs.length && pos < 0; p++) {
                var cand = [];
                for (var i = 0; i < tracks.length; i++) { if (langMatches(prefs[p], langOf(i))) { cand.push(i); } }
                if (!cand.length) { continue; }
                var score = function (i) { return (talk(i) ? 10 : 0) + (unplayable(i) ? 5 : 0) + vr(prefs[p], i); };
                var top = cand.slice().sort(function (a, b) { return score(a) - score(b) || a - b; })[0];
                pos = playing >= 0 && cand.indexOf(playing) !== -1 && score(playing) === score(top) ? playing : top;
            }
            // (neither language in it, or none set: the track the file marks as its default — the TV
            // plays its first whatever the file says, #40 — unless that's one it can't play)
            if (pos < 0 && own) {
                for (var d = 0; d < tracks.length; d++) { if (own[d] && own[d].default && !unplayable(d)) { pos = d; break; } }
                if (pos >= 0 && tracks[pos].index === _audioIdx) { pos = -1; }
            }
        }
        return pos;
    }
    var DTS_LIKE = /\bdts|truehd|mlp|audio\/x-dts/i;
    function noDts() { return !!(P.tizenMajor && P.tizenMajor() >= 4); }
    // The audio track that plays once the pick is made (preferredPos, else the one playing), for the
    // player's DTS check (player-core's dtsCheck): { tracks, pos, kind: 'dts' | 'truehd' | '' }.
    // The languages you want for this file — your choice for this title (or its series), then your
    // first and second language — ahead of the first one the TV lists: [] when it lists the first
    // (.listed) or none is set (Default); null when it can't tell (no tracks listed).
    P.audioMissingLangs = function () {
        var tracks = getAudioTracks();
        if (!tracks.length) { return null; }
        var cfg = getAudioCfg(), mem = recallAudio(S.ctx && S.ctx.id) || (seriesOf(S.ctx) && recallAudio(seriesOf(S.ctx))), want = [], out = [];
        if (mem && mem.lang && mem.lang !== 'und') { want.push(mem.lang); }
        if (cfg.lang && cfg.lang !== 'default') { want.push(cfg.lang); if (cfg.lang2 && cfg.lang2 !== 'none') { want.push(cfg.lang2); } }
        for (var i = 0; i < want.length; i++) {
            if (P.audioListsLang(want[i])) { out.listed = true; return out; }
            if (out.indexOf(want[i]) === -1) { out.push(want[i]); }
        }
        return out;
    };
    // Whether the TV lists a track in that language (the file's own name for it where known).
    P.audioListsLang = function (lang) {
        if (!lang) { return false; }
        var tracks = getAudioTracks(), own = P.fileTracks ? P.fileTracks('audio', tracks) : null;
        for (var i = 0; i < tracks.length; i++) {
            var f = own && own[i], l = (f && f.lang && f.lang !== 'und') ? f.lang : infoLang(trackInfo(tracks[i]));
            if (l && langMatches(lang, l)) { return true; }
        }
        return false;
    };
    P.audioToPlay = function () {
        var tracks = getAudioTracks(), pos = preferredPos(tracks);
        if (pos < 0) { var now = playingAudioIndex(tracks); for (var k = 0; k < tracks.length; k++) { if (tracks[k].index === now) { pos = k; break; } } }
        if (pos < 0 && tracks.length) { pos = 0; }
        var own = P.fileTracks ? P.fileTracks('audio', tracks) : null, what = pos >= 0 ? ((own && own[pos] && own[pos].codec) || '') + ' ' + (trackInfo(tracks[pos]).fourCC || '') : '';
        return { tracks: tracks, pos: pos, own: own, kind: /truehd|mlp/i.test(what) ? 'truehd' : DTS_LIKE.test(what) ? 'dts' : '' };
    };

    // The audio track the player is on: AVPlay reports it (a file can flag a track
    // other than the first as its default); otherwise assume the first track.
    // The file's 24-bit PCM track made 16 bit (#53) is the one playing: the player's info line says
    // so only then — another track picked, the service still passes the converted one along, and
    // the line kept saying "PCM 24 bit → 16 bit" while the E-AC-3 track played.
    P.pcmPlaying = function () {
        var conv = P.pcmConverted ? P.pcmConverted() : -1;
        if (conv < 0) { return false; }
        if (!S.mi || !S.mi.audio || !P.fileTracks) { return true; }
        var all = getAudioTracks(), own = P.fileTracks('audio', all), ix = _audioIdx !== null ? _audioIdx : playingAudioIndex(all);
        if (!own) { return true; }
        for (var i = 0; i < all.length; i++) { if (all[i].index === ix) { return S.mi.audio.indexOf(own[i]) === conv; } }
        return true;
    };
    function playingAudioIndex(tracks) {
        if (P.useAV) {
            try {
                var now = avplay.getCurrentStreamInfo() || [];
                for (var i = 0; i < now.length; i++) {
                    if (('' + now[i].type).toUpperCase() !== 'AUDIO') { continue; }
                    for (var j = 0; j < tracks.length; j++) { if (tracks[j].index === now[i].index) { return now[i].index; } }
                }
            } catch (e) {}
        }
        return tracks.length ? tracks[0].index : null;
    }

    // A track's language and channels: the TV's, else the file's header's (own) — a 2016 TV (Tizen
    // 2.4) states neither, its channels "0" (an idea sent in for 2016 TVs; probe 5).
    function trackLangOf(info, own) {
        var tl = info ? infoLang(info) : '';
        if (tl && tl !== 'und') { return tl; }
        return own && own.lang && own.lang !== 'und' ? own.lang : '';
    }
    function trackChOf(info, own) {
        var n = parseInt('' + ((info && (info.channels || info.channel)) || ''), 10);
        if (n > 0) { return n; }
        n = own ? parseInt('' + (own.channels || ''), 10) : 0;
        return n > 0 ? n : 0;
    }
    function ownAt(n) { return P.fileTrack ? P.fileTrack('audio', getAudioTracks(), n) : null; }
    function audioLabel(tr, n) {
        var info = trackInfo(tr), own = ownAt(n);
        var lang = trackLangOf(info, own), ch = trackChOf(info, own);
        var parts = [lang || U.t('Audio {n}', { n: n + 1 })];
        if (ch) { parts.push(ch + 'ch'); }
        return parts.join('  ·  ');
    }
    // Menu wording: "English  ·  6ch  ·  EAC3  (eng)"; the raw tag keeps regional
    // variants apart (es-419 vs es-ES).
    function audioMenuLabel(tr, n, own) {
        var info = trackInfo(tr), lang = trackLangOf(info, own);
        var ch = trackChOf(info, own), codec = info.fourCC || info.codec || '';
        var parts = [lang ? langName(lang) : U.t('Audio {n}', { n: n + 1 })];
        if (ch) { parts.push(ch + 'ch'); }
        if (codec || (own && own.codec)) { parts.push(('' + (codec || own.codec)).toUpperCase()); }   // (the TV's codec, else the file's)
        var label = parts.join('  ·  ');
        label = (lang && langName(lang).toLowerCase() !== ('' + lang).toLowerCase()) ? label + '  (' + lang + ')' : label;
        var note = own && P.fileTrackNote ? P.fileTrackNote(own) : '';   // (its own name, from the file's header: "Commentary with the director")
        // (the file's DTS track, the TV handed it converted: said so — the TV's codec is the new one)
        var conv = own && own.codec === 'dts' && !/dts/i.test('' + codec) && P.dtsLabel ? P.dtsLabel() : '';
        // (the file's 24-bit PCM track the TV plays made 16 bit, #53: said so on that one)
        if (!conv && own && own.codec === 'pcm' && P.pcmConverted && S.mi && S.mi.audio && S.mi.audio.indexOf(own) === P.pcmConverted()) { conv = P.pcmLabel(); }
        if (conv) { label += '  ·  ' + conv; }
        return note ? label + '  ·  ' + note : label;
    }

    // force: the track picked is the one the TV already reports. If you can still hear
    // another language, the TV took an earlier switch without following it, and it
    // ignores re-picking the same track; stepping through a different track first makes
    // it switch for real (the manual workaround, in one press).
    function selectAudio(index, message, force) {
        S.avCheckFrom = Date.now();   // (the sound settles first: see the player's checkLiveAV; not settleFrom, which times this switch's own reload)
        // (a file through StremioK's service: opened again where it is with that track first, not
        // switched in place — the TV's switch froze there, #37; the TV then starts on it)
        // (a converted DTS playing: any other track opens the file again, never in place — the
        // service is still sending the converted sound, #53: the first switch stuttered)
        var leaving = !!(P.dtsLabel && P.dtsLabel()) && index !== playingAudioIndex(getAudioTracks());
        if (P.useAV && (index !== _audioIdx || leaving) && P.audioReopen && P.audioReopen(index)) {
            _held = null; _audioIdx = null; _audioPending = false;
            U.toast(message || U.t('Audio track changed'));
            return;
        }
        if (P.useAV) {
            var why = busyWhy();
            if (why) { hold(index, message, force, why); return; }
            if (force) {
                var tracks = getAudioTracks();
                for (var k = 0; k < tracks.length; k++) {
                    if (tracks[k].index !== index) { setAudioTrack(tracks[k].index); break; }
                }
            }
            var asked = Date.now();
            U.log('player', 'Audio switch to track ' + index + (force ? ' (again)' : '') + '. The TV lists: ' + rawAudio() + '. Playing: ' + playingRaw());
            if (!setAudioTrack(index)) { hold(index, message, false, 'refused'); return; }
            _held = null;
            if (P.subsAfterAudio) { P.subsAfterAudio(); }   // (the 2017 TV drops back to its first text track on an audio switch)
            setTimeout(function () {   // (what the TV says it plays once it's had time: a switch it took without following shows here)
                if (S.active && _audioIdx === index && Date.now() - asked < 10000) { U.log('player', 'Audio switch to track ' + index + ': the TV now plays ' + playingRaw()); }
            }, SWITCH_CHECK_MS);
            // A seek makes the player reload audio from the selected track instead of carrying
            // on with what it had buffered (movies/episodes; live can't seek): now, or once
            // SETTLE_MS have passed since the start / resume or a jump (see above).
            if (!S.isLive && S.playStarted) {
                var settled = Math.max(S.settleFrom || 0, S.lastSeekAt || 0) + settleMs();
                if (Date.now() >= settled) { _reseek = null; reloadAudio(); }
                else { _reseek = { at: settled, mark: S.lastSeekAt }; }
            }
        } else {
            try { var at = S.videoEl.audioTracks; for (var i = 0; i < at.length; i++) { at[i].enabled = (i === index); } } catch (e3) {}
        }
        _audioIdx = index;
        U.toast(message || U.t('Audio track changed'));
    }

    // A series' episode: the series it's in (its choice of audio carries to the next episodes).
    function seriesOf(ctx) {
        return ctx && ctx.type === 'series' && ctx.parent && ctx.parent !== ctx.id ? 'series:' + ctx.parent : null;
    }

    // The player starts at the next keyframe after where it's sent, which can be seconds on:
    // sent AUDIO_REWIND_S back, a few seconds play again (in the new language) rather than
    // being skipped.
    function reloadAudio() {
        var back = Math.max(0, P.reopenPlace() - AUDIO_REWIND_S);
        P.moveJump(back);
        S.cur = back;
        doAVSeek(back, 0);
    }

    // true: the TV took it (asked as a number, else as text); false: it refused both.
    function setAudioTrack(index) {
        try { avplay.setSelectTrack('AUDIO', index); return true; }
        catch (e) {
            try { avplay.setSelectTrack('AUDIO', '' + index); return true; }
            catch (e2) { U.log('player', 'Audio track ' + index + ' refused by the TV: ' + trackError(e2) + ' (as a number: ' + trackError(e) + ')'); return false; }
        }
    }
    // The TV refuses a switch while paused or while a jump is still going on (it says it plays
    // meanwhile), PLAYER_ERROR_INVALID_OPERATION (2.3.0.2, issue 17: the menu ticked the track,
    // the audio stayed). Such a switch is held (_held) and made at the first play-time report
    // once it plays on, steadily; one it still refuses, held again, up to HOLD_TRIES times.
    var _held = null;            // { index, message, force, tries, file: its track in the file }
    var SEEK_BUSY_MS = 1500, HOLD_TRIES = 4;
    function busyWhy() {
        if (!S.playStarted) { return 'opening'; }   // (still opening: the TV can take it and not follow it)
        if (P.isPaused()) { return 'paused'; }
        if (S.buffering || S.pendingSeek != null) { return 'buffering'; }
        if (Date.now() - (S.lastSeekAt || 0) < SEEK_BUSY_MS) { return 'jumping'; }
        return '';
    }
    function hold(index, message, force, why) {
        var tries = _held && _held.index === index ? _held.tries + 1 : 0;
        if (tries >= HOLD_TRIES) {
            _held = null;
            U.log('player', 'Audio switch to track ' + index + ': still refused after ' + HOLD_TRIES + ' tries, left');
            U.toast(U.t('The TV didn’t switch the audio: choose it again'), 4000);
            return;
        }
        var first = !_held || _held.index !== index;
        var tracks = getAudioTracks(), at = tracks.map(function (t) { return t.index; }).indexOf(index);
        _held = { index: index, message: message, force: force, tries: tries, file: fileOrder(tracks.length)[at] };
        _audioIdx = index;   // (the menu ticks it meanwhile)
        if (first) { U.log('player', 'Audio switch to track ' + index + ' held (' + why + '): made once it plays on'); }
        if (first && why === 'paused') { U.toast(U.t('{what}: when you carry on', { what: message || U.t('Audio track changed') }), 3000); }
    }
    // The file's tracks in the order the TV lists them: those the service put first, then the others.
    function fileOrder(n) {
        var c = S.ctx, out = ((c && c._audioServed && (c._audioPlays || c._audioOrder)) || []).slice();
        for (var i = 0; i < n; i++) { if (out.indexOf(i) === -1) { out.push(i); } }
        return out;
    }
    // The switch held, made: the same track of the file, which can have another index by now (opened
    // again meanwhile with the service's order: lateOrder). Playing already then: nothing to switch.
    function makeHeld() {
        var h = _held, tracks = getAudioTracks(), t = tracks[fileOrder(tracks.length).indexOf(h.file)], index = t ? t.index : h.index;
        if (index !== h.index && index === playingAudioIndex(tracks)) { _held = null; _audioIdx = index; U.toast(h.message || U.t('Audio track changed')); return; }
        selectAudio(index, h.message, h.force);
    }
    // ----- Diagnostics: what the TV said of its audio tracks around a switch -----
    var SWITCH_CHECK_MS = 2500;
    function trackError(e) { return ('' + ((e && (e.name || e.code)) || '') + ' ' + ((e && e.message) || '')).replace(/\s+/g, ' ').trim().slice(0, 120) || 'no reason given'; }
    function rawOf(t) { return t.index + ' ' + ('' + (t.extra_info == null ? '' : t.extra_info)).replace(/\s+/g, ' ').slice(0, 160); }
    // its audio tracks as it lists them (getTotalTrackInfo): index, then what it says of each
    function rawAudio() {
        try {
            var l = (avplay.getTotalTrackInfo() || []).filter(function (t) { return t && ('' + t.type).toUpperCase() === 'AUDIO'; }).map(rawOf);
            return l.length ? l.join(' | ') : 'none';
        } catch (e) { return U.t('(unreadable: {why})', { why: trackError(e) }); }
    }
    // the audio track it says is playing (getCurrentStreamInfo)
    function playingRaw() {
        try {
            var now = (avplay.getCurrentStreamInfo() || []).filter(function (t) { return t && ('' + t.type).toUpperCase() === 'AUDIO'; });
            return now.length ? rawOf(now[0]) : 'none reported';
        } catch (e) { return U.t('(unreadable: {why})', { why: trackError(e) }); }
    }

    // No TV player (TizenBrew: the TV gives it only to installed apps; a desktop browser): the
    // page's <video> plays a file's first audio track whatever is chosen (the TV's engine ignores
    // its audioTracks; checked on the Tizen 6 TV, issue 17), so the menu says so instead.
    function cantSwitch() { return !avplay; }
    function cantSwitchText() {
        return (typeof YTPlay !== 'undefined' && YTPlay.installMode && YTPlay.installMode() === 'tizenbrew')
            ? U.t('Under TizenBrew only a file’s first audio track plays: the TV gives its own player only to installed apps. The sideloaded app can switch.')
            : U.t('Here only a file’s first audio track plays (no TV player).');
    }
    // Tracks sorted by language (preferred languages first) and named in full, so the
    // same language's tracks sit together.
    function audioMenu() {
        var cfg = getAudioCfg(), prefs = [cfg.lang, cfg.lang2].filter(function (x) { return x && x !== 'default' && x !== 'none'; });
        var all = getAudioTracks(), own = P.fileTracks ? P.fileTracks('audio', all) : null;
        var tracks = all.map(function (tr, i) { return { tr: tr, n: i, k: langKey(trackLang(tr)) }; });
        // (the file's DTS tracks this TV leaves out of its list: there too, converted once chosen)
        (P.dtsHidden ? P.dtsHidden() : []).forEach(function (h) { tracks.push({ hid: h, n: all.length + h.fi, k: langKey(h.f.lang || '') }); });
        tracks.sort(function (a, b) {
            var ra = langRank(a.k, prefs), rb = langRank(b.k, prefs);
            if (ra !== rb) { return ra - rb; }
            var na = langName(a.k), nb = langName(b.k);
            return na !== nb ? (na < nb ? -1 : 1) : a.n - b.n;
        });
        var idx = 0, stuck = cantSwitch() && tracks.length > 1;
        var items = tracks.map(function (x, i) {
            if (x.hid) { return hiddenItem(x.hid); }
            var tr = x.tr;
            if (tr.index === _audioIdx) { idx = i; }
            return { label: audioMenuLabel(tr, x.n, own && own[x.n]), sel: (tr.index === _audioIdx),
                run: function () {
                    if (stuck) { closeMenu(); U.toast(cantSwitchText(), 6000); return; }
                    // re-picking the checked track re-applies it (see selectAudio)
                    selectAudio(tr.index, U.t('Audio: {track}', { track: audioLabel(tr, x.n) }), tr.index === _audioIdx);
                    var info = trackInfo(tr), fOwn = own && own[x.n];
                    var sel = { url: S.ctx.url, index: tr.index, lang: trackLangOf(info, fOwn), ch: trackChOf(info, fOwn) || '' };
                    S.ctx._audio = sel;   // (opened again: kept in private viewing too)
                    rememberAudio(S.ctx.id, sel);
                    if (seriesOf(S.ctx)) { rememberAudio(seriesOf(S.ctx), { url: sel.url, index: sel.index, lang: sel.lang, ch: sel.ch }); }
                    closeMenu();
                } };
        });
        items.forEach(function (it) { it.track = true; });   // (the tracks themselves: Home Assistant's list, js/homeassistant.js)
        // A live channel: its sound straight from the server, or repacked by StremioK's service
        // (player-core's setLiveSound), after its tracks.
        var ls = P.liveSound ? P.liveSound() : null;
        if (ls) {
            [[false, U.t('Sound: straight from the server'), U.t('Already straight from the server')], [true, U.t('Sound: repacked by StremioK’s service'), U.t('Already repacked by StremioK’s service')]].forEach(function (o) {
                var on = o[0] === ls.repacked;
                items.push({ label: o[1], sel: on, detail: on && ls.mine ? U.t('your choice') : '', run: function () {
                    closeMenu();
                    if (on) { U.toast(o[2], 2500); return; }
                    P.setLiveSound(o[0]);
                } });
            });
        }
        // Audio delay (an MKV, through StremioK's service: player-core's setAudioDelay), after the tracks
        if (P.canDelay && P.canDelay()) {
            // (◀ ▶ change it in steps, the file opened again once they stop — one reopen, not one a
            // step; OK: the list of values)
            var dItem = { label: U.t('Audio delay'), detail: delayName(P.audioDelay()) + '   ◀ ▶', run: function () { P.pushMenu(delayMenu()); } };
            dItem.lr = function (dir) {
                if (_delayPend === null) { _delayPend = P.audioDelay(); }
                _delayPend = Math.max(-P.DELAY_MAX, Math.min(P.DELAY_MAX, _delayPend + dir * P.DELAY_STEP));
                dItem.detail = delayName(_delayPend) + '   ◀ ▶';
                if (_delayTimer) { clearTimeout(_delayTimer); }
                _delayTimer = setTimeout(function () {
                    var v = _delayPend; _delayPend = null; _delayTimer = null;
                    if (v !== P.audioDelay() && P.setAudioDelay(v)) { U.toast(U.t('Audio delay: {what}', { what: delayName(v) }), 2500); }
                }, DELAY_SETTLE_MS);
            };
            items.push(dItem);
        }
        if (stuck) { return { title: U.t('Audio track'), items: items, idx: idx, wide: true, node: U.el('div', 'sm-detail', cantSwitchText()) }; }
        return { title: U.t('Audio track'), items: items, idx: idx };
    }
    // A DTS track of the file the TV doesn't list: "English  ·  6ch  ·  DTS → PCM (converted on the TV)".
    function hiddenItem(h) {
        var f = h.f, lang = f.lang && f.lang !== 'und' ? f.lang : '';
        var parts = [lang ? langName(lang) : U.t('Audio {n}', { n: h.fi + 1 })];
        if (f.channels) { parts.push(f.channels + 'ch'); }
        parts.push(h.label);
        var note = P.fileTrackNote ? P.fileTrackNote(f) : '';
        return { label: parts.join('  ·  ') + (note ? '  ·  ' + note : ''), sel: false,
            run: function () {
                closeMenu();
                if (cantSwitch()) { U.toast(cantSwitchText(), 6000); return; }
                var sel = { url: S.ctx.url, index: -1, lang: lang, ch: '' };   // (remembered by its language: the TV's index comes once it's converted)
                S.ctx._audio = sel; _held = null;   // (over an earlier pick, as in audioMenu; the one still held isn't made after this one)
                rememberAudio(S.ctx.id, sel);
                if (seriesOf(S.ctx)) { rememberAudio(seriesOf(S.ctx), sel); }
                if (P.dtsChoose && P.dtsChoose(h.fi)) { _audioIdx = null; U.toast(U.t('Audio: {track}', { track: parts.join('  ·  ') })); }
            } };
    }
    var _delayPend = null, _delayTimer = null, DELAY_SETTLE_MS = 1200;   // (◀ ▶ on Audio delay: the value being picked, applied once they stop)
    function delayName(ms) { return ms ? U.t('{ms} ms', { ms: (ms > 0 ? '+' : '−') + Math.abs(ms) }) + '  ' + (ms > 0 ? U.t('(sound later)') : U.t('(sound earlier)')) : U.t('Off'); }
    function delayMenu() {
        var now = P.audioDelay(), items = [], idx = 0;
        for (var ms = -P.DELAY_MAX; ms <= P.DELAY_MAX; ms += P.DELAY_STEP) {
            (function (v) {
                if (v === now) { idx = items.length; }
                items.push({ label: delayName(v), sel: v === now, run: function () {
                    P.closeMenu();
                    if (v === now) { return; }
                    if (P.setAudioDelay(v)) { U.toast(U.t('Audio delay: {what}', { what: delayName(v) }), 2500); }
                } });
            })(ms);
        }
        return { title: U.t('Audio delay'), items: items, idx: idx, node: U.el('div', 'sm-detail', U.t('Sound out of step with the picture: later if it comes too early (lips move after you hear them), earlier if too late. Kept for this title; the file plays through StremioK’s service.')) };
    }
    // A live channel with no sound on the track picked (the player's checkLiveAV): its first
    // track again, where another was picked. false: nothing to go back to.
    function fallbackDefaultAudio() {
        var tracks = getAudioTracks();
        if (tracks.length < 2 || _audioIdx === null || _audioIdx === tracks[0].index) { return false; }
        selectAudio(tracks[0].index, U.t('No sound: back to the first audio track…'), true);
        return true;
    }

    // ----- for the other parts (and js/player.js) -----
    P.resetAudio = resetAudio; P.audioOnStart = audioOnStart; P.audioOnTick = audioOnTick; P.audioOnReady = audioOnReady;
    P.getAudioTracks = getAudioTracks; P.applyPreferredAudio = applyPreferredAudio; P.audioMenu = audioMenu; P.fallbackDefaultAudio = fallbackDefaultAudio;
})(PlayerParts);
