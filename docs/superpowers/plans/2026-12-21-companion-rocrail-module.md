# Companion Rocrail Module: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `companion-module-rocrail`, a Bitfocus Companion connection module that controls a Rocrail server directly over its TCP client protocol. It replaces the `rrcntrl` relay and the `generic-mqtt` connection.

**Architecture:**
- A pure-TypeScript core, unit-tested without Companion: frame codec, XML message parser and builder, layout state model, speed controller, and variable-ID mapping.
- A thin TCP client handles reconnects.
- A Companion `InstanceBase` subclass wires the core to actions, feedbacks, variables and presets, all generated from the Rocrail plan at connect time.

**Tech Stack:**
- TypeScript, Node 22
- `@companion-module/base` ~2.2.2 and `@companion-module/tools`
- `fast-xml-parser`
- `vitest`

**Spec:** `docs/superpowers/specs/2026-12-21-companion-rocrail-module-design.md`. Read it first; section numbers below (§) refer to it.

## Global Constraints

- **Companion 5.1.4** accepts module-base `1.0–1.15` and `2.0–2.2` only. Pin `@companion-module/base` to `~2.2.2`. Never use 2.3+.
- **Manifest runtime:** `"type": "node22"`, `"api": "nodejs-ipc"`. The module class is the **default export** of the entry file, and upgrade scripts are exported as `UpgradeScripts`. `runEntrypoint` no longer exists in 2.x.
- **Manifest IDs:** module id `rocrail`, manufacturer `Rocrail`, product `Rocrail`. License MIT.
- **Track object names:** none hard-coded anywhere in `src/`. Every switch and loco comes from the plan (§3.2, §5).
- **Commands are absolute:** no blind toggles. Each toggle is computed from the state model (§7.3).
- **Speed:** clamps to `[0, Vmax]` and never reverses direction (§7.3). Button step default `5`, dial step default `2`, coalesce interval `50 ms`, echo suppression `300 ms` (§7.1, §7.4).
- **Variable text:** `Thrown`/`Closed`, `Forward`/`Reverse`, `on`/`off` (§7.5).
- **Thrown default style:** background `0x999900`, text `0x000000` (§7.6).
- **Live server safety:** any run against the real Rocrail server before Task 9 happens **with the train set and command station powered off and the user present** (§10).
- **Dependencies:** `fast-xml-parser` is the only runtime dependency besides module-base.

## Review Focus

1. **Rocrail restarts or the TCP link drops mid-session.** Status goes to error within seconds. The client reconnects, requests the plan again and refreshes everything. Actions pressed while disconnected are dropped with a log line, not queued and replayed later. Tests: Task 6 `reconnects after server closes`; Task 7 `drops commands while disconnected`.
2. **IDs with XML-special or non-ASCII characters** (`&`, `"`, `<`, `ü`). Commands must be escaped, and frame `size` counts **bytes**, not characters. Tests: Task 2 `size counts utf-8 bytes`; Task 3 `escapes ids in commands`.
3. **Speed pressed before Rocrail has reported a loco's V, or for an `lc` broadcast without `V`.** V is treated as 0 and nothing crashes; this was the relay's crash bug. Tests: Task 4 `lc without V keeps previous V`; Task 5 `step on unknown V starts from 0`.
4. **An action that references a loco or switch missing from the current plan** (renamed or deleted in Rocrail, or a saved button from an older plan). It does nothing and logs a warning. Test: Task 7 `unknown id is a logged no-op`.
5. **Changes made in Rocview or by Rocrail automation while the deck is idle.** They show on the deck from the very next broadcast. Echo suppression only hides them within 300 ms of a local speed change on *that* loco. Test: Task 5 `remote V accepted after suppression window`.

---

## File Structure

