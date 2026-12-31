# Troubleshooting StremioK

What to do when something doesn't work. For how things are meant to work, see the
[user guide](USER-GUIDE.md); for every setting, the [settings reference](SETTINGS.md).

- [Where to look](#where-to-look)
- [Installing](#installing)
- [Addons](#addons)
- [No sources, or none that play](#no-sources-or-none-that-play)
- [A source doesn't start](#a-source-doesnt-start)
- [Playback](#playback)
- [Audio and subtitles](#audio-and-subtitles)
- [Skip prompts](#skip-prompts)
- [YouTube and trailers](#youtube-and-trailers)
- [Home](#home)
- [IPTV](#iptv)
- [Trakt](#trakt)
- [USB drive](#usb-drive)
- [Network folders](#network-folders)
- [Media servers](#media-servers)
- [Other apps](#other-apps)
- [Home bar preview](#home-bar-preview)
- [Storage](#storage)

## Where to look

- **Settings › Diagnostics › Logs** lists the last 200 problems since StremioK started (failed
  downloads, playback and script errors, storage full), with secrets masked. Many troubleshooting
  entries say what they note there. *No answer* means none came at all (the connection refused or
  blocked, or a certificate the TV doesn't trust); *Timed out after 20 s*, a server too slow.
- **After a crash** (or the TV closing StremioK), the next launch says so: about when, after how
  long, the memory it used, its last steps and what was logged just before.
- **Slow to start?** *Startup* in Logs shows how long this launch and the one before took to
  apply the stylesheet, draw the first screen, load the addons and show the first title.
- **Diagnostics** also says how StremioK was installed and whether its YouTube service is
  running.

## Reporting a problem

1. **Update** to the latest version first: it may be fixed already.
2. **Make it happen again**, then Settings › Diagnostics › Logs › *Send to your phone*, and
   download `stremiok-logs.txt` on the phone (or *Save to a USB drive* or *to a network folder*). It has StremioK's version, how it's installed, the
   TV's model and Tizen version, *Startup* and the recent problems, with keys and passwords
   masked: look it over before posting it.
3. **Open an issue** on [GitHub](https://github.com/Kepler75/StremioK/issues): what you did, what
   you expected, what happened instead (an error's exact words, a photo of the screen), and the
   file attached.

A problem with one addon's, plugin's, playlist's or server's content goes to whoever runs it; a
security problem, privately, as the [security policy](SECURITY.md) says.

## Installing

| What you see | Why, and what to do |
|--------------|---------------------|
| Tizen Studio: the install fails with a certificate error | A retail TV only takes apps signed with a *Samsung* certificate profile that includes its DUID. Create one in Certificate Manager (Samsung account, the TV's DUID added) and build again. |
| An update won't install over StremioK (a certificate mismatch) | It's signed with another certificate than the installed one. Sign with the same profile, or uninstall StremioK first (its settings and progress go with it). |
| The TV isn't found (Tizen Studio, Apps2Samsung) | Developer Mode on, with *Host PC IP* set to that computer; restart the TV; both on one network. |
| *Hold BACK to close StremioK* after Exit | The TV didn't let StremioK close itself (it can happen under TizenBrew). Hold BACK for a second: the TV closes it. |
| TizenBrew: no downloads, drive index or home bar preview | Those need the sideloaded app (see the [installation guide](INSTALL.md#which-way-to-install)). For YouTube, update TizenBrew. |

## Addons

| What you see | Why, and what to do |
|--------------|---------------------|
| An addon doesn't load | Settings › Content › Addons says why ("too large (over 2 MB)", "not an addon manifest", "timed out"…), with what the addon itself said (AIOStreams' "Invalid stream expression…"). Its ↻ says it too. |
| An addon fails the first time, then works | It's hosted where it sleeps when unused and takes a while to wake. Set *Wait for addons* longer (Settings › Content › Addons). |
| An old addon link won't add | Only v3 addons work. Old `/stremio/v1` addons (e.g. `opensubtitles.strem.io/stremio/v1`) aren't supported; use their v3 versions. |
| Title pages fail ("Couldn't load") while one addon is down | The addon describing your titles isn't answering (Diagnostics › Logs shows its errors, like HTTP 521). Keep a second details addon, such as Cinemeta, below it. |
| Shows are described by the wrong addon (file names as episode titles) | A library addon (one describing shows from your files) answered before Cinemeta. The title page says which addon described it ("Details: Cinemeta"); move Cinemeta above the other with ▲ / ▼. |
| An addon's links to a device on your home network don't open | *Local-network links from internet addons* is *Blocked* (the default). Allow it only for addons you trust (see [Privacy](PRIVACY.md#your-home-network)). |
| AIOManager asks for the key again | AIOManager refused it, so it was forgotten. Enter a current one from AIOManager › the account's settings. |
| Discover or Search shows *from earlier: the addon sent nothing just now* | Some addons (YouTubio) answer an empty list when they fail; the titles from earlier this session are shown instead. Try again later, or **↻ Try again**. |
| A genre is missing from Discover's list | It came back empty twice in a row and is left out for a day. *Show N left out* at the end of the list brings it back. |

## No sources, or none that play

| What you see | Why, and what to do |
|--------------|---------------------|
| "No sources found" | The page says why for each addon. *Refused* or *didn't answer*: try **↻ Re-scan** in a minute (a rate limit, HTTP 429, passes). *No sources for this*: that addon has nothing for this title. |
| "None of your addons provide sources" | Add a stream addon (Settings › Content › Addons). Cinemeta and OpenSubtitles give titles and subtitles, not sources. |
| Sources listed, but only as torrents | The TV's player needs a direct link. Set a [streaming server](SETTINGS.md#streaming-server), or use a stream addon with a debrid service. |
| A torrent source doesn't start | Settings › Content › Streaming server › *Test*: the server must answer. A torrent few people share starts slowly, or never. |
| A source is at the bottom, "Not working or not allowed on this TV" | A format in it failed twice before, or its resolution isn't allowed. Settings › Playback › [Formats](SETTINGS.md#formats) shows which, and OK switches it back to *Working*. |
| A source is at the bottom under "Outside your size limits" or "Hidden by your words" | Your [size limits or words](SETTINGS.md#source-ranking). It stays listed, a press away. |
| *🕘 From earlier* sources don't play | The addon didn't answer in time, so the links it gave earlier are shown; they may have expired. Open the title again later to ask the addon fresh. |

## A source doesn't start

With *The next source if one doesn't start* on (the default), StremioK tries the next one on its
own ("Didn't start: trying the next source (2 of 4)…"), up to 3 more.

**A notice instead of the video.** When a source doesn't start, StremioK looks at where its link
leads. A debrid addon that can't give the file sends a short notice video the TV won't play;
StremioK says what it means, naming the service from the source's tag (*[TB⚡]*: TorBox,
*[RD⚡]*: Real-Debrid…) and the addon:

| Message | What to do |
|---------|-----------|
| "TorBox refused access (AIOStreams): check its TorBox key in the addon's settings" | Your key in that addon's configuration is wrong or expired. Fix it in the addon's setup page (*Configure* on the addon). |
| "TorBox: your limit is reached for now" | Your debrid account's limit. Wait, or use another service. |
| "TorBox won't give this file" | The service refuses this file. Try another source. |
| "Still downloading on TorBox: try again later" | The service hasn't got the file yet. Try again later. |

For notices about your account (access refused, a limit), the next source skips that addon's
other links through the same service, since they'd say the same.

**A few seconds of video, then "not ready yet".** Some debrid services answer a file they're
still downloading, or a request they refuse, with a short video saying so (Real-Debrid through
AIOStreams). A source of about 2 minutes or less is taken for that: it isn't marked watched, and
StremioK goes back to the sources. Try again later.

## Playback

| What you see | Why, and what to do |
|--------------|---------------------|
| Nothing plays; the screen stays black | A source not playing after 45 seconds gives way to the next; with none left, StremioK says so. |
| It stalls | A stalled stream reloads where it was; if it keeps stalling, you're back on the source list (one that never played: the next source). Try another source, or *Buffer: More* / *Most* (Settings › Playback › Seeking & buffering) on a slow connection. |
| An HLS source is refused (`PLAYER_ERROR_CONNECTION_FAILED`) | Tried once through StremioK's service, then the next source. |
| An HLS quality won't start | It steps down a quality, then falls back to *Auto*. |
| An HLS source stays on "Opening stream…" while direct ones play | Its host may want a Referer (or User-Agent, Cookie) on every piece, which the TV's player can't always send. Hold OK on it › *Play through StremioK's service*; for all such sources, *HLS through StremioK's service* (Settings › Playback › Seeking & buffering). |
| A live channel keeps reconnecting | Its connection drops, or its server stops the stream; StremioK opens it again ("Connection lost — reconnecting…"). How often is up to *Reconnect live channels* (Settings › Playback › Live TV). |
| A live channel closes when it drops | *Reconnect live channels* is Off, or it dropped 3 times in 5 minutes ("This channel keeps dropping"). *Keep trying* never gives up. |
| After jumping forward, the picture stutters or breaks into blocks | Files with dozens of subtitle tracks: set a subtitle language the file has; see *Leave out other subtitle tracks* (Settings › Playback › Seeking & buffering). |
| After a pause, it jumps ahead | The TV's player sometimes does this. StremioK takes it back on its own and notes it in Diagnostics (see the [technical reference](TECHNICAL-REFERENCE.md#starting-and-recovering)). |
| No speed control, no HDR / frame-rate switching | Not available: the TV's player mutes audio at other speeds, and web apps can't switch modes on Tizen 3. |

## Audio and subtitles

| What you see | Why, and what to do |
|--------------|---------------------|
| Another audio track does nothing (TizenBrew) | It can't switch: see the [installation guide](INSTALL.md#tizenbrew-has-no-tv-player). |
| The audio menu names your language, but you hear another | Some files need the audio reloaded for a switch to take effect. Set *Switching to it* to *Safe* (Settings › Playback › Audio). |
| A switch didn't happen | Chosen while paused, it changes when you carry on. Otherwise choose the ticked track again. Diagnostics › Logs shows the tracks the TV listed, the one asked for and the one played. |
| The 2017 TV freezes after switching audio and jumping | Its player can crash on a jump made right after another. *Safe, waits 10 seconds* is what it needed. |
| Subtitles are early or late | *Timing* in the subtitle menu (or keys 1–3), or *Sync by ear*. A file made for another release can be seconds off. |
| A built-in subtitle can't be made earlier | The TV's player hands each line over at its time, so StremioK can hold it back but not show it sooner. |
| A built-in subtitle is selected but shows nothing at the start | The TV sometimes takes the first pick without showing lines; StremioK picks it again after a few seconds of playback. |
| Ad lines in subtitles ("Advertise your product…") | *Skip lines with* (Settings › Playback › Subtitles): `OPENSUBTITLES`, `.SRT`. |
| A subtitle file on the USB drive shows *Unknown language* | Its name has no language StremioK knows (a tag like `-ESP` isn't guessed). It's still listed; rename it (`….es.srt`) and index the drive again to have it in its language. |
| `.gz` subtitles don't load | Gzipped subtitle files aren't decoded. |

## Skip prompts

| What you see | Why, and what to do |
|--------------|---------------------|
| No *Skip Intro* | Skip times may not exist for this episode or release. Check Diagnostics › Logs for lookup failures; if the lookups succeeded but gave no usable times, no prompt is expected. |
| *Skip Credits* in the last 10 seconds only | No service has credits timing for it, so the last 10 seconds count as credits. |
| Anime on a Tizen 3 TV gets fewer skip prompts | A Tizen 3 TV can't reach AniSkip or ARM (they need newer secure connections than its browser makes), so only TheIntroDB, SkipDB and IntroDB are asked. |

## YouTube and trailers

| What you see | Why, and what to do |
|--------------|---------------------|
| "Your phone can't reach the TV just now", and YouTube doesn't play (sideloaded app) | StremioK's service didn't start. Restart the TV fully (hold the power button until it restarts). Another app using port 28099 also stops it: close that app. |
| "… through StremioK's YouTube service, which TizenBrew hasn't started" | TizenBrew didn't start it. Close StremioK and open it again from TizenBrew; if that doesn't help, update TizenBrew. |
| A trailer is skipped for another, with a note | YouTube refuses some studio uploads to the kind of player StremioK uses (they play on YouTube's site). The next trailer plays instead. |
| A YouTube video won't play | Some videos aren't offered in a form the TV's player takes. YouTube's own changes can also need a StremioK update. |
| An addon's YouTube direct links don't play | YouTubio's direct links are made for its server's address, not the TV's. Its *Stremio Player* sources (a video id) play through StremioK's service. |

## Home

| What you see | Why, and what to do |
|--------------|---------------------|
| Browsing is slow, the spinner shows often | Usually *Titles in a Home row* set high: *Unlimited* asks each addon for up to 200 pages a row, every 15 minutes. Use 30 or 50 (Settings › Home). With a Stalker portal, keep *Stalker films and series* at 10 minutes: *Off* asks it for each row again. |
| Every time an hour off (the clock, Ends, the Guide, the Calendar), the TV's own clock right | The TV's web engine keeps the timezone rules it was made with: Brazil's summer time, dropped in 2019, still applied. Settings › Appearance › *Clock correction*. |
| Watching shows a title's name, no poster | No poster was saved, or its link stopped loading, and no other is known (no IMDb id). Open the title from a row showing its poster and play 10 seconds: Watching keeps it. |

## IPTV

| What you see | Why, and what to do |
|--------------|---------------------|
| A channel's sound stutters | Some servers cut a channel's sound into pieces the TV's player stutters on. StremioK restarts the channel through its service ("Fixing this channel's sound…"), or choose it yourself: Red › *Sound*. |
| A big playlist is missing channels, or is "Too large" | A playlist keeps its first 30,000 channels (up to 20 MB); its status line says when some were left out. Settings › Content › IPTV › *Largest playlist on the TV* raises both, at a risk on older TVs; or OK on it, *Channel groups*, to keep only what you watch. |
| A Stalker portal is missing channels or genres | Only its first 100 pages may have been read: see *Stalker channels* in [Settings](SETTINGS.md). |
| A playlist didn't refresh | The saved copy stays, and the playlist says why. Its ↻ tries again. |
| No TV guide on the cards | The playlist's line says why. Not every channel is in a guide: Settings › Diagnostics › TV guide matches says which; *Guide link* sets another, *Extra TV guides* fill gaps. |
| An Xtream account's films aren't offered on a title | Its list is read once a day (the first time, a minute or two). A copy needs the same TMDB id, or name and year. |
| A Stalker portal refuses its MAC address | Use the one your provider registered. Portals that also want a login aren't supported. |
| A DRM channel doesn't play | Its license server refused the TV (many only answer their own apps; see Logs). ClearKey: wrong keys, or the stream needs a User-Agent, Referer or Cookie, which a browser can't send. |
| A Stalker channel doesn't start | A portal may play one channel at a time per MAC: stop your other box's. |

## Trakt

| What you see | Why, and what to do |
|--------------|---------------------|
| Changes waiting, or not sent | *Trakt sync* (Settings › Content › Integrations) lists each one Trakt refused or that ran out of tries, with what Trakt said. *Sync now* sends everything; *Let them go* drops them. |
| Continue Watching offers an episode you watched on another TV | That TV's watch hasn't reached Trakt yet: check *Trakt sync* (Settings › Content › Integrations) there. Once Trakt has it, the show's next episode shows instead. |
| **Trakt needs reconnecting** | Trakt no longer accepts the sign-in. Nothing is sent (changes wait) until you connect again. |
| A long-running show's episodes don't sync (Trakt says "not found") | Trakt files some shows in two. Once you've opened the show's page, StremioK sends the episode again by its TheTVDB number (when the addon gives it). Their Trakt history isn't shown as watched. |
| A note that Trakt changes were dropped | At most 200 changes wait; past that the oldest are dropped. Also noted when a change couldn't be saved on the TV (its storage full). |

## USB drive

| What you see | Why, and what to do |
|--------------|---------------------|
| A video isn't matched to its title | The name didn't give a close enough match. Hold OK on it › *Match to a title…*. |
| Nothing is matched at all | *Match videos to titles* is off (Settings › Content › USB drive). |
| A download won't start | Not enough free space, or a file over 4 GB on a FAT32 drive (exFAT and NTFS are fine). It says which. |
| A download stops: link refused | The debrid link expired. *Retry* asks the addon again. |
| A download stopped when StremioK closed | Some TVs stop it. It picks up where it stopped when you start StremioK again. |
| A drive's file stalls on every jump, or stays stuck where you left off (2017 TV) | That TV's player jumps badly in a file read straight from the drive, so StremioK plays drive files via its service (Settings › Playback › Seeking & buffering: Always there by default). |
| Indexing, downloads or USB subtitles for streams are missing (TizenBrew) | They need the sideloaded app's service (its private token). Local still browses. |

## Network folders

| What you see | Why, and what to do |
|--------------|---------------------|
| *Couldn't reach it* | A wrong address or port, or its server off. |
| *Refused the user name or password* | Wrong ones, or that user has no access. |
| *Not a WebDAV folder* | That address is a web page, not its WebDAV address. |
| *Trust this certificate* again | Its certificate changed: trust only a new one you made. |

## Media servers

| What you see | Why, and what to do |
|--------------|---------------------|
| *No answer* when adding it | A wrong address or port (Jellyfin and Emby: 8096). |
| *Timed out after 20 s* | A slow server: Settings › Content › Media servers › *Wait for a server*. |
| *Quick Connect is off* | Turn it on in Jellyfin (Dashboard › General), or use a password. |
| A new film isn't offered | The server lacks its IMDb or TMDB id, or it's new: *Reload* the server. |
| *No address of … answered* (Plex) | The server is off, or neither on your network nor reachable from the internet (its *Remote Access*). |
| No pictures above the marker | Turn on the library's *trickplay* (Jellyfin), thumbnail extraction (Emby) or *Generate video preview thumbnails* (Plex). |
| Played on the server, not ticked | Marks are read every 30 minutes; one unwatched here since stays so. |

## Nuvio plugins

See [Nuvio plugins](PLUGINS.md); only a plugin's author can fix it.

| What you see | Why, and what to do |
|--------------|---------------------|
| No *Nuvio plugins* in Settings › Content | Plugins need a 2017 or newer TV and the sideloaded app (not TizenBrew). |
| *Couldn’t add it: not valid JSON*, *HTTP 404*, or *not a plugin repository* | Not a repository's `manifest.json` (directory sites hide it behind *Copy*), or one that's gone. |
| A title shows no plugin sources | *Nuvio plugins: On*, the plugin ticked (✓, not ○), and a TMDB key (Settings › Content › Integrations): most plugins find nothing without it (Logs: *No TMDB number*). |
| *its code isn’t on the TV, and downloading it again failed* | The TV didn't keep the plugin's code, and its address didn't answer. *↻ Refresh* the repository. |
| Still none | *No sources found* names each plugin that failed and why (Logs too). Its site may have changed or block your region. |
| A plugin is *too slow* | Each gets *Wait for addons* from its start; slower ones are left out. Keep only a few on, above all on 2017–2020 TVs. |
| A plugin's source doesn't play | Often HEVC, which 2017–2020 TVs can't play. Or hold OK › *Play through StremioK's service*. |
| A request refused: *a link into your home network* | Settings › Content › Addons › *Local-network links from internet addons* is Blocked. |

Plugins with settings run on their defaults. *Off in its repository*: often broken.

## Other apps

| What you see | Why, and what to do |
|--------------|---------------------|
| A where-to-watch app opens on its home screen | It only opens on the title where an addon gives the app's own link and the app takes it (Apple TV does; Prime Video doesn't, so far). |
| A service's app doesn't open | The TV has several apps for it (three Netflix entries, say). List the one to use in Settings › Content › Streaming apps; Settings › Diagnostics › *Installed apps* tries which one opens. |
| Apps don't open under TizenBrew | It depends on what TizenBrew allows its modules; the sideloaded app has the permission. |

## Storage

| What you see | Why, and what to do |
|--------------|---------------------|
| A note that something couldn't be saved (storage full) | StremioK clears what can be made again (saved Home rows, playlist copies, show info); if that's not enough, it says so. *Clear saved copies* (Settings › Diagnostics › Storage) frees more. |
| The TV's database refuses saves | The 2017 TV's database doesn't always clear out old versions. StremioK tidies it when they take over half its room; *Tidy up the TV's database* does it now. Freeing space on the TV helps. |
| The TV's database keeps failing | Turn *Use the TV's database* off: everything goes in the settings storage instead (about 5 MB). |

## Home bar preview

| What you see | Why, and what to do |
|--------------|---------------------|
| No StremioK tiles on the TV's home bar | They need the sideloaded app on Tizen 4 or later (not TizenBrew, not the 2017 TV), StremioK on the home bar (Apps › StremioK › *Add to Home*), *Home bar preview* not *Off* (Settings › Home) and something playable in Continue Watching. |
| The tiles are out of date | They're sent when you open or leave StremioK, at most every 10 minutes. If the TV didn't take them ("Home bar preview not sent" in Diagnostics › Logs), they're tried again later. |
