# rrcntrl: how the Stream Deck ↔ Rocrail bridge works today

Reviewed 2026-12-21. Sources:

- `/amaroq/hass/docker/rrcntrl/trainsetMqttRelay.py`: the bridge (about 250 lines of Python, using paho-mqtt)
- `/amaroq/hass/docker/rrcntrl/Dockerfile`: Ubuntu 24.04 with the `python3-paho-mqtt` package (version 1.6.x)
- `/amaroq/hass/docker/docker-compose.yml`: service `rrcntrl`, `restart: always`, `network_mode: host`
- `/amaroq/hass/esphome/train-crossing.yaml`: the ESPHome crossing controller

---

## 1. Overview

```
 ┌────────────┐  rocrail_gw/command/...  ┌──────────────┐  rocrail/service/client  ┌─────────┐
 │ Stream Deck│ ───────────────────────► │              │ ───────────────────────► │         │
 │ (MQTT      │                          │   rrcntrl    │      (XML commands)      │ Rocrail │
 │  plugin)   │ ◄─────────────────────── │  (container) │ ◄─────────────────────── │ server  │
 └────────────┘  rocrail_gw/status/...   │              │  rocrail/service/info    └─────────┘
                                         │              │     (XML broadcasts)          ▲
 ┌────────────┐  train-crossing/...state │              │                               │
 │ ESPHome    │ ───────────────────────► │              │── <sg id="Cross"> / <fb id="Sense N"> ┘
 │ crossing   │   (ON/OFF)               └──────────────┘
 └────────────┘
                 All traffic goes through one Mosquitto broker at 172.16.20.1:1883
```

The bridge is one MQTT client named `TrainSetMqttRelay`. It does three jobs:

1. **Stream Deck → Rocrail.** It turns simple button topics into Rocrail XML commands.
2. **Rocrail → Stream Deck.** It turns Rocrail's XML broadcasts into simple status topics with plain values, which the Stream Deck uses for button state and labels.
3. **Crossing → Rocrail.** It mirrors the ESPHome crossing's state and its 4 track sensors into Rocrail as a signal and as feedback sensors.

It is **stateful**. Each Stream Deck button sends a *toggle* or a *step*, not an absolute value. The bridge keeps the last state Rocrail reported for each switch and loco, and uses that state to work out the absolute command it sends.

---

## 2. Hard-coded inventory

These names must match the object IDs in the Rocrail plan exactly.

**Switches** (`self._switch`; each starts as `Closed`):
City Loop, Mountain Loop, Crossover, Mountain Yard, Cement Plant, Coal Mine, Loco Yard, Middle Yard, Main Yard 1–6, River Yard 1–2

**Locos** (`self._loco`; each starts as `dir='true'`, `speed=0`):
`Amtrak_298`, `SP_6706`, `SLRG_115`

**Crossing objects in Rocrail:** signal `Cross`, feedback sensors `Sense 1` to `Sense 4`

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

## 5. ESPHome crossing (`train-crossing`)

### 5.1 What the device does on its own

The crossing runs on an ESP8266 that talks to the broker directly over MQTT (`mqtt:` with `discovery: false`). It also has the native Home Assistant API enabled. **It needs nothing from Rocrail or the bridge to work.**

| Entity | Hardware | Behaviour |
|---|---|---|
| `Sensor 0` to `Sensor 3` (binary_sensor) | GPIO12, 14, 1, 3; active-low with pull-up | Debounced: `delayed_on` 50 ms, `delayed_off` **1000 ms**. On press: start the crossing and cancel the off timer. On release: restart a **2 s** off timer. |
| `Crossing` (template switch) | (none) | Turns Flasher and Gate on or off together |
| `Gate` (template switch) | 2 servos on GPIO13 and GPIO15; 7 s transition | Lowers or raises the gate arms |
| `Flasher` (template switch) | 4 LEDs on GPIO5, 4, 0, 2 | Alternates the LEDs every 250 ms while on. When off, all LEDs are left **on**; this is presumably correct for the LED wiring polarity. |
| `off_timer` (script) | (none) | Waits 2 s, then turns the Crossing off |