```
package.json, tsconfig.json, vitest.config.ts, .gitignore, LICENSE, README.md
companion/manifest.json        module manifest (runtime node22)
companion/HELP.md              user help shown in Companion
src/main.ts                    RocrailInstance (default export) + UpgradeScripts
src/config.ts                  ModuleConfig type + getConfigFields()
src/protocol/frame.ts          encodeFrame(), FrameDecoder
src/protocol/messages.ts       parseMessage() -> RocrailEvent[], command builders
src/state.ts                   LayoutState
src/speed.ts                   SpeedController (step/clamp/coalesce/echo)
src/ids.ts                     buildVarIds()
src/client.ts                  RocrailClient (TCP, reconnect, keep-alive)
src/actions.ts                 buildActions(ctx)
src/feedbacks.ts               buildFeedbacks(ctx)
src/variables.ts               buildVariableDefinitions(), buildVariableValues()
src/presets.ts                 buildPresets(state, ids)
tools/probe.ts                 live protocol capture tool (Task 1)
tests/*.test.ts                unit + integration tests
tests/fake-rocrail.ts          fake Rocrail TCP server for tests
tests/fixtures/plan.xml        plan captured from the real server (Task 1)
docs/protocol-notes.md         verified protocol facts (Task 1)
```

---

### Task 0: Repository and scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `LICENSE`, `README.md`, `companion/manifest.json`, `companion/HELP.md`, `src/main.ts`
- Test: `tests/smoke.test.ts`

