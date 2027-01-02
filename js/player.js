/* Player: playback via Tizen AVPlay, with an HTML5 <video> fallback for desktop dev.
   Global namespace: Player
   The code lives in js/player-core.js, player-store.js, player-lang.js, player-quality.js,
   player-subs.js, player-audio.js and player-controls.js (loaded before this file, in that
   order); this file just assembles the public API. */
var Player = (function (P) {
    'use strict';
    // A menu's items as Home Assistant's options: labels made unique ("English (2)"), each with
    // its item (each(label, item)); now(label): the chosen one's.
    function haList(items, out, now, each) {
        var seen = {};
        items.forEach(function (it) {
            var l = String(it.label || '').replace(/\s+/g, ' ').trim().slice(0, 90) || '?', n = 2, base = l;
            while (seen[l]) { l = base + ' (' + (n++) + ')'; }
            seen[l] = true;
            out.push(l);
            if (it.sel && now) { now(l); }
            if (each) { each(l, it); }
        });
    }
    return {
        init: P.init, play: P.play, handleKey: P.handleKey, isActive: P.isActive, inUse: P.inUse, isBehind: P.isBehind, isPreview: P.isPreview, behindKey: P.behindKey, fromBehind: P.fromBehind,
        exit: P.exit, continueList: P.continueList, getResume: P.getResume, removeProgress: P.removeProgress,
        getSubCfg: P.getSubCfg, setSubCfg: P.setSubCfg, getAudioCfg: P.getAudioCfg, setAudioCfg: P.setAudioCfg,
        // What's playing, for Home Assistant (js/homeassistant.js): null when nothing is
        nowPlaying: function () {
            var S = P.S;
            if (!S || !S.active || !S.ctx) { return null; }
            var started = !!S.playing || S.cur > 0;   // (before that the player counts as paused: opening)
            var info = null;
            try { info = P.streamFacts ? P.streamFacts() : null; } catch (e) {}
            return { info: info, ctx: S.ctx, cur: P.placeNow(), dur: S.dur, isLive: !!S.isLive, playing: started, buffering: !!S.buffering, paused: started && !!(P.isPaused && P.isPaused()) };
        },
        // Home Assistant's selects: the audio tracks and subtitle languages as the menus list them
        // (labels made unique), the chosen ones; haPick: one chosen by its label -> true if found.
        haTracks: function () {
            var S = P.S;
            if (!S || !S.active || !S.ctx || !P.audioMenu || !P.langMenu) { return null; }
            var out = { audio: [], subtitles: [], audio_now: '', subtitles_now: '' };
            try { haList(P.audioMenu().items.filter(function (it) { return it.track; }), out.audio, function (l) { out.audio_now = l; }); } catch (e) {}
            try { haList(P.langMenu(true).items.filter(function (it) { return it.lang; }), out.subtitles, function (l) { out.subtitles_now = l; }); } catch (e2) {}
            return out;
        },
        haPick: function (kind, label) {
            var S = P.S, found = null;
            if (!S || !S.active || !S.ctx) { return false; }
            var items = kind === 'audio' ? P.audioMenu().items.filter(function (it) { return it.track; }) : P.langMenu(true).items.filter(function (it) { return it.lang; });
            haList(items, [], null, function (l, it) { if (l === label) { found = it; } });
            if (!found) { return false; }
            if (found.choose) { found.choose(); } else { found.run(); }
            return true;
        },
        isWatched: P.isWatched, watchedState: P.watchedState, watchedAt: P.watchedAt, watchedSince: P.watchedSince, progressFor: P.progressFor,
        addToContinue: P.addToContinue, setWatched: P.setWatched, setWatchedMany: P.setWatchedMany, clearUnwatched: P.clearUnwatched,
        isPrivate: P.isPrivate, setPrivate: P.setPrivate, privateNow: P.privateNow, playerCfg: P.playerCfg, setPlayerCfg: P.setPlayerCfg, langName: P.langName, lang2: P.lang2, langKey: P.langKey,
        SUB_FONTS: P.SUB_FONTS, SUB_COLORS: P.SUB_COLORS, SUB_BGS: P.SUB_BGS, SUB_EDGES: P.SUB_EDGES, SUB_POSITIONS: P.SUB_POSITIONS
    };
})(PlayerParts);