The crossing therefore stays active while any sensor is occupied. It clears about 3 s after the last sensor goes clear: 1 s of debounce plus the 2 s timer.

### 5.2 The crossing's MQTT topics

The topic prefix is the node name. Default ESPHome topics are used, and state messages are published **retained**.

| Entity | State topic (ESPHome publishes) | Command topic (ESPHome listens) |
|---|---|---|
| Crossing | `train-crossing/switch/crossing/state` (`ON`/`OFF`) | `train-crossing/switch/crossing/command` |
| Gate | `train-crossing/switch/gate/state` | `train-crossing/switch/gate/command` |
| Flasher | `train-crossing/switch/flasher/state` | `train-crossing/switch/flasher/command` |
| Sensor N | `train-crossing/binary_sensor/sensor_N/state` (`ON`/`OFF`) | (none) |
| Device availability | `train-crossing/status` (`online`/`offline`) | (none) |

### 5.3 What the bridge does with the crossing today

The data flows **one way only: crossing → Rocrail.**

| ESPHome topic | Rocrail command |
|---|---|
| `train-crossing/switch/crossing/state` `ON`/`OFF` | `<sg id="Cross" cmd="red"/>` / `cmd="green"` |
| `.../sensor_0/state` | `<fb id="Sense 1" state="true|false"/>` |
| `.../sensor_1/state` | `<fb id="Sense 2" .../>` |
| `.../sensor_2/state` | `<fb id="Sense 3" .../>` |
| `.../sensor_3/state` | `<fb id="Sense 4" .../>` |

Note that the numbering is offset by one: ESPHome `sensor_0` becomes Rocrail `Sense 1`. Because the ESPHome states are retained, Rocrail receives the current crossing state every time the bridge connects.

Rocrail never controls the crossing, and the Stream Deck can neither see nor control it.

### 5.4 Possible ways to connect the crossing more fully

These are options for planning. None of them is built yet.

**A. Keep the crossing autonomous and keep reporting to Rocrail (what happens today).**
Rocrail sees the crossing's sensors as real feedback sensors, so it could use them in block or route logic, for example as occupancy or event sensors near the crossing. The sensor values Rocrail receives are already debounced. Their "clear" events arrive about 1 s late.

**B. Let the Stream Deck see the crossing and override it.**
Add these topics to the bridge (or let the Stream Deck plugin use the ESPHome topics directly):
- `rocrail_gw/status/crossing`, mirrored from `train-crossing/switch/crossing/state`, so a button can show the crossing state.
- `rocrail_gw/command/crossing`: a toggle that publishes `ON`/`OFF` to `train-crossing/switch/crossing/command`.
- Optional separate Gate and Flasher buttons, using the `gate/command` and `flasher/command` topics.

Caveat: if a train is still on a sensor, a manual `OFF` sticks until the next sensor press. A manual `ON` stays on until a sensor press-and-release starts the off timer. If a true override is wanted, add a "manual/auto" template switch in ESPHome that blocks the sensor actions.

**C. Let Rocrail drive the crossing.**
Create an output (`co`) in Rocrail, for example `CrossingCmd`, and have Rocrail actions or routes turn it on when a route that crosses the road is locked. The bridge would watch `rocrail/service/info` for `<co id="CrossingCmd" state="on|off">` and publish to `train-crossing/switch/crossing/command`. The gates would then lower *before* the train arrives, not when it reaches the sensor. The physical sensors could stay as a backup.

If B or C is built, decide which side is the master. Otherwise the `Cross` signal and the ESPHome switch can echo each other: the device's state goes to the `sg` signal, and a Rocrail output comes back to the device. Keep the signal (status) and the output (command) as separate Rocrail objects to avoid this loop.

**D. Bypass the bridge for the crossing.**
The Stream Deck plugin could subscribe and publish to the `train-crossing/...` topics directly. This is simpler, but it puts the ESPHome topic names in the Stream Deck configuration and leaves the bridge as the only place that knows the Rocrail mapping.

---