**Interfaces:**
- Produces: `npm run build` (output via `companion-module-build`), `npm test` (vitest), `npm run dev-pack` (builds a folder that Companion's developer-modules path can load).

- [ ] **Step 1:** `git init` in `/amaroq/home/ryan/projects/rocrail_interfaces`. Make the first commit with only the existing `docs/` and `esphome/` contents: `git add docs esphome && git commit -m "planning docs"`.
- [ ] **Step 2:** Copy the build setup from `https://github.com/bitfocus/companion-module-template-ts`: package.json scripts, tsconfig, and the manifest shape. Then set these:
  - `@companion-module/base` to `~2.2.2`
  - `@companion-module/tools` to the latest release that supports base 2.2
  - `fast-xml-parser` and `vitest` as dependencies
  - `"engines": {"node": "^22.20"}`
  - manifest `runtime.type` `node22` and `runtime.apiVersion` `2.2.0`
  - `src/main.ts` exports a default class with empty `init`, `destroy`, `configUpdated` and `getConfigFields` methods
- [ ] **Step 3:** Write `tests/smoke.test.ts`: it `imports default export from src/main.ts` and checks `expect(typeof Mod).toBe('function')`.
- [ ] **Step 4:** Run `npm install && npm test && npm run build`. Expected: the tests pass and the build writes a package with no errors. Check that `companion/manifest.json` passes validation; the build tool validates it against the schema.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "scaffold companion module"`.

---

### Task 1: Live protocol capture (user present, layout powered OFF)

This task settles the §8 facts before any protocol code is written. **Stop and ask the user to be present and to confirm the train set and command station are off.** Also ask for the Rocrail server's host and port: Rocrail is not running on `office`, and `127.0.0.1:8051` refused the connection on 2026-12-21.

**Files:**
- Create: `tools/probe.ts`, `docs/protocol-notes.md`, `tests/fixtures/plan.xml`, `tests/fixtures/broadcasts.txt`

**Interfaces:**
- Produces: `docs/protocol-notes.md`. Tasks 2–6 treat it as ground truth wherever it differs from the assumptions written in this plan.

- [ ] **Step 1:** Write `tools/probe.ts`, run with `npx tsx tools/probe.ts <host> <port> <outfile>`.
  - It opens a TCP socket and appends every received byte, raw, to `<outfile>`.
  - It sends the plan request framed as `<xmlh><xml size="N" name="model"/></xmlh><model cmd="plan"/>`, where N is the UTF-8 byte length of the body.
  - It reads extra framed commands from stdin lines and sends them the same way.
- [ ] **Step 2:** With the user, run the probe and capture the reply. Record in `docs/protocol-notes.md`:
  1. Exact framing in both directions: is there an `<?xml …?>` prolog, does `size` count bytes, is there a separator between frames?
  2. The root element of the plan reply, and where these live: `lclist`/`lc` with `V`, `dir`, `V_max`, `V_mode`; `swlist`/`sw` with `state`; and power state.
- [ ] **Step 3:** Still with power off, send each of these and record the broadcasts that come back. Use a loco and a switch the user picks.
  - `<sys cmd="go"/>`, then `<sys cmd="stop"/>`
  - `<sw id="X" cmd="turnout"/>`, then `cmd="straight"`
  - `<lc id="L" V="10" dir="true"/>`, then `V="0"`
  - a function command: try `<fn id="L" fnchanged="0" f0="true"/>` first, then the `lc` attribute form if that has no effect

  If `sys go` would power the layout, skip it, because the command station is off anyway. Record whether Rocrail rejects commands while the command station is offline. Ask the user before sending each one.
- [ ] **Step 4:** Find a cheap request that always gets a reply, for the keep-alive. Candidates: a repeated plan request, or the `sys` query the notes reveal. Record it, or record "none: use socket keep-alive + reconnect on write error".
- [ ] **Step 5:** Save the plan reply body as `tests/fixtures/plan.xml` and a few `lc`/`sw`/`state` broadcasts as `tests/fixtures/broadcasts.txt`, one framed body per line. Commit: `git add tools docs/protocol-notes.md tests/fixtures && git commit -m "capture rocrail protocol facts"`.

---

### Task 2: Frame codec

**Files:**
- Create: `src/protocol/frame.ts`
- Test: `tests/frame.test.ts`

**Interfaces:**
- Produces:
  - `encodeFrame(body: string, name: string): Buffer`
  - `class FrameDecoder { push(chunk: Buffer): string[] }`, which returns the complete bodies, as strings, that this chunk completes

Follow the framing recorded in `docs/protocol-notes.md`. The expected form is `<xmlh><xml size="N" name="T"/></xmlh>` + body, with N counted in UTF-8 bytes. The decoder skips an optional `<?xml …?>` prolog and any whitespace before a header.

- [ ] **Step 1: Write the failing tests.**
  - `encodes header with byte size`: `encodeFrame('<sys cmd="go"/>','sys').toString()` equals `'<xmlh><xml size="15" name="sys"/></xmlh><sys cmd="go"/>'`.
  - `size counts utf-8 bytes`: for a body containing `ü`, `size` equals `Buffer.byteLength(body)`.
  - `decodes one frame`, `decodes frame split across 3 chunks`, `decodes two frames in one chunk`, `skips xml prolog`.
  - `resyncs after garbage`: given `'junk' + validFrame`, it returns exactly `[body]`.
  - `split inside multibyte char`: a frame cut in the middle of `ü` is still decoded correctly.
- [ ] **Step 2:** Run `npx vitest run tests/frame.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `src/protocol/frame.ts`. Keep a `Buffer` accumulator, find the header with a regex on the buffer's latin1 view, and slice the body by byte count.
- [ ] **Step 4:** Run `npx vitest run tests/frame.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit: `git commit -am "frame codec"`. Include the new files with `git add src/protocol tests/frame.test.ts`.

---

### Task 3: Message parser and command builders

**Files:**
- Create: `src/protocol/messages.ts`
- Test: `tests/messages.test.ts`

**Interfaces:**
- Produces:

```ts
export type SwitchPos = 'straight' | 'turnout'
export interface LocoInfo { id: string; V?: number; forward?: boolean; Vmax?: number; Vmode?: 'percent' | 'kmh' }
export type RocrailEvent =
  | { kind: 'plan'; power?: boolean; switches: { id: string; pos?: SwitchPos }[]; locos: LocoInfo[] }
  | { kind: 'power'; on: boolean }
  | { kind: 'switch'; id: string; pos: SwitchPos }
  | { kind: 'loco'; loco: LocoInfo }
export function parseMessage(xml: string): RocrailEvent[]   // never throws; [] for malformed/unknown
export const cmd: {
  planRequest(): string
  power(on: boolean): string        // <sys cmd="go|stop"/>
  emergencyStop(): string           // <sys cmd="ebreak"/>
  switch(id: string, pos: SwitchPos): string
  locoSpeed(id: string, V: number): string
  locoDirection(id: string, forward: boolean): string
  locoFunction(id: string, fn: number, on: boolean): string
}
```

Every builder escapes attribute values (`& < > "`). Each builder returns the body only; the client frames it. Use the attribute names and the function form recorded in `docs/protocol-notes.md`.

- [ ] **Step 1: Write the failing tests.**
  - `parses plan fixture`: run it on `tests/fixtures/plan.xml`. The result has `kind:'plan'`, includes the switch `City Loop` and the locos `Amtrak_298`, `SP_6706` and `SLRG_115`, and every loco has a numeric `V`.
  - `parses sw broadcast`: `<sw id="Crossover" state="turnout"/>` gives `[{kind:'switch',id:'Crossover',pos:'turnout'}]`.
  - `sw without state ignored`: the result is `[]`.
  - `parses lc broadcast`: `dir="false" V="12"` gives `forward:false, V:12`.
  - `lc without V`: the result has `V` undefined.
  - `parses power`: `<state power="true"/>` gives `{kind:'power',on:true}`.
  - `malformed returns empty`: `parseMessage('<lc id=')` equals `[]` and does not throw.
  - `unknown tag returns empty`.
  - `escapes ids in commands`: `cmd.switch('A&"B','turnout')` contains `id="A&amp;&quot;B"`.
  - One test per builder, each asserting the exact string from `docs/protocol-notes.md`.
- [ ] **Step 2:** Run `npx vitest run tests/messages.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement with `fast-xml-parser`. Set `ignoreAttributes:false` and `attributeNamePrefix:''`, and parse booleans from `"true"`/`"false"`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `git add src/protocol/messages.ts tests/messages.test.ts && git commit -m "rocrail message parser and builders"`.

---

### Task 4: Layout state

**Files:**
- Create: `src/state.ts`
- Test: `tests/state.test.ts`

**Interfaces:**
- Consumes: `RocrailEvent`, `LocoInfo`, `SwitchPos` (Task 3).
- Produces:

```ts
export interface LocoState { id: string; V: number; forward: boolean; Vmax: number }
export interface Change { power?: true; switches: string[]; locos: string[]; planReplaced?: true }
export class LayoutState {
  power: boolean
  apply(ev: RocrailEvent): Change
  switchIds(): string[]; locoIds(): string[]           // plan order
  switchPos(id: string): SwitchPos | undefined
  loco(id: string): LocoState | undefined
  setLocalSpeed(id: string, V: number): void           // used by SpeedController's optimistic update
}
```

Rules:
- `Vmax` is the plan's `V_max` when `Vmode` is `kmh`, otherwise `100`. If `V_max` is missing, use `100`.
- A `plan` event replaces everything and sets `planReplaced`.
- A broadcast for an ID that is not in the plan is still stored; Rocrail may know objects added since.
- A missing `V` or `dir` in an `lc` event keeps the previous value. A new loco starts at `V:0, forward:true`.

- [ ] **Step 1: Write the failing tests.**
  - `plan populates state`
  - `switch event updates pos and reports change`
  - `lc without V keeps previous V`
  - `new loco defaults V 0 forward`
  - `kmh loco uses V_max as Vmax`
  - `percent loco Vmax 100`
  - `plan replaces stale ids`
- [ ] **Step 2:** Run `npx vitest run tests/state.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/state.ts`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `git add src/state.ts tests/state.test.ts && git commit -m "layout state"`.

---

### Task 5: Speed controller

**Files:**
- Create: `src/speed.ts`
- Test: `tests/speed.test.ts`

**Interfaces:**
- Consumes: `LayoutState` (Task 4).
- Produces:

```ts
export interface SpeedOptions { coalesceMs: number /*50*/; echoMs: number /*300*/; now?: () => number }
export class SpeedController {
  constructor(state: LayoutState, send: (locoId: string, V: number) => void, opts: SpeedOptions)
  set(locoId: string, V: number): void      // clamp, optimistic state.setLocalSpeed, coalesced send
  step(locoId: string, delta: number): void // set(current + delta)
  acceptRemoteSpeed(locoId: string): boolean // false within echoMs of last local set on that loco
  cancelAll(): void                         // clear pending timers (disconnect/destroy)
}
```

Coalescing works per loco, and the latest value wins:
- If no interval is running, send immediately and start a `coalesceMs` timer.
- While the timer runs, only store the pending value.
- When the timer fires, send the pending value if there is one and it differs from the last sent value, then restart the timer.
- If nothing is pending, let the interval end.

- [ ] **Step 1: Write the failing tests,** using `vi.useFakeTimers()`.
  - `first change sends immediately`
  - `20 steps within 40ms send at most 2 commands and last equals final value`: start at 0 and do `step(+2)` ×20. The sends are `[2, 40]`, and `state.loco().V` is `40` immediately.
  - `clamps at Vmax and 0`
  - `step below zero stays 0 and never touches direction`
  - `step on unknown V starts from 0`
  - `remote V suppressed within 300ms`: `acceptRemoteSpeed` is false at +299 ms.
  - `remote V accepted after suppression window`: true at +301 ms, and true for a different loco at +1 ms.
  - `cancelAll stops pending send`
- [ ] **Step 2:** Run `npx vitest run tests/speed.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/speed.ts`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `git add src/speed.ts tests/speed.test.ts && git commit -m "speed controller with coalescing"`.

---

### Task 6: TCP client

**Files:**
- Create: `src/client.ts`, `tests/fake-rocrail.ts`
- Test: `tests/client.test.ts`

**Interfaces:**
- Consumes: `encodeFrame`, `FrameDecoder` (Task 2), `parseMessage`, `cmd.planRequest` (Task 3).
- Produces:

```ts
export type ClientStatus = 'connecting' | 'ok' | 'disconnected'
export class RocrailClient extends EventEmitter {
  // events: 'status' (s: ClientStatus, msg?: string), 'event' (ev: RocrailEvent), 'log' (level, msg)
  constructor(opts: { host: string; port: number; keepAliveMs?: number })
  start(): void; stop(): Promise<void>
  send(body: string): boolean   // false (and nothing queued) when not connected
  get connected(): boolean
}
// tests/fake-rocrail.ts
export async function startFakeRocrail(planXml: string): Promise<{ port: number; received: string[]; broadcast(body: string): void; dropClients(): void; close(): Promise<void> }>
```

Behaviour:
- On connect, send `cmd.planRequest()`. The status becomes `ok` only once the plan reply arrives.
- Reconnect backoff is 1 s, 2 s, 4 s, then 5 s maximum, and resets on success.
- Keep-alive follows `docs/protocol-notes.md` Step 4. If no request is suitable, use `socket.setKeepAlive(true, 5000)` and treat 15 s of silence after a sent keep-alive as a dead link.
- Errors from the decoder or parser are logged and never thrown.
- Malformed frames are skipped.

- [ ] **Step 1: Write the failing tests** against `startFakeRocrail(fixture)`.
  - `requests plan on connect and reports ok`
  - `emits switch event from broadcast`
  - `send returns false while disconnected`
  - `reconnects after server closes`: after `dropClients()`, status goes to `disconnected`, then back to `ok`, and the plan is requested a second time.
  - `survives malformed broadcast`: send `<lc id=`, then a valid `sw`; the `sw` event is still emitted.
- [ ] **Step 2:** Run `npx vitest run tests/client.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/client.ts` and `tests/fake-rocrail.ts`. The fake server uses `net.createServer` and the same frame codec, and answers the plan request with the fixture.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `git add src/client.ts tests/fake-rocrail.ts tests/client.test.ts && git commit -m "rocrail tcp client with reconnect"`.

---

### Task 7: Companion instance, config, variables, actions, feedbacks

**Files:**
- Create: `src/config.ts`, `src/ids.ts`, `src/variables.ts`, `src/actions.ts`, `src/feedbacks.ts`
- Modify: `src/main.ts`
- Test: `tests/ids.test.ts`, `tests/actions.test.ts`, `tests/feedbacks.test.ts`, `tests/variables.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 3–6.
- Produces:

```ts
// config.ts
export interface ModuleConfig { host: string /*'127.0.0.1'*/; port: number /*8051*/; buttonStep: number /*5*/; dialStep: number /*2*/ }
// ids.ts
export function buildVarIds(ids: string[]): Map<string, string> // 'Main Yard 1' -> 'Main_Yard_1'; [^A-Za-z0-9_] -> '_'; collisions get '_2', '_3' in plan order
// shared context passed to builders
export interface Ctx { state: LayoutState; speed: SpeedController; client: RocrailClient; config: ModuleConfig; log(level: 'warn'|'info'|'debug', msg: string): void }
export function buildActions(ctx: Ctx): CompanionActionDefinitions
export function buildFeedbacks(ctx: Ctx): CompanionFeedbackDefinitions
export function buildVariableDefinitions(state: LayoutState, sw: Map<string,string>, lc: Map<string,string>): CompanionVariableDefinitions
export function buildVariableValues(state: LayoutState, sw: Map<string,string>, lc: Map<string,string>, connected: boolean): CompanionVariableValues
```

**Action IDs** (option `id` is a dropdown filled from `state.switchIds()`/`locoIds()`; `step` defaults to the config value):
- Power: `power_on`, `power_off`, `power_toggle`, `emergency_stop`
- Switch: `switch_toggle`, `switch_straight`, `switch_turnout`
- Loco: `loco_speed_set` (`V`), `loco_speed_up` / `loco_speed_down` (`step`), `loco_stop`, `loco_dir_toggle`, `loco_forward`, `loco_reverse`, `loco_function` (`fn` 0–28, `mode` on/off/toggle)
- Dial: `loco_dial_up` / `loco_dial_down`, using `dialStep`

Every action does a no-op plus a `warn` log when the ID is not in the state, or when `client.connected` is false.

**Feedback IDs** (boolean): `connected`, `power_on`, `switch_thrown` (default style bg `0x999900`, text `0x000000`), `loco_reversed`, `loco_stopped`.

**Variables** (§7.5): `connected`, `power`, `sw_<varid>` (`Thrown`/`Closed`), `lc_<varid>_speed`, `lc_<varid>_dir`.

**Wiring in `main.ts`:**
- On `init`/`configUpdated`: (re)create the client and call `start()`.
- On `status`: call `updateStatus(ok → InstanceStatus.Ok, connecting → Connecting, disconnected → ConnectionFailure)`.
- On each `event`:
  1. If it is a `loco` event and `!speed.acceptRemoteSpeed(id)`, drop its `V` before applying.
  2. Call `state.apply()`.
  3. On `planReplaced`, rebuild the ID maps and call `setActionDefinitions`, `setFeedbackDefinitions`, `setVariableDefinitions` and `setPresetDefinitions` (Task 8).
  4. Then `setVariableValues` and `checkFeedbacks` for the changed kinds.
- `speed.cancelAll()` runs on disconnect and on destroy.

- [ ] **Step 1: Write the failing tests.** Build a `Ctx` from a fixture-loaded `LayoutState`, a real `SpeedController`, and a stub client whose `send` records bodies and whose `connected` can be toggled.
  - `buildVarIds handles spaces and collisions`: `['Main Yard 1','Main_Yard_1']` maps to `['Main_Yard_1','Main_Yard_1_2']`.
  - `switch_toggle sends turnout when straight and straight when turnout`
  - `loco_dir_toggle sends absolute direction`
  - `loco_speed_up uses buttonStep 5`
  - `loco_dial_up uses dialStep 2`
  - `power_toggle sends stop when on`
  - `drops commands while disconnected`: nothing is sent and a warn is logged.
  - `unknown id is a logged no-op`
  - `switch_thrown feedback true for turnout`
  - `loco_stopped true at V 0`
  - `variables show Thrown/Closed and Forward/Reverse`
  - `Middle Yard and Mountain Yard get distinct variables`
- [ ] **Step 2:** Run `npx vitest run tests/ids.test.ts tests/actions.test.ts tests/feedbacks.test.ts tests/variables.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the five files and the `main.ts` wiring. Take the exact definition shapes from the `@companion-module/base` 2.2 typings: `dropdown` options, `type: 'boolean'` feedbacks with `defaultStyle`.
- [ ] **Step 4:** Run `npm test && npm run build`. Expected: all tests PASS and the build succeeds.
- [ ] **Step 5:** Commit: `git add src tests && git commit -m "companion actions, feedbacks, variables"`.

---

### Task 8: Presets with the default look

**Files:**
- Create: `src/presets.ts`
- Modify: `src/main.ts` (call `setPresetDefinitions` on `planReplaced`)
- Test: `tests/presets.test.ts`

**Interfaces:**
- Consumes: `LayoutState`, ID maps (Task 7).
- Produces: `buildPresets(state: LayoutState, sw: Map<string,string>, lc: Map<string,string>): { structure: CompanionPresetSection[]; presets: CompanionPresetDefinitions }`

**Sections:** `Power`, `Switches`, `Locos`, `Dials (Stream Deck +)`.

**Presets and default look (§7.7):**
- **Switch button:** text `<name>\n$(rocrail:sw_<varid>)`, bg `0x333333`, white text, action `switch_toggle`, feedback `switch_thrown`.
- **Loco buttons:** Dir, Stop, Up, Down.
  - Stop shows `$(rocrail:lc_<varid>_speed)`, with bg green `0x006600` by default, and `loco_stopped` → red `0x990000`.
  - Dir shows `$(rocrail:lc_<varid>_dir)`, and `loco_reversed` → amber.
- **Power:** On, Off, Toggle (`power_on` feedback → green `0x006600`, otherwise dark red `0x660000`) and All Stop (bright red `0xFF0000`, white text).
- **Dial per loco:** an encoder preset (rotary actions enabled). Rotate right → `loco_dial_up`, rotate left → `loco_dial_down`, press → `loco_stop`. Text `<name>\n$(rocrail:lc_<varid>_speed) $(rocrail:lc_<varid>_dir)`.
- **Touch-strip tap:** if the 2.2 typings show the Stream Deck + touch strip as a separate press step, map it to `loco_dir_toggle`. If not, leave it out and note it in `companion/HELP.md`.

- [ ] **Step 1: Write the failing tests.**
  - `one switch preset per switch in plan order`
  - `switch preset uses switch_thrown feedback with 0x999900`
  - `one dial preset per loco with rotate actions`
  - `no preset references an id absent from the plan`
- [ ] **Step 2:** Run `npx vitest run tests/presets.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/presets.ts` and hook it into `main.ts`.
- [ ] **Step 4:** Run `npm test && npm run build`. Expected: PASS.
- [ ] **Step 5:** Commit: `git add src tests && git commit -m "generated presets with default look"`.

---

### Task 9: Install in Companion and accept on the real layout (user present)

**Files:**
- Modify: `companion/HELP.md`, `README.md`

- [ ] **Step 1:** Write `companion/HELP.md`, covering config fields, the action list, variable names and the dial setup. Write `README.md`, covering what the module is, how to build it, and how to load it with Companion's developer modules path.
- [ ] **Step 2:** Run `npm run build`. In Companion 5.1.4 on `office`, set Settings → Developer → modules path to the build output, as the template README describes. Add a **Rocrail** connection with the host and port from Task 1. Expected: the connection shows OK, and the variables list shows `sw_City_Loop` and the others.
- [ ] **Step 3 (power still OFF):** Put presets on a spare page, for example page 4. The user throws a switch in Rocview, and the deck button changes within about 1 s. Press the deck toggle, and Rocview shows the change.
- [ ] **Step 4 (power ON, user driving):** Run the §10 acceptance list:
  1. every current deck function works
  2. hammering Up does not lag, and the loco ends at the displayed speed
  3. restarting the Rocrail server: the status goes red, then recovers on its own and shows the correct state
- [ ] **Step 5:** Commit: `git add -A && git commit -m "help, readme, accepted on layout"`. Tell the user the §11 migration (rebuilding pages 1–3, removing `generic-mqtt` and `rrcntrl`) is ready to do when they choose. It is not part of this plan.
