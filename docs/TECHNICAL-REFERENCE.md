# StremioK technical reference

How StremioK works inside: what it keeps, what it asks for and when, and the TV quirks it works
around. For using it, see the [user guide](USER-GUIDE.md); for what's sent where, [privacy and
data](PRIVACY.md); for working on the code, the [developer guide](DEVELOPER-GUIDE.md).

- [Starting up and Home rows](#starting-up-and-home-rows)
- [Calendar](#calendar)
- [Discover and Search](#discover-and-search)
- [Title pages](#title-pages)
- [Sources](#sources)
- [Playback](#playback)
- [Subtitles](#subtitles)
- [Audio](#audio)
- [Formats](#formats)
- [IPTV](#iptv)
- [Addons](#addons)
- [Trakt](#trakt)
- [Stremio account](#stremio-account)
- [USB drives](#usb-drives)
- [Media servers](#media-servers)
- [Storage](#storage)
- [Home bar preview](#home-bar-preview)
- [YouTube](#youtube)
- [Limits on what's downloaded](#limits-on-whats-downloaded)
- [The service](#the-service)

## Starting up and Home rows

- **Interface language** is picked before anything loads (Settings › Appearance ›
  *Language*, else the TV's; existing installs stay English); untranslated phrases and logs stay
  [English](TRANSLATING.md).
- **Which tab a row is on** goes by its catalog: movies, series, sports (`sport` / `sports`)
  and radio to their tabs; StremioK's own YouTube catalogs, and other addons' YouTube or
  channel catalogs (YouTubio's), to **YouTube**; live ones (`tv`, `events`, `live`, `iptv`, your
  playlists) to **IPTV**; `anime` (films and series mixed) only to Discover. Another type (a debrid library's, `other`) goes by what it
  lists: mostly films or series (60% of its items), there; title ids (IMDb, TMDB, TVDB, Kitsu,
  MAL, AniList) and "anime", "series" or "show" in its name or type: Series ("movie" or
  "film": Movies). Anything still unclear isn't on Home, only in Discover.
- **Painting:** each row is its own GPU layer (`translateZ(0)`): on the 2017 TV a D-pad move
  reached the screen a quarter or more sooner, more than any other change measured.
- **Long rows:** a row builds its first 30 cards, then 30 more when focus is within 8 of the end.
  Pictures load for the cards on screen and near it; the others when focus is within 10 of them,
  or one at a time, nearest first, once no key has been pressed for 3 seconds (not while playing).
- **A row's length:** a catalog that pages (`skip`) is asked for more pages (skip = titles so
  far, 10 at most) until the row is full or a page brings nothing new.
- The last Home rows and addon manifests are saved on the TV, so a launch shows them at once
  and refreshes them in the background.
- **Nothing waits on something unrelated:** your addons load without waiting for the IPTV
  playlists (a big one takes a while to read); the IPTV rows join Home once they're read. On a
  first load, each row shows as soon as its catalog answers, in its own place: a slower row above
  it keeps its place with *Loading…* until it comes.
- **Saved only when it changed:** playback progress is saved once a minute while it moves (not
  while paused; always on stopping or leaving), the downloads list only when something in it changed, and a second subtitle's
  style only when its settings change.
- The rows are saved twice: a small snapshot (40 rows of 20 cards, just poster and name) in the
  settings storage, read at once, and the whole (up to 60 rows, about 1.5 MB) in the TV's
  database, written without holding up the remote. The whole replaces the snapshot a moment
  later, unless fresh rows came first.
- **The Modern look** (Settings › Appearance › *Look*): `css/modern.css`, every rule under
  `body.look-modern` (Classic untouched). On the title tabs (not the live ones or Local) the
  focused title's backdrop fills the screen; its logo, facts and synopsis sit just above the
  rows, sized per zoom (`zoom-110` … `zoom-140`). Continue
  Watching and the Calendar use Cinemeta's backdrop and logo for an IMDb id; a YouTube video,
  its 1280×720 thumbnail (`maxresdefault`, else `hq720`). *Effects* adds `fx-full` (blur, fades,
  motion); Auto where the browser can blur behind a panel (`backdrop-filter`: Tizen 6 and later).
- If the stylesheet doesn't apply on a cold start, it's asked for again (through one extra
  stylesheet link, at once and after 1, 2, 4 and 8 s). StremioK starts as soon as it applies,
  or after that anyway (noted in Diagnostics).
- Rows also refresh after 15 minutes. The tab on screen is only redrawn if what it shows
  changed (Continue Watching never is: its cards don't come from the catalogs), so a refresh
  doesn't flicker.
- Posters are requested at card size and loaded through a throttled queue that favors the
  focused card, so the D-pad stays responsive; one that has loaded shows at once when its card
  is rebuilt. Title-page backdrops, logos and cast photos go through the same queue, sized for
  where they show. An image already on its way isn't downloaded twice, and one that failed
  isn't tried again for 10 minutes (its card shows its title instead).

## Calendar

- *Coming up* comes from the shows' details StremioK keeps for the NEW badges (25 shows at most:
  Watching's first, then the latest watched), refreshed every 12 hours; the tab is drawn again when they change.
- In *Watched*, a title known only by its id (Trakt's history) shows its poster at once and its
  name once its details arrive.

## Discover and Search

- **Genres left out:** a genre an addon lists but returns nothing for twice in a row
  (MediaFusion's Live TV lists every TV genre) is left out of the list for a day (once
  may be a busy addon). A year up to this one is looked for instead in the unfiltered catalog,
  keeping that year's titles (a series' first): 30 titles or 20 pages a round; a round with
  none ends it.
- **Genre names** an addon took from a web page's title are shown without the site's ending
  (*Wit Studio*, not *Wit Studio - Companies - MyAnimeList.net*); the addon still gets the name
  it listed.
- **Long catalogs:** however long (MediaFusion's Live TV: ~16,000 channels), at most 600
  cards are on the page: scrolling on drops rows at the top, scrolling back rebuilds them, and
  the remote moves by place in the grid.
- **Reopening Discover** shows it as you left it, unless the addons changed (one
  added, removed or refreshed, a playlist turned on or off).
- **Empty answers:** some addons answer an empty list when they fail (YouTubio does). A catalog
  or search that had titles earlier this session is asked once more after 2 seconds; if it's
  still empty, the titles from earlier come back, marked *from earlier: the addon sent nothing
  just now* (in Discover and on Search rows).
- **Search inside Discover** for a catalog that can't search uses the same addon's search
  catalog for that type (for Cinemeta's Popular, its movie search).
- **Search rows** are named like their Home feeds ("Library · TorBox · AIOStreams"); a catalog
  just called "Search" goes by its type and addon. A search waits up to 25 seconds for an
  addon and a catalog page 12 (longer with *Wait for addons*).
- **People** in Discover come 20 at a time as you scroll; each card has their photo and
  department (Acting, Directing…), and the strip above names what they're known for. Browse's
  titles open through their IMDb id, like Cast & more's.

## Title pages

- **Which cards open a title page:** a movie or series, or anything with a title's id (`tt…`,
  `tmdb:`, `tvdb:`, `mal:`, `kitsu:`, `anilist:`, `anidb:`, `tvmaze:`), whatever its catalog's
  type (AIOMetadata's *anime* catalogs list both; its "anime.movie" / "anime.series" count as
  movie / series), and anything of type *anime* or *other* (a debrid library, an addon's own
  ids: `cnc:…`). The rest of a catalog of another type (an IPTV or sports addon's) is taken for
  live channels, played at once; "No playable source for this channel" is noted in Diagnostics
  (which, and why).
- **A series by its details:** a title whose details say it's a series, or list numbered
  episodes (season and episode) without files of their own, opens on its seasons and
  episodes, whatever its card or row called it (a film, *anime*, *other*).
- **Episode stills:** the addon's; where it has none or its picture doesn't load (some long
  shows' are missing past their first seasons), TMDB's with a key, else Cinemeta's (by IMDb id;
  not for episodes to come).
- **Anime ids and IMDb ids:** a movie known by an anime database's id (`mal:32281`) whose
  details also give its IMDb id (AIOMetadata's do) has its sources asked for by both: addons
  that gather from others (AIOStreams) ask only their anime sources by the anime id (Your Name.:
  3 sources) and all of them by the IMDb id (31); the same file from both is shown once.
- **BACK through pages:** the last 6 title and person pages are kept as they were; older ones
  open again when you reach them, so a long chain doesn't fill the TV's memory.
- **An addon's error in place of details** (AIOStreams' ids starting `aiostreamserror.`,
  AIOMetadata's `aiom.error.`, the error as the title's name) isn't taken for the title: the next
  addon is asked, and Diagnostics notes the addon and its message.
- **Episodes listed more than once:** an episode an addon lists once per file is shown once, by
  its best entry (the show's own episode id, a real title rather than a file name).
- **Trailers:** TMDB's trailers join the addon's in your languages (the audio's and the
  subtitles') and in English, each video once, and name the ones the addon left unnamed. The
  best: one in your language first, then official trailers, then teasers, and ticket ads, TV
  spots and clips last. One YouTube won't give out to StremioK (it refuses some studio uploads
  to the kind of player StremioK uses) is passed over for the next, and you're told. An
  episode's trailer is a YouTube video only, official ones first, and never a clip (a scene
  from the episode).
- **People:** a person's titles are ordered by what they're best known for: the titles most
  rated on TMDB (TMDB's own order is roughly when credits were added, and its "popularity" would
  put talk shows they guested on first). Titles open through their IMDb id. Without a TMDB key,
  or when TMDB has no people for the title, the addon's cast, directors and writers are shown,
  and the title's genres and IMDb rating are the addon's when the details have none of their
  own.
- **People without TMDB:** found on Wikidata among the title's own cast, directors and writers
  (the title by its IMDb id), else by Wikidata's name search (film or TV people only).
  Biography and portrait: Wikipedia's summary, in the interface language, else English. Titles:
  Wikidata's with an IMDb id, most linked across Wikipedias first, Cinemeta's posters.

## Sources

- **Through a streaming server:** a torrent source (`infoHash`, `fileIdx`) becomes a link on it:
  Stremio's `/{infoHash}/{fileIdx}` (−1: the largest file) with its trackers as `tr`;
  TorrServer's `/stream/play?link={magnet}&index={fileIdx + 1}&play`, its trackers in the magnet.
  Without a `fileIdx`, TorrServer's file list (`&stat`) is read first: the episode's file (none:
  the next source), a film's largest video. Saved sources and Continue Watching keep the torrent, not the link: it's
  made again from your current server, or isn't playable with none. Converting asks Stremio's
  `/hlsv2/{id}/master.m3u8` for the failed link (H.264, HEVC; AAC, AC-3, E-AC-3, MP3, 6
  channels); what plays converted isn't learned in Formats.
- **Request headers:** a source an addon says needs its own player settings (`proxyHeaders`)
  plays with its User-Agent and Referer, as an IPTV channel's: the only two the TV's player
  takes. Any other header it asks for isn't sent.
- **Played before** counts a source that played for a couple of seconds at least. One that fails
  to start later is dropped from it.
- **Ranking within a group:** sources not yet cached by the debrid service last; then release
  type (remux > Blu-ray > web > unknown > TV rip, CAM far below); then HDR before SDR; then your
  addon order; then each addon's own order. Moved down or turned off, resolution ranks like the
  other criteria and the list is one group, **Sources**.
- **Not suitable** marks follow the file (the same file from another addon counts) and are kept
  for up to 200 titles.
- **Sizes** are the ones the addon gives, in its hints or written in a source's name or
  description.
- **The next source** is the best ranked one not yet tried for this playback: never the same
  file again (from another addon), nor one marked not suitable, with your words, outside your
  size limits or not working. It starts at the same place to resume.
- **Notices:** when a source doesn't start, StremioK reads the first few bytes of where its link
  leads. A debrid notice video (Torrentio's *failed_access*, *limits_exceeded*,
  *failed_infringement*, *downloading*…) is recognized by its name, and the service by the
  source's tag (*[TB⚡]*, *[RD⚡]*…).
- **The filter** lists what the title's sources have, within the other button's choice, with
  how many each (*Torrentio · 12*, *1080p · 9*; addons in your order, resolutions high to low).
  A file two addons offer counts for both. It's gone when you open another title.
- **Ranked again** on coming back: changes in Settings (Source ranking, Formats) apply on BACK,
  with nothing fetched again.
- **Caching:** a title's sources are kept for 10 minutes; "no sources" isn't kept, so opening it
  again asks again. When every source addon answers with nothing (one that gathers from others,
  like AIOStreams, can while those are slow), or none answers in time (such an addon keeps
  gathering after StremioK stops waiting), they're asked once more after 3 seconds, still
  showing as loading.
- **From earlier:** the sources you played are kept (the last 3 for each movie or episode, 150 in
  all), not while viewing privately and not one that failed to play.
- Long lists are drawn in batches as you scroll.
- **Characters the TV's font can't draw** (emoji newer than the TV, like some in AIOStreams'
  source names) are left out of source names and descriptions, or swapped for one it has:
  MediaFusion's 🧲 (Unicode 2018) shows as 🔌. Diagnostics notes each one by its code (U+…).
- **Where to watch** sources are recognized by the address they link to or the addon's label,
  never by the file name. An app opens if it's the app the link names, else your listed
  streaming app for it (matched by name across spellings; a service's Amazon or Apple TV channel
  opens that app), else the one visible installed app for it. An addon can't pick another: the
  app a link names is used only if it's one of your streaming apps or a visible one for that
  service, never a hidden or system app. A `tizenUrl` (a where-to-watch addon's app link) is
  handed over as the TV's Smart Hub does.

## Playback

- **Select source** plays as a playback of its own: its quality list, subtitles and captions,
  SponsorBlock sections, request headers and file details are its own, and what's learned
  (Formats, Played before) is about it; the title, its episodes and Private viewing stay.

### Starting and recovering

- **Started means playing:** a source counts as started once its position has moved for a
  second; being opened isn't enough. A failure before that goes to the next source.
- **A dead link:** while the player opens a file on the internet, StremioK's service checks its
  link ([link check](#live-relay)); an HTTP error or a web page instead of a
  video ends that source's start at once, said why, and the next source is tried.
- **Nothing playing after 45 seconds:** the next source, or, with none left, it stops and says
  so. A pause is neither that nor a stall: played on, it has its 45 seconds again.
- **Opened but not moving:** reloaded once, then the next source (a torrent: after 3 reloads).
  Until it moves, the place saved stays, and reloads and the next source open at it.
- **Jumps after pauses:** after pauses, the TV's player sometimes jumps ahead at the next
  buffering, to where it would be had it never paused. A jump ahead you didn't ask for (more than
  the time that has passed) is taken back to where you were and noted in Diagnostics; the same
  jump twice in a row (a real gap in the file) is let through.
- **A jump after a built-in subtitle switch, on Tizen 2.x,** opens the film again at that place:
  that TV's player never comes back from a seek once it has taken such a switch.
- **A pause while nothing is open yet** (the address looked up, the file opening, another source
  tried) counts: what opens next opens paused. Play ends it, and so do *Reload*, another title, and
  a quality or audio track you pick; a source or quality the player changes itself keeps the pause.
  A live channel isn't held: it reconnects and plays.
  Just after a stream starts, the TV's player takes a pause without an error and plays on for about
  0.3 s, so the pause is asked again until the player says it's paused. After 2 s of play with no
  pause, Diagnostics notes it and the video plays on.
- **In the background**, a movie or an episode is paused (not one already playing in the page's
  `<video>`), and the TV's player is suspended and restored when you come back; if it can't be, the
  stream opens again where it was. Nothing opens meanwhile: what had to is opened on the way back,
  the film that was paused still paused, another title, the next episode or a live channel playing.
- **A live channel whose stream ends** is counted like a stall: if it keeps ending, it stops and
  says so.
- **An HLS source refused before it plays** (not through the service yet) is tried once through
  the [relay](#live-relay), with its headers, whatever *HLS through StremioK's service* says.
- **An HLS quality that won't start** steps down, then falls back to Auto.

### Video quality

- Read from an HLS stream's quality list only, capped at 512 KB and only if it's a real
  playlist; a debrid MKV / MP4 or any other direct file is never downloaded "to look".
- A stream that needs its own User-Agent or Referer has its list read through StremioK's
  service, with them (a web page can't send those).
- When the list can't be read, the menu says so, rather than looking like a stream with one
  quality.

### Skip times

- **Where they come from:** TheIntroDB (its v4 API), with SkipDB and then IntroDB filling in when
  TheIntroDB doesn't answer or lacks a kind of segment (an episode it only has the intro for gets
  the credits from one of the others; an empty one, ending where it starts or before, counts as
  missing).
- **When:** asked for once the video's length is known (TheIntroDB and SkipDB match it), and
  taken only by the playback that asked (another one started meanwhile: dropped, so one video's
  credits can't end another).
- **Checked against that length:** inside it, in order, credits and preview in its second half,
  intro and recap in its first. Credits or a preview timed on a longer copy (another release,
  running past this one's end) are cut at its end rather than dropped. A preview counts only
  with an end, before the credits (one running to the end comes with the credits).
- **In Diagnostics:** each lookup, with what each source answered (*nothing* when it has none
  for it, *no answer* and why when it failed: in that line, not one of its own), and anything
  cut or dropped and why.
- **On screen:** the 10-second credits stand-in isn't shown on the progress bar.
- **Watched:** reaching the credits marks a title watched only once 80% of it has played;
  choosing *Skip Credits → Next* does at once.

### Anime

- A title opened by a MyAnimeList or Kitsu id (`mal:…`, `kitsu:…`) gets openings, endings and
  recaps from AniSkip, the times submitted for a copy closest in length to yours.
- Whatever AniSkip doesn't give comes from TheIntroDB by the same MyAnimeList id and episode,
  then SkipDB and IntroDB (TheIntroDB too, if it didn't know it) by the show's IMDb id,
  season and episode. Those ids come from the title's own details when its addon gives
  them (AIOMetadata's do), else from [ARM](https://arm.haglund.dev), which matches anime ids
  across sites.
- A Tizen 3 TV can't reach AniSkip or ARM (both only take newer secure connections than Tizen
  3's browser makes), so there it's the title's own ids and those three sources.

### The next episode

- **Its source:** the addon's binge group first, then the same addon, resolution and release
  group; remembered per series. One with no air date counts as out.
- **Not-ready notices:** a movie or episode source shorter than 125 seconds isn't marked watched
  (nor sent to Trakt), put in Continue Watching, followed by the next episode or counted as the
  format working. (The clip of a request the debrid service refused lasts 2 minutes.)

## Subtitles

- **Made for your file:** subtitle addons are told the playing file's name, size and
  fingerprint (when the source gives them), as Stremio does. Kept with Continue
  Watching, so resuming asks the same. For a matched USB video the fingerprint is the
  OpenSubtitles hash of the file.
- **Languages:** every language OpenSubtitles uses is known by its 2- and 3-letter codes and its
  names. A file's own tracks' language is read however the TV reports it (`language`,
  `track_lang`, or broken JSON).
- **The order your language is looked for in:** a track built into the video (on as soon as it
  plays), an addon's (in their order; a source's own first), a USB drive's file, a YouTube
  caption; only when none has it is the second choice looked for, in the same order. A
  choice you made for a title wins over both. The second subtitle is the first addon subtitle in
  its language (none: the MKV's own text track, its text read by the file relay: /live/<id>/cues), and isn't shown when it's the language already at the bottom; *Off* in the
  subtitle languages turns both off for that title.
- **Formats:** SRT, WebVTT, ASS / SSA, SAMI, MicroDVD (23.976 fps unless stated), MPL2,
  TMPlayer, by content.
- **Styling:** italics, bold, underline and colors (SRT tags; ASS styles and `{\i1}`-style
  overrides) kept; no positions, karaoke or drawings. Overlapping lines show
  together.
- **WebVTT:** comments (`NOTE` blocks: some subtitle addons put the line their own banner
  overlaps there), `STYLE` and `REGION` blocks aren't shown; codes such as `&amp;` show as the
  characters they stand for.
- **Built-in tracks' timing:** the TV's player hands each line over at its time, so StremioK can
  hold it back (shown when playback gets there; a jump in between drops it) but not show it
  sooner. A built-in track picked on its own at the start is picked once more after a few
  seconds of playback: the TV can take the first pick without showing its lines.
- **Built-in tracks' names:** matched by language, skipping any the TV leaves out; plain
  subtitles beat SDH.
- **Subtitle files on a USB drive:** read in their own encoding: UTF-8, UTF-16, or old Windows
  ones told apart by their letters (Western, Central European, Cyrillic, Greek, Turkish, Hebrew,
  Arabic); an addon's file read with lost letters is read again that way (TextDecoder). Those next to a playing USB video are there as
  soon as playback starts (one that's your choice or language shows at once; the addons' join
  later without replacing it). For streams, a drive's subtitles come from its saved index (its
  files aren't read again), with a drive plugged in only; one already on the drive isn't offered
  for *⬇ Download*.
- **YouTube's automatic captions** show one line at a time.
- **A subtitle file** gets 20 seconds to arrive (some subtitle servers build the file when it's
  asked for); the video plays on meanwhile. Picked again while it comes, it isn't asked for
  again; another pick (or *Off*) stops it. The last 8 downloaded are kept while StremioK runs.

## Audio

- **Quick (no wait):** the track is picked as soon as the stream is ready, before it plays, and
  the opening seek (the resume one, or to the start) loads that track's audio, so it starts in
  your language with no extra buffering; a track you switch to later reloads at once.
- **Safe, waits 3 / 6 / 10 seconds:** the track is picked once playback runs, then its audio is
  reloaded 6 seconds back (a moment of buffering; the player restarts at the next keyframe, so
  reloading at the same point skipped a few seconds). That reload never comes sooner than the
  time chosen after the stream starts (or resumes) or after a jump, for every switch: the 2017
  TV's player can crash on a jump made right after another (*10 seconds* is what it needed; a
  newer TV may do with less). The track itself switches at once.
- Live streams always switch the Safe way (they can't seek).
- A track already playing in your language is kept, even where the file has another track in it
  first (English, then English commentary).
- Switching in the menu also reloads 6 seconds back, so nothing is skipped (with *Safe*, in its
  first seconds after a start or a jump the track switches at once and the reload follows when
  they're up; a jump of yours meanwhile does that reload itself).
- A series' episode without a choice of its own takes the one made last in that series, by its
  language, the same channel count preferred.

### DTS converted on the TV

Samsung's TVs from 2018 on (Tizen 4 and later) neither decode DTS nor pass it on: a DTS track
plays silent. *Convert DTS on the TV* (Settings › Playback › Audio: **PCM**, AC-3, Off) has the
service convert it as the file passes (see [the service's](#dts-conversion-in-the-file-relay)).

- **When** (`dtsCheck` in `js/player-core.js`): once a source opened (the TV's track list known),
  the track that will play (player-audio's pick, `P.audioToPlay`: your language's, DTS only where
  the language has nothing else) is DTS by the file's header or the TV's fourCC, on Tizen 4+, a
  file (not live, YouTube or DRM). TrueHD isn't converted.
  A TV that lists no audio track at all (it may leave out one it can't play) has the MKV's own
  track list read instead: its default audio track (else its first), when DTS, is converted the
  same way; `[dts]` logs what the TV listed and the file's tracks.
  A TV that lists other tracks leaves the DTS ones out all the same (the S92H): `dtsHidden` is
  the file's DTS tracks no TV track matched (`P.fileTracks`; unmatched, by count). Those in a
  wanted language ahead of the first one the TV lists (`P.audioMissingLangs`: your choice for
  the title or series, then the first and second language) are converted by themselves; with no
  language set, the file's default when it's one of them and no TV track has its language.
  *Audio track* lists them too (`P.dtsHidden`, labeled by `dtsLabel`), and choosing one is
  `P.dtsChoose`: opened again where it is, that track converted; the choice remembered by
  language (`index: -1`). A converted track's label adds *DTS → … (converted on the TV)*.
- **How:** with a streaming server that converts (`Stremio.convertUrl`, Convert on): that server,
  as for a source the TV refused. Otherwise an MKV link (`canDelay`) or a share's / media
  server's MKV (`/net/…`) is opened again at the same place through the service with
  `&dts=pcm|ac3&dtsTrack=<its place among the audio tracks>`, that track first in the audio order
  (`_audioOrder`). The file's header is read for the mapping when it wasn't (6 s at most; else the
  TV's order). Choosing a track in the menu converts it when it's DTS, and stops converting when
  it isn't (`dtsFor`). 5 s are buffered before it plays (unless *Buffer* says otherwise).
- **Watched** (`dtsWatch`): `/live/<id>/dts` (`/net/<ticket>/dts?p=…`) every 3 s: the service's
  `[dts]` log lines copied into Diagnostics › Logs (source `dts`, each starting `[dts]`), what
  the TV lists (`getTotalTrackInfo`: the new track first?), whether a sound track is active after
  8 s, the realtime factor and how far ahead of the picture it has converted every 30 s.
  It fails — the service couldn't (not an MKV, no DTS core, no room, no decoder), it's slower
  than 1.2× realtime after 20 s of sound, it didn't start in 25 s, or no sound track plays —:
  said, and the next source (as a source that didn't start). The player's tags and Stream info
  say *DTS → PCM (converted on the TV)*.

## Formats

A start that fails because of the format (not a dead link or the network) is blamed on the video
profile, audio and file type not yet known to work, never on a codec or HDR on its own, so a 4K
HEVC file that won't play doesn't condemn 1080p HEVC. Something becomes *Not working* after
failing with two different files, at least once as the only suspect. Everything in a source is
*Working* once it has played for a couple of seconds (opening isn't enough). What's playing, in
short (next to the duration), is the TV player's report for resolution, video, audio and
channels where it gives one; the rest is read from the source's name and file.

## IPTV

### Playlists

- **Names:** after its file (`…/sports.m3u8`: *sports*; *sports (2)* when another playlist
  already has that name). A link without a file name (an Xtream `get.php` one), or a name
  cleared with *Rename*, takes the playlist's own `#PLAYLIST:` / `playlist-name="…"`, else its
  server.
- **Radio** is recognized by `radio="true"`, `tvg-type="radio"`, a `group-title` containing
  "radio", or an audio file extension (`.mp3`, `.aac`, `.ogg`, `.flac`, `.m4a`).
- **Sports** counts only `tvg-type="sport"` / `"sports"`, not a group's name.
- **Guide only** (`tvg-type="guide"`): an `#EXTINF` with or without a link, kept for its guide
  (in no row, no sources). OK on a program: the guide's original title and year (a `<category>`
  like `The Book ThiefDrama / 2013 / 7.6`), else its title, looked up on TMDB (with your key,
  Spanish titles too), else Cinemeta (original titles only). One sure match (the same name, and
  the year when known) opens its page; anything else, a show included, opens Search.
- **Size:** each playlist is downloaded up to 20 MB and keeps its first 30,000 channels
  (*Largest playlist on the TV*: up to 100 MB, 150,000). On a TV the service downloads an M3U or an
  Xtream account's live channels (`player_api.php`, written as its `get.php` lines) up to 250 MB,
  keeps it with its groups, and hands over only those picked (*Channel groups*, or ticked on a
  one-time phone page: `/entry/give?kind=groups`); if it can't, the TV reads it itself. Big ones
  are read in chunks, with a count ("Reading playlists… 12,000 channels"), so the remote stays
  responsive. Copies are saved in the TV's database.
- **Duplicates:** a channel listed twice is shown once only when it's exactly the same (link,
  name, group and headers). *Merge duplicate channels* matches names with the country prefix
  and quality words (HD, FHD, 4K, HEVC, backup…) left out, in the same country (its group's or
  name's prefix); the sources are ordered 4K, FHD, HD, the rest, SD, backups last.
- **Catch-up:** `catchup` (or `catchup-type`) `xc` (Xtream `timeshift` links, in the server's
  time: its `server_info`, or *Catch-up time*), `default` / `append` (`catchup-source`, with
  `{utc}`, `{start}`, `{end}`, `{lutc}`, `{duration}`, `{offset}`, `{Y}{m}{d}{H}{M}{S}`, `${…}`
  too), `shift` (`utc=` / `lutc=`) or `flussonic` (`-ts`); `catchup-days` (or `timeshift`,
  `tvg-rec`), 3 when it says none, 31 at most; on `#EXTM3U` for every channel. A Stalker portal's
  (`tv_archive`): its program found in the portal's guide, its recording asked for when played.
- **Dividers:** a name with no letter or digit, or a heading between runs of `#`, `=`, `-` or
  `*`, isn't a channel.
- **Auto-refresh:** checked every minute, counted from the oldest playlist's download (a saved
  copy's too) and from the last try. It waits while something plays, or StremioK is
  in the background; its guides are read again at once (`&force=1`).
- **Headers:** a channel's User-Agent and Referer (`#EXTVLCOPT:http-user-agent=` /
  `http-referrer=` or `http-referer=`, the same `#EXTINF` attributes, `#EXTHTTP:{…}`, or after
  a `|` in its link: `…m3u8|Referer=…`) and its Cookie (`#EXTHTTP:{"cookie": …}`, or after the
  `|`) are applied where the TV allows it (these three only, printable, within a sane length,
  an addon's `proxyHeaders` too): by the TV's player, the service's reads and its relay, not
  downloads. They follow the channel when you switch sources.
- **Films in a playlist:** a link to a file (a video file's name, an Xtream `/movie/` or `/series/`
  one) plays as a film from the start. A DASH or HLS link (not an Xtream `/live/` one) has its
  manifest read as it opens (with the channel's headers, through the service when it has some):
  DASH `type="static"` (or none), HLS `#EXT-X-ENDLIST` or `#EXT-X-PLAYLIST-TYPE:VOD` (a master
  playlist: its first variant's) make it a film, seekable once known.
- **Configuration files:** a line an addon link, playlist link or OMDb / TMDB / MDBList key (what any
  StremioK imports), and `#!stremiok <kind> <JSON>` lines, comments to an older one: `playlist`
  (a playlist's name, guide link, off), `stalker` (a portal: its address, MAC, name, groups) and
  `store` (one of the settings StremioK keeps, from a fixed list; integrations merged, without
  Trakt's). An export is posted to the service (`/entry/give`) for a one-time phone page with
  *Copy* and *Download*; the import's phone page takes a link, or the file chosen on the phone or pasted (256 KB).
- **DRM:** Kodi's `#KODIPROP:inputstream.adaptive.` lines, before or after a channel's `#EXTINF`:
  `license_type` with `license_key` (`URL|headers|R{SSM}|`, the answer as it comes or `B` for
  base64), `drm_legacy` (`system|URL|headers`) or `drm` (JSON: `server_url`, `req_headers`);
  `stream_headers` and `manifest_headers` give the stream's own User-Agent and Referer.
  Widevine (`com.widevine.alpha`) and PlayReady (`com.microsoft.playready`) with a license
  server play: PlayReady's license the TV's player fetches itself (given the headers), Widevine's
  request the player hands over, posted by the service (`/drm/license`, with the playlist's
  headers) and its answer given back. ClearKey (keys as `kid:key` pairs, JSON or a key server;
  the TV's player has none) plays in the page's own `<video>` through Shaka Player 5.3.3
  (`js/vendor`, Apache 2.0), loaded only for it, without the channel's User-Agent, Referer or
  Cookie (a browser can't send them). A key server's manifest naming only other systems gets
  ClearKey named beside them (else Shaka's error 6012). Another system or template: said so, not
  played. Not repacked by the service.

### Xtream, Stalker and YouTube links

- **Xtream accounts:** checked with `player_api.php` (its `user_info.auth`), then saved as the
  account's `get.php` link (`type=m3u_plus`, `output=ts`: servers' own HLS tends to stall
  minutes in; *Format* switches to `m3u8`). A server without `http(s)://` is `http://`; a
  pasted Xtream link fills in the login.
- **Stalker portals:** read by the service as a MAG box asks (the MAC in a cookie, a MAG
  User-Agent, a `handshake` token) at `portal.php`, else `server/load.php`. Channels
  (`get_all_channels`, else `get_ordered_list` pages, 100 at most within 90 seconds, or with
  *Stalker channels › Whole portal* one after another up to 30,000 channels within 17 minutes, a
  failed page tried five more times over about 4 minutes, a second between pages after that;
  *Channel groups*, `get_genres` listed and only those genres read the same way) become an M3U playlist, genres as groups, and a read that stopped
  short says so;
  a channel's link comes from `create_link` each time it plays, with the MAG User-Agent.
- **A Stalker portal's films and series:** asked as they're shown, never read whole: categories
  (`type=vod` and `type=series`, `get_categories`), a category's titles newest first or a search
  (`get_ordered_list`, up to 42 from a position, 4 of the portal's pages at most), a series'
  seasons and episodes (by `movie_id`; a season that doesn't list its episodes, by `season_id`).
  What's read (a list from a position, a search, a series' seasons) is kept 10 minutes, the last
  40 a portal (*Stalker films and series*: 5, or 0: `&keep=`), so a row shown again isn't asked
  again; ↻ reads it all again. A copy of one of your titles: a search for its name (year
  within one). A source is the service's `/stalker/play`, which asks `create_link` as the player
  opens it and redirects, so a link saved to resume stays good.
- **A channel's own format:** the player's *Format* swaps one channel's `/live/…/123.ts` and
  `.m3u8`, kept by channel (the last 300).
- **YouTube behind a link:** an Xtream channel's link (`…/live/user/pass/id.ext`) is looked at
  first (redirects followed, the answer not read; where it led is kept 5 minutes, or until the
  playlists reload, as a server can renumber its channels); one ending on YouTube plays through
  StremioK's YouTube.
- **The channel browser's preview:** auto-preview: 1.2 s after focus rests on a channel, its first source plays
  in the box (YouTube at 480p), behind the page; moving off, or anything opening, stops it. One that doesn't start says so, silently, and isn't tried again until focus
  comes back. Preview: OK's pick, kept until OK again. Not DRM.
- **A YouTube channel's page** (`@handle`, `/channel/`, `/c/`, `/user/`, any tab) plays the
  stream that's live on it now: the page as given, its `/live` page, then its Featured tab. Not
  an upload or an ended stream in its place; with none live, it says so.

### Xtream films and series

- **Browsing,** from the TV (`player_api.php`): categories (kept a day) as Discover's genres, a
  category's titles 100 at a time, a title's `get_vod_info` / `get_series_info` for its page;
  it plays `…/movie/user/pass/<id>.<ext>` or `…/series/user/pass/<episode id>.<ext>`.
- **The index,** by the service (`/xtvod/…`): `get_vod_streams` and `get_series` whole, read a
  piece at a time (150 MB, 6 minutes, 100,000 titles each at most) into id, name, year, TMDB
  id and date added; saved in the app's folder a title a line, read and written in small pieces.
  Unused for 30 minutes it leaves memory
  (but for the newest row), and comes back from the file when asked. A list not refreshed for 3
  days is deleted when a guide or list is next asked for; *Clear saved copies* deletes them all.
  Read again after a day (↻ on the
  account: at once, its categories too). It answers the newest row (200), Search and matching.
- **Its playlist:** the `/movie/` and `/series/` lines of an account with films or series (or
  *Live TV only*) are left out of IPTV; the rows are made again once its categories say.
- **Matching** a title from your addons: its TMDB id, else its name and year, both without a
  language tag (`EN - `, `|EN|`), brackets, quality words or accents. An episode: its show,
  then the season and number in `get_series_info`.

### TV guide

- **Where it comes from:** a playlist's typed *Guide link*, else its `url-tvg` / `x-tvg-url`,
  else an Xtream `get.php` link's `xmltv.php` (also in place of a guide the playlist names on its
  own server without the login).
- **Read by the service:** gzipped or not; up to 200 MB, 400 MB unpacked, 5 minutes.
- **Countries:** a `tvg-id`'s `.tr`, a name's ` MX` at the end or `TR:` / `|UK|` / `DE -` at the
  start, else the channel's group's, is its country; it asks in that country and in guides that
  name none. A key without a country two countries' guide channels share answers neither
  (*unclear*).
- **Extra TV guides:** added after `#extra=` (never sent), read after the playlist's own, one
  after another; an extra guide's channel takes only keys the earlier ones left without
  programs. Addons' channels (Home's, favorites) are read in the extra guides alone: by name,
  or an addon's `tvg-id` / `epg_id`.
- **Only your channels:** the app sends their keys (`tvg-id`, else the name, plain) as a bitset
  (two bits a key, up to 1,048,576),
  in a POST's body (a newer TV's service reads 8 KB of a request's address and headers:
  thousands of channels' keys don't fit there).
- **What's kept:** programs from 2 hours ago to 30 hours ahead, 150 a channel (held to that as
  it's read), 120,000 in all (past that, each channel's share shrinks, to 4 at least: what's on,
the one before, the next), each with its picture (`<icon>`). A channel's `<icon>` stands in
  for a missing `tvg-logo` (none into your home network from a guide on the internet).
- **Answers:** kept to 2 MB; the Guide tab asks 20 channels at a time. A channel whose programs
  don't come (no answer, or past the 2 MB) stays on the Guide tab and is asked again 30 seconds
  later.
- **Saved guides:** saved in the service's folder (written whole, then swapped in) and read
  again after 6 hours (a playlist's ↻: its guide at once, `&force=1`).
- **The service's folder** (guides, playlists, Xtream lists): the first a file can be written
  in: the package's data folder, the app's own under `apps_rw` (on a 2024 TV the package's is
  read-only), then one in the system's temporary folder (emptied on a restart), which TizenBrew
  gets too. Its USB token stays in the package's folder. (From ediziks' fork.)
- **How many:** four guides are kept: a fifth's arrival deletes the oldest's file, a file older
  than 2 days is deleted, one over 32 MB isn't read. *Clear saved copies* (Storage) deletes the
  saved guides too.
- **The Guide tab** draws 10 channels at a time, reading their programs (and the next 10's) as
  you come to them. Back from a channel played from it, it moves to the time now, on the channel
  you ended on.

### Live channels

- **CH+ / CH−:** only the latest choice counts: a slower lookup for one you passed doesn't
  replace it, and the spinner and any error are for the channel chosen last. A channel number
  waits a second and a half for a second digit.
- **Choppy sound:** some servers cut a channel's sound (AAC) into pieces that don't start at a
  whole frame. Once a channel plays, StremioK's service looks at the start of one of its HLS
  segments, or of a raw MPEG-TS stream; when its sound is cut that way, the channel restarts
  through the service, which repacks it (see [Live relay](#live-relay)).
  Remembered per channel link for two weeks; yours (the audio menu) a year. Not for
  encrypted streams or sound it can't read.
  A look still under way stops when you switch channel or close the player, with its downloads
  (zapping doesn't pile them up).
- **Closed captions:** the same look says which caption channels (CC1–CC4) have text, and their
  language (English, Spanish, Portuguese) from its words; none yet: asked next time. On,
  the channel plays through the [relay](#live-relay), as subtitle tracks. HLS only: a plain
  MPEG-TS stream (Xtream's default) has no playlist to add it to.
- Live addons without a `meta` resource still open, using the catalog entry.

## Addons

### Local-network links

With *Local-network links from internet addons* blocked, home-network addresses are loopback,
private, link-local (incl. cloud metadata), carrier-grade NAT, documentation, benchmarking,
multicast and reserved IPv4 ranges, their IPv6 counterparts (unique- and link-local,
IPv4-mapped, NAT64, 6to4), and `localhost`, `*.local`, `*.lan`, `*.home.arpa`, `*.internal`;
`localhost.` counts as localhost, and IP addresses in unusual forms (`127.1`, `2130706433`,
`0x7f.0.0.1`, `0177.0.0.1`) are refused everywhere. Host names are read as the browser reads them
first: `%`-escapes decoded, fullwidth characters and the ideographic full stop folded
(`127。0。0。1` is `127.0.0.1`), invisible characters dropped. It applies at any depth of what an
addon sends (an episode's own sources too). A public link StremioK downloads itself (addon
answers, subtitles, playlists) that redirects into your network is refused too, though only once
it's there: the TV's browser engine follows a redirect before StremioK sees where it led, so the
request into your network has been made, but its answer isn't used. A public name that resolves
to a local address (DNS, incl. rebinding) isn't caught, nor a redirect followed by the TV's
player or an image: the web engine gives apps no way to look up an address or stop a redirect.

### What an addon sends is checked

Rebuilt from its JSON as plain data, the fields StremioK names for itself left out (an addon
can't set them), the usual fields only of their usual kind (a title is text, a season a number,
episodes a list), long text and lists cut short, and names every object already has
(`hasOwnProperty`, `__proto__`…) dropped; a manifest's resources, types, catalogs and their
extras the same.

### Changing addons

Adding, removing, moving, refreshing or turning off an addon or a playlist (or allowing local-network links)
clears what came from the old set (title details, sources, the catalog pages kept for an addon's
empty answers), and a load still under way for the old set keeps nothing: a removed addon can't
come back. Adding, refreshing or removing one only touches that addon: its manifest and its Home
rows are fetched (or dropped), and every other row keeps what it has. The same goes for an IPTV
playlist, and reordering or hiding Home feeds fetches nothing at all.

### Waiting

*Normal* is 12 seconds for a manifest, a catalog page or a title's details, 15 for its subtitles
and sources and 25 for a search; 20, 30, 45 or 60 seconds wait at least that long for all of
them.

## Trakt

### Sign-in

- **Client ID:** StremioK is the Trakt app, so its Client ID is built in: a public id, not a
  secret (Trakt gives apps installed on people's devices no secret; signing in always takes the
  account owner's approval).
- **The QR library** is loaded the first time the sign-in opens, not at launch.
- **Tokens:** an expired token is never used. Disconnecting stops everything still under way for
  that sign-in (a token renewal, a refresh, a change being sent: their answers are ignored).

### Progress

- **Sent** once past the first minute.
- **Stopped past 85%** (before the credits) is sent as finished, so Trakt marks it watched, and
  here it leaves Continue Watching with the next episode queued.
- **Stopped between 80% and 85%** is sent as 79.9% (Trakt takes no later place for something
  paused) while StremioK keeps your exact place.
- **Played to the credits:** sent as finished too, which also clears a place Trakt kept for it.
- **A show Trakt has a paused episode of** isn't added again on its next episode, unless you've
  since watched that episode or a later one (on any device): that paused place, and one this TV
  kept, is then left out.

### Reading Trakt

- **Your history:** Trakt sends watched lists a page at a time, and shows with their episodes
  only when asked. StremioK asks for them, 250 movies or 100 shows a page, and reads every page
  up to the count Trakt gives (100 pages at most).
- **Weighing marks:** a mark made here is weighed against Trakt's history by time: marked not
  watched here, then watched on another device later: watched. Once Trakt confirms a "not
  watched", the mark here is dropped and Trakt decides again.
- **Limits:** Trakt's answers are limited to 8 MB and checked (IMDb ids, season and episode
  numbers, lengths) before anything is kept; the watched history is kept in the TV's database.
- **Refreshes** run one at a time and wait longer after a failure, and not during playback.
- **Up next** lists the 15 shows you watched most recently, the latest first; finished shows are
  left out.

### Sending changes

- **The outbox:** changes are sent at once and kept until Trakt confirms them, retried after
  30 s, 1 min, 2 min… (up to an hour apart, 8 tries; Trakt's Retry-After when it's busy), 100
  titles / episodes a request. At most 200 changes wait. A refresh sends what's waiting first,
  then reads Trakt.
- **One place a title:** of several places for one title waiting, only the latest is sent.
- **In the order you made them:** changes to the same title or episode wait for an older one
  still being retried, and a newer watched / not watched (or a finish) takes back the older ones
  for it that haven't gone yet, so an old change can't undo a newer one.
- **Confirmed means sent:** a change counts as sent only when Trakt's answer confirms it (a reply
  that isn't Trakt's JSON is retried); a finish Trakt already has (409) counts as sent.
- **Shows Trakt splits in two:** an addon may number an episode as season 17 where Trakt has it
  as season 10 of another show, and Trakt answers 404. StremioK then sends it again by the
  episode's TheTVDB number when the addon gives it (its `tvdb_id`, or TheTVDB's picture of the
  episode).

## Stremio account

- **As Stremio's own apps sync:** a title is one record with the time it last changed. StremioK
  asks for every record's time, reads the ones newer there (100 a request) and sends the ones
  newer here (50 a request): the newest wins, a title at a time.
- **When:** at launch, every 15 minutes, and 5 seconds after a change here; while playing, where
  you stopped at most every 3 minutes (as Stremio's player), and on stopping.
- **Watched episodes** are packed bits in the show's episode order (season, episode, release
  date), placed by the last one watched. They're read with the show's details (30 shows a sync),
  and written only when that last watched episode is in the list read here (another addon's ids:
  left as they are).
- **Queued and removed:** a queued episode is at 1 ms, as Stremio queues one; *Remove* clears the
  place.
- **Limits:** films and series with an IMDb, TMDB, TVDB, Kitsu, MAL or AniList id; 4,000 records
  kept, the oldest go, in the TV's database; answers up to 4 MB.
- **Sign-in:** Stremio's TV sign-in (`link.stremio.com`), its key kept. One Stremio no longer
  takes stops the sync until you connect again.

## USB drives

- **When drives are read:** nothing is read at launch. Drives are read when the Local tab (or
  Settings › Content › USB drive) opens, or when a title page asks for its sources with a drive
  plugged in (then only the drive's saved index, not its files: a few seconds at most). From then
  on plugging one in or out updates it. A title's sources always show the drive's matches as they
  are now, even when its addons' answers are kept from a moment ago.
- **Matching:** your installed search addons are asked once per title (the first two search
  catalogs of that type, in your order), and only a close match is taken (the same name, and year
  when the file has one). A camera's file (`IMG_0042.MOV`, `VID_…`, `GOPR…`) isn't asked about.
  A show's files are asked about once, not per file.
- **Plain files** go in Continue Watching by their place on the drive and their size (so the same
  path on two drives isn't taken for one file; found again on whichever drive has that file).
  Your own matches are kept per file the same way.
- **The index** lists up to 5,000 folders / 20,000 files, 12 levels deep. Stopped while listing,
  nothing new is kept; while matching, the listing and the matches so far stay. *Clear the USB
  index* while one runs stops it too. Matching runs 300 titles at a time, two at once, waiting
  while StremioK is in the background.
- **Through the service:** straight from the drive, the 2017 TV's player stalls on every jump past
  2 GB and can jam resuming a smaller file. So *USB files through StremioK's service* (a link on
  the TV itself) is Always on Tizen 3 / 4, Over 2 GB only elsewhere; Never: none.
- **Folder listings:** where the TV's own listing can't read something in a folder (the 2017 TV
  can't read a file over 2 GB that StremioK's service wrote), the folder is listed by the service.
  Tizen 3's listing fails a whole folder when it can't read one entry's details (a name it can't
  convert…): such an entry is still listed (its details worked out from its name), and a folder
  the TV can't list at all is listed through the service. Tizen 3's file API also refuses any
  path with an apostrophe (`Ender's Game.mkv`), another case the service covers.
- **What the service reads:** USB drives only (`/opt/media/…`): folder listings, subtitle files
  and a video's first and last 64 KB for its hash, never a path elsewhere (links pointing off the
  drive are refused).
- **File links are raw** (`file:///opt/media/USBDriveA1/Share/El Pájaro Loco.mkv`), as the TV's
  own are: its player refuses %-escaped ones (`PLAYER_ERROR_INVALID_URI`, checked on the 2017 TV
  with accents, apostrophes, `+` and brackets).
- **Downloads:** StremioK's service downloads into a `….part` file renamed when it's complete; a
  dropped connection is picked up where it stopped (when the server allows it, as debrid servers
  do), up to 5 times. A download is matched to the title it was downloaded for (nothing guessed
  from its name, no indexing again). Downloads use their own up-to-date list of trusted
  certificates (the 2017 TV's own is too old for many servers).

## Network folders

- **WebDAV:** listed with `PROPFIND`, one level at a time, always through StremioK's service (no
  CORS rules, and certificates checked as below). Basic or Digest (MD5, `qop=auth`) sign-in.
- **SMB:** 2.0.2 / 2.1 with NTLMv2 or a guest, signed when the server asks (or it's a real
  session); no SMB 1, no SMB 3 encryption. Shares listed through the srvsvc pipe. Home network only.
- **DLNA:** found with SSDP when asked (multicast and broadcast), browsed with ContentDirectory
  `Browse`; folders known by id, their names kept by the service to find a path again. Videos only.
- **Through the service** (Digest, SMB, DLNA): the player gets `/net/<ticket>/f?p=…`, a random
  ticket kept in memory for that folder and sign-in (6 h unused); a share's byte ranges become SMB
  reads, a DLNA file is sent on to its own link (on that server only).
- **The service keeps nothing:** each request names the folder's address in its link and carries
  the sign-in (and a trusted certificate) in headers, never in a link.
- **Certificates:** checked against the bundled list. One no known authority signed is read
  from a handshake with checking off (nothing sent) for the app to ask about; trusted, it's the
  only one the service accepts for that folder (not its name). The TV's player checks its own
  way (the Tizen 6 TV's takes self-made ones).
- **Playing:** the player gets the file's link with the user name and password in it
  (`https://user:password@…`), made as it starts. Sources, Continue Watching and Diagnostics keep
  the link without them.
- **Otherwise as a USB drive** (one index per folder), without downloads or the file hash.

## Media servers

- **Their API:** Jellyfin 10.9 or newer, Emby 4.7 or newer (`/System/Info/Public` says which).
  Requests carry StremioK's `MediaBrowser …` line (its sign-in, a device id of its own) as
  `Authorization` (Jellyfin) or `X-Emby-Authorization` (Emby, under `/emby`, its paths per user);
  a link the player opens carries the sign-in as `ApiKey` or `api_key`. Quick Connect asks every 3
  seconds, for 10 minutes.
- **Which titles it has** (Plex too): read when a title page first needs it (films and series,
  their ids), 2,000 a request, 50,000 at most; again after 30 minutes or a *Reload*. Not all read
  (too big, or a request timed out: asked again after 30 minutes): a title is also searched for
  by name, taken only with the same IMDb or TMDB id.
- **Rows:** each Movies or Shows library (`CollectionType`), by when it was added, 100 at a time;
  *Continue watching* (films) and *Next up* (a show's card, opening at that episode). A title with
  an IMDb id is a card with it (`tt…`); any other `jfm.<server>.<item>` or `jfs.<server>.<series>`.
- **Sources:** each version of the file (`MediaSources`, else `PlaybackInfo`'s), from
  `/Videos/<item>/stream.<container>?static=true` (the file untouched); quality from the video's
  size; subtitle files next to it (`IsExternal`) as SRT; chapters when one is named.
- **Seek pictures:** Jellyfin's `Trickplay` set nearest 320 wide; Emby's `/Videos/<item>/index.bif`
  (BIF: its JPEGs and their times), read at the first ◀ ▶.
- **Where it starts:** the server's place (`UserData`) when newer than StremioK's.
- **Skip times:** Jellyfin's media segments (`/MediaSegments`, 10.10 and later, from a plugin
  such as Intro Skipper), Emby's intro and credits markers, else chapters named so (*Recap*,
  *End Credits*…); the usual services fill the rest.
- **Reporting:** `/Sessions/Playing`, then `…/Progress` every 60 seconds and on pausing,
  `…/Stopped` on leaving; watched at the credits, marked played.
- **Plex sign-in:** a code from `clients.plex.tv/api/v2/pins`, asked after every 3 seconds for
  10 minutes; then the account's servers (`/api/v2/resources`). Each server's connections are
  tried (`/identity`), local ones first, relays never; the first that answers is kept, with that
  server's own token. Requests carry `X-Plex-Token` and a device id of StremioK's own, asking for
  JSON; links carry `X-Plex-Token`.
- **Plex rows and ids:** `/library/sections` (movie and show libraries), newest first;
  `/library/onDeck` split into films (*Continue watching*) and episodes (*Next up*). Ids from
  `includeGuids` (`imdb://`, `tmdb://`); any other title `pxm.<server>.<item>` or
  `pxs.<server>.<show>`.
- **Plex sources:** each `Media` version's `Part` from its `key` (the file untouched); SRT and
  VTT subtitle files (`/library/streams/<id>`); `includeMarkers` (intro, credits) and
  `includeChapters`; seek pictures from a part with `indexes="sd"` (`/library/parts/<id>/indexes/sd/<ms>`,
  one every 5 seconds); its place from `viewOffset` and `lastViewedAt`. Reported with
  `/:/timeline` (playing, paused, stopped), watched with `/:/scrobble`.
- **Watched marks:** films, shows and episodes played (`isPlayed=true`; Plex: `viewCount`, episodes
  by `type=4&unwatched=0`, a show once `viewedLeafCount` reaches `leafCount`), by IMDb and TMDB id
  and the server's own; read at launch and after 30 minutes. Kept in the TV's database, weighed
  against StremioK's by time, as Trakt's are.

## Storage

- **Two stores:** the settings storage (about 5 MB, shared by progress, watched marks and
  settings) and the TV's database (IndexedDB) for big copies: Home's saved rows, IPTV playlist
  copies, USB drive indexes, the Trakt history. Saving to the database doesn't hold StremioK up.
- **Per profile or the TV's:** a profile's own keys (addons, settings, progress, history,
  sign-ins) keep StremioK's usual names for the first profile and carry its slot for the others
  (`stremiok.p2.progress`); the TV's (playlists and their copies, USB indexes, network folders,
  plugins, API keys, the streaming server, Formats, Home's saved rows) are shared. With one
  profile nothing is renamed. Switching starts StremioK again.
- **When the settings storage is full,** what matters wins: saving progress, watched marks,
  settings, addons or playlists clears regenerable caches (saved Home rows, playlist copies, show
  info, saved manifests) until it fits; if it still can't be saved, you're told and it's in
  Diagnostics.
- **When the database is full:** something large that doesn't fit gives up Home's saved rows
  first, then a USB drive's index, then playlist copies, one kind at a time. A small item refused
  (the TV does that for a while after an install, or while it reclaims space) gives up nothing:
  it's tried again a minute later, up to three times (the Trakt history meanwhile in the settings
  storage). Each refusal is noted in Diagnostics with the item's size, what the TV allows and
  uses, and its free space. The Trakt history is saved again only when it changed.
- **TV storage** (Diagnostics › Storage) shows how much the TV says the database uses of what it
  allows, how much of that is StremioK's own data and how much the database's own (old versions
  of items saved again), each item with its size, how many times it was saved since StremioK
  started, and whether it's no longer used or also in the settings storage; then the settings
  storage's largest items and the TV's free disk space. What the TV allows StremioK follows that
  space: roughly a fifteenth of it.
- **Tidying up** deletes the database and writes StremioK's data back into a new one. The 2017
  TV's database doesn't always clear old versions out itself (seen full, with 0.6 MB of
  StremioK's own in 16 MB, refusing every save), so StremioK also does it on its own when they
  take more than half of what the TV allows: half a minute after launch, or when a save is
  refused.

## Home bar preview

A small service in the app (`service/preview.js`) gives the TV's Smart Hub its tiles; TizenBrew
has no such service. Only movies and series you can play now get a tile: one you stopped
part-way, or a next episode that has aired (not YouTube, IPTV, sports, radio or USB files). The
tiles are sent when StremioK opens and when you leave it, at most once every 10 minutes (as
Samsung asks); the TV also asks for them now and then. They count as sent only once the preview
service confirms the TV took them; a failure is tried again after 1, 5 and 15 minutes. *Off* empties the row. The 2017 TV shows
no preview for it, so it isn't offered there.

## YouTube

- **StremioK's own YouTube** asks YouTube's InnerTube API from the TV, as the YouTube website does
  (no key, no account). A YouTube channel or playlist opens as a series; without dates (YouTubio's
  are all 1970) its videos are one list in the channel's order (YouTubio's "Channel Options" entry
  left out). Episodes go by their titles, not S1E12.
- **YouTube cards** (YouTubio's "YouTube" type, Stremio's "channel") open their page, never the
  live-channel path. A single YouTube video (a YouTubio video: nothing to choose) plays as soon as
  it's opened, and stopping goes back where you opened it from; if it doesn't play, its source
  list is next.
- **Copy from YouTubio** reads its catalogs from its link (YouTubio keeps its settings in it):
  channels, playlists, search links (with their words, what they list and their order), catalog
  names and types. Its search is left out (YouTube in Search is that), and one you have already
  isn't copied twice.
- **Original titles:** YouTube's answers carry a title only in the language they're asked in, so
  for *Original* each list is asked a second time in a language it doesn't translate titles into,
  and only the titles are taken from that (one more small request per page; if it fails, the
  English titles). A video's own page has its original title.
- **SponsorBlock:** a whole-video label ("Exclusive access") is a note when the video starts.
- **DeArrow:** a thumbnail that isn't made yet shows YouTube's.
- **Chapters** are the video's own, as YouTube shows them: the uploader's from the description,
  else YouTube's automatic ones. Scrubbing lands on a chapter start within half a step (5 s with
  LEFT / RIGHT, 15 s with FF / REW and when holding a direction); the next press goes on from it.
- **Dubbed audio:** picking a language reopens the video in it (about a second, like a quality
  change), since switching tracks inside such a stream hangs the 2017 TV's player.
- **End screens and cards:** links to channels, playlists and websites aren't shown.

## Limits on what's downloaded
Anything from an addon, a playlist or an API is size-limited as it arrives, so a single answer
from a broken or hostile server can't fill the TV's memory (many answers kept together still
add up: the session caches are bounded by how many entries they keep, not by size): JSON answers (manifests, catalogs, streams, API
answers) 2 MB, a title's details 4 MB (One Piece's episode list is 1.4 MB), subtitles and
other text 5 MB, IPTV playlists 20 MB, HLS quality lists 512 KB, the configuration import
1.5 MB. Answers are checked before use (a list must be a list; junk items are dropped) and
capped: 1,000 titles a catalog page, 500 sources an addon, 300 subtitle tracks, 5,000
episodes, 200 catalogs an addon, 30,000 channels a playlist. An addon that doesn't load says
why in Settings › Content › Addons ("too large (over 2 MB)", "not an addon manifest", "timed out"…),
with what the addon itself said when it refused (for example AIOStreams' "Invalid stream
expression … Expected :" for a configuration it can't read); its ↻ says it too.

A screen left for good (BACK out of a title page, Discover or Search, or Home from the menu)
stops what it was still downloading — its details, ratings, cast, episode information, where
to watch, catalog pages or search rows — the transfers themselves, not just their answers.
Sources aren't stopped (they're shared, and the next episode's are fetched ahead). A download
several screens share (TMDB's answers) is stopped only once every screen waiting on it has gone.
What still comes back for a screen that's gone changes nothing: a title page's sources or
details (no playback, no BACK, no "couldn't load"; a canceled request isn't an error), the
YouTube service starting for a trailer or a video, a search's rows still waiting their turn
(not even asked) and a link's video, a configuration file's import (it's imported, but the
screen you're on stays). After a failure the player closes a moment later only if nothing
else has started meanwhile (another title, another source, a retry), and a seek retried on
its own is for the same playback only. Choosing subtitles (a track, Off, a built-in one)
drops a download still on its way for an earlier choice, without a word. While
StremioK is in the background (the TV's Home, another app), artwork, Trakt's periodic
refresh and matching a USB drive's titles wait until it's back.

Artwork loads three pictures at a time. One that neither arrives nor fails within 12 s is
given up on (the card shows its name, and it's noted in Diagnostics), so a stalled image
host can't hold up every poster after it; a download for a screen you've left is stopped.
Pictures that failed aren't asked for again for 10 minutes (the last 300 are remembered).

URLs you type or import (addons, playlists, the configuration file), and subtitle and artwork
links from addons, go through one parser: http(s) only, a real host and port, no
`user:password@` in the address. Addon URLs keep a query after `manifest.json`, and
`stremio://` install links work. An addon's logo (its manifest's `logo`, else `icon`) follows
the artwork rules, or is a base64 `data:` PNG, JPEG, GIF, WebP or SVG under 50,000 characters;
from an internet addon, never a link into your home network. It loads through the artwork
queue, and its initial shows until it does.

## The service

StremioK's service (`service/index.js`) does on the TV what a web page can't do on its own:
YouTube, USB drive listings, subtitle files and downloads, the phone page, AIOManager, and
repacking a live channel's choppy sound.

### Runtime and ports

- One file, Node core modules only, ES5 (the 2017 TV's Node is 4.x).
- **Sideloaded app:** a bundled `<tizen:service>` on `127.0.0.1:28099`, which the app
  (`js/ytplay.js`) starts when it needs it.
- **TizenBrew:** TizenBrew runs the same file inside its own Node service, on `127.0.0.1:28098`,
  and starts it when it launches StremioK. Since it then shares TizenBrew's process, every
  request is fenced off: a failure ends that one request, never the service. Separate ports let
  both installs live on one TV.
- **The phone page** listens on a second port, the service's plus 10 (28109, or 28108 under
  TizenBrew), on the TV's home-network address only, and only while a page is open.
- The home bar preview is a separate small service, `service/preview.js` (the sideloaded app
  only; see [Home bar preview](#home-bar-preview)).

### In-place updates

The sideloaded app (from 2.5.5, not on Tizen 2.4) updates its code, never its package: its
`config.xml`, signature and privileges stay. The service asks jsDelivr (then npm) for the latest
version, reads its `update.json` (every file's SHA-256 and size, and `minShell`: the oldest
installed version it runs on) and checks `update.sig`, an RSA signature by the maintainer's key,
against `service/update-key.pem` in the installed package. Then it downloads every file into the
app's folder (`update/<version>.part`, resumed after a cut, each file checked, renamed whole into
`update/<version>`), keeping the version before it. A newer `minShell` (a `config.xml` change)
means a reinstall. At start, the installed service hands over to the ready version's service, in
its process, with the same data folder; `index.html`'s boot writes that version's page in, with a
`<base>` at `/app/<version>/`. A version whose service stops 3 times, or whose page doesn't reach
Home twice, is set aside; a newer `.wgt` installed by hand always wins. Port 28099 never moves:
a Tizen 3 TV keeps it for the package that used it first.

### Who it answers

These checks keep web pages out (any page running in the TV's browser engine can reach a local
port). They are restrictions on requests, not proof of who is calling.

- **Every endpoint but `/health`:** the request must name the service by its local address
  (`127.0.0.1` or `localhost` with its port, so a page reaching it through a DNS-rebound name is
  refused) and carry no `Origin` header. StremioK's pages and the TV's player send none, while a
  web page's request always does. Under TizenBrew, TizenBrew's own pages
  (`http://127.0.0.1:8081`) may send theirs, and every TizenBrew module shares that address.
  A browser's pre-check (preflight) carries an `Origin`, so it's refused too. GET only.
- **USB, files and downloads** (`/fs…`, `/fsdl/…`) also need a token. The service keeps it in
  StremioK's private folder (`wgt-private`), and the app reads it and sends it. Where the app
  can't read it (on Tizen 6 the service keeps it in a folder of its own), an `X-StremioK`
  header is accepted instead, which a web page can't add without a pre-check. Under TizenBrew
  there's no private folder and so no token: these endpoints stay closed. Their answers carry
  no CORS header.
- **The phone page's controls, AIOManager and opening a live relay** (`/entry/…`,
  `/aiom/addons`, `/live/open`) need the token or the `X-StremioK` header. Under TizenBrew,
  where there's no token, the header is what's sent. The app sends the header only when it
  has no token: on the 2017 TV's engine an extra header might make it send an `Origin`.

### Endpoints

Each endpoint's parameters are described at the top of `service/index.js`.

| Family | Endpoints | What it does | Needs |
|--------|-----------|--------------|-------|
| Health | `/health` | "ok": the app waits for it before playing | nothing |
| Updates | `/app/<version>/…`; `/update/status`, `check`, `ok`, `bad`, `installed`, `restart` | A downloaded version's files, for the page; the updater (below) | files: nothing; the rest: + token or header |
| YouTube | `/yt`, `/ytinfo`, `/ytsubs`, `/ytsb`, `/ytlist` | A video's HLS master; its audio languages, end screen, cards and chapters; its captions as WebVTT; SponsorBlock sections and DeArrow; searches, channels and playlists | local address, no `Origin` |
| USB drives | `/fslist`, `/fswalk`, `/fssub`, `/fshash`, `/fsfile` | A folder's listing; every video and subtitle file under a folder (the index); a subtitle file as UTF-8; a video's OpenSubtitles hash; a file served with ranges | + token or header |
| Network folders | `/dav/…`, `/smb/…`, `/dlna/…`: `list`, `walk`, `sub`, `mi`, `open`; `/smb/shares`, `/dlna/discover` | A folder's listing, index, subtitle file and details; a player's ticket; a server's shares; the media servers found | + token or header |
| Zipped subtitles | `/fsunzip` | An addon's zipped subtitle file (ZIP or gzip) downloaded and unpacked: 8 MB at most, 4 MB unpacked, never from the TV itself; from a ZIP, the episode's file by its name | + token or header |
| Network files | `/net/<ticket>/f`, `cues`, `dts` | A Digest, SMB or DLNA folder's file, for the player; an MKV's second subtitle's text; how its DTS conversion goes | its ticket |
| USB backup | `/bak/write` (a POST), `/bak/read` | The backup or logs saved to a drive; the backup read back | + token, header or the guide ticket |
| Downloads | `/fsdl/add`, `list`, `cancel`, `clear`, `space` | Downloads to a USB drive, and a drive's free space | + token or header |
| Phone page | `/entry/open`, `poll`, `close` | Opens, polls and closes the one-time page | + token or header |
| AIOManager | `/aiom/addons` | Reads an account's addons | + token or header |
| Xtream films and series | `/xtvod/list`, `/xtvod/find` | An account's newest titles and Search; a title's copies | + token or header |
| IPTV playlists | `/iptv/read`, `/iptv/m3u`, `/iptv/forget` | A playlist read and kept; its picked groups; its copies deleted | + token or header |
| Stalker | `/stalker/list`, `/stalker/link`, `/stalker/genres`, `/stalker/vod`, `/stalker/play` | A portal's channels as an M3U playlist; a channel's link to play; its genres; its films and series; a film's or episode's link, redirected to | + token or header (`play`: or the guide ticket) |
| TV guide | `/epg/load`, `/epg/get` | Reads a playlist's guide for your channels; their programs | + token or header |
| Download client | `/dlc/ask` (a POST) | Sends a magnet link to qBittorrent (its sign-in cookie, its address as Referer and Origin) or Transmission (its session id, Basic sign-in), or tests it | + token or the guide ticket |
| DRM | `/drm/license` (a POST) | Posts a Widevine channel's license request to its license server | + token or the guide ticket |
| File details | `/live/mi`, `/fsmi`, `/dav/mi` | A video's header: codecs, HDR, tracks | + token or header |
| Link check | `/live/probe` | Whether a source's link leads to a video, an error or a web page | + token or header |
| Redirect's end | `/live/where` | The address a link's redirects end on, for a TV whose XHR can't tell (before it opens; a notice after a failed start; a file's details) | + token or header |
| Live relay | `/live/open`, then `/live/<id>/…` | Checks a channel's sound and captions; relays it repacked, captions as subtitles | open: + token or header |
| File relay | `/live/file`, then `/live/<id>/f`, `cues`, `dts` | A file with its headers; an MKV's subtitle tracks left out, audio reordered or delayed, second subtitle's text, DTS converted | file: + token or header |

### YouTube

- **Resolving:** a YouTube page is resolved through YouTube's InnerTube API, from the TV, as the
  YouTube website does (no key, no account), and its HLS master served at `/yt`.
- **Quality:** playback first asks for 1080p when that resolution is available (in a wider
  picture, like a 2:1 trailer's 1920×960, the rung at or below it). The complete master is
  loaded separately to fill the **Video quality** menu, each quality named by its class, wide
  pictures too (1920×960 is *1080p*, 3840×1920 *2160p*). Picking a quality reopens the stream
  with a fresh YouTube session and a single-resolution master; **Auto** restores the full
  ladder. The player is stopped and given a moment before it reopens, since the TV's player
  often fails an open straight after closing a playing stream; if that first open still fails,
  it's retried once quietly ("Switching to 720p…"), then steps down a rung, then goes to Auto.
- **Tizen 6 headers:** YouTube's watch page often comes with more headers than a Tizen 6 TV's
  Node reads (an experiment's 7 KB header, 12 KB in all, over its 8 KB). The service then reads
  that answer itself, straight off the connection, and asks again for anything else it can't
  read (twice at most). That reader accepts only a complete answer: every chunk and its
  end, or its declared length.
- **Audio:** many videos carry AI-dubbed audio (every dub listed, none marked default, a dub
  often first), and switching tracks on such a stream right after it starts hangs the 2017 TV's
  player. The service keeps only the **original** audio, as the default (a stream with no track
  marked original is passed on as it is), and the app doesn't switch a YouTube video's audio on
  its own. Another language is another stream: `&lang=<code>` keeps that dub instead.
- **`/ytinfo`** gives the video's audio languages, the links on its end screen and cards (links
  to videos only) and its chapters, all read from the page already fetched. **`/ytsubs`** gives
  a caption track as WebVTT.
- **`/ytlist`** lists a search (`src=search:<words>`, `{term}` filled from `q`; `kind` videos /
  channels / auto / live, `sort` relevance / date / views / rating), a channel (`@handle`, link
  or `UC…` ID) or a playlist (link or `PL…` ID), about 20–30 items a page, with a `next` token
  for `page=`. Shorts are left out. `meta=1` adds the channel's or playlist's name, description
  and picture (and, for a channel, what it's streaming now) and joins up to 4 pages (120
  videos). `orig=1` gives titles in their own language: the same request is made again in Zulu
  (YouTube doesn't translate titles into it) and only the titles are taken from it.
  `brand=1` adds DeArrow's titles, asked per listed video, in parallel, waiting at most 4
  seconds (the rest come next time).
- **`/ytsb`** asks `sponsor.ajay.app` for a video's SponsorBlock sections and DeArrow title and
  thumbnail time by the first 4 characters of its id's SHA-256, as SponsorBlock's own
  extensions do: the answer covers every video sharing them, so the server isn't told which
  one.
- **Hosts:** YouTube's pages and API and `googlevideo.com` (the masters), over HTTPS, with every
  redirect checked against those hosts; `sponsor.ajay.app` for SponsorBlock and DeArrow. An
  answer other than 200 is an error.
- **Limits:** these YouTube and SponsorBlock requests go through one gate: 6 at a time, 40
  waiting (more are told it's busy), at most 600 started a minute, identical ones sharing one
  download (up to 16 waiting on it), each given 30 seconds from start to finish (and 15 s of
  silence). Answers are capped at 8 MB downloaded and 10 MB unpacked (no gzip bombs). Resolving a page: at most 2 at a time, a few waiting, 30 fresh
  a minute, kept 4 minutes. Lists: 60 fresh a minute, kept 10 minutes. SponsorBlock: 300 a
  minute, kept an hour. A request given up (screen left, player closed) drops its
  waiting work and a shared download nobody else waits for; a lookup already running finishes
  and is kept.

### USB drives and files

- Only folders under `/opt/media/<drive>/`: a path is resolved to where it really is and must
  stay inside the drive it was asked under. Links in a folder are listed as links and never
  followed or walked, and subtitle files, hashes and `/fsfile`'s files are read only through
  that check (a file is opened once, and served only if it's a regular file).
- A drive must be mounted (listed in `/proc/mounts`). Its free space is read with `df`, run
  directly with the drive as its argument, never through a shell, and without holding up the
  service.
- `/fssub` reads subtitle files up to 5 MB, in their own encoding (UTF-8, UTF-16, Windows-1250
  to -1256), as text for the page to read. `/fshash` reads a video's size and its first and last
  64 KB. `/fsfile` serves a file with ranges, for the 2017 TV's player, which can't jump
  well in a file straight from the drive.
- Bounded: 12 file lookups at a time for the whole service, 4 listings at once, and one drive
  walk at a time (the same drive asked again shares it; another is told the service is busy).
  A walk covers up to 5,000 folders and 20,000 files, 12 levels deep, and starts nothing new
  after 90 s.

### Network folders

- Requests go only to the folder's server, below its address; redirects are followed on the same
  server only, and the host rule of downloads applies.
- `/dav/list` reads one `PROPFIND` answer up to 2 MB within 20 s, 2,000 entries. `/dav/walk`
  covers up to 2,000 folders and 20,000 files, 12 levels deep, 4 listings at once, one walk at a
  time, and starts nothing new after 90 s. `/dav/sub` reads a subtitle file up to 5 MB, converted
  as `/fssub` does. SMB and DLNA: the same limits, 2 listings at once; SMB 4 connections, closed
  2 minutes unused, 8 MB a message, 15 s a request; DLNA 8 MB an answer, 8 s each.
- **USB backup:** only `StremioK/stremiok-backup.txt` and `StremioK/stremiok-logs-<date>.txt` on a
  mounted drive, 1.5 MB, written to a `.part` file, flushed, then renamed.

### Downloads

- One at a time, up to 50 in the list, into a `….part` file renamed when complete.
- A dropped connection (or 60 s of silence) is picked up where it stopped, with a range request
  where the server allows it, up to 5 times, waiting 5 s, 15 s, 30 s, 1 min, then 2 min.
- A resumed answer must start exactly where the partial file ends (its `Content-Range`), for the
  same file (`If-Range`, with the ETag or date the download began with); otherwise it starts
  over. The finished file must be the declared size.
- That ETag or date is kept in StremioK's own folder (the last 64 downloads), never on the
  drive, where a prepared file could lead elsewhere. The partial file's size is read only from a
  regular file, not through a link.
- Checked before it starts: the drive's free space (with 50 MB to spare) and, on a FAT32 drive,
  the 4 GB file limit. The partial file and the finished one must be regular files, not links.
- A streamed playlist (HLS or DASH, by its type or its first bytes) isn't a file: refused.
- Links over HTTP(S) only, never to the TV itself: loopback, unspecified and link-local addresses
  however they're written (`localhost`, `127.…`, `2130706433`, `0x7f…`, `::1`,
  `::ffff:127.0.0.1`, `169.254.…`), checked again on the address a name resolves to when
  connecting. Home-network addresses (a NAS) are allowed. HTTPS checked against the bundled
  `service/cacert.pem`.
- The list is kept in the service's memory; the app keeps its own copy and adds again what the
  service no longer knows after a restart. One that had already finished (its file on the drive
  at its size, no partial file left) is taken as done, not downloaded a second time.

### The phone page

The TV asks the service to open a page (`/entry/open?what=…`), polls it (`/entry/poll?t=…`) and
closes it (`/entry/close?t=…`). At most 2 pages are open (another closes the oldest), 12 opened a
minute. Each page has a random 128-bit code in its address, takes one entry (8 KB
at most), and closes after 5 minutes, or 30 seconds without the TV polling it. Its port takes 8
connections at most, 20 seconds each (10 s of silence). See
[Typing, or sending from your phone](USER-GUIDE.md#typing-or-sending-from-your-phone).

### AIOManager

`/aiom/addons` reads an account's addons with AIOManager's Hydra API (`GET <address>/hydra/addons`,
the API key sent as `X-API-Key`), up to 2 MB, within 20 seconds in all, and keeps at most 500.
It follows up to 4 redirects on the same server only (HTTP to HTTPS, not back): the key goes
nowhere else. It then registers StremioK (`POST <address>/hydra/register`, best effort),
which is its card in AIOManager's Connections. Nothing else is written to AIOManager. Done in
the service: an instance answers only its own web addresses. The same host
rule as downloads applies.

### Live relay

`/live/open` looks at the start of one of a channel's segments (up to 1.5 MB), or a raw stream's
first 1 MB, for AAC sound cut mid-frame. If it is, it returns a relay link that
passes the picture as it is and repacks the sound into whole frames, each with its own time (a
raw stream as it comes, `/live/<id>/t`). At most 4 relays, each dropped after 5 minutes unused;
playlists up to 1 MB and segments up to 32 MB, 20 seconds each. The channel's own headers are passed on, and the same host rule as
downloads applies.

**HLS through StremioK's service** (Settings › Playback › Seeking & buffering, or hold OK on a
source › *Play through StremioK's service*): an HLS source opens the relay without the look
(`&force=1&fix=0`), so every playlist and piece is fetched with its headers. *Sources that need
headers*: those with their own User-Agent, Referer or Cookie; *All HLS sources*: any `.m3u8`.
Not YouTube, DRM or USB files. A film's (`&film=1`) keeps every link it named (a live channel's,
its last 400), relays keys, init sections and encrypted pieces, asks a byte range as one, and
is dropped after 3 hours unused. If the service doesn't answer, the source plays as
it is.

**File details** (`/live/mi`, `/fsmi`, `/dav/mi`): the playing source's header only (MKV, MP4),
in byte ranges: 16 MB, 10 reads, 20 s at most, two at once; redirects as the file relay's.
Read at the address an addon's redirect led to (*Redirect's end*), once that is known; at the
link itself without one, or when the address answers HTTP 4xx.
At the link, a file under 20 MB (or of no stated size) can be a notice's clip: where the link
leads is asked once, and a clip's details are never kept. Not asked for *Addon links that
redirect: As the addon gives them* or a source still to be downloaded: such a file's details
aren't kept.

**Link check** (`/live/probe`): a source's first KB, asked as the player would (its headers,
redirects), 8 s at most: an HTTP error or a web page ends that source's start at once.
A web page sent to the file relay instead of the file is refused there too.

**Redirect's end** (`/live/where`): for an addon's redirect link on a TV without
`XHR.responseURL` (Tizen 2.4): one byte asked through the redirects, 7 s at most, `{ url }`
(empty on an error, or for an address with characters outside printable ASCII). Only when the
service is already running. Other TVs read the address themselves; the rules below are the same
there.

- **What it's for:** the player opens that address, or gives it to the file relay, also for a
  file that goes through the service from the start (not HLS). Once the film has played, a
  reload asks again.
- **An address that expires** while the service relays the film (the TV reports an error
  mid-film) is asked for again, and the film goes on from there: three times in 5 minutes at most.
- **After a start that failed,** the same question tells whether the link led to a notice, and
  which: 8 s at most.
- **A notice's clip for an answer** (`slate.mp4`: the debrid service refusing for a few seconds)
  is asked again 1.5 s after each, up to 9 s from the first question, over by 11 s; not for a
  source marked as still to be downloaded.
- **With no address then:** the last one that played, else the addon's link. If the address of a
  reload fails, the addon's link itself is opened; if it's https opened straight (`tls` below), it
  goes through the service once, and no host is remembered for it.

**Secure (https) sources on this TV** (`tls`, a Tizen 2.x TV only): `service` (the default), every
https source goes through the service, which has its own certificate list (an addon's redirect
link: the address it leads to, asked for first, as above); `direct`, the TV's player opens an https
source itself, and a host it refuses goes through the service until StremioK closes.

**The service at launch** (a Tizen 2.x TV, the sideloaded app): started 8 s after StremioK opens,
as it can take about 2 minutes there. A play that needs it meanwhile waits for that same start.

**Files through StremioK's service** (`/live/file`, `/live/<id>/f`): a non-HLS source needing
headers the TV's player can't send (Origin, Accept, Accept-Language; any, under TizenBrew), or
asked for by hold OK. Each request goes on with its headers and byte range; redirects into your
home network follow *Local-network links from internet addons*.

**Many subtitle tracks** (`&blank=1&keep=`): an MKV goes through the file relay as *Leave out
other subtitle tracks* says, others' IDs Void, yours and your audio first, nothing moved. None of
yours in it: as it is.

### DTS conversion in the file relay

`/live/file?…&dts=pcm|ac3|ac351[&dtsTrack=n]` (and `/net/<ticket>/f?p=…&dts=` for an SMB share's or a
media server's MKV): the MKV's DTS track (the one asked for by its place among the audio tracks,
else the first DTS one) is converted as the file passes; `/live/<id>/dts?n=` (`/net/<ticket>/dts`)
says how it goes (`dtsState`: the decoder, the rates, the realtime factor, how far it got, errors,
the `[dts]` log lines after `n`).

- **Nothing changes size.** Each of the track's blocks (SimpleBlock or BlockGroup) is replaced in
  its own bytes by a SimpleBlock (the same track number and time, a keyframe) holding the new
  sound, the rest of its room a Void element. Every offset stays the file's — SeekHead, Cues,
  cluster sizes, `Content-Length`, the player's byte ranges — so a jump works as for *Leave out
  other subtitle tracks*: a range is read from the cluster at or before it (`blankFrom`; from the
  Cues, 64 MB back at most; further, or with no cluster listed, the reader goes on to the next
  cluster's start and makes the track's blocks before it Void, never DTS where the track list
  says PCM). A range ending inside one of its blocks is read 256 KB further, so that block comes
  out converted as it does in the next range.
- **The track list** (Tracks) is rewritten to the same length: the DTS track's entry gets
  `A_PCM/INT/LIT` (16 bit, 2 channels, its rate) or `A_AC3` (2 or 6 channels, 48 kHz), without its
  CodecPrivate, ContentEncodings, DefaultDuration, CodecName, CodecDelay and SeekPreRoll; the
  entry goes first among the audio ones; a CRC-32 and the left-out subtitle tracks' entries make
  room. Too long still: grown into a Void right after the list (mkvmerge leaves about 1 KB), else
  FlagLacing and other defaults, its Name, finally its TrackUID left out.
- **PCM's rate is what fits the DTS's room** (16-bit stereo is 4 bytes a sample, DTS has a fixed
  bit rate): 48 kHz over 1536 kb/s, 44.1 kHz for 1509–1536 kb/s (a Blu-ray's DTS, a DTS-HD MA
  core: the extension's bytes aren't counted on), 22.05 kHz for 768 kb/s. Down-sampled by linear
  interpolation after the DTS subbands above the new Nyquist are zeroed (no aliasing). **AC-3:**
  48 kHz (or the DTS's 44.1 / 32 kHz), 192 kb/s (less only where that doesn't fit), one 1536-sample
  frame in the block where its last sample is (fixed lacing for two), its time its first
  sample's less the encoder's 256-sample delay; the blocks between: Void. **AC-3 5.1**
  (`ac351`): a DTS of 3 channels or more is decoded as 5.1 (L C R Ls Rs LFE, AC-3's order; the
  LFE interpolated as FFmpeg does; a center surround split into both surrounds) and encoded 3/2
  with LFE (no coupling) at 640, 448 or 384 kb/s, the most that fits: 448 for a 1536 kb/s DTS
  and a DTS-HD MA's 1509 kb/s core (1792 bytes in ~2012). A 768 kb/s DTS has no room for a 5.1
  frame: stereo AC-3 then (`why51` in the state and the log). It costs about twice the CPU of
  stereo AC-3 (Node 4's asm.js on x86: ~15× realtime against ~30×).
- **The same bytes whichever request reads them:** a block's output depends on its own time only
  (its start put on the DTS frames' 512-sample grid — the grid's phase the track's first block's,
  so a track starting half a frame in doesn't land on the grid at random; the resampler's count of output samples and
  the AC-3 frames' places are worked out from there), so a range read after a jump fits the bytes
  the player already has. Only the first frame after a fresh start differs in its sample values
  (the decoder's history), never in size.
- **Header-removal compression** (mkvmerge's, ContentCompAlgo 3) is put back before decoding;
  zlib-compressed or encrypted tracks, DTS without a core (DTS Express, lossless-only), 14-bit or
  little-endian DTS: not converted (said why).
- **The decoder** (`service/vendor/src/dts_core.c`, from FFmpeg 6.1's `dca_core`, LGPL 2.1 or
  later): the DTS core only — the XCh / XXCh / X96 / XLL extensions and DTS-HD's substream are
  skipped —, mixed down to stereo in the subband domain before the synthesis filter (two
  QMF banks instead of six; L + 0.707 C + 0.707 Ls, R + 0.707 C + 0.707 Rs, LFE left out, scaled
  so it doesn't clip). The AC-3 encoder (`ac3_enc.c`, after FFmpeg's `ac3enc`): stereo 2/0,
  no coupling or block switching, a float MDCT, A/52's bit allocation. Built freestanding with clang to
  WebAssembly (`dts.wasm`, MVP features only, so Node 8's V8 takes it) and with binaryen's
  `wasm2js` to asm.js (`dts.asm.js`, ES5) for a Node without WebAssembly (`build.sh`). Checked
  against FFmpeg: stereo 103.9 dB SNR, 5.1 mixed down 108.1 dB against FFmpeg's own downmix;
  WebAssembly and asm.js give the same bytes.
- **Speed** (one core of a 2020s x86 PC): WebAssembly 150× realtime for PCM, 80–90× for AC-3
  (Node 8 and 22); asm.js on Node 4 35–48× (PCM) and 30–34× (AC-3). A TV's ARM core
  (Cortex-A73/A76) is some 4–8× slower: about 5–10× realtime with asm.js, 15–35× with
  WebAssembly. Under 1.2× after 20 s of sound, it's given up (the app moves on).
- **Instances:** 3 at most, ever, taken in turn by the requests (one unused for 3 s is free):
  a new asm.js instance for every request made Node 4's V8 stop optimizing it after about 35
  (2× realtime).
- **Not under TizenBrew** (its service is `index.js` alone, without `service/vendor`): said why.
- **Which Node a TV has:** Tizen 3 (2017) has Node 4 (no WebAssembly: asm.js); which one Tizen
  9 / 10 (2025–2026 models) bring wasn't known when this was written: the first `[dts]` line
  says (`Node vX (arm, V8 …), WebAssembly: yes|no`), and the right build is taken either way.
- **Logs:** the service's `[dts]` lines (Node version, WebAssembly yes / no, the decoder ready,
  the track, the realtime factor every 30 s, errors with their stack) are kept (400) for the app.

Closed captions (CEA-608 in H.264, HEVC or MPEG-2 pictures) at a segment's start: the look reads
the whole segment, up to 8 MB. Asked for (`&cc=CC1-en`; `&fix=0`: sound as it is), the relay adds
a WebVTT subtitle track per channel; a plain playlist goes under a quality list of its own.

- **One download** per segment for picture and captions (kept 30 s for the other, two at a time,
  up to 8 MB); captions kept for the latest 30 segments.
- **Cues** in showing order: a pop-on caption from when it shows; roll-up, one per finished line
  with the lines above; one still on at a segment's end goes on in the next.
- **Timing:** the picture's own clock (`X-TIMESTAMP-MAP`).

### Every request

- An answer within 60 seconds (504 otherwise), except the USB and download endpoints, which
  have bounds of their own.
- At most 64 connections at once.
- A request line up to 2 KB (8 KB for adding a download, whose link can be long).
- Answers say `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