### 5.5 Sensor path in detail (today)

1. The ESPHome GPIO filters run: `delayed_on` 50 ms, `delayed_off` 1000 ms, `delayed_on_off` 100 ms.
2. ESPHome publishes `ON`/`OFF` to `train-crossing/binary_sensor/sensor_N/state`. The message is retained.
3. `trainsetMqttRelay.py` receives it: `_onMessage` → `_crossRx` → `_toRrQueue`.
4. The worker loop takes one item from the queue every 100 ms or more, and publishes `<fb id="Sense N+1" state="true|false"/>` to `rocrail/service/client`.
5. Rocrail handles this as a client-set feedback, the same as clicking the sensor in Rocview.

Consequences:
- If the relay's worker thread dies (see §6), the sensors stop reaching Rocrail without any error.
- Sensor events wait in the same queue as Stream Deck commands, so latency grows when the queue backs up.
- Rocrail is never told when the ESPHome device goes offline: `train-crossing/status` is ignored.
- When Rocrail restarts, it isn't sent the current sensor states. They are replayed (from the retained messages) only when the *relay* reconnects.

### 5.6 Cleaner ways to get the sensors into Rocrail (no Stream Deck control)

**S1. ESPHome publishes Rocrail XML directly (recommended; chosen 2026-12-21, and it includes the `Cross` signal).**
Proposed config: `esphome/train-crossing-rocrail.patch.yaml`.
Use `on_state` with `mqtt.publish` to send to `rocrail/service/client`, with payload `<fb id="Sense 1" state="true"/>`. Do not retain it.
- This removes the relay from the sensor path completely.
- Optional additions: re-publish all sensor states on `mqtt: on_connect`, and/or every N seconds. This covers Rocrail restarts.
- Optional: use separate filters for the value sent to Rocrail. For example, a shorter `delayed_off` gives Rocrail faster "clear" events, while the crossing logic keeps its long hold.
- Cost: the device then contains Rocrail object IDs, and the crossing logic stays exactly as it is now.

**S2. A small, sensor-only relay.**
Keep the ESPHome config generic and use a separate, robust service with a mapping table:
- Map each ESPHome topic to a Rocrail fb ID.
- Reconnect and re-subscribe on `on_connect`.
- Process the queue without a fixed delay between messages.
- Handle errors per message, so one bad message can't stop the service.

This is better if more ESPHome sensor nodes are coming. It is one more moving part.

**S3. A native Rocrail hardware interface** (RocNet, LocoNet-over-TCP, and similar).
The sensors would become true addressed feedbacks on a configured interface, not client-injected ones. This is the most "proper" option, but it means implementing a protocol on the ESP. It is probably not worth it for 4 sensors.

## 6. Problems and limitations found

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

### ESPHome crossing (not the bridge, but relevant)
11. **Sensor 2 and Sensor 3 are on GPIO1 and GPIO3**, which are UART0 TX and RX. The `logger:` block is enabled with the default UART, which drives GPIO1 as TX. Unless this was handled outside this YAML, sensor 2 may be unreliable. `logger: baud_rate: 0` would free those pins.
12. GPIO0, GPIO2 and GPIO15 are boot-strapping pins and are used here as LED and servo outputs. This works only if the attached hardware does not pull them the wrong way at boot.
13. `board: esp01_1m` is set, but the device uses GPIOs that an ESP-01 does not expose. It is probably an ESP-12 or Wemos board built with a 1 MB flash setting. This is harmless, but worth knowing.

---

## 7. Questions for planning the way forward

- Which Stream Deck MQTT plugin is used? Its features decide whether toggle logic must stay in the bridge or whether it can send absolute values and handle payload templates.
- Should the switch and loco lists come from Rocrail (a plan query at startup) and not be hard-coded?
- Which crossing model from §5.4 is wanted: autonomous (A), manual override (B), Rocrail-driven (C), or a combination?
- Do the `train-lights*` ESPHome nodes need the same treatment? They currently have no `mqtt:` block (Home Assistant API only), so Rocrail and the bridge cannot reach them.
