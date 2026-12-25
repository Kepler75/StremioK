# StremioK for Samsung Tizen TVs (Tizen 2.4+)

StremioK is a from-scratch Stremio-addon streaming client for Samsung Tizen TVs.
It was originally built for a 2017 UN50MU6100 running Tizen 3.0
(~Chromium 47) and is also tested on a 2021 QN55Q80AAG running Tizen 6.0. A user reports it working on Tizen 4 too, and
another on a [2016 TV](docs/INSTALL.md#2016-tvs-tizen-24).

Tizen TVs run web apps, not Android APKs: StremioK is ES5 JavaScript, HTML and CSS for
their old Chromium, playing video through Samsung's AVPlay API.

- **[Installation guide](docs/INSTALL.md)**: the three ways to put it on your TV.
- **[User guide](docs/USER-GUIDE.md)**: how to use it, task by task.
- **[Troubleshooting](docs/TROUBLESHOOTING.md)**: when something doesn't work.
- **[Privacy and data](docs/PRIVACY.md)**: what's kept on the TV, and what's sent where.
- **[Settings reference](docs/SETTINGS.md)**: every setting, its choices and default.
- **[Changelog](CHANGELOG.md)**: what changed in each version.
- **[Developer guide](docs/DEVELOPER-GUIDE.md)**: how it's put together, and running it in a
  browser.
- **[Security policy](docs/SECURITY.md)**: reporting a vulnerability, privately.

## Highlights

- **Your addons:** catalogs, details, sources and subtitles from the Stremio addons you add
  (Cinemeta and OpenSubtitles to start with), in the order you choose.
- **Home** with Watching (Continue Watching, synced with **Trakt** or **Stremio** if you connect them), Movies,
  Series, IPTV, Guide, Radio, Sports, YouTube and Local tabs; **Discover** to browse any catalog in full;
  **Search** across every addon that can search, and people by name.
- **Title pages:** ranked sources with **▶ Play best**, trailers, ratings (IMDb, Rotten
  Tomatoes… with your own API keys), seasons and episodes with their own pages,
  *Cast & more*, *More like this* and collections.
- **The player:** resume where you stopped, skip intros, recaps and credits, next episode,
  subtitles (addons', the file's own, and your own files) with your choice of look, audio
  tracks remembered, switching source mid-playback, private viewing.
- **IPTV and radio** from your M3U playlists, Xtream accounts and Stalker portals (with their
  films and series), with CH+ / CH−.
- **YouTube:** live channels, trailers, and your own YouTube channels, playlists and searches,
  with SponsorBlock, DeArrow, chapters and captions.
- **Local:** the videos on a USB drive or a network folder (WebDAV, SMB, DLNA), matched to their titles.
- **Jellyfin, Emby and Plex:** your server's libraries on Home, its files as sources.
- **18 languages** ([translating](docs/TRANSLATING.md)).
- **Nuvio plugins** (2017+ TVs): plugins made for the Nuvio apps as sources
  ([what they are, and the risks](docs/PLUGINS.md)).
- **Torrents**, through Stremio's streaming server or a TorrServer you run.
- **Made for the remote:** D-pad navigation throughout; ▶ Play on a movie, episode or channel plays
  its top source at once; hold OK for more where offered; zoom up to 140%.

## Install

Three ways, all covered step by step in the **[installation guide](docs/INSTALL.md)**:

- **TizenBrew** (Tizen 3.0 to 6.0): add the NPM module `stremiok`. No certificate needed, but
  [its player is limited](docs/INSTALL.md#tizenbrew-has-no-tv-player) (no audio switching).
- **Apps2Samsung:** installs a [release](https://github.com/Kepler75/StremioK/releases)'s
  `.wgt`, signing it with your own Samsung certificate. No Tizen Studio needed.
- **Tizen Studio:** build the `.wgt` from this repository and sideload it.

## First steps

1. **Addons:** add the addons you use, by link, or bring them in from your Stremio account,
   AIOManager or a configuration file. A stream addon that gives HTTP(S) links (for example
   through a debrid service), or a torrent addon with a streaming server you run, is what makes
   titles playable.
2. **API keys**, optional: your own TMDB, OMDb and MDBList keys add ratings, *Cast & more*,
   *where to watch* and episode trailers.
3. **Trakt** or **Stremio**, optional: connect to share watched marks and Continue Watching.
4. **IPTV**, optional: your M3U playlist links, an Xtream account (its server, username and
   password) or a Stalker portal (its address and MAC address).
5. **A USB drive or network folder**, optional: plug a drive in, or add a network folder; the
   Local tab appears.

The user guide's [Getting started](docs/USER-GUIDE.md#getting-started) covers each.

## Content / legal note

This app hosts **no** media. It is a client for the open Stremio addon protocol: catalogs and
metadata come from the addons you install (**Cinemeta** by default), and playable sources from
the **stream addons you add yourself**. Streams
that only expose a torrent `infoHash` play only through a streaming server you run (Stremio's
or TorrServer): this app embeds no torrent or debrid engine. Nuvio plugins are third-party code
you add; StremioK neither hosts nor checks what they find.
> **Note on WatchHub:** StremioK doesn't install it: its answers say it's only for clients
> Stremio authorizes in writing. "Where to watch" comes from TMDB instead (with a TMDB key).

The **IPTV** feature likewise hosts no content: you supply your own M3U playlist URLs, Xtream
accounts or Stalker portals. For YouTube entries, the bundled service finds the video's stream; the video itself
comes straight from YouTube. No video or audio is kept: everything plays straight from its
source, unless you download it to your own USB drive. StremioK keeps only your progress, settings
and caches, on the TV ([Privacy and data](docs/PRIVACY.md#what-stays-on-the-tv)).

**DRM:** StremioK doesn't break or bypass copy protection. A protected channel plays only with
the license server or keys its playlist gives (Widevine and PlayReady through the TV's player,
ClearKey through Shaka Player), as in Kodi and other players. StremioK can't tell where a
playlist's keys come from: use only streams and keys you're entitled to; what you add is your
responsibility.

## Known limitations

- Under TizenBrew there's no TV player (only the `.wgt` has it): one audio track per file, no
  built-in subtitle tracks, no PlayReady or Widevine channels; opening apps depends on TizenBrew.
- No StremioK account: settings, addons and progress stay on the TV, in a profile per person if
  you like. The only syncs are optional: Trakt and your Stremio account.
- Subtitles use an HTML overlay; gzipped (`.gz`) subtitle files aren't decoded.
- Faster playback (2×, 4×) has no sound (the TV's player mutes it), and there's no
  HDR / frame-rate mode switching (not available to web apps on Tizen 3).
- Text fields use the TV's keyboard, or **your phone**: a QR code opens a one-time page on your
  home network, over plain HTTP, so use it only on a network you trust (links carry tokens).
- "Where to watch" sources open the app on its home screen, or on the title only where an
  addon you added gives the app's own link and the app takes it.
- YouTube depends on YouTube's undocumented behavior: its changes may need updates.

## Thanks

Much of the IPTV side (the channel list in the player, live TV behind the menus, catch-up, the
channel browser, guides by country, fixes for big Xtream playlists) comes from
[ediziks' fork](https://github.com/ediziks/StremioK). Thank you, ediziks!

Some buffering and skipping options come from [GingerJones' StremioK Fast](https://github.com/GingerJones/StremioKFast). Thank you!

## License

MIT: see [LICENSE](LICENSE).

It includes [Shaka Player](https://github.com/shaka-project/shaka-player) 5.3.3 (© Google LLC,
Apache License 2.0: [js/vendor/SHAKA-LICENSE](js/vendor/SHAKA-LICENSE)), loaded only to play
ClearKey channels. Nuvio plugins' runtime (`js/vendor/quickjs/`: quickjs-emscripten, cheerio,
crypto-js; MIT, with BSD and ISC parts, licenses there) loads only when a plugin runs.

Nuvio features use Nuvio's published backend
([self-host](https://github.com/NuvioMedia/self-host), Apache License 2.0); StremioK isn't
affiliated with Nuvio, and it may stop working if Nuvio changes it.

The service's SMB, DLNA and WebDAV Digest clients are adapted from
[Tessel](https://github.com/PatrickSt1991/tessel-tizen-tv) (© 2026 Patrick, MIT License).

The service's DTS decoder and AC-3 encoder (`service/vendor/`, by TheHangMan97) are derived
from [FFmpeg](https://ffmpeg.org) and stay under the GNU LGPL 2.1 or later
([service/vendor/COPYING.LGPL](service/vendor/COPYING.LGPL)); their C sources are in
`service/vendor/src/`.

Skip timestamps come partly from [SkipDB](https://skipdb.tv), whose data is published under
the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (see its
[DATA-LICENSE](https://github.com/SkipDB-TV/skipdb/blob/main/DATA-LICENSE)). StremioK only
reads it through SkipDB's public API and keeps none of it.

`js/qrcode.js` is [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by
Kazuhiko Arase (MIT), unchanged; it draws the TV's QR codes (sign-ins, entering text from your
phone, Continue on phone, an addon's Share and Configure).
