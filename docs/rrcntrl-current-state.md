# rrcntrl: how the Stream Deck ↔ Rocrail bridge works today

Reviewed 2026-12-21. The railroad crossing (sensors and `Cross` signal) used to go through this bridge too; it now reports to Rocrail directly from ESPHome and is not covered here. Sources:

- `/amaroq/hass/docker/rrcntrl/trainsetMqttRelay.py`: the bridge (about 250 lines of Python, using paho-mqtt)
- `/amaroq/hass/docker/rrcntrl/Dockerfile`: Ubuntu 24.04 with the `python3-paho-mqtt` package (version 1.6.x)
- `/amaroq/hass/docker/docker-compose.yml`: service `rrcntrl`, `restart: always`, `network_mode: host`

---

## 1. Overview

```
 ┌────────────┐  rocrail_gw/command/...  ┌──────────────┐  rocrail/service/client  ┌─────────┐
 │ Stream Deck│ ───────────────────────► │              │ ───────────────────────► │         │
 │ (MQTT      │                          │   rrcntrl    │      (XML commands)      │ Rocrail │
 │  plugin)   │ ◄─────────────────────── │  (container) │ ◄─────────────────────── │ server  │
 └────────────┘  rocrail_gw/status/...   │              │  rocrail/service/info    └─────────┘
                                         └──────────────┘     (XML broadcasts)
                 All traffic goes through one Mosquitto broker at 172.16.20.1:1883
```

The bridge is one MQTT client named `TrainSetMqttRelay`. It does two jobs:

1. **Stream Deck → Rocrail.** It turns simple button topics into Rocrail XML commands.
2. **Rocrail → Stream Deck.** It turns Rocrail's XML broadcasts into simple status topics with plain values, which the Stream Deck uses for button state and labels.

It is **stateful**. Each Stream Deck button sends a *toggle* or a *step*, not an absolute value. The bridge keeps the last state Rocrail reported for each switch and loco, and uses that state to work out the absolute command it sends.

---

## 2. Hard-coded inventory

These names must match the object IDs in the Rocrail plan exactly.

**Switches** (`self._switch`; each starts as `Closed`):
City Loop, Mountain Loop, Crossover, Mountain Yard, Cement Plant, Coal Mine, Loco Yard, Middle Yard, Main Yard 1–6, River Yard 1–2

**Locos** (`self._loco`; each starts as `dir='true'`, `speed=0`):
`Amtrak_298`, `SP_6706`, `SLRG_115`

Commands for a switch or loco that is not in these lists are ignored, because the bridge never subscribes to their topics. Status is still published for *any* switch or loco that Rocrail reports.

---

## 3. MQTT interface: Stream Deck side

### 3.1 Commands (Stream Deck → bridge)

| Topic | Payload | Effect |
|---|---|---|
| `rocrail_gw/command/power/power` | `True` → power on; any other payload → power off | `<sys cmd="go"/>` or `<sys cmd="stop"/>` |
| `rocrail_gw/command/power/stop` | ignored | `<sys cmd="ebreak"/>` (emergency stop) |
| `rocrail_gw/command/switch/<Switch Name>` | ignored (**toggle**) | Cached state `Thrown` → `<sw id=".." cmd="straight"/>`; otherwise → `cmd="turnout"` |
| `rocrail_gw/command/loco/<id>/dir` | ignored (**toggle**) | Cached state `Forward` → `<lc id=".." dir="false"/>`; otherwise → `dir="true"` |
| `rocrail_gw/command/loco/<id>/speed` | `Up` → +5; `Stop` → 0; anything else → −5 | `<lc id=".." V="<n>"/>`, clamped to 0–100 |

Topic names include spaces, for example `rocrail_gw/command/switch/Main Yard 1`.

### 3.2 Status (bridge → Stream Deck)

Status messages are **not retained**.

| Topic | Payload | Comes from Rocrail message |
|---|---|---|
| `rocrail_gw/status/power` | `True` / `False` | `<state power="..."/>` |
| `rocrail_gw/status/switch/<id>` | `Thrown` / `Closed` | `<sw id state="turnout|straight"/>` |
| `rocrail_gw/status/loco/<id>/dir` | `Forward` / `Reverse` | `<lc id dir=.. V=../>` |
| `rocrail_gw/status/loco/<id>/speed` | the `V` value as a string | same |

---

## 4. MQTT interface: Rocrail side

The bridge uses Rocrail's built-in MQTT service:

- **Subscribes to `rocrail/service/info`**, which carries Rocrail's XML broadcasts. It parses only these root tags: `state`, `sw` (only when a `state` attribute is present), and `lc`. It drops all other tags, such as `fb`, `bk`, `co`, `sg` and `exception`.
- **Publishes to `rocrail/service/client`**, which carries XML commands as if they came from a Rocrail client such as Rocview.

---

## 5. Problems and limitations found

### Correctness
1. **The first loco-direction press may do nothing.** The cached direction starts as `'true'`, but the toggle compares it with `'Forward'`. Until Rocrail reports the loco, a press always sends `dir="true"` (forward).
2. **The first switch press may do nothing.** Every switch is assumed `Closed` at startup, so the first press always sends `turnout`, even if the switch is already in that position.
3. **A missing `V` attribute can crash the bridge.** If an `lc` broadcast has no `V`, `speed` is stored as `None`. The next Up/Down press then raises `int(None)` → `TypeError`. With paho 1.x this exception propagates out of `client.loop()` and **kills the worker thread**. The main thread keeps sleeping, so the container stays "up" but no longer works.
4. **Malformed XML can crash the bridge.** An unparseable payload on `rocrail/service/info` raises an exception in `etree.fromstring` with the same thread-death effect.
5. **The bridge does not reconnect after an MQTT disconnect.** There is no `on_connect` handler, so subscriptions are never set up again, and `client` is never reset to `None`. If the first `connect()` fails, the thread dies.
6. **The bridge never asks Rocrail for state at startup.** Stream Deck buttons show nothing or stale state until Rocrail happens to broadcast. Retained status messages and/or a startup query to Rocrail would fix this.

### Performance
7. **Each queue is drained by only one message per 100 ms loop.** That allows at most about 10 messages/s in each direction, and every `lc` broadcast produces 2 status messages. During heavy Rocrail traffic, such as several locos accelerating, the Stream Deck status falls behind more and more.

### Maintainability
8. Broker IP, client ID, switch list and loco list are all hard-coded. Adding a switch or loco means editing the code and rebuilding the image.
9. `mqtt.Client("TrainSetMqttRelay")` uses the paho 1.x API. It works only because Ubuntu 24.04 ships paho 1.6. Paho 2.x requires `CallbackAPIVersion`.
10. Commands are built by string concatenation (`'<sw id="' + key + ...`). This is harmless with the current fixed names, but any ID containing a `"` would break the XML.

---

## 6. Questions for planning the way forward

- Which Stream Deck MQTT plugin is used? Its features decide whether toggle logic must stay in the bridge or whether it can send absolute values and handle payload templates.
- Should the switch and loco lists come from Rocrail (a plan query at startup) and not be hard-coded?
- Do the `train-lights*` ESPHome nodes need the same treatment? They currently have no `mqtt:` block (Home Assistant API only), so Rocrail and the bridge cannot reach them.
