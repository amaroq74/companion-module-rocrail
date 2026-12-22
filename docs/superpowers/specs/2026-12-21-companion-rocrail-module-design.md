# Design: native Rocrail module for Bitfocus Companion

Date: 2026-12-21. Status: draft for approval.

## 1. Intent

Today the Stream Deck controls Rocrail through three hops:

```
Stream Deck → Companion (generic-mqtt) → MQTT broker → rrcntrl relay → MQTT broker → Rocrail
```

The relay (`/amaroq/hass/docker/rrcntrl/trainsetMqttRelay.py`) is fragile. Its worker thread can die without any sign, it never reconnects, its switch and loco lists are hard-coded, and it handles at most about 10 messages/s. See `docs/rrcntrl-current-state.md`.

The goal is to **remove the relay entirely**. A Companion module will talk to the Rocrail server directly:

```
Stream Deck → Companion (rocrail module) ──TCP──► Rocrail server
```

The controls must feel immediate, as Rocview does. The user may later buy an **Elgato Stream Deck +**, which has 4 dials and a touch strip, and would use **one dial per loco** for speed. Speed control therefore has to stay smooth while a dial is spun quickly.

The code will become a GitHub repo, built in this directory (`/amaroq/home/ryan/projects/rocrail_interfaces`).

## 2. Current use (from the Companion export of 2026-12-21)

- **Companion:** 5.1.4. Its only connection is `generic-mqtt` 3.0.0, pointing at broker `172.16.20.1:1883`.
- **Surface:** one 15-key Stream Deck (5×3). Column 0 of every page holds page-up, page number and page-down.
- **Page 1, "Switch Main":** toggle buttons for City Loop, Mountain Yard, Loco Yard, River Yard 1, Mountain Loop, Cement Plant, Middle Yard, River Yard 2, Crossover and Coal Mine, plus All Stop.
- **Page 2, "Switch Yard":** Main Yard 1–6, plus All Stop.
- **Page 3, "Loco Control":** four buttons each for Amtrak_298 and SP_6706 ("SPAC"): Dir toggle, Stop, Speed Up, Speed Down. Also Power On, Power Off and All Stop. SLRG_115 is not on the deck.
- **Button display:**
  - The label shows the state as text, e.g. `City\nLoop\n$(mqtt:SW_CL)` shows `Thrown`/`Closed`.
  - A colour feedback applies when a switch is `Thrown`: yellow box `0x999900`, black text.
  - A colour feedback applies when a loco's direction is `Reverse`.
  - A colour feedback applies when a loco's speed is `0`.
- **Existing bug:** the Middle Yard button uses variable `SW_MY`, the same one as Mountain Yard, so it can show Mountain Yard's state. The new module avoids this by naming variables after the Rocrail IDs.

## 3. Goals

1. **Feature parity** with everything the deck does today:
   - switch toggle and switch state
   - loco direction toggle and direction state
   - loco stop, speed up and speed down, and speed display
   - power on, power off, and emergency stop
2. **No hard-coded layout.** Switches and locos come from the Rocrail plan at connect time. A new switch or loco in Rocrail appears in Companion without code changes.
3. **Responsive speed control** for buttons now and for a rotary knob later (§7).
4. **One dial per loco.** Any Stream Deck + dial can be bound to a specific loco through the loco action options. A Stream Deck + has 4 dials, so 4 locos can be on dials at once; more are reached through Companion pages.
5. **Robust:**
   - It reconnects automatically and resynchronises its state after reconnecting.
   - Malformed or unknown messages are logged and skipped. They never stop the module.
   - Companion's connection status shows when Rocrail is unreachable.
6. **Shareable:** a clean, documented repo that can be published on GitHub. Submission to the Bitfocus module list is possible later.

## 4. Non-goals

- **The railroad crossing.** It already reports straight to Rocrail from ESPHome, and the Stream Deck must not control it.
- **Final button layout.** The user has not decided what the buttons will show. The module provides the building blocks (actions, feedbacks, variables, presets), and the layout is designed later.
- **A "selected loco" or loco-selection feature.** Each dial is bound to one loco, so nothing needs to be selected (decided 2026-12-21).
- **Rocrail automatic mode**, blocks, routes and schedules. These may be added later; the design should not prevent them.
- **An MQTT transport.** TCP only for now; see §6.
- **Retiring the relay as part of this project.** The relay is shut down in a separate migration step, after the module has been proven on the real layout (§11).

## 5. Anti-goals

These would make the project a failure even if it technically works:

- Speed lags behind the knob, or a queue of stale speed commands keeps changing the speed after the knob has stopped.
- Any track object name hard-coded in the module.
- Any need for the relay, the MQTT broker or another middleman process.
- A dropped connection that does not show in Companion and does not recover on its own.

