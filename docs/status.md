# Project status (2026-12-22)

**Live testing done:** the user tested v0.1.0 on garage and reports it works well.

## Where things stand

- **v0.1.0 is released:** https://github.com/amaroq74/companion-module-rocrail/releases/tag/v0.1.0
  - It has `rocrail-0.1.0.tgz` attached. That file is built by `.github/workflows/release.yaml`.
- **Branches:** `main` holds everything. The `companion-rocrail-module` branch has been merged and deleted.
- **CI:** `.github/workflows/ci.yaml` runs on every push: type-check, 92 tests, package build.
- **Hosts:** Rocrail and Companion 5.1.4 run on `garage.amaroq.net`. The Rocrail client port is 8051.
- **Railroad crossing:** it reports to Rocrail directly from ESPHome (`/amaroq/hass/esphome/train-crossing.yaml`). It is not part of this repo.
- **Old relay:** `rrcntrl` was removed from `aliska` on 2026-12-21. The generic-mqtt Companion connection is still configured but dead; it can be deleted.

## Live testing (passed 2026-12-22)

Done per `docs/live-test-checklist.md`:
- **A.** Command checks with the train set powered off.
- **B.** Install the release `.tgz` in Companion on garage.
- **C.** Acceptance with power on.

### Debug tools

- `tools/probe.ts`: a raw Rocrail TCP capture tool. Run it with `npx tsx tools/probe.ts <host>`.
- `docs/protocol-notes.md`: protocol facts checked against the live server. Don't send `<model cmd="plan"/>`, because the server closes the connection.
- `tests/fake-rocrail.ts`: a fake server, so you can reproduce a bug in a test before fixing it.
- **Releasing a fix:** commit to `main`, publish a GitHub release (for example `v0.1.1`), then re-import the `.tgz` in Companion.

## Later

### To test

Confirmed by the user at the layout on 2026-12-22:
- **Loco function command:** F0 works. Higher functions are not checked yet.
- **Reversed loco:** SLRG_115 Forward and Reverse match the real loco.
- **Momentum and ramping:** no flicker seen while turning a dial.
- **Connection label:** fine.

Still open. Check these next time at the layout, and look here first if a bug turns up:

1. **Changing direction while moving.** Every speed and direction command sends `V` and `dir` together, so a direction change keeps the current speed. Check what Rocrail does.
2. **Stream Deck + dial presets.** They use rotate left/right and press = stop. There is no tap-to-change-direction on the touch strip, because SDK 2.2 has no touch-strip event.
3. **Loco functions above F0.** `cmd.locoFunction` in `src/protocol/messages.ts` sends `<fn id="X" fnchanged="N" fN="true|false"/>`.

### To do

Deferred minor issues, not fixed yet:

- **M-1:** a dead link takes 30–40 s to be noticed, and there is no connect timeout.
- **M-2:** numeric character references in ids (`&#252;`) are not decoded.
- **M-3:** numeric config fields are not converted to numbers (`null` or string values get through).
- **M-4:** the "connection lost" message is also shown when the module never connected.
- **M-5:** function state (F0 and up) is not read back from Rocrail, only remembered from what was sent.
- **M-7:** a frame header with a huge bogus size stalls the decoder.
- **M-8:** presets show Forward/Reverse as text, with no arrows or speed bar. The look and feel is to be revisited.
- **M-9:** the 10 s keep-alive triggers redundant variable and feedback refreshes.

## Decisions made during the build

- **Lists:** the module asks for the loco list, switch list and power state (`lclist`, `swlist`, `sys getstate`) rather than the whole plan. The `getstate` request doubles as the keep-alive.
- **Function state:** on/off is stored per loco in `LayoutState`. Rocview changes are not seen, so a button may need two presses.
- **Step option:** a step value of 0 on an action means "use the module setting".
- **Missing items:** id dropdowns accept custom values, so a button whose loco or switch has gone away does nothing and logs a warning.
- **Runtime and tools:** the manifest uses the node26 runtime, and the project uses npm rather than yarn.
