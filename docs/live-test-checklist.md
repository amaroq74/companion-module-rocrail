# Live test checklist (Task 9)

## A. Command checks: track power and command station OFF, user present

Run these with `tools/probe.ts`, or with the module once it is installed. After each step, record the broadcast Rocrail sends back in `docs/protocol-notes.md`.

1. **Switch:** `<sw id="City Loop" cmd="turnout"/>`, then `cmd="straight"`. Check that Rocview follows, and record the `sw` broadcast form.
2. **Speed:** `<lc id="SLRG_115" V="10" dir="false"/>` (SLRG_115 is a reversed loco).
   - Rocview shows V=10, still in **reverse**.
   - Record the `lc` broadcast. Does V ramp through intermediate values, or jump straight to 10?
3. **Speed then direction:**
   - Send `<lc id="Amtrak_298" V="10" dir="true"/>`, then `<lc id="Amtrak_298" V="10" dir="false"/>`.
   - Confirm what a direction change does to a moving loco.
   - Finish with `V="0"`.
4. **Function F0:** `<fn id="Amtrak_298" fnchanged="0" f0="true"/>`, then `f0="false"`. If Rocview's light icon does not change, try the `lc` attribute form and update `cmd.locoFunction`.
5. **Power:** `<sys cmd="stop"/>`, then `<sys cmd="getstate"/>`. Is a `<state>` broadcast sent without being asked when power changes? Skip `<sys cmd="go"/>` unless the command station is confirmed off.

## B. Install the module in Companion on garage

1. On garage, run `npm run package` from the repository. Point Companion's developer modules path at the folder that contains `pkg/rocrail`, or import `rocrail-0.1.0.tgz`.
2. Add a **Rocrail** connection with host `127.0.0.1` (Rocrail runs on garage) and port `8051`. Leave the label as `rocrail`.
3. Expect: status OK, and variables such as `sw_City_Loop` and `lc_SP_6706_speed` are listed.
4. Put presets on spare page 4.

## C. Acceptance with power ON, user driving

1. Every function the current deck has works: switches, loco Dir, Stop, Up and Down, Power On and Off, All Stop.
2. Hammering Up never lags, and the loco ends at the displayed speed.
3. Speed changes on a reversed loco never flip its direction.
4. All Stop during fast Up presses stops everything, with no later speed command.
5. A switch thrown in Rocview updates the deck within about 1 s.
6. Restarting the Rocrail server turns the status red, then it recovers on its own with the correct state.
