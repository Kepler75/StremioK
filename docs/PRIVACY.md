# Privacy and data

What StremioK keeps, what it sends and to whom, and how to keep things to yourself. StremioK has
no account or server of its own: it talks directly to the services below, from your TV.

- [What stays on the TV](#what-stays-on-the-tv)
- [What leaves the TV, and where it goes](#what-leaves-the-tv-and-where-it-goes)
- [Private viewing](#private-viewing)
- [Links that carry your tokens](#links-that-carry-your-tokens)
- [Sending text from your phone](#sending-text-from-your-phone)
- [Your home network](#your-home-network)
- [A streaming server](#a-streaming-server)
- [StremioK's service on the TV](#stremioks-service-on-the-tv)
- [TizenBrew shares storage](#tizenbrew-shares-storage)
- [Clearing what's kept](#clearing-whats-kept)

## What stays on the TV

In StremioK's own storage:

- your addons and playlists (their links, with any tokens in them; a Stalker portal's MAC
  address), API keys, settings;
- progress, watched marks, Continue Watching, ratings you gave;
- per-title choices: subtitle and audio tracks and timing, sources marked not suitable, the
  sources that played (the last 3 for each movie or episode, 150 in all), formats learned;
- saved copies to start quickly: Home rows, addon manifests, IPTV playlists, USB drive indexes;
- for a USB download not finished yet, the server's version tag for its file (to resume it);
- an Xtream account's list of films and series (names, ids, years), read again daily while you
  use it; *Clear saved copies* deletes it;
- your channels' TV guides, up to 2 days old, each with its link (an Xtream one has your
  username and password in it);
- with Trakt connected: your Trakt history and sign-in tokens;
- signed in to YouTube: its sign-in token, your name and address (never exported);
- with your Stremio account connected: its sign-in key and a copy of its library;
- your media servers' and network folders' addresses and sign-ins (a folder's password, not a
  server's), and while StremioK runs, each server's titles.

Nothing in Diagnostics leaves the TV. Keys, tokens and passwords are masked (•••) wherever a link
is shown or appears in an error message, and in the logs.

## What leaves the TV, and where it goes

| Who | What they get | When |
|-----|---------------|------|
| Your addons | The title (its IMDb or other id), season and episode you open; your search words; for subtitle addons, the playing file's name, size and fingerprint (as Stremio sends them), so subtitles for that exact release come first | As you browse, search and play |
| Your search addons | Titles worked out from your USB drive's file names (not the files) | Only once you've said yes to matching |
| TMDB, OMDb, MDBList | Title ids, with your own API key | With a key set, as you browse |
| Wikidata, Wikipedia | A person's name and the title's IMDb id, to find their page | When you open a person without TMDB |
| Trakt | What you play (where you stopped, watched), marks you make by hand, ratings | Only when connected |
| Your Jellyfin, Emby or Plex server; your network folders | Requests for its libraries and files, with its sign-in; what you play from it (where you stopped, finished), as its own apps report | Once you've added it |
| Plex (`plex.tv`) | A request for the code you enter, then StremioK's sign-in, to list your servers and their addresses | When you add a Plex server |
| Your Nuvio plugins' websites | Whatever the plugin asks: the title's TMDB number, season and episode, and your TMDB key ([Nuvio plugins](PLUGINS.md)) | When on, as you open titles |
| AIOManager | Your API key, to read your addon list; StremioK shows in its *Connections* as a *Pull* app. Your addons are never sent | When you sync |
| Your Stremio account | To import: read once, then signed out. Connected: what you play (where you stopped, watched), your marks and Library changes. No password reaches the TV | When you import, or while connected |
| Nuvio (`api.nuvio.tv`) | Its TV sign-in; profiles, addons, plugins, progress, watched marks (an import then signs out); synced: progress, watched marks, Library | Importing, or connected |
| Your MQTT broker (Home Assistant) | What StremioK is doing: the title, its poster's address, the position, the stream info (its source, file name and server), the screen, the profile's name ([Home Assistant](HOME-ASSISTANT.md)) | Only when turned on; nothing during Private viewing |
| TheIntroDB, SkipDB, IntroDB, AniSkip, ARM | The title's ids, season, episode and length, to find skip times | As something plays |
| YouTube | What any YouTube page asks for (no key), through StremioK's service; signed in, requests for your subscriptions, channels and lists, with your sign-in (never for videos) | YouTube videos, trailers, YouTube catalogs; your account's once signed in |
| SponsorBlock (`sponsor.ajay.app`) | The first 4 characters of a hash of the video's id: the answer covers every video sharing them, so it isn't told which one. For DeArrow titles in a list, the listed videos' ids (what a channel lists, not what you watch) | YouTube videos and lists |
| Media servers (debrid services, the hosts in a source's link) | Requests for the video itself, with whatever the link carries (debrid tokens) and the headers an addon asks for | As something plays or downloads |
| IPTV providers, extra TV guides you add | Requests for your playlists, guides and channels, with the username and password in their links and a channel's own headers; a Stalker portal gets your MAC address, through StremioK's service. Xtream and Stalker ones are also asked for films and series (a portal, by title) | As you load playlists and watch |
| Mux, Apple (test videos) | Requests for two public test videos | Only during the multiview test |
| Subtitle-file hosts | Requests for the subtitle files your addons list | As something plays |
| npm, jsDelivr | A request for StremioK's latest version; with *Updates* on, its files | When StremioK opens, then every 6 hours |
| Image hosts | Posters, pictures, addon logos, profile picture links; episodes' IMDb ids for missing stills (`episodes.metahub.space`) | As you browse |

StremioK has no analytics and sends nothing to its developers.

## Private viewing

Settings › Playback › *Private viewing*, or UP › *◐ Private* while something plays. While it's
on, what you play isn't recorded:

- no progress or place to resume, nothing added to Continue Watching;
- nothing marked watched at the credits (and no next episode queued);
- nothing sent to Trakt, or to your media server;
- no "played before", no remembered subtitle or audio choice;
- a YouTube video's audio language isn't remembered, and Diagnostics doesn't name it ("a private
  playback"): a network error during it is logged with the server's name only, not the link.

What you do by hand (*Mark watched*, *Add to Continue Watching*) still counts. What starts from a
private playback is private too: a video followed from an end screen, another source picked in
the player.

It's about what StremioK *keeps*, not who's contacted: playing still asks your addons for
sources and subtitles, and YouTube, SponsorBlock and the skip-time services, as usual.

## Links that carry your tokens

- **Addon and playlist links** often carry personal parts: config tokens, usernames, passwords,
  API keys. StremioK masks them on screen and in error messages.
- **Share** (OK on an addon) shows a QR code of its link, tokens included: only show it to your
  own devices.
- **▣ Phone** (continue on phone, UP while playing) shows a QR code of what's playing. Anyone who
  scans it can play it, and a debrid link carries your account's access, so it's shown only
  when you ask.
- A playlist downloaded over plain `http://` is noted in Diagnostics.

## Sending text from your phone

**▣ From your phone** opens a small page StremioK's service serves on your home network.

- It travels **unencrypted** (plain HTTP), as anything a page on the TV serves, so use it only on
  a network you trust: addon and playlist links often carry your tokens or passwords.
- It exists only while the QR code is on screen: at most 5 minutes, and it closes 30 seconds after
  the TV stops asking for it (StremioK closed or in the background).
- Its address has a random one-time code; one entry. *Export configuration* uses one
  the other way: a file for your phone, with your passwords and API keys.
- Its port listens on the TV's home-network address only, and only while a page is open.

## A streaming server

With a [streaming server](SETTINGS.md#streaming-server) set, StremioK sends it a torrent source's
id, file number and trackers. Converting sends it the source's whole link, with any debrid or
access token in it. Torrents are downloaded from the people sharing them, who see your server's
internet address.

## Your home network

*Local-network links from internet addons* (Settings › Content › Addons) is **Blocked** by
default: an addon on the internet can't point streams, subtitles, artwork or any other link into
your home network (a router, NAS, camera, the TV itself). Addons on your own network and your
IPTV playlists aren't affected.

It's best effort. A redirect into your network is caught only once it's there (the request has
been made, but its answer isn't used); a public name that resolves to a local address isn't
caught, nor a redirect followed by the TV's player or an image. The exact rules are in the
[technical reference](TECHNICAL-REFERENCE.md#local-network-links).

## StremioK's service on the TV

The sideloaded app and TizenBrew run a small service on the TV for YouTube, USB drives,
downloads, the phone page, AIOManager and live channels. It listens on the TV itself only and
refuses requests from web pages: a request must name its local address and carry no `Origin`
header, and the USB, download and other sensitive endpoints also need a token only StremioK can
read (or, where it can't, a header a web page can't send). These checks keep web pages out; they
don't prove who's calling, and under TizenBrew every module shares StremioK's address. It reads
only USB drives (`/opt/media/…`), never a path elsewhere. Details:
[technical reference](TECHNICAL-REFERENCE.md#who-it-answers).

## TizenBrew shares storage

TizenBrew serves every module from the same address, so they share one storage. Another
TizenBrew module you install can read what StremioK keeps (API keys, addon links with their
tokens, playlist links with any username and password, network folders' sign-ins, the stream links of what you're watching
with their request headers, which can carry debrid tokens, remembered subtitle links, the
sources you've played, Trakt's, Stremio's and YouTube's sign-ins) and reach StremioK's service. Only install
modules you trust, or use the sideloaded app, which keeps its data to itself.

## Clearing what's kept

- **Trakt:** disconnecting stops everything under way for that sign-in and clears what was kept
  from Trakt (history, Continue Watching, rows, ratings) and the changes waiting.
- **Stremio account:** disconnecting signs out and clears the copy of its library.
- **YouTube account:** *Sign out* withdraws the sign-in at Google and forgets it here.
- **AIOManager:** *Forget AIOManager* (see [Getting started](USER-GUIDE.md#add-your-addons)).
- **Saved copies:** Settings › Diagnostics › Storage › *Clear saved copies*.
- **USB:** *Clear the USB index* and *Forget matches* (Settings › Content › USB drive).
- **Formats:** *Forget all formats* (Settings › Playback › Formats).
- **Logs:** *Clear log* (Settings › Diagnostics › Logs).
