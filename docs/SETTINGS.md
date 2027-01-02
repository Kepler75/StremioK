# StremioK settings reference

Every setting, where it is, its choices and what it does. Defaults are in **bold**. For how to
use the features, see the [user guide](USER-GUIDE.md).

Settings (**Settings ⚙**, at the end of the top menu, or **0** on the remote) has five groups:
[Content](#content), [Playback](#playback), [Appearance](#appearance), [Home](#home) and
[Diagnostics](#diagnostics). Each opens a page of its sections. BACK goes up a level, onto the
row you came from. Where a setting asks for a link or text, **▣ From your phone** sends it
from your phone (see the [user guide](USER-GUIDE.md#typing-or-sending-from-your-phone)).
Ordering a list: see [Lists you put in order](USER-GUIDE.md#lists-you-put-in-order).

- [Content](#content): [Addons](#addons), [AIOManager](#aiomanager),
  [Streaming server](#streaming-server), [Download client](#download-client), [Integrations](#integrations), [IPTV](#iptv), [YouTube](#youtube),
  [Streaming apps](#streaming-apps), [USB drive](#usb-drive), [Media servers](#media-servers),
  [Import configuration file](#import-configuration-file), [Export configuration](#export-configuration)
- [Playback](#playback): [Audio](#audio), [Subtitles](#subtitles), [Skipping](#skipping),
  [Seeking & buffering](#seeking--buffering), [Player screen](#player-screen), [Live TV](#live-tv), [Source ranking](#source-ranking),
  [Formats](#formats), [Private viewing](#private-viewing)
- [Appearance](#appearance)
- [Home](#home)
- [Diagnostics](#diagnostics): [Logs](#logs), [Storage](#storage), [Speed test](#speed-test),
  [Multiview test](#multiview-test), [Installed apps](#installed-apps), [TV guide matches](#tv-guide-matches)
- [Profiles](#profiles)
- [About](#about)

## Content

### Addons

Adding, ordering and managing addons: the user guide's
[Getting started](USER-GUIDE.md#add-your-addons). Each shows its logo, or else its initial.

| Setting | Choices | What it does |
|---------|---------|--------------|
| *+ Add addon* | a manifest link | Adds an addon (`https://…/manifest.json`, or a `stremio://` install link). Only v3 addons work. |
| *Import addons from your Stremio account* | | Lists your Stremio account's addons to tick and import. |
| *Import addons from Nuvio* | | The same for a Nuvio profile's addons (badged N). |
| *AIOManager* | | Its own page: see [AIOManager](#aiomanager). |
| Each addon | ⇈ ▲ ▼ ⇊ ↻; OK: *Turn off* / *Turn on*, *Remove*, *Share*, *Configure* | ↻ reloads it. *Share*: its link's QR code (with your tokens: your devices only). Higher addons describe titles first. |
| *Wait for addons* | **Normal** (12 s; sources 15, search 25), 20, 30, 45, 60 seconds | Longer helps an addon that sleeps when unused. |
| *Local-network links from internet addons* | **Blocked**, Allowed | Blocked: internet addons can't link into your home network; yours still can ([Privacy](PRIVACY.md#your-home-network)). |

### AIOManager

Settings › Content › Addons › *AIOManager* (the sideloaded app or TizenBrew).

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Address* | ElfHosted, Midnight's, Yeb's, Kuu's, *Another address…* | Your AIOManager instance. |
| *API key* | your account's | Shown as `••••1234`. A key AIOManager refuses is forgotten and asked for again. |
| *↻ Sync with AIOManager* | | Lists what it would refresh, add or remove, none ticked; *Apply N* does the ticked ones. |
| *Forget AIOManager* | | Clears the address, the key and the record of what came from it. Your addons stay. |

### Streaming server

A Stremio streaming server or a TorrServer on your network (a computer or a NAS) plays the
sources that are only torrents; Stremio's can also convert a video the TV can't play.

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Server* | **Off**, Stremio server, TorrServer | The one you run. Stremio's comes with its app for computers (port 11470) or alone; TorrServer's usual port is 8090. |
| *Address* | its link, e.g. `http://192.168.0.10:11470` | *Test* says whether it answers. |
| *Wait for a torrent to start* | 45 seconds, 1, **2**, 3, 5 minutes | How long a torrent source gets to start (finding people sharing it) before the next. |
| *Convert videos the TV can't play* | **Off**, On | Stremio's server only: a source that doesn't start is tried once more, converted. The 2017 TV can't play what it converts. |

### Download client

Your qBittorrent or Transmission (on a computer or a NAS). Hold OK on a torrent source and pick
*Send to …*: the whole torrent (a season pack: every episode) goes to it, and it downloads to its
own folders. Not in a Kids profile.

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Client* | **Off**, qBittorrent, Transmission | qBittorrent's Web UI (usual port 8080), Transmission's web interface (9091). |
| *Address*, *User name*, *Password* | its link, e.g. `http://192.168.0.10:8080`; its web sign-in | Kept on the TV. *Test* signs in and shows its version. |
| *Category* / *Download folder* | qBittorrent: a category; Transmission: a folder on its computer | Empty: none, or the client's own folder. |

### Integrations

| Setting | Choices | What it does |
|---------|---------|--------------|
| *TMDB* | an API key | Episode stills and ratings, *Cast & more*, collections, "More like this", where to watch, episode trailers, Browse and People in Discover, the People row in Search. |
| *OMDb* | an API key | IMDb episode ratings (the ★ Episode ratings grid). |
| *MDBList* | an API key | The ratings line on title pages (IMDb, Rotten Tomatoes, audience score, Metacritic, Letterboxd). |
| *Where to watch: country* | **automatic** (the TV's language region; US when it has none), or a country | The country for TMDB's where-to-watch services and Discover's Browse catalogs. |
| *Details language* | **automatic** (StremioK's language; English: the addons' own), *As the addons give them*, or a language | With a TMDB key: names, synopses and genres (episodes' too) from TMDB in this language, where it has them. A language without a country: the *Where to watch* country's version, when TMDB has one. |
| *Trakt account* | connect / disconnect | See [Trakt](USER-GUIDE.md#trakt). |
| *Trakt sync* | *Sync now*, *Let them go* | When it last synced, changes waiting, and any Trakt refused with what it said. |
| *Nuvio account* | connect; *Sync now*, *Disconnect* | Kept in step with a Nuvio profile: progress, watched marks, Library. |
| *Stremio account* | connect; *Sync now*, *Disconnect* | See [Your Stremio account](USER-GUIDE.md#your-stremio-account). |
| *Home Assistant (MQTT)* | **off** / on; the broker, a user and password, the TV's name | What's playing, shown in Home Assistant. See [Home Assistant](HOME-ASSISTANT.md). |
| *Accept commands* | **off** / on | Home Assistant's buttons, audio and subtitle choices, and *Open* work StremioK. |
| *Play links* | **off** / on | *Open* plays web addresses too (privately). Shown with *Accept commands* on. |

### IPTV

Your M3U playlists: *Add playlist*, *Add Xtream account* (server, username, password; OK on
it for *Format*: **MPEG-TS** or HLS), *Add Stalker portal* (its address and MAC address), ▲ / ▼ to order
them, ↻ to download one again, and OK on one for *Rename*, *Turn off* /
*Turn on*, *Edit link*, *Guide link* (empty: its own), *Channel groups*, *User agent* (Automatic, VLC, IPTV Smarters, Android, Kodi or your own; a channel's own wins), *Remove*; Xtream:
*Live TV only*, *Catch-up time*, *One stream at a time*, *Guide time*. Each says whether its guide was read. See [IPTV and radio](USER-GUIDE.md#iptv-and-radio).

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Auto-refresh* | **Off**, Every hour, Every 3 hours, Every 6 hours, Every 12 hours | Everything read again, as ↻ does. |
| *Largest playlist on the TV* | **20 MB**, 40, 60, 100 MB | What the TV holds: 1,500 channels per MB; above 20 MB an older TV may run short. The service reads up to 250 MB, sending what fits (*Channel groups*: only those). |
| *Stalker channels* | **First 100 pages**, Whole portal | How much of a portal is read (100 pages: about 1,400). *Whole portal*: minutes each ↻; a portal may block such a MAC. *Channel groups*: only those. |
| *Stalker films and series* | **Kept 10 minutes**, Kept 5 minutes, Off | How long a portal's row, category or search is kept. |
| *Channel list ›* *Merge duplicate channels* | **Off**, On: each copy a source, On: the best copy at once | One tile per channel listed twice or more: copies as sources, best first, or the best at once (the next if it fails). |
| *Channel list ›* *Sort channels* | **As the playlist has them**, A–Z, in each group | How a group's channels are shown; their numbers stay the playlist's. |
| *Channel list ›* *Countries first* | **None**, your list | These countries' (UK, US…) or first words' (VIP) groups first. |
| *Channel list ›* *Hide channels with these words* | **None**, your list | Left out when its name or group has one (your addons' channels too); adult words suggested. |
| *TV guide ›* *Extra TV guides* | **None**, epgshare01's by country, a link | Up to 6, for your addons' channels and those your playlists' guides leave empty. |
| *TV guide ›* *TV guide names* | **As written**, Also other forms | Other forms: "Canal Telefé (Argentina)" is Telefe; a tag like "ENT\|" is left out. |

### YouTube

| Setting | Choices | What it does |
|---------|---------|--------------|
| *YouTube account* | Sign in, Sign out | A code entered on your phone; each profile signs in for itself. |
| *Subscriptions* | **On**, Off | Signed in: your channels' newest videos, a Home feed and Discover catalog. |
| *+ Add my channels and lists* | | Signed in: each subscribed channel and each of your lists (private ones read signed in) as a catalog. |
| *YouTube in Search* | **On**, Off | Adds YouTube · Videos, Channels and Live now rows to Search. |
| *YouTube in Continue watching* | **On**, Off | Off: YouTube videos stay out of it; each still resumes. |
| *+ Add catalog* | a channel, playlist or search | Up to 40 catalogs, shown as Home feeds and Discover catalogs. A source containing `{term}` becomes a search-only catalog. |
| Each catalog | *Rename*, *Source*, *Search type* (**Auto**, Videos, Channels, Live now), *Sort order* (**Relevance**, Upload date, Views, Rating; for searches), *Type* (**YouTube**, or your own, like "Podcasts"), *Turn off*, *Remove*, ▲ / ▼ | Live now with a channel: what it's streaming. |
| *+ Copy from YouTubio* | | With a YouTubio addon installed: its catalogs become yours. |
| *Video titles* | **Original**, English | Titles in the language they were uploaded in, or as YouTube translates them. |
| *SponsorBlock* | **On**, Off | Sections other viewers marked, on every YouTube video except trailers. |
| *SponsorBlock sections* | Skip, Ask, Show on the bar, Off, for each kind | By default sponsors are **skipped**, self-promotion and interaction reminders **asked**, intros, endcards, previews, filler and non-music **shown**. |
| *DeArrow titles* / *DeArrow thumbnails* | **On**, Off | Titles and thumbnails other viewers rewrote, on StremioK's own YouTube cards and pages. |

### Streaming apps

The apps a title's "where to watch" sources open. Most are found by name; list the one to use
where the TV has several for a service. Your apps first (OK removes one), then this TV's apps
to add (OK adds one; hidden system apps on request). On the TV only.

### USB drive

| Setting | Choices | What it does |
|---------|---------|--------------|
| Each drive | *Index again* | Its index: videos, how many are matched, when. |
| *Match videos to titles* | **Off (not asked yet)**, On, Off | File names looked up with your search addons; asked the first time a folder has videos. |
| *Show hidden files* | **Off**, On | Lists files starting with "." and the system folders. |
| *Clear the USB index* | | Title pages stop offering the drive's files; Local still browses it. |
| *Forget matches* | | Every video is matched again from its name, yours too. |

### Network folders

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Add a network folder* | WebDAV, SMB share, DLNA server | Its address and sign-in, a share to pick, or a server found (see the [user guide](USER-GUIDE.md#a-network-folder)). |
| Each folder | *Turn off* / *on*, *Index again*, *Edit address and sign-in*, *Rename*, *Remove* | Off: its sources set aside, its index kept. |

### Media servers

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Add a Jellyfin or Emby server* | | Its address, then a user name and password, or Jellyfin's Quick Connect (see the [user guide](USER-GUIDE.md#your-media-server)). |
| *Add a Plex server* | | A code to enter at plex.tv/link, then which of your account's servers. |
| Each server | *Turn off* / *on*, *Reload*, *Sign out and remove* | See the [user guide](USER-GUIDE.md#what-you-get). |
| *Wait for a server* | **Normal** (20 s), 45, 90, 180 seconds | Longer for a slow one (a Raspberry Pi). |

### Nuvio plugins

Only on 2017 and newer TVs, with the sideloaded app (2018–2020 ones: experimental). What they are and the risks: [Nuvio plugins](PLUGINS.md).

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Nuvio plugins* | **Off**, On | On (after a warning): your plugins look for sources on title pages. |
| *Plugins at once* | **2**, 3, 4, 6 | 2021 and newer TVs. More is quicker, and uses more memory. |
| *+ Add a repository* | its address | Downloads its list of plugins and their code. |
| Each repository | *↻ Refresh*, *Remove*, each plugin On / **Off** | Gets its latest plugins, removes it, or turns one on or off. |

### Import configuration file

A link to a text file (up to 1.5 MB) with one addon link, playlist link or API key per line;
`#` lines are ignored. From your phone: its link, or the file (chosen or pasted); or a backup
on a USB drive. What it has is listed to tick and import. See [Getting started](USER-GUIDE.md#add-your-addons).

### Export configuration

Addons (in order), playlists, portals, API keys, settings, network folders, media servers,
download client, Nuvio plugins and, if ticked, history (progress, watched marks, favorites),
for your phone or a USB drive (`StremioK/stremiok-backup.txt`). It holds passwords: keep it private. Imports replace yours.

## Playback

### Audio

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Preferred language* | **Default (first track)**, a language | The audio track picked when there's one in it. |
| *Second choice* | **none**, a language | Picked when there's none in the preferred language. |
| *Switching to it* | **Quick (no wait)**, Safe: waits 3, 6 or 10 seconds | Quick: before the video starts; Safe: once playing, reloading 6 seconds back. Live streams: always Safe. |
| *Convert DTS on the TV* | **PCM (stereo)**, AC-3 (stereo, 192 kb/s), AC-3 5.1 (448 kb/s), Off | TVs from 2018 on (not shown on the 2017 TV, which plays DTS): an MKV whose sound is DTS is converted on the TV by StremioK's service. A streaming server that converts is used instead. Not under TizenBrew. See the [user guide](USER-GUIDE.md#audio). |

### Subtitles

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Default language* | **Off**, a language | Turns a subtitle on by itself. |
| *Second choice* | **None**, a language | When nothing is in the default language (not with Off). |
| *Second subtitle (at the top)* | **Off**, a language | A second language at the top of the screen at the same time. |
| *Only my languages* | **Off**, On | The subtitle menu lists only the three languages above, and tracks that don't say their language. |
| *Skip lines with* | **none**, your words, separated by commas | A line with one of them (or part of one, any case) isn't shown. |
| *[Sounds] and speaker names* | **Shown**, Left out | Subtitles for the hard of hearing read as plain ones: no *[door creaks]*, *(laughs)* or *JOHN:*. |

Variants (*Spanish (Latin America)*, *English (UK)*…), here and in Audio: theirs first, then any.

**Appearance** (a page of its own, from Subtitles):

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Size* | Small, **Medium**, Large, Extra Large | |
| *Color* | **White**, Yellow, Cyan, Green | |
| *Background* | None, **See-through box**, Solid box | |
| *Edge* | **Drop shadow**, Outline, None | |
| *Position* | Lower, **Bottom**, Raised, Higher | Lower is close to the screen's edge; Raised is above a widescreen film's black bars. |
| *Font* | **the TV's**, Roboto, Atkinson Hyperlegible, Nunito, Cousine | |
| *The file's colors* | **Off**, On | A file's own colors instead of *Color*. |

### Skipping

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Intros, recaps and previews* | **Ask**, After 5, 10, 15 or 30 seconds | Ask shows the *Skip Intro* prompt; a countdown skips on its own, with Cancel. |
| *Next episode* | **Ask**, After 5, 10, 15 or 30 seconds | At the credits: the prompt, or the next episode after a countdown, with Watch Credits. |

### Seeking & buffering

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Seek step* | 5, **10**, 15, 30 seconds | How far LEFT / RIGHT jump; FF / REW three steps. |
| *Buffer* | Fastest (1 s), Fast (2 s), **Normal (the TV's own)**, More, Most | Loaded before starting and after running dry. Fast, Fastest: sooner after a jump. |
| *After a jump, wait* | **Off**, 250 ms to 2 s | Plays on that long after landing. |
| *After a long pause* | Buffer while paused, Play straight on, **Reload at the same place** | Paused 20 s or more. Buffer: loads once you're back, plays when ready. |
| *After a long pause, go back* | **Off**, 1, 2, 3, 5, 10 s | Plays from a little before where it paused. |
| *Read the file's details* | **USB drives only**, All files, Off | Codec, HDR, tracks: Stream info. |
| *Leave out other subtitle tracks* | Always, More than 5 (**2017–18 TVs**), After a jump, **Never** | MKVs with many can stutter: through the service, your languages' only (none: the first). |
| *Addon links that redirect* | **Open the link they lead to**, As the addon gives them | Torrentio's: straight to the debrid service. |
| *HLS through StremioK's service* | Off, **Sources that need headers**, All HLS sources | The service sends headers the player can't. |
| *Secure (https) sources on this TV* | **Through StremioK's service**, Straight to the player | 2016 TVs only. Straight: less work for the TV; a site its player refuses still goes through the service. |
| *USB files through StremioK's service* | Always (**2017–18 TVs**), **Over 2 GB only**, Never | Older TVs can jam resuming a file straight from the drive. |

### Player screen

| Setting | Choices | What it does |
|---------|---------|--------------|
| *BACK while a video plays* | **Leave at once**, Press twice, Hide the progress bar, or leave | Twice: the first asks; again within 3 s leaves. The bar: showing, only hidden (not while loading). |
| *Time shown* | **The length, and when it ends**, What's left, Both, Just the time of day | What's left: −42:10 on the bar. |
| *Progress bar on screen* | **4 seconds**, 8 seconds, Always | |
| *Clock on screen* | **With the progress bar**, 8 seconds, Always | Time of day, top right. |
| *While paused* | **The progress bar**, The title's details too | Logo, episode, synopsis, time left |

### Live TV

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Live TV behind the menus* | **Off**, On | BACK keeps a live channel playing behind Home. |
| *Reconnect live channels* | Off, **A few times**, Keep trying | A channel that drops opens again, its link asked for afresh: 3 times in 5 minutes, or always (OK: at once; BACK stops it). Off: closes. |

### Source ranking

Everything that decides which source plays: the order on this page, with two pages of their own
for what's left out and what *▶ Play* does. Their rows sum up what's set.

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Played before first* | **On**, Off | Sources that played for this title (or, for a series, like its recent episodes') come first. |
| *Filters ›* | a page (below) | What's left out, or sent to the bottom. |
| *When you press Play ›* | a page (below) | Whether the list shows, and what happens when a source doesn't start. |
| The criteria, in order | ▲ / ▼ to move, OK to turn on or off | What orders the sources (see [The criteria](#the-criteria)). *Restore defaults* puts them back. |
| *Addons* (Feed sources) | ▲ / ▼, OK to turn off | The addons that give sources, in the order they're asked. One turned off isn't asked. |

**Filters:**

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Sources the TV can't play* | **Shown**, Hidden | Shown: dimmed at the bottom. Hidden: left out (a line says how many); where-to-watch apps stay. |
| *Movies' sizes* / *Series' sizes (an episode)* | *Smallest* (100 MB to 2 GB), *Largest* (2 GB to 80 GB), *Most per hour* (1 GB to 10 GB an hour); **no limits** | Sources outside a limit move to the bottom, never picked on their own ([Size limits](#size-limits)). |
| *Hide sources with these words* | **none**, your words, separated by commas | Sources with one in their name, description or file name (whole words: CAM, HDTS, a language) move to the bottom, never picked on their own. |

**When you press Play:**

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Skip the source list* | **Off**, On | On: *▶ Play*, OK on an episode and *▶ Play SxEx* play the top source once the addons answer (none playable: the list). The remote's ▶ Play key always does. |
| *The next source if one doesn't start* | **On**, Off | A source refused, or not started in 45 seconds, gives way to the next (up to 3 more); Off: back to the list. Not live channels, YouTube or USB files. |

#### Size limits

*Most per hour* goes by the title's length: 3 GB an hour allows a 2-hour film up to 6 GB and a
45-minute episode up to 2.25 GB. A source outside a limit says why (*over 20 GB*, *4.1 GB an
hour, over 3 GB*). A source without a size, or a title without a length (for *Most per hour*),
isn't held to them.

#### The criteria

In their default order, all on except the last:

1. **Resolution (high to low):** at the top, the list is grouped by resolution.
2. **Not yet cached last.**
3. **Release type:** remux > Blu-ray > web > unknown > TV rip, CAM far below.
4. **HDR before SDR.**
5. **Seeders (high to low):** the count a torrent source states (Torrentio's 👤 123); sources
   that don't state one keep their order.
6. **Feed sources order:** your addons' order (below).
7. **Each addon's own order:** right after *Feed sources order*, each addon's list as it gives
   it, one addon after another; above it, the addons' lists interleave.
8. *Cached before unknown* (off).

### Formats

What plays on this TV, learned as you watch. It starts empty; each source you play adds its
**video profile** (resolution, codec, bit depth and HDR: *4K · HEVC · 10-bit · HDR10*) and its
formats (video codec, 10-bit, HDR / Dolby Vision, audio, file type). Sources with a format
marked *Not working* sit at the bottom of the list, and ▶ Play best and the next episode skip
them.

| Setting | Choices | What it does |
|---------|---------|--------------|
| Each row | **Working**, Not working | *Working* once a source with it has played a few seconds, *Not working* after failing with two different files. OK switches it by hand. |
| *Mark "Not working" automatically* | **On**, Off | Off, failed starts aren't recorded; what's marked stays. |
| *Resolutions* | 4K, 1440p, 1080p, 720p, SD, Unknown: **Allowed**, Not allowed | A resolution not allowed sends its sources to the bottom at once. |
| *Forget all formats* | | Starts over (the resolutions stay as you set them). |

### Private viewing

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Private viewing* | **Off**, On | On, what you play isn't recorded (see [Privacy](PRIVACY.md#private-viewing)); StremioK's name shows in outline. UP › *◐ Private*: for what's playing. |

## Appearance

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Language* | **Automatic** (the TV's; English where StremioK was already in use), English, or another language | Menus, buttons and messages; StremioK restarts in it. Titles and synopses come from your addons. |
| *Keyboard* | **The TV's keyboard**, StremioK's keyboard | StremioK's: keys for Search and Discover (searching as you type) and settings' words. *Keyboard layouts*: its language key's: English, Ukrainian, Russian, Greek, Hebrew, Arabic, Korean, or English with German, Spanish, Catalan, French, Italian, Portuguese, Finnish, Polish or Turkish letters. |
| *Look* | Classic, **Modern**, Cinema, Stage, Glass | Modern: big backdrops, logos. Cinema: full-screen artwork, low rows. Stage: details beside the poster. Glass: frosted panels (Tizen 6). |
| *Menu* | **Top**, Side | Side: on the left. |
| *Effects* | **Auto (by the TV)**, Light, Full | Modern's blur, fades and motion. Auto: on from Tizen 6 (2021 TVs), off on older ones, where they'd slow it. |
| *Background* | Black, **Dark**, Light Gray, White | The light ones have dark text; the player keeps its dark controls. |
| *Accent color* | **Indigo**, nine others, From the artwork (the focused title's) | |
| *Zoom* | **100%**, 110%, 120%, 130%, 140% | Everything bigger; subtitles keep theirs. |
| *Clock correction* | **Off**, 1 hour back, 1 hour ahead | Moves times shown ([why](TROUBLESHOOTING.md#home)). |
| *Poster orientation* | **Portrait**, Landscape | |
| *Ratings on posters* | **Off**, On | A title's IMDb rating on its card (★ 7.8), when the catalog gives it. |
| *Watched titles* | **Show**, Dim, Hide | Ticked (✓), dimmed too, or left out of Home's and Discover's rows (not Continue Watching). |
| *Hide spoilers* | **Off**, Pictures, Pictures and synopses | Blurs the stills of episodes you haven't watched (and hides their synopses). |

**Screen protection** (a page of its own, from Appearance):

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Dim the screen after* | **Off**, 5, 10, 20, 30 minutes | No key, no video playing; any key, or turning the TV on, wakes it. |
| *Dim to* | 50%, **70%**, 90% darker, Black | |
| *Move still parts of the screen* | **Off**, On (OLED TVs) | Everything moves 2 px a minute. |

## Home

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Start on* | **Watching** (Continue Watching), any Home tab, Last IPTV / Guide channel | The tab StremioK opens on (the Guide once its guide is read; Watching for a hidden tab), or the last channel (addons' too). |
| *IPTV tab*, *Sports tab*, *Radio tab* | **Rows**, Channel browser, preview, auto-preview | A browser: groups, channels, now and next; preview: OK plays one in a box; auto-preview: the focused one. |
| *Sports and Radio* | **Own tabs**, inside IPTV | Inside: TV, Sports, Radio. |
| *Titles in a Home row* | **30**, 50, 100, 200, Unlimited | Per Home row. More load slower; *Unlimited*: an addon may refuse. ★ Favorites shows all. |
| *Library under Continue Watching* | **On**, Off | Your Stremio and Nuvio Libraries. |
| *Hide titles with these words* | **none**, your words, separated by commas | A film or series with one in its name (a whole word, any case) isn't in Home rows, Discover or Search. |
| *Home bar preview* | **Most recent first**, As in Watching, Off | Continue Watching on the TV's home bar (Apps › StremioK › *Add to Home*): up to 8 tiles. Tizen 4 on. |
| *Menu ›* | ⇈ ▲ ▼ ⇊, OK to show or hide | The top menu's order between Watching (first) and Settings (last), and which Home tabs show. Discover and Search always show. |
| *Home feeds ›* | ▲ / ▼, OK to show or hide | The order of the Home rows, and which show. |
| *Search results ›* | ▲ / ▼, OK to show or hide | Search's rows; a hidden one isn't asked. *People in Search*: **On**, Off |

## Diagnostics

The Diagnostics page also says how StremioK was installed (sideloaded `.wgt` or TizenBrew) and
whether its YouTube service is running. Nothing here leaves the TV.

### Logs

The last 200 problems since StremioK started (failed downloads, playback and script errors,
storage full), newest first, with keys, tokens and passwords masked; *Clear log*; *Send to
your phone* (a text file of the logs and *Startup*, oldest first, to attach to a report), or
saved to a USB drive or a network folder (SMB or WebDAV). When
StremioK closed without being exited (a crash, or the TV closing it), the next launch says so,
with its last steps. *Startup* shows how long this launch and the one before took. See
[Troubleshooting](TROUBLESHOOTING.md#where-to-look).

### Storage

| Setting | Choices | What it does |
|---------|---------|--------------|
| *Use the TV's database* | **On**, Off | For StremioK's big copies (Home rows, playlists, USB indexes, histories). Off: in the settings storage (about 5 MB), the database deleted. |
| *TV storage* | | What StremioK keeps, item by item, with sizes (its saved TV guides too), and the TV's free disk space. |
| *Tidy up the TV's database* | | Gives back the space of old versions the TV hasn't cleared out. |
| *Clear saved copies* | | Deletes copies that can be made again (Home rows, playlists, TV guides, Xtream lists, the USB index). |

### Speed test

Ten seconds of Cloudflare downloads: the speed, and how big a film or episode plays well.

### Multiview test

How many videos this TV plays at once: public test videos (Mux, Apple) in one box, then 2, 3
and 4, about 15 seconds each, going on while every box plays: box 1 on the TV's own player, else
extra players only; then a small video over a full-screen one. Any key stops it. On the TV only.
Where 2 played, the player offers a [second channel](USER-GUIDE.md#iptv-and-radio).

### Installed apps

The TV's apps with their IDs (hidden system apps on request). OK on one opens it: a check of
which apps StremioK may launch from this install. On the TV only.

### TV guide matches

Once a TV guide is read: how many IPTV channels got a guide channel (with a program on now, or
nothing on), and which got none and why: *unclear* (two countries' channels share its name), *not
in its guide*, *no guide read*. *⇧ Send to your phone*: every channel and what it got, as a file.

## Profiles

See the user guide's [Profiles](USER-GUIDE.md#profiles).

| Setting | Choices | What it does |
|---------|---------|--------------|
| Each profile | *Switch to it*, *Rename*, *Color*, *Picture*, *PIN*, *Kids profile*, *Delete* | Kids: up to 7, 10, 13 or 16; unrated: blocked or allowed. |
| *+ Add a profile* | a copy, empty, a Stremio account, a Nuvio account's profile | Up to 5. Nuvio: kept in step, Library too. |
| *Import profiles from Nuvio* | its profiles, ticked | Once: addons, watched marks, recent progress. |
| *When StremioK opens* | **Ask who's watching**, the last profile used, always one | |

## About

Versions, updating, changes; *New version notices* (**On**, Off); *Updates* (Automatic, Ask
first, **Off**: see [Updating](INSTALL.md#updating)), with *Download*, *Restart StremioK now* or *Go
back to the installed version* when they apply.