## 6. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | Companion `generic-mqtt` talks straight to Rocrail's MQTT topics | No code to write. But Rocrail's broadcasts are XML, and generic-mqtt only extracts JSON or plain values. It also cannot remember switch or loco state, which toggles and speed steps need. | Rejected: it cannot work. |
| B | A better relay, used through generic-mqtt | Fixes the relay's bugs, but keeps an extra process and two broker hops. | Rejected: the user wants no relay. |
| C | Custom Companion module using **Rocrail's MQTT service** (`rocrail/service/info` and `rocrail/service/client`) | No relay. The module is still subject to broker and Rocrail-MQTT-service availability. Request/response, such as the plan query, is awkward over a broadcast topic. | Possible fallback. |
| **D** | **Custom Companion module using Rocrail's TCP client protocol** (the one Rocview uses) | Direct and as fast as possible. It gets the plan as a reply, and it does not depend on the broker. It needs a framing and XML layer for the protocol. | **Chosen.** |

The user agreed to D on 2026-12-21. Companion and Rocrail run on the same server, and the TCP port is reachable.

## 7. Behaviour

### 7.1 Connection

- **Config fields:**
  - host (default `127.0.0.1`) and port (default `8051`)
  - speed step for buttons (default 5)
  - speed step per knob detent (default 2)
- **On connect:**
  1. Request the plan.
  2. Build the switch and loco lists, and the initial state of power, each switch's position, and each loco's speed and direction.
  3. Create the variables.
  4. Update the action, feedback and preset definitions.
  5. Set Companion status to OK.
- **On disconnect or error:**
  - Set the status to show the problem.
  - Reconnect with backoff. Builder chooses the timing; it should retry within a few seconds.
  - Request the plan again after every reconnect.
- **Keep-alive:** a dead connection must be detected. A half-open TCP socket must not leave the module showing OK for long. Builder chooses the mechanism.

### 7.2 State model

The module keeps the authoritative state, which is a copy of what Rocrail has reported:

- **power:** on/off
- **switches:** id → `straight` / `turnout`
- **locos:** id → `{ V, dir, Vmax/V_mode if available }`

Every Rocrail broadcast (`state`, `sw`, `lc`) updates this model, then the variables and feedbacks. Broadcasts caused by Rocview, Rocrail automation or other clients show up the same way.

### 7.3 Actions

All actions send **absolute** commands, computed from the state model. The relay's blind toggles caused problems at startup.

- **Power:** on (`sys go`), off (`sys stop`), toggle, emergency stop (`sys ebreak`).
- **Switch:** toggle, set straight, set turnout. Options: the switch, as a dropdown filled from the plan.
- **Loco** (option: which loco, as a dropdown filled from the plan):
  - set speed to N
  - speed up or down by a step (button step by default, can be overridden per action)
  - stop
  - direction toggle, forward, reverse
  - function N on/off/toggle (F0 headlight, horn, and so on)

  The loco functions are not on the deck today, but are cheap to add. This is my call; drop it if not wanted.
- **Dial (Stream Deck +), one per loco:**
  - Rotate right: speed up that dial's loco by the knob step.
  - Rotate left: speed down.
  - Press: stop the loco. This is my call.
  - Tap on the touch strip above the dial: toggle direction. This is my call, and only if Companion 5.1.4 exposes the touch strip as a press. The builder verifies this.

  These are ordinary loco actions placed on the dial's rotate and press steps. The module needs no device-specific code.

Speed clamps between 0 and the loco's maximum. Turning below 0 does **not** reverse the direction; this matches today's behaviour.

### 7.4 Responsiveness rules

1. **Optimistic local update.** When an action changes a loco's speed, the module updates its own state and the variables immediately, then sends the command. The display does not wait for Rocrail.
2. **Coalescing, latest value wins.** There is at most one speed command per loco every 50 ms (configurable).
   - The first change goes out immediately.
   - Changes during the interval only overwrite the pending value.
   - When the interval ends, the module sends the pending value, if there is one.

   A fast spin of the knob therefore never builds up a queue, and the final position is always sent.
3. **Echo suppression.** For a short window after a local speed change (default 300 ms), incoming `lc` broadcasts for that loco do not overwrite the local speed. This stops the displayed speed jumping back while the knob is still turning. Direction and other fields still update.
4. **No artificial delays** anywhere in the send path. Commands are written to the socket immediately, apart from rule 2.

**Target:** a button press reaches Rocrail in well under 50 ms on the same host. Releasing the knob leaves the loco at the exact last displayed speed.

### 7.5 Variables

Variable names are built from sanitized Rocrail IDs. Spaces and punctuation become `_`, so `Main Yard 1` becomes `sw_Main_Yard_1`. If two IDs sanitize to the same name, the module adds a numeric suffix.

- `connected`, `power` (`on`/`off`)
- `sw_<id>`: `Thrown` / `Closed`. These are the words the deck shows today.
- `lc_<id>_speed`, `lc_<id>_dir` (`Forward`/`Reverse`)

### 7.6 Feedbacks (boolean, with default styles)

- Connected to Rocrail.
- Power is on.
- Switch is thrown. Default style matches today: yellow `0x999900` box, black text.
- Loco is reversed.
- Loco is stopped.

### 7.7 Presets

Presets are generated from the plan:

