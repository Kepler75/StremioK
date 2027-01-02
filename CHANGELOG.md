# Changelog

What changed in each version of StremioK, newest first. How everything works is in the
[user guide](docs/USER-GUIDE.md).

## 2.5.6 — 2027-01-02
New:
- **Progress bar while paused:** *Settings › Playback › Player screen*, under *While paused*: like
  the progress bar (as before), 8 seconds, 30 seconds or the whole pause. The title's details stay
  with it.

Changed:
- **2016 TVs:** StremioK's service starts a few seconds after StremioK opens, not at the first play
  that needs it, as it can take about 2 minutes to start there (by tbogdan in #55, thanks!).
- **The player's clock** and its *Ends* line are right-aligned at the screen's edge.

Fixed:
- **An episode or film watched on another device** (its place in Continue Watching from Trakt or
  your Stremio account) started from the beginning when you picked a source. It now plays from
  that place.

## 2.5.5 — 2026-12-31
New:
- **StremioK can update itself** (Off by default, starting from 2.5.5): *Settings › About ›
  Updates*: Automatic, Ask first or Off. A newer version is downloaded, checked as the one
  StremioK published, and opens the next time you start StremioK; your settings stay.
- **Two channel browser previews:** *Settings › Home › IPTV tab*. *Preview* plays the channel you
  press OK on and keeps it while you browse; OK again watches it full screen. *Auto-preview*
  plays the focused one (as before).

Changed:
- **Channel groups** lists your *Countries first* groups at the top, as the IPTV page does.
- **After an episode played to the end**, the episode list is on the next one (after a season's
  last, the next season's first), not on the one just watched.
- **StremioK's keyboard:** `_` and `|` on the symbols page.

Fixed:
- **An Xtream account that allows only MPEG-TS** played nothing when its link or *Format* said
  HLS: its channels now play as MPEG-TS.
- **A subtitle file that is only its server's error** (*error getting sub, Sub ID: …*) was shown
  as the subtitles. It now counts as failed, and one picked for you moves on to the next.
- **A year in Discover that showed nothing** though the catalog has titles from it: StremioK now
  reads the catalog page by page and keeps that year's titles.
- **Sources for content that's no film or series** (an addon's "tv", "other"…) said "no addon
  sent any sources": they're now asked as Stremio asks.

## 2.5.4 — 2026-12-30
New:
- **StremioK's own keyboard:** *Settings › Appearance › Keyboard* (the TV's stays the default):
  keys on screen for letters the TV's keyboard lacks, in Search and Discover (both searching as
  you type) and in settings' lists of words and names. Links, passwords and keys keep the TV's.
