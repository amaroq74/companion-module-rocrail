# Project status (2027-01-01)

**Live testing done:** the user tested v0.1.0 on garage and reports it works well.

## Where things stand

- **v0.1.6 is released:** https://github.com/amaroq74/companion-module-rocrail/releases/tag/v0.1.6 (pressing a loco's speed gauge sets 50%; new *set speed (% of maximum)* action). v0.1.5 made presets set every option, e.g. arrow placement and speed step. v0.1.4 had the button look tweaks after the first real-deck test (smaller arrow, bar at the bottom, top bar kept). v0.1.3 added the new button look (M-8). v0.1.2 added M-5 function state; v0.1.1 fixed M-1, M-2, M-3, M-4, M-7, M-9. v0.1.0 was the live-tested release.
  - It has `rocrail-0.1.6.tgz` attached. That file is built by `.github/workflows/release.yaml`.
- **Branches:** `main` holds everything. The `companion-rocrail-module` branch has been merged and deleted.
- **CI:** `.github/workflows/ci.yaml` runs on every push: type-check, 140 tests, package build.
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
- **Loco function command:** F0 works. F1 was also checked at the protocol level on 2026-12-22 (Amtrak_298, no locos on the track).
- **Reversed loco:** SLRG_115 Forward and Reverse match the real loco.
- **Momentum and ramping:** no flicker seen while turning a dial.
- **Connection label:** fine.

Still open. Check these next time at the layout, and look here first if a bug turns up:

1. **New button look (v0.1.4).** First look on 2026-12-22 found the arrow too big, the bar between text lines and the button number hidden; v0.1.4 fixes those. Check again on the deck. The user gives names two lines (e.g. `Amtrak\n298`).
2. **Stream Deck + dial presets.** Check that the name and speed, the side arrow and the bar don't overlap on the strip. They use rotate left/right and press = stop. There is no tap-to-change-direction on the touch strip, because SDK 2.2 has no touch-strip event.

3. **Loco speed gauge press (v0.1.6).** Pressing the speed button in a loco's group of five now sets 50% of its maximum instead of stopping it. The dial press still stops the loco.

### Official Bitfocus listing (repo requested 2027-01-01, awaiting approval)

Plan for getting the module into the Companion module store. Step 1 is submitted; wait for Bitfocus to confirm the name and the repo (transfer or new) before starting step 2.

1. **Submitted 2027-01-01.** Request a repo in the Bitfocus Developer Portal (https://developer.bitfocus.io/, GitHub login). Ask for `rocrail-server` (repo `companion-module-rocrail-server`), with `rocrail-rocrail` as the fallback. Ask for a transfer of the existing repo so history, issues and tags are kept.
2. Once the name is confirmed, change these:
   - `companion/manifest.json`: `id` `rocrail-server`, `name` `Rocrail Server`, `legacyIds` `["rocrail"]`, and the `repository` and `bugs` URLs. Keep `shortname` `rocrail`, because the presets assume the connection label `rocrail` (`src/presets.ts`).
   - `package.json`: `name` and `repository.url`.
   - `README.md`: the title and the links.
   Then lint, test and package, and check in Companion that the existing connection carries over through `legacyIds`.
3. Point `origin` at the bitfocus repo (or push main and the tags to it).
4. Tag `v0.2.0` and submit it in the portal (My Connections → Submit Version). Volunteers review it.

The Bitfocus docs use yarn, and this project uses npm. Only switch if a reviewer asks.

### To do

Deferred minor issues, not fixed yet (M-1, M-2, M-3, M-4, M-7 and M-9 were fixed in v0.1.1, M-5 in v0.1.2; M-8, the new button look, in v0.1.3). None left.:


## Decisions made during the build

- **Direction change while moving:** the module sends the new direction at the current speed. That is deliberate (decided 2026-12-22): any safety behaviour belongs in Rocrail, not in the module.
- **Lists:** the module asks for the loco list, switch list and power state (`lclist`, `swlist`, `sys getstate`) rather than the whole plan. The `getstate` request doubles as the keep-alive: it is sent every 5 s, and the link counts as dead if nothing arrives within 3 s. A new connection must deliver the lists within 5 s.
- **Function state:** on/off is read from Rocrail (loco list `fn`/`fx`, and `<fn>`/`<lc>` broadcasts), so Rocview changes are seen. The `loco_function_on` feedback shows it.
- **Step option:** a step value of 0 on an action means "use the module setting".
- **Missing items:** id dropdowns accept custom values, so a button whose loco or switch has gone away does nothing and logs a warning.
- **Runtime and tools:** the manifest uses the node26 runtime, and the project uses npm rather than yarn.
