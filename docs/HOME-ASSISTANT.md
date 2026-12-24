# Home Assistant

StremioK can tell [Home Assistant](https://www.home-assistant.io/) what it's doing, over MQTT: what's playing, its poster, how far in, its stream info, and which screen it's on. With *Accept commands* on, Home Assistant can also work StremioK.

## What you need

- Home Assistant with its MQTT integration and a broker. The Mosquitto add-on works as it comes (port 1883).
- StremioK installed on the TV, with its service. Not in a desktop browser.

## Setting it up

In *Settings › Content › Integrations › Home Assistant*:

1. Turn *Home Assistant (MQTT)* on, and enter the broker's address: your Home Assistant's, such as `192.168.1.20`. Add `:port` if it isn't 1883.
2. Enter a *User* (and then a *Password*) only if your broker asks for one.
3. Name the TV: *StremioK* unless you change it. With more than one TV, give each its own, such as *StremioK Bedroom*.
4. For commands, turn *Accept commands* on, and *Play links* too if Home Assistant should play web addresses.

The line below says *Connected*, or what's wrong. Home Assistant then finds the device by itself, through MQTT discovery. Each TV is its own device.

## What Home Assistant gets

| Entity | What it shows |
|--------|---------------|
| *State* | `browsing`, `opening`, `playing`, `paused` or `buffering`. Its attributes hold everything below, plus the type, IMDb id, series, season, episode, length, the Home tab, and the profile (with more than one). |
| *Title* | The title on the screen: playing, or its title page. |
| *Screen* | `home`, `detail`, `player`, `search`, `discover`, `settings`… |
| *Position* | Seconds in, every 15 seconds while playing. Not for live channels. |
| *Video*, *Audio*, *Subtitles*, *Source* | What the player's stream info (the BLUE button) says. The State's attributes hold the rest: format, file, size, quality, bitrate, server, and how it plays. |
| *Poster* | The poster, or the channel's logo. |

With *Private viewing* on, or while something plays privately, the State is `private` and nothing else is sent: no title, poster, position or stream info.

The device shows *unavailable* when StremioK closes, the TV turns off, or StremioK stays in the background for 90 seconds.

## Commands

With *Accept commands* on (off as it comes), the device also gets:

| Entity | What it does |
|--------|--------------|
| Buttons | *Play/Pause*, *Stop*, *Back*, *Home*, *Previous*, *Next*, *Rewind*, *Fast forward*, and *Red*, *Green*, *Yellow*, *Blue*: the remote's keys. |
| *Audio track*, *Subtitle language* | The playing video's choices, as the player's menus list them. |
| *Go to* | The Home tabs the TV shows, then Search, Discover and Settings, with where StremioK is now. The names stay in English, such as `Movies`, `IPTV` or `Settings`. |
| *Open* | Words: StremioK's Search, for them. A web address: played privately, only with *Play links* on, and never in a Kids profile. |

When StremioK is in the background, a command brings it to the front first. The buttons, *Go to* and *Open* work while StremioK's service is running, even after the sensors show *unavailable*.

Anyone who can publish to your broker can send commands. A broker without a password lets every device on your home network do it.

## Its topics

For your own automations, under `stremiok/<id>/` (the id is in the settings' status line):

- `status`: `online`, `standby` (StremioK quiet, its service still connected) or `offline`.
- `tracks`: the chosen audio track and subtitle language (with *Accept commands*).
- `cmd/key`, `cmd/audio`, `cmd/subtitles`, `cmd/screen`, `cmd/open`: commands, with *Accept commands* on.
- `state`: the State entity's JSON.
- `poster`: the poster's address.

## An example

Dim the lights when something starts playing. Check the entity's name on the device's page in Home Assistant.

```yaml
automation:
  - alias: Dim the lights for StremioK
    triggers:
      - trigger: state
        entity_id: sensor.stremiok_state
        to: playing
    actions:
      - action: light.turn_on
        target:
          entity_id: light.living_room
        data:
          brightness_pct: 20
```