- **Keyboard layouts:** English, Ukrainian, Russian, Greek, Hebrew and Arabic (right to left),
  Korean (letters joined into syllables as you type), or English with German, Spanish, Catalan,
  French, Italian, Portuguese, Finnish, Polish or Turkish letters. After
  [voverloker](https://github.com/voverloker)'s keyboard (MIT).
- **Anime skip times from TheIntroDB by MyAnimeList id:** after AniSkip, so a later season split
  into parts gets the right episode's times.

Changed:
- **A live channel that drops reconnects sooner:** noticed after 10 s loading or 6 s frozen (30
  and 12 before). Each try opens it afresh, its link asked for again; OK while it reconnects
  tries at once.

## 2.5.3 — 2026-12-29
New:
- **Plugins at once:** *Settings › Content › Nuvio plugins*, on 2021 and newer TVs: 2 (as
  before), 3, 4 or 6. More finds sources sooner with many plugins on, and uses more memory.
- **People in Search:** *Settings › Home › Search results*: Off leaves the People row out of
  Search.

Fixed:
- **Nuvio anime plugins with any Kitsu catalog:** a plugin made for anime (AnimeUnity,
  AnimeWorld, AnimeSaturn) now gets the title's own Kitsu id and finds the episode itself.
  Before, a catalog whose details don't give the IMDb season and episode (Easy Catalogs) left
  every plugin out.
- **Nuvio plugins from repositories that call shows "series"** (like easystreams) were taken as
  films only and never asked for an episode. They now are; a repository added before is read
  again once by itself.
- **Nuvio plugins each get their own time:** with many plugins on, the last ones in line were
  left out before they'd begun. Each now gets *Wait for addons* (at least 20 s) from its start.
- **Turning a plugin on** no longer shows up in the log as a problem.

## 2.5.2 — 2026-12-28
Fixed:
- **Nuvio plugins for anime from Kitsu catalogs:** they weren't asked at all. They now are, by
  the title's IMDb id and the season and episode the Kitsu addon gives for each episode.
- **Anime and your Stremio account:** an anime from a Kitsu catalog removed from Continue
  Watching came back with the next sync, and its watched marks didn't reach the account.
- **The info line after you pick another audio track** (#53): with a 24-bit PCM track made 16
  bit, it kept saying *PCM 24 bit → 16 bit (converted on the TV)* after a switch to another track.
  It now says so only while that track plays.
- **Audio track in the Menu** (#53): opened just after picking another track, while the file was
  opened again, the Menu could leave *Audio track* out.

Thanks again to [@dratato](https://github.com/dratato) for testing 2.5.1 within the hour.

## 2.5.1 — 2026-12-27
New:
- **An Xtream account's end:** under the playlist in *Settings › Content › IPTV*, the date its
  provider gives and how many connections it allows. From 7 days before, a reminder once a day; a
  playlist that can't be read because the account ended says so.
- **A user agent per playlist:** OK on a playlist › *User agent*: Automatic, VLC, IPTV Smarters,
  Android (okhttp), Kodi or your own, for providers that play only to apps they know. A channel
  the playlist gives its own keeps that.
- **Back to live:** a live channel you paused, or that was held up buffering, plays on from where
  it stopped; hold OK to jump to what's on now.
- **Subtitles without [sounds]:** *Settings › Playback › Subtitles › [Sounds] and speaker names ›
  Left out* drops *[door creaks]*, *(laughs)* and *JOHN:* from subtitles for the hard of hearing.
- **Hide titles with these words:** *Settings › Home* leaves films and series with one of your
  words in their name out of Home rows, Discover and Search.
- **"Last used"** on the source you played last, in a title's sources.

Fixed:
- **A file with a separate audio file, opened right after another video** (#53): it could stop
  with *Didn't start: nothing played in 45 seconds* while its audio file was still being read the
  first time. Thanks to [@dratato](https://github.com/dratato) for testing every round and
  sending the logs that found it.

## 2.5.0 — 2026-12-25
New:
- **2016 TVs (Tizen 2.4):** StremioK now installs and runs on them, from the same `.wgt`
  (Apps2Samsung or Tizen Studio). YouTube and trailers should play there too, their sound
  converted for that TV's player by StremioK's service. What's different on those TVs is in
  [2016 TVs](docs/INSTALL.md#2016-tvs-tizen-24). Thanks to
  [u/MRN-b7](https://www.reddit.com/user/MRN-b7/), who ran seven rounds of test packages on his.

Fixed:
- **A 24-bit PCM track** (#53) is now really made 16 bit: the TV reports one refusal twice, and
  the second report made StremioK give the conversion up at once, leaving the track out.
- **The audio menu ticks the track that plays** (#53): with a DTS track converted on the TV, it
  ticked the AC-3 track instead.

## 2.4.31 — 2026-12-24
New:
- **Home Assistant** (over MQTT, the Mosquitto add-on as it comes): StremioK shows up as a device
  with what it's playing, the poster, how far in, the stream info and the screen it's on. Set it
  up in *Settings › Content › Integrations › Home Assistant*; see
  [Home Assistant](docs/HOME-ASSISTANT.md). Nothing is sent during Private viewing.
- **Home Assistant commands**, with *Accept commands* on: the remote's buttons, the playing
  video's audio track and subtitle language, *Go to* (a Home tab, Search, Discover or Settings),
  and *Open* to search. StremioK wakes and comes to the front for them. *Play links*, its own switch, lets
  *Open* play a web address.
- **Picture: Auto** in the player: Stretch for a video close to 16:9 (such as 1.85:1), Fit for
  any other shape. Fit stays the default.

Fixed:
- **2017 TVs: timers after the background.** Once StremioK had been in the background, its
  repeating timers stopped: saving where you were, the screen dimming, the clock and the syncs.
  They now carry on.

## 2.4.30 — 2026-12-24
New:
- **Read more:** a long description is cut in whole lines ending in "…", and *Read more* shows
  all of it in a box (▲ ▼ scroll it); a person's page has *Biography* for theirs.
- **Directors' pages** have a *Directed* row with the films and series they directed, first for
  someone known as a director.
- **Clear recent searches:** a button under Recent searches clears them all, after asking.
- **Channels without a logo** get letter tiles: the channel's initials on a color of its own.
- **RIGHT at the end of a row goes on to the next row** in Discover, Watching and Local's grids.
- **A show with nothing out to watch goes straight to Upcoming** when added to Continue
  Watching, instead of waiting at the top for the next check of its episodes.

Fixed:
- **24-bit PCM sound** (#53) in an SMB share's MKV, which the TV refused the whole file for,
  plays: that track is made 16 bit on the TV, as DTS is converted, so every audio track can be
  picked.
- **An audio file beside a network folder's video** (#53) is read before the video opens: the
  first play no longer takes 20 seconds and says the stream didn't start, and it starts on your
  language.
- **Files through StremioK's service start and jump faster:** the connection to the host is kept
  open between pieces (it was slow on 2017 TVs).
- **The audio menu names tracks the TV leaves blank**, from the file itself.
- **BACK while a film's sources load** no longer leaves the page you go back to without focus.
- **A file still in the Downloads list** is no longer offered for deleting; *Remove from the
  list* instead.
- **A long file name stays inside its popup** (downloading to USB).

## 2.4.29 — 2026-12-23
Fixed:
- **An audio file next to an MKV** (#53) that's really an audio-only MKV: ffmpeg saving a track
  as `Film.eng.eac3` writes one under that name, and StremioK left it out. Its AC-3 or E-AC-3
  sound now plays as one more track; `Film.eng.mka` works too. The first play reads the file
  through once.
- **A raw `.ac3` / `.eac3` with stray bytes before its sound** is no longer left out.
- **After a DTS conversion** (#53) the audio menu showed the AC-3 track as chosen while the
  converted DTS played, and the first switch to AC-3 stuttered. Both fixed.

## 2.4.28 — 2026-12-22
New:
- **Ukrainian** (Українська), translated by [voverloker](https://github.com/voverloker): 18
  languages now.
- **YouTube account** (Settings › Content › YouTube): sign in with a code on your phone, as on
  YouTube's TV app, for a **Subscriptions** row and **+ Add my channels and lists** (private
  lists, Watch later and Liked videos too). Videos play as they do signed out; each profile signs
  in for itself.
- **A video YouTube refuses** (a trailer or a YouTube video) offers your YouTube app when it's
  in your Streaming apps, opened on that video.
- **YouTube in Continue watching** (Settings › Content › YouTube): turn it off to keep YouTube
  videos out; each still resumes where you left it.
- **Details language** (Settings › Content › Integrations, with a TMDB key): titles' and
  episodes' names, synopses and genres from TMDB in StremioK's language, or one you pick (a
  country's version too), instead of the addon's English.
- **Calendar's Coming up** also follows the shows you watched in the last 60 days.

Fixed:
- **A password box** in any language but English showed the password as you typed it.
- **A Continue watching entry your account says you finished** no longer shows again at the
  next start.

## 2.4.27 — 2026-12-18
New:
- **A second channel in a small picture** (#49), Menu › *Second channel*: one of your playlists'
  channels, silent, over a channel, a film or an episode; swap, move or close it. Only on TVs
  where the Multiview test played 2 videos at once.
- **Over a film,** *Watch it full screen* pauses it and shows the channel big with its sound
  (CH+ / CH− change it; OK or BACK: back to the film).
- **Multiview test:** a picture in picture too, once 2 have played at once.

Fixed:
- **DTS conversion with 4K files** (#53): it looked for the sound only in the first 1 MB, which
  a 4K video's first frame can fill, and gave up; it now looks further.
- **Subtitles beside a video** (#53): a `Film.mkv.txt` (MediaInfo's notes, say) is no longer
  taken for its subtitles, and "mkv" in a name is never a language.
- **MKVs with PCM sound on a shared folder** (#53): the TV refuses an MKV with a PCM track, so
  StremioK now opens it again without that track and plays the file's other sound.
- **An audio file beside an MKV on a network folder** that StremioK leaves out: the log says why.
- **Shows Trakt splits in two** (one show in your addon, two on Trakt) are matched back to your
  addon's show and episodes.
- **Upcoming:** a show whose next episode your addon doesn't list yet (all of season 2
  watched, no season 3) waits in Upcoming, "Not out yet", not in Continue Watching.

## 2.4.26 — 2026-12-15
Fixed:
- **QR pages and YouTube with Vetro installed:** Vetro and StremioK's service both used port
  8099, so the phone pages, YouTube and network folders failed when Vetro ran. StremioK's
  service now uses port 28099 (28098 under TizenBrew) (#52).

New:
- **DTS sound on TVs from 2018 on** (Settings › Playback › Audio › *Convert DTS on the TV*):
  MKVs whose sound is DTS no longer play silent. StremioK's service converts it on the TV, to
  stereo PCM (the default), AC-3 or AC-3 5.1, and *Audio track* lists the DTS tracks the TV
  leaves out (by TheHangMan97 in #51, thanks!).
- **Zipped subtitles:** a subtitle addon's ZIP (or gzip) file is unpacked and read; from a whole
  season's ZIP, the playing episode's file.
- **Subtitles after a jump back** (Settings › Playback › Subtitles › *After a jump back*):
  watching without subtitles, jumping back shows them until you're back where you were.
- **Bold subtitles:** Settings › Playback › Subtitles › Appearance › *Bold*.
- **A ribbon on posters** of titles in your Stremio or Nuvio Library.
- **Next season from the last episode:** DOWN past a season's last episode on a title page, or
  RIGHT past it in the player's Episodes.
- **IPTV:** RIGHT on a channel shows the next group; *Channels with no TV guide* › Hide; and
  *When a catch-up recording ends* › Watch the channel live (Settings › Content › IPTV).


## 2.4.25 — 2026-12-14
New:
- **Reload playlists from the IPTV tab** (#50): hold OK on a playlist's channel › *↻ Reload
  playlists*, or the channel browser's *↻ Reload playlists* under its groups. Every playlist
  that's on is downloaded again with its TV guide, and you're told how many channels came.
- **People pages without a TMDB key:** OK on a name in *Cast & more* opens their page, with
  portrait and biography from Wikipedia and their films and series from Wikidata, best known
  first. A card at the end still searches for the name.
- **See all for your Library:** Watching's Library row ends with *See all ›*: every title in
  Discover, by Movies or Series and by Stremio or Nuvio Library.
- **Multiview test** (#49), in Settings › Diagnostics: how many videos this TV plays at once
  (1 to 4), with public test videos; any key stops it.

Fixed:
- **Dimmed after waking the TV:** with *Dim the screen after* on, StremioK stayed dimmed when the
  TV was turned on again. It's back to full brightness now, as after a key.

## 2.4.24 — 2026-12-12
Fixed:
- **TV guide for all of an addon's live channels** (#48): channels past *Titles in a Home row*
  (30 by default) had no programs. The guide now gets every channel of an addon's live catalog,
  up to 500; Home rows still show as many as before.

## 2.4.23 — 2026-12-07
New:
- **Delete from a USB drive** (#44): hold OK on a video in the Local tab › *Delete from the USB
  drive*, or OK on a finished download › *Delete the file from the USB drive*. Subtitle and audio
  files named after it go too. Disabled for kids' profiles.
- **Logs to a network folder** (#42): Settings › Diagnostics › Logs › *Save to a network
  folder*, an SMB share or a WebDAV folder of yours, into its StremioK folder.
- From GingerJones' [StremioK Fast](https://github.com/GingerJones/StremioKFast):
  - **After a jump, wait** (Settings › Playback › Seeking & buffering): Off, or 250 ms to 2 s
    more loaded before playing on.
  - **Addon links that redirect** (Torrentio's `/resolve/` links) are followed once, so the TV
    talks to the debrid service itself on every jump.
  - **Skip Recap + Intro:** one button when an intro follows a recap.

## 2.4.22 — 2026-12-05
New:
- **IPTV favorites in your own order** (#47): hold OK on a favorite channel (its card, or on the
  Guide) › *Move in favorites*: Up, Down, To the top, To the bottom.
- **Sort channels** (Settings › Content › IPTV › Channel list): as the playlist has them, or A–Z
  in each group.
- **Network folders can be edited:** a folder's menu has *Edit address and sign-in* and *Rename*.
- **Export configuration keeps more:** network folders, media servers, the download client and
  Nuvio plugin repositories (sign-ins too); with your history, live-channel favorites, recent
  searches, audio delays and more.
- **The chosen track's ✓ comes first** in the player's menus (#37), so a long track name cut short
  no longer hides it.

Fixed:
- **A share's file plays again after hours in the background** (#37): it failed with "not found".
- **The next episode keeps your subtitle language** when started from the player (*Next*).
- Support for **TorBox's WebDAV folder** (it used to show 0 videos).
- **Local** removed redundant names on unmatched tiles.

## 2.4.21 — 2026-12-03
New:
- **INFO works as a held OK outside the player** (#45): the same menus (*Hold OK for more*), for
  a remote whose held OK doesn't reach the TV as one. In the player INFO still shows the stream
  info, as Blue does.
- **USB files through StremioK's service** (Settings › Playback › Seeking & buffering): Always,
  Over 2 GB only or Never.

## 2.4.20 — 2026-12-02
New:
- **TV guides for your addons' live channels** (#43): your *Extra TV guides* (Settings › Content ›
  IPTV › TV guide) now cover them, matched by name or an addon's tvg-id.
- **Favorite channel from the player's channel list** (#45): hold OK on a channel there to add it
  to (or remove it from) your favorites.
- **Audio files next to an MKV on a USB drive or a WebDAV folder too, and AAC ones** (#40), as on
  SMB shares.
- **Start on › Last IPTV / Guide channel** works with an addon's channel too.
- From GingerJones' [StremioK Fast](https://github.com/GingerJones/StremioKFast), in Settings ›
  Playback › Seeking & buffering:
  - **Buffer: Fast (2 s) and Fastest (1 s)**, to play sooner after a jump on a fast connection.
  - **After a long pause:** buffer while paused and play when ready, play straight on, or reload
    at the same place (as before, the default); and *go back* up to 10 s first.
  - **Leave out other subtitle tracks** is set to Never by default on 2019 and newer TVs.
- **Stage:** no details strip on IPTV, Sports, Radio, Discover and Search; the focused card's
  details show beside it.

Fixed:
- **Cinema: the row's name cut off after moving down** (#46), and posters no longer get their name
  written over their own title art.

## 2.4.19 — 2026-12-02
Fixed:
- **No playback from network shares (SMB) on Tizen 8 since 2.4.17** (#37): StremioK's service
  stopped answering while a USB drive was busy (a download), waiting on its USB drive check.

## 2.4.18 — 2026-12-02
New:
- **Pick the second subtitle's copy** (#37): pick from where, when a language has several (built
  into the file, next to it, through an addon).
- **Audio files next to a share's video** (#40): `Film.eng.ac3` or `.eac3` beside `Film.mkv` on an
  SMB share plays as one more audio track.
- **Addons' live channels treated like playlists** (#43): favorites (hold OK), the player's
  channel list (LEFT) and CH+ / CH− through their group, and Hide channels with these words
  leaves theirs out too.

## 2.4.17 — 2026-12-01
New:
- **Send a torrent to your qBittorrent or Transmission** (#39): set it up in Settings › Content ›
  Download client (address, sign-in, a category or folder), then hold OK on a torrent source and
  pick *⬇ Send to …*. The whole torrent goes to your client, which downloads it to its own folders.

Fixed:
- **USB downloads, logs and backups refused on Tizen 8** (#41): StremioK now finds the drive there
  another way.
- **A USB drive plugged in while StremioK runs** didn't always show in Local (#41) until it was
  started again.

## 2.4.16 — 2026-11-30
Fixed:
- **Two built-in subtitles: sound cutting out, lagging, or a slow audio switch** (#37): StremioK's
  service no longer reads extra parts of the file before each request of the player, the file
  opens once (not again once it plays), and a share's (SMB) file is read a piece ahead.
- **Your audio language ignored** (#40): it's now matched by the file's own track languages (some
  TVs label every track differently). Files through StremioK's service, shares and media servers
  included, start on your track. None of your languages: the file's default track. On TVs from
  2018, a DTS or TrueHD track only when the language has no other.
- **Freezes when changing the audio** of a file through StremioK's service (#37): it now opens again
  where it is with that track, instead of the TV switching in place.
- **USB downloads retried over and over** after the drive was refused (#41); the refusal now says
  what StremioK sees of the drives, to look into USB writing on Tizen 8.

## 2.4.15 — 2026-11-28
New:
- **Two built-in subtitles at once** (#37): the second subtitle (at the top) can be one of an
  MKV's own text tracks (SRT, ASS, WebVTT), from a source, a torrent, a share (SMB) or a media
  server (DLNA). Info (Blue) shows it too.
- **Profile PINs and Kids profiles** (Settings › Profiles): a PIN to open a profile; a Kids
  profile with an age limit (7, 10, 13 or 16) from TMDB's ratings, unrated titles blocked unless
  allowed, and one parental PIN to open a title, its Settings or change it.
- **IPTV playlists are each profile's own** (everyone keeps the ones they had).
- **New looks** (Settings › Appearance › Look): **Cinema**, **Stage** and **Glass** (frosted from
  Tizen 6, tinted glass before), with large episode and source cards on title pages.
- **Sports and Radio tabs: the IPTV tab's layouts** (rows, channel browser, with preview), or both
  inside the IPTV tab (Settings › Home › *Sports and Radio*).
- **Audio delay** (the player's Audio list): −500 to +500 ms, kept per title (MKVs).
- **Channel numbers** for IPTV channels with the remote's number keys; **0** or **PRE-CH** for the
  last channel.
- **IPTV:** *One stream at a time* and *Guide time* (OK on a playlist); *Countries first* counts a
  group's first word, and every copy of a merged channel is in *Select source* (from ediziks'
  fork, thanks!).
- **Home:** *See all ›* at the end of an addon's row, your Stremio and Nuvio Libraries under
  Continue Watching, and an accent color from the artwork.
- **Settings › About** (the latest version and what changed, with a notice when a new one is
  out), **Diagnostics › Speed test**, **Screen protection** (dim the screen, move still parts for
  OLED TVs) and **Player screen › While paused**.

Fixed:
- **YouTube live channels** play on 2017 TVs again.
- **The TV's storage filling up with Nuvio plugins:** only the code of plugins turned on is kept.
- **TMDB on networks that block it:** StremioK uses its other address.
- **Greek, Turkish, Hebrew and Arabic subtitle files** read right (they showed garbled letters).
- ***Leave out other subtitle tracks*:** English shown for Spanish on some files, the next source
  after a failed one playing straight from the server, and Catalan, Galician and Basque counted as
  Spanish.
- **A file's tracks read late** go on through StremioK's service, and its header is read over one
  connection (faster on 2017 TVs).

## 2.4.14 — 2026-11-26
New:
- **Language variants** in Settings › Playback › Subtitles and Audio: *Spanish (Latin America)* /
  *(Spain)*, *English (US)* / *(UK)*, *Portuguese (Brazil)* / *(Portugal)*, *French (Canada)* /
  *(France)*, *Chinese (Simplified)* / *(Traditional)*. Your variant's tracks are picked first (by
  their tag or name, such as "Latinoamérica"), then any of the language's.

Fixed:
- **Files with many subtitle tracks breaking up at the same moments every time** on 2017–2018 TVs,
  even with subtitles off (#30). There, *Leave out other subtitle tracks* is now *More than 5*
  unless you chose otherwise. Without your languages, a file keeps its first track; file names
  with more after ".mkv" are recognized.
- ***Leave out other subtitle tracks* stopping for a file** after its debrid host once sent a short
  stand-in clip instead of it.
- **A full TV storage:** each failed try to save Trakt's waiting changes is no longer logged over
  and over.

## 2.4.13 — 2026-11-26
New:
- **Settings › Appearance › Menu:** *Look* is now Classic or Modern, and the new *Menu* is Top or
  Side, so the side menu works with the Classic look too. If you had picked the Side menu look,
  you get Modern with the Side menu.
- **Dead sources skipped in a second or two,** not 25 to 45 seconds of "Opening stream…": a link
  that answers an error (such as HTTP 404) or leads to a web page instead of a video is reported,
  and the next source is tried.
- **Sources sooner:** the addons are asked while a USB drive's saved index is still being read,
  and Nuvio plugins run two at a time on Tizen 6 and newer. Plugins' sources show as each plugin
  finishes, and the same source from two plugins is listed once.

Fixed:
- **Addon ▾ / Resolution ▾ while sources load:** the popup stays open, adds sources as they come
  in, and closes with one BACK.
- **A source playing through StremioK's service could wait forever** when the host stopped
  answering partway through a file; it now gives up after 20 seconds and asks again.
- **Network folders:** a Windows / NAS share's answers are checked against their signature;
  adding a folder again (a new password, say) keeps your place in what you were watching; a folder
  with more files than StremioK indexes says its index is incomplete.
- **Nuvio plugins:** with *Local-network links from internet addons* blocked, they could still
  reach your home network through some IPv6 addresses; a plugin could be left out as too slow.
- **Diagnostics:** says why a file's details couldn't be read, and no longer blames the next
  source for a dead one's.
- **Side menu:** the Settings icon sits centered like the others.

## 2.4.12 — 2026-11-25
Fixed:
- **A source playing through StremioK's service froze at the same moment every time:** with
  *Leave out other subtitle tracks* on, or a source that needs headers, playback could stop for
  good at one spot in a file, because the debrid host stopped sending from there. The service now
  asks for the file in pieces, and playback goes on.

## 2.4.11 — 2026-11-25
New:
- **Side menu look:** a third choice in Settings › Appearance › Look. Settings and your profile
  always stay visible at the bottom. With Effects on, it slides open over a blurred backdrop.
- **Clock correction** (Settings › Appearance): 1 hour back or 1 hour ahead, for TVs whose clock
  in StremioK is an hour off while the TV's own clock is right, such as Brazil's old summer-time
  rules.
- **AIOStreams variants:** a variant picked with `?v=` after `manifest.json` (e.g. `?v=tizen3`) now
  applies to everything that addon sends, not just its manifest.
- **"Reading the file's headers…"** shows while StremioK waits to read an MKV's tracks, instead of
  "Buffering…".
- **Tick lists:** the ▶ button is under the list, next to *Cancel*, in the short lists too
  (AIOManager's Sync, importing a configuration file or addons, Nuvio's profiles and plugins).

Fixed:
- **Channel browser:** the groups fold to a narrow strip while you're in the channels, so the
  channel list gets the room; LEFT opens them again.
- **Title pages:** the menu opens on the page you came from (a Home tab, Discover, Search) instead
  of Watching.
- **Large zoom (120–140%):**
  - The player's menu (DOWN › Subtitles, Audio) and its channel list (LEFT on a channel) no longer
    run off the screen.
  - The channel browser's info pane always shows the channel, Now and Next, with a slightly smaller
    preview at 130–140%.
- **Tabs flashing at start-up:** tabs with nothing in them (Sports, YouTube) no longer appear for a
  moment while Home loads.
- **Effects on:** the focused title's highlight shows at once.
- **BACK while a video is loading** (*Hide the progress bar, or leave*): BACK leaves straight away.

## 2.4.10 — 2026-11-24
New:
- **Retry through StremioK's service:** an HLS source the TV refuses before it plays gets one
  more try through StremioK's service, with its headers, before the next source.
- **HLS through StremioK's service starts on *Sources that need headers*:** sources whose addon
  gives them a User-Agent, Referer or Cookie go through the service from the start. If you set
  Off yourself, it stays Off.
- **Modern look by default:** new installs start on Modern. A TV that already has its settings
  keeps the look it had.
- **Progress bar and clock on screen:** choose how long each stays up. The progress bar: 4
  seconds (as before), 8 seconds or always. The clock: with the progress bar (as before), 8
  seconds or always.
- **On screen Clock:** a new option to show JUST the time of day.
- **BACK:** a third choice for *BACK while a video plays*: *Hide the progress bar, or leave*.
  With the bar on screen, BACK only hides it; without it, BACK leaves.
- **Tick lists:** Export configuration's *▶ Export* button is now under the list, next to
  *Cancel*. Every tick list's button shows ▶, since the remote's ▶ Play key does the same.

Fixed, just in case:
- **Phone pages stuck on "Opening the page for your phone…":** Export configuration and the
  other pages that open on your phone now say when something went wrong. A QR that can't be
  drawn says so, with the address to type below it.

## 2.4.9 — 2026-11-23
New:
- **Episodes in the player:** on the quick bar for a series, a strip of the season's episodes
  with pictures and watched marks. OK resumes an episode, and hold OK gives *Play from the
  start* or *Mark watched / unwatched*.
- **Channel browser with a preview:** a third IPTV tab choice. Rest on a channel and it plays,
  with sound, in a box under its details; OK watches it full screen.
- **Your addons' live TV in the channel browser:** each catalog is a group after your
  playlists' groups, if it's on in Home feeds.
- **Find in your addons on the IPTV tab:** hold OK on a channel to look up what's on now, as
  the Guide already does.

Fixed:
- **IPTV links to a YouTube channel page:** they play only what's live now, never an old upload
  or a past stream's recording.
- **Addons whose channels are named `iptv:...`:** they play now.
- **Channel browser at 110% or more:** it no longer scrolls as a whole and cuts off the
  right-hand pane.
- **Channel browser menu:** closing it goes back to the channel you held, not the top menu.
- **Quick bar at 110% or more:** it scrolls, so ← Back is reachable.
- **Remembered built-in subtitles:** they no longer pick the wrong track on another source.

## 2.4.8 — 2026-11-22
- **Episode pictures without a TMDB key:** where the addon has none, or its picture doesn't
  load, Cinemeta's are shown (shows with IMDb ids, episodes already out).
- **Fixed: a paused video could jump to the next source** ("Didn't start: trying the next
  source") when paused just as it started, or reload when paused while buffering.
- **Fixed: a title could lose its place in Continue Watching** when resumed on a source that
  never started moving. Such a source now gets one reload, then the next source is tried at
  the same place (a torrent gets 3 reloads).
- **Fixed: every built-in subtitle could disappear after a jump** in an MKV with many, when no
  subtitle language was set or the file had none of yours. Now they all stay. Set a language
  the file has to have the others left out (#26).
- **Fixed: the player's Cast & more with Zoom on** (110% to 140%) didn't scroll to its last
  people.
- **Fixed:** Stream info said "the sound repacked" for anything played through StremioK's
  service (#26); a video reopened at 4× didn't count as started.

## 2.4.7 — 2026-11-21
More of ediziks' IPTV work (#29), ported: thank you again!
- **IPTV:** a live channel with no sound or picture recovers (its first audio track, the next
  copy, its sound repacked); copies ranked by what the TV measured; **⟲ Recent** on the IPTV
  tab; favorites survive a renumbered playlist; "EU | UK" groups keep countries apart.
- **Fixed:** on 2024 TVs StremioK's service kept nothing (guides and playlists read again each time).

Also:
- **Speed** in the player's menu (#27): 1×, or 2× and 4× without sound (under TizenBrew 0.5× to 2×).
- **Settings › Playback › Player screen** (#27): *BACK while a video plays* (at once, or press
  twice) and *Time shown* (when it ends, what's left, or both).
- **The remote's INFO key** opens the stream info, which now shows the bitrate (#27).
- **Home rows still loading** show gray cards the shape of their posters (#28).
- **The player's Cast & more:** a person's titles show the character they played, or their job.
- **Fixed:** Nuvio plugins saying "its code isn't on the TV" (#31); CH+ / CH− onto a channel
  that leads to YouTube; channels whose server refuses the TV's player.

## 2.4.6 — 2026-11-20
- **Fixed:** on newer TVs (such as 2021’s, Tizen 6) StremioK’s service was failing to store
  information, causing guides and playlists to be read again each time, and USB drives stayed
  closed to it. It now uses StremioK’s own folder on those TVs.

## 2.4.5 — 2026-11-20
Much of this release comes from ediziks' IPTV work (#29), ported and made configurable. Thank you!
- **Big playlists:** StremioK's service reads an M3U up to 250 MB, or an Xtream account's live
  channels from its API, and the TV gets only the *Channel groups* you pick: on the TV, or
  ticked on your phone (*▣ From phone*). Xtream: *Live TV only*.
- **Tidier channel lists** (Settings › Content › IPTV › *Channel list*): *Merge duplicate
  channels*, *Countries first*, *Hide channels with these words*. Divider lines no longer show.
- **TV guides matched by country** ("TR: FOX" takes the Turkish guide), bigger guides read whole,
  *Extra TV guides* (epgshare01's or any link) and *TV guide names* (Settings › Content › IPTV ›
  *TV guide*), and *TV guide matches* in Diagnostics.
- **Catch-up:** past programs marked ↺ on the Guide and in a channel's schedule play as
  recordings; *⏮ From the start* for what's on. Xtream accounts, playlists with catch-up
  attributes and Stalker portals. A recording the provider refuses says so.
- **The channel list in the player:** LEFT on a live channel, with what's on now and next; CH+ /
  CH− then go through that group.
- ***Live TV behind the menus*** (Settings › Playback › *Live TV*, off by default): BACK keeps a
  channel playing behind Home.
- ***IPTV tab › Channel browser*** (Settings › Home): groups, channels and what's on, in three
  panes. *Start on* can also play the last IPTV or Guide channel.
- **↻ on an addon's or a playlist's row** reads it again. Lists to tick have their buttons on top.
- **Fixed:** *Skip intro* sometimes jumped back after a pause; the Guide tab could stay on
  *Loading…*; changing *Channel groups* showed the old ones for minutes.

## 2.4.4 — 2026-11-18
- **Profile pictures** (Settings › Profiles › a profile › *Picture*): a photo from your phone or
  an image link, made small and kept with the profile, in place of its initial (#25).

## 2.4.3 — 2026-11-17
- **Through StremioK's service, your languages come first:** your preferred audio and subtitle
  tracks listed first, no need to 'safely switch'.
- **Subtitles in your language: the file's own first,** then an addon's (in your addon order), a
  USB drive's, a YouTube caption; then your second choice the same way. A built-in one comes on
  as soon as the video plays.
- **When it ends:** under the time at the top right of the player, *Ends 21:47* (not on live
  channels).
- **Fixed: built-in subtitles back in English** after the audio switched, on 2017 TVs.

## 2.4.2 — 2026-11-16
- **Built-in audio and subtitle tracks named from the file** more often: also when the TV lists
  fewer tracks than the file. The subtitle list says each language in full, and of your
  language's subtitles a plain one is picked before SDH.
- **Files with dozens of subtitle tracks jump cleanly:** after a forward jump the picture could
  stutter and lose frames, subtitles on or off. Such an MKV now plays through StremioK's service
  with only your languages' subtitle tracks (*Leave out other subtitle tracks*, Settings ›
  Playback › Seeking & buffering).

## 2.4.1 — 2026-11-15
- **When StremioK opens** (Settings › Profiles, with 2 or more): ask who's watching, the last
  profile used, or always one of them.
- **Fixed: switching profile asked "Who's watching?" again**, so it seemed not to have switched.
- **Fixed: a blank Watching tab:** one saved title without an id stopped the whole tab drawing
  (#20).

## 2.4.0 — 2026-11-14
- **Profiles** (Settings › Profiles): up to 5, each with its own addons, settings, progress,
  watched marks and sign-ins; playlists, drives, folders, plugins and API keys stay the TV's.
  "Who's watching?" as StremioK opens; the badge in the top menu switches (#23).
- **A new profile from a Stremio or Nuvio account**, kept in sync with it (Nuvio: where you
  stopped, watched marks and its Library), or from a configuration file. *Import profiles from
  Nuvio* copies its profiles once, offering their plugins too.
- **Import addons from Nuvio** (Settings › Content › Addons), as from a Stremio account. Nuvio
  features use Nuvio's published backend; StremioK isn't affiliated with Nuvio.
- **YouTube playlist links:** a playlist's page in *▶ Play a link*, or a YouTube page pasted into
  Search, opens as its videos.
- **Largest playlist** (Settings › Content › IPTV): 20 MB and 30,000 channels by default; up to
  100 MB and 150,000 channels for a bigger playlist, at a risk on older TVs.

## 2.3.8 — 2026-11-13
- **Catalan** (Settings › Appearance › *Language*), contributed by deivids84 (#22).
- **Fixed: Nuvio plugins finding nothing on some TVs:** every request a plugin made was refused
  by StremioK's own service ("not allowed (origin)" in Diagnostics › Logs) (#21).

## 2.3.7 — 2026-11-13
- **Windows / NAS shares (SMB) and DLNA media servers** as network folders (Settings › Content ›
  Network folders): a share's server, sign-in (or a guest) and one of its shares; or a media
  server found on your network. WebDAV folders with Digest sign-in work too.
- **What's in the file:** Stream info shows its codec, HDR, what its Dolby Vision plays as on
  your TV, and each audio and subtitle track with its own name (also in the colored keys' lists).
  USB drives' by default (*Read the file's details*).
- **Subtitle styling:** italics, bold, underline and the file's colors (SRT, ASS / SSA; colors
  with *The file's colors*), lines that overlap shown together; SAMI, MicroDVD, MPL2 and TMPlayer
  files; Central European and Cyrillic encodings; USB subtitles in a `Subs` folder or by episode.
- **Backup and logs:** Export configuration can include your history and progress, and saves to
  a USB drive too; *Restore from a USB drive*. Diagnostics › Logs › *Send to your phone* or *Save
  to a USB drive*, oldest first, with the TV's model; Troubleshooting says how to report a problem.
- **Nuvio plugins** no longer hold up a title: they get the time addons do, and *No sources
  found* names each that failed.
- **Fixed: playback jumping ahead after a pause**, by as long as it was paused.

## 2.3.6 — 2026-11-11
- **Nuvio plugins** (Settings › Content › Nuvio plugins; 2017 and newer TVs, sideloaded
  app): add a repository made for the Nuvio apps and turn on its plugins; their sources show on
  title pages with your addons'. Off by default, with a warning first: a plugin is someone
  else's code, kept apart from your settings and files ([Nuvio plugins](docs/PLUGINS.md)) (#21).
- **Sources that need their own headers play:** a file whose host wants headers the TV's player
  can't send (Origin, Accept, Accept-Language; under TizenBrew, any) plays through StremioK's
  service, seeking included. Hold OK on a source › *Play through StremioK's service* works for
  files too.

## 2.3.5 — 2026-11-11
- **StremioK in 16 languages** (Settings › Appearance › *Language*): English, Spanish,
  Portuguese (Brazil), French, German, Italian, Polish, Russian, Hindi, Japanese, Korean, Hebrew,
  Arabic, Chinese (Simplified), Turkish and Finnish. Automatic follows the TV's language, and
  StremioK restarts in the one picked. Titles and synopses still come from your addons.
- **Translations anyone can edit:** each language is a plain file in `translations/`, corrected
  or added from GitHub ([Translating StremioK](docs/TRANSLATING.md)); one at least 90% translated
  appears in Settings by itself.

## 2.3.4 — 2026-11-09
- **Your Stremio account, kept in step** (Settings › Content › Integrations › *Stremio account*):
  Continue Watching, watched marks and your Library sync with it, both ways; the latest change to
  a title wins. Your Library is a *Stremio Library* row; *+ Stremio Library* on a title page adds
  to it.
- **Importing addons** uses the connected account, without signing in again.
- **Large media server libraries:** Jellyfin, Emby and Plex lists of titles are read 2,000 at a
  time, so a big library's copies show on title pages; one too big or slow is searched by name
  (the same IMDb or TMDB id), now on Plex too.

## 2.3.3 — 2026-11-08
- **After a lot of debugging & troubleshooting: TizenBrew has no TV player** (#17): the TV gives
  its own player only to installed apps, so under TizenBrew a file with several audio tracks only
  plays its first one. The audio menu, Settings › Playback › Audio and the installation guide now
  say so; Diagnostics names the player in use.
- **Network folders (WebDAV)** (Settings › Content › Network folders): a folder a NAS, Nextcloud
  or a computer running rclone shares, in the Local tab beside USB drives: browsed, matched,
  indexed, its videos sources (*On your network folder*), with their subtitle files.
- **A network folder's sign-in** is kept on the TV and sent only to that folder.
- **Large Jellyfin catalogs:** when a server's list of titles doesn't come (too big or slow), a
  title is searched for by name and taken only with the same IMDb or TMDB id; a film or episode
  listed without its files gets them from the server.
- **A live channel's choppy sound** is repaired on raw MPEG-TS channels too (an Xtream account's
  default), not only HLS ones; and it's your choice (Red): *straight from the server* or
  *repacked by StremioK's service*, kept for that channel.
- **Fixed:** a cast or crew card cut off the role under a two-line name; under TizenBrew, a closed
  player's video stayed loaded and could play behind the menus.

## 2.3.2 — 2026-11-07
- **TizenBrew runs one version at a time:** a TV could keep an old version, or a mix of two, for
  hours after a release (2.3.0 with 2.3.1 listed, #17). TizenBrew now opens a start page that
  loads one version's own copy.
- **Your media server's watched marks:** what Jellyfin, Emby or Plex has played is ticked here
  too, a show once all of it is; read at launch and every 30 minutes. A mark made here since wins.
- **Watched titles** (Settings › Appearance): their cards ticked (Show), dimmed too (Dim), or left
  out of Home's and Discover's rows (Hide).
- **Emby's seek pictures** above the marker as ◀ ▶ move it, where the library's thumbnail
  extraction made them.
- **A media server turned off and on** (Settings › Content › Media servers, OK on it): off, its
  rows, sources and watched marks are set aside, still signed in; *Turn on* brings them back.
- **Wait for a server** (Settings › Content › Media servers): 45, 90 or 180 seconds instead of 20,
  for a slow one whose rows or Discover pages timed out.

## 2.3.1 — 2026-11-07
- **An audio track chosen while paused, or during a jump,** now plays: the TV refuses a switch
  then, and the menu ticked the track all the same. It's made once the video plays on (#17).
- **Diagnostics › Logs on an audio switch:** the tracks the TV lists, the one asked for, whether
  the TV refused it, and the one it played next.

## 2.3.0 — 2026-11-07
- **Jellyfin, Emby and Plex** (Settings › Content › Media servers): your server's Movies and Shows
  libraries, *Continue watching* and *Next up* as Home rows, and its copy of a film or episode first
  on its title page (*On your … server*). Played as it is, with its subtitle files.
- **Signing in:** Jellyfin with Quick Connect or a password, Emby with a password, Plex with a code
  entered at plex.tv/link.
- **In step with your server:** where you stop and what you finish go back to it, and a film or
  episode carries on from where any of its apps left it. Its intro and credits markers bring Skip
  Intro and Skip Credits.
- **Chapters and seek pictures** for your server's files: their named chapters, as YouTube videos
  have, and pictures above the marker as ◀ ▶ move it, where the server made them.

## 2.2.9 — 2026-11-05
- **A Modern look** (Settings › Appearance › *Look*): the focused title's backdrop behind Home and
  its page, large logos, rounder posters, a centered menu, with any background. *Effects*: blur and
  motion where the TV handles them (Auto: Tizen 6 and later), Light, or Full. Classic stays as it
  was.
- **ClearKey channels with a key server** whose stream names only Widevine or PlayReady now ask
  that server (they stopped with Shaka's error 6012) (#11).
- **HLS through StremioK's service** (Settings › Playback › Seeking & buffering), for hosts that want
  a Referer, User-Agent or Cookie on every piece, which the TV's player can't always send: for the
  sources that need it, or all HLS. Hold OK on a source › *Play through StremioK's service* for just
  that one (#13).
- **Anime and "other" catalogs:** their shows open on their seasons and episodes from Discover and
  Search too, not on sources, and a debrid download on its files (#13).
- **Episode pictures:** one that doesn't load (Cinemeta's for long shows past their first seasons)
  gives way to TMDB's, with a TMDB key (#13).
- **Stalker films and series** (Settings › Content › IPTV): what's read of a portal is kept 10
  minutes, 5, or not at all.
- **YouTube backdrops** in 1280×720 where the video has them.
- **Fixed:** a row's title cut off scrolling back up at high zooms; Discover's bar too wide at 140%;
  LEFT / RIGHT on a single line of Discover titles; the Guide unreadable on Light Gray and White.

## 2.2.8 — 2026-11-04
- **DRM channels** (a playlist's `#KODIPROP` lines): Widevine and PlayReady play in the TV's player
  with the license server the playlist names; ClearKey with its keys or key server, through Shaka
  Player (included, and used only for those). Only with streams you're entitled to: see the
  README's legal note (#11).
- **Films in a playlist** behind a DASH or HLS link can be scrubbed through, as their manifest says
  they're films, not live channels (#11).
- **Export configuration** (Settings › Content): your addons, playlists, Stalker portals, API keys and
  settings as a file for your phone, to bring everything back after a reinstall. *Import
  configuration file* takes it from your phone: its link, the file itself, or pasted (#12).
- **A stream's Cookie** (from a playlist or an addon) is sent with it, for providers whose servers
  need one.
- **Stalker films and series:** a row, category or search shown again within 10 minutes isn't read
  from the portal again.
- **Anime series from other addons:** a show whose card or row calls it a film, *anime* or *other*
  opens on its seasons and episodes when its details say it's a series, not on sources.

## 2.2.7 — 2026-11-03
- **A Stalker portal's films and series:** in the Movies and Series tabs, Discover by the
  portal's categories, and Search; on titles from your addons, the portal's copy is a source
  (*Stalker*). Experimental, like its channels.
- **Settings › Home**, a new group: *Start on*, *Titles in a Home row*, *Home bar preview*, *Menu*,
  *Home feeds* and *Search results* moved there from Appearance, which keeps how StremioK looks.

## 2.2.6 — 2026-11-02
- **Watching:** a title saved without a poster, or whose poster no longer loads, shows its usual
  poster instead of only its name, for titles already there too (#6). One still without a
  poster: see [Troubleshooting](docs/TROUBLESHOOTING.md#home).
- **Start on** (Settings › Appearance): the tab StremioK opens on, any Home tab. Until you choose
  one, Watching. The Guide opens once its TV guide is read.
- **Guide tab:** opened as StremioK starts, its channels no longer stay on *Loading…* until you
  change tabs. OK on a channel still loading plays it.

## 2.2.5 — 2026-11-01
- **A Stalker portal's Channel groups** (OK on it, in Settings › Content › IPTV): tick the genres you
  want and only those are read, however big the portal is.
- **Whole portal** waits longer when a portal stops answering, slows down after that, and keeps what
  it read instead of losing it all at the time limit.

## 2.2.4 — 2026-10-31
- **The remote's ▶ Play key:** on a movie, an episode or a channel (its card, its row, its sources,
  its row in the Guide), plays the top source at once, whatever *Skip the source list* says.
- **Titles in a Home row** has *Unlimited*, for catalogs and IPTV groups.
- **Stalker channels** (Settings › Content › IPTV): *Whole portal* reads past the first 100 pages
  (about 1,400 channels), with a warning; a portal read that stopped short says so.
- **TV guide:** a guide read again (*Reload*, *Auto-refresh*) reaches the Guide tab at once; its grid
  could keep the old titles for up to 2 hours.

## 2.2.3 — 2026-10-30
- **Xtream films and series:** an account's films and series in the Movies and Series tabs (a show
  is one tile, its episodes on its page), Discover by its categories, and Search. The IPTV tab
  keeps its live channels. Home says *Loading…* while a long list is read; *Reload* on the account
  reads them again.
- **Its copies on your titles:** a film or episode from your addons lists the account's copy among
  its sources (*Xtream*), matched by TMDB id, or by name and year.
- **Stalker portals, experimental** (Settings › Content › IPTV › *Add Stalker portal*): its address and MAC
  address; its channels are a playlist, a row per genre.
- **★ Favorites** shows all your favorites, not the last 30 picked.
- **Titles in a Home row** (Settings › Appearance): 30, 50, 100 or 200; a catalog that comes a page
  at a time is asked for more pages to fill the row.
- **Films in a playlist** (a link to a file) play as films you can scrub through, not as live TV.
- **Subtitles** within a language come in your addon order, each addon's best match first (they
  were shuffled on older TVs).
- **Smoother on older TVs:** D-pad moves reach the screen a quarter or more sooner on the 2017 TV;
  long rows build as you reach them, and pictures off screen load while you aren't pressing keys.
- **Progress** is saved once a minute while playing, and at once when you stop or leave.

## 2.2.2 — 2026-10-28
- **Torrents through a streaming server** (Settings › Content › Streaming server): with Stremio's
  streaming server or a TorrServer running on your network (a computer or a NAS), torrent-only
  sources play like any other. *Test* says whether it answers; torrents get longer to start (2
  minutes by default).
- **Seeders** in Source ranking: torrent sources with more people sharing them first.
- **Zoom** (Settings › Appearance): 100% to 140%, everything bigger to read from further away;
  subtitles keep their own size.
- **Leaving StremioK:** BACK on Home's top menu asks *Exit StremioK?* (OK exits), instead of
  pressing BACK twice (#3).
- **The top menu scrolls** when its items don't all fit, the StremioK name staying at the right.
- **IPTV Auto-refresh** (Settings › Content › IPTV, *Off* by default): every 1, 3, 6 or 12 hours,
  your playlists and their TV guides are read again; never while something plays.
- **Quicker switching:** subtitles (a track still coming isn't started over, the last 8 files
  come back at once) and channels (what StremioK checks on each one stops when you move on).
- **Diagnostics says what went wrong** (*Timed out after 20 s*, *No answer…*) instead of
  "HTTP 0"; slow subtitle servers get longer: 20 seconds for a file, 15 for an addon's list.
- **USB downloads:** a drive prepared with links can no longer make StremioK read or overwrite a
  file outside it.
- **Fixed:** your IPTV rows (and the Radio tab) missing from Home at start-up until a Reload; a
  next episode or a hold menu whose details came late opening after you'd left.

## 2.2.1 — 2026-10-24
- **Every language OpenSubtitles uses** (94, Indonesian among them, #1) for subtitles and audio:
  to pick as your default, second choice or second subtitle, listed by name, and each track
  shown by its language's name ("Pan" is Punjabi).
- **Only my languages** (Settings › Playback › Subtitles, *Off* by default): the subtitle menu
  lists just your languages, and tracks that don't say theirs; *Other languages* at its end has
  the rest.
- **Shorter settings pages:** the subtitles' size, color, background, edge, position and font are
  on a page of their own (*Appearance*); Source ranking keeps *Played before first* above its
  order, with *Filters* and *When you press Play* as pages of their own.
- **Hold OK on a program in the Guide tab:** *▶ Watch now*, *★ Add to / Remove from favorites*
  for its channel, and *Find in your addons* for that program.
- **Fixed:** back on the Guide tab after CH+ / CH− lands on the channel you ended on, at the time
  now, instead of the first channel played.

## 2.2.0 — 2026-10-23
- **A TV guide for your IPTV channels:** what's on now and next on each channel's card, in
  Home's details strip and while a channel plays, and its schedule when you hold OK on it. From
  the guide a playlist names, an Xtream account's own, or a *Guide link* you set (Settings ›
  Content › IPTV).
- **A Guide tab:** your channels as a grid across 2½ hours that follows the clock; OK on what's
  on now plays it, and CH+ / CH− then go through the Guide's channels. The remote's GUIDE key
  opens it.
- **Guide-only channels** (`tvg-type="guide"`): a channel you watch elsewhere (a cable box, say)
  on the Guide tab with its schedule; OK on a film finds it in your addons.
- **Xtream accounts:** add one with its server, username and password (checked with the server
  first). Its channels play as MPEG-TS; *Format* switches the account to HLS, or one channel
  while it plays (the player's menu), kept for that channel.
- **★ Favorite channels:** hold OK on a channel card, *Add to favorites*: a row of their own,
  first on the IPTV and Guide tabs.
- **Closed captions on live channels:** captions inside an HLS channel's picture (CC1–CC4, the
  kind VLC shows) are offered in the subtitle menu, and turn into subtitles when you pick them.
  On an Xtream channel, switch *Format* to HLS for them.
- **In the player:** picture mode kept per channel; *Reload* and a *Sleep timer* in the menu;
  the time of day at the top right.
- **More channels play:** more ways a playlist gives a channel's User-Agent and Referer, Xtream
  channels that lead to YouTube, and channel logos from the TV guide.
- **Put the top menu in your own order:** Settings › Appearance › *Menu*.
- **The IPTV tab has live TV only:** a catalog of films or series sits on Movies or Series.
- **Fixes:** USB downloads checked part by part; a broken subtitle file or TV guide can't hold
  the remote; a first playlist shows the IPTV tab at once.

## 2.1.0 — 2026-10-20
- **Live channels reconnect** when their connection drops, as often as *Reconnect live channels*
  says (Settings › Playback › Seeking & buffering): Off, A few times or Keep trying.
- **Trakt:** your whole watched history is read again (Trakt now sends it a page at a time, and
  shows without their episodes unless asked), and an episode you left part-way no longer hides
  the show's next one once you've watched past it, on any device.
- **Addons:** turn one off or on, as you can a playlist, each shown with its logo (Settings ›
  Content › Addons); "No sources found" says why, addon by addon; an addon's error page is no
  longer shown as a title.
- **A YouTube tab on Home:** StremioK's YouTube began as a way to watch TV channels that stream
  on YouTube rather than through an M3U playlist, so its catalogs sat in the IPTV tab. Now that
  it also covers channels, playlists, searches and other addons' YouTube catalogs, it has a tab
  of its own, between Sports and Local.
- **Reordering:** ⇈ / ⇊, beside ▲ / ▼, move an item straight to the top or bottom of any list you
  put in order: addons, playlists, YouTube catalogs, Home feeds, Search results and source
  ranking.
- **Playback:** a source counts as started only once it plays, so one that fails right after
  opening gives way to the next; video quality for streams that need their own headers; skip
  times from TheIntroDB's new API.
- **A faster start:** your addons don't wait for the IPTV playlists, and Home's rows appear as
  each is ready.
- **Security and privacy fixes:** USB drives and downloads; the TV itself off-limits to
  downloads and live relays; AIOManager's key kept to its own server, and addons you added
  yourself left alone by its sync.

## 2.0.0 — 2026-10-17
The first public version of StremioK, a Stremio-addon client for Samsung Tizen TVs (Tizen 3.0
and later). What it does is in the [README](README.md#highlights); installing it, in the
[installation guide](docs/INSTALL.md).

- **Your addons:** catalogs, title details, sources and subtitles from the Stremio addons you add
  by link, or import from your Stremio account, AIOManager or a configuration file.
- **Finding something to watch:** Home with Watching, Calendar, Movies, Series, IPTV, Radio,
  Sports and Local tabs; Discover; Search across every addon that can search, and people by
  name.
- **Title pages:** ranked sources with ▶ Play best, filters by addon and resolution, trailers,
  ratings, Cast & more, collections, episode pages and an episode ratings grid.
- **Playing:** resume, skip intros, recaps and credits, the next episode on its own, the next
  source when one doesn't start, subtitles from addons, the file, YouTube and your USB drive,
  with timing and sync by ear, audio tracks remembered, private viewing.
- **Trakt:** watched marks and viewing progress sync with Trakt; Up next and watchlist rows
  are read from your account.
- **IPTV and radio** from your M3U playlists; **YouTube** channels, playlists, searches and live
  streams, with SponsorBlock, DeArrow, chapters and captions; **a USB drive's** videos matched
  to their titles, and downloads to it.
- **Documentation** for every reader: the [user guide](docs/USER-GUIDE.md), a
  [settings reference](docs/SETTINGS.md), [troubleshooting](docs/TROUBLESHOOTING.md),
  [privacy and data](docs/PRIVACY.md), a [technical reference](docs/TECHNICAL-REFERENCE.md)
  and the [developer guide](docs/DEVELOPER-GUIDE.md). Settings' on-screen hints say the effect
  in a sentence or two.