- one button per switch (toggle, with the label and thrown feedback)
- a loco group per loco: Dir, Stop, Up, Down
- the power buttons and All Stop
- a dial preset per loco: rotate for speed, press to stop, with the loco's display

Building the final pages stays with the user (§4).

**The module is generic.** Nothing in it is specific to this layout. Every switch, loco, label and preset comes from the plan of whichever Rocrail server it connects to. The styles in this document are only preset defaults, and each button can be restyled in Companion.

**Suggested default look** (my proposal; revise later):
- **Switch:** the label is the switch name with its state underneath. Closed shows a dark grey background; Thrown shows the yellow `0x999900` background with black text, as today.
- **Loco:** the label is the loco name, the speed and an arrow for the direction (▲/▼). Stopped shows red, moving shows green.
- **Power / All Stop:** green when power is on, dark red when it is off. All Stop is always bright red.
- **Dial screen strip (Stream Deck +):** the segment above each dial shows that loco's name, its speed as a number and bar, and a direction arrow.

## 8. Rocrail protocol facts the builder must verify

These are believed correct, but **must be checked** against Rocrail documentation or source (wiki.rocrail.net, or the `rocs`/`rocrail` sources) and a live server before coding against them:

- **Port:** the client TCP port defaults to 8051. It is set in the Rocrail server's `rocrail.ini`.
- **Framing:** each message is believed to be an `<xmlh><xml size="N" name="<tag>"/></xmlh>` header followed by an N-byte XML body. This applies in both directions.
- **Plan:** a plan request (e.g. `<model cmd="plan"/>`) returns a `<plan>` element. It contains `<lclist>`, `<swlist>` and the server state, carrying current `V`, `dir`, switch `state` and power.
- **Commands the relay already uses successfully over MQTT** (the same XML should work over TCP):
  - `<sys cmd="go|stop|ebreak"/>`
  - `<sw id=".." cmd="straight|turnout"/>`
  - `<lc id=".." V="n"/>`
  - `<lc id=".." dir="true|false"/>`
- **Loco speed units:** a loco's `V` may be a percentage or km/h, depending on its `V_mode`/`V_max` settings. The step and clamp logic must respect this. Today's relay assumes 0–100.
- **Loco functions:** confirm the attribute form, e.g. `<fn id=".." fnchanged="N" f0="true"/>` or the `lc` form.

## 9. Tech constraints

- **Code:** TypeScript, using the official Companion module SDK (`@companion-module/base`). Scaffold it from Bitfocus's TypeScript module template. Use the SDK and Node versions that **Companion 5.1.4** supports; the builder confirms them.
- **Rocrail server:** runs on the same host as Companion, with its TCP client port reachable. The builder finds the workspace (`rocrail.ini` / `plan.xml`) or asks the user for it during the first live-server session.
- **Companion install:** Companion 5.1.4 is installed natively, from the Arch `companion` package, on host `office`. It runs as the desktop launcher under user `ryan`, with its config in `~/.config/companion`. It does not run in Docker, so `127.0.0.1` reaches services on the same host.
- **Install:** load the module into Companion as a developer/custom module. Companion has a modules-path setting for this. Packaging for the official module list is out of scope.
- **Dependencies:** keep them minimal. An XML parser library is fine; the builder chooses it.

## 10. Testing

- **Unit tests:**
  - message framing, including split and merged TCP chunks
  - XML parsing into state, including malformed input
  - speed step and clamp
  - coalescing and echo-suppression timing (with fake timers)
  - variable name sanitizing
- **Integration tests:** a small fake Rocrail TCP server. It answers the plan request with a fixture taken from the real layout and records the commands it receives.
- **Live server, layout powered off** (decided 2026-12-21): protocol checks (§8), capturing the plan fixture, and early integration runs connect to the real Rocrail server **with the train set and command station powered off**, so no command moves anything. The user is present for these sessions. No separate test copy of Rocrail is set up.
- **Manual acceptance on the real layout, powered on:**
  - every current deck function works
  - spinning a dial (once a Stream Deck + exists), or hammering Up, never lags
  - restarting Rocrail recovers on its own
  - a switch thrown in Rocview updates the deck

## 11. Migration (after acceptance)

1. Install the module next to the existing `generic-mqtt` connection. Both can run at the same time without conflict.
2. Rebuild pages 1–3 with the new actions and presets.
3. Run for a while. Then delete the `generic-mqtt` connection, remove the `rrcntrl` service from `/amaroq/hass/docker/docker-compose.yml`, and archive the relay code.

## 12. Repository

- This directory becomes the git repo `companion-module-rocrail`. It follows the Companion module template layout (`companion/manifest.json`, `src/`, `package.json`). The planning notes stay under `docs/`.
- **License:** MIT, as with most Companion modules. This is my call.
- Whether the GitHub repo is public or private is decided when it is pushed.

## 13. Left to the builder

- the XML parser library, file structure and build tooling (follow the template)
- reconnect backoff timing and the keep-alive mechanism
- the exact preset styling beyond the defaults above
- how loco speed units are presented, once §8 confirms how `V` works
