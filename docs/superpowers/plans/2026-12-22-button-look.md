# Button look and feel (M-8) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Loco preset buttons that show direction, speed and lights at a glance: drawn arrows, a drawn speed bar, and a new lights button.

**Architecture:** A small pure drawing module fills RGBA buffers (triangles and a bar) sized to the button. Three new advanced feedbacks return those buffers with a position, so Companion draws them over the button. The presets are rewritten to use them, and the button text shrinks to the loco name (plus the speed on the speed button).

**Tech Stack:** TypeScript, `@companion-module/base` 2.2 (advanced feedbacks: `imageBuffer`, `imageBufferEncoding: { pixelFormat: 'RGBA' }`, `imageBufferPosition`), vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-22-button-look-design.md`

## Global Constraints

- No new npm dependencies. Buffers are filled by hand.
- Existing preset ids stay (`lc_<v>_dir`, `lc_<v>_stop`, `lc_<v>_up`, `lc_<v>_down`, `dial_<v>`). The new one is `lc_<v>_lights`.
- Colours stay as today: reversed = amber `0xcc6600` with black text; stopped = red `0x990000`; lights on = `0xcccc00` with black text (the `loco_function_on` default).
- Switch, power and all-stop presets do not change.
- Drawing size comes from the feedback event's `image` ({ width, height }). If it is missing, use 72 × 72.

## Review Focus

- **Speed above Vmax, or a negative speed:** clamp the bar fraction to 0..1. Never write outside the buffer (Task 1 test).
- **A tiny or odd image size** (for example 0 × 0, or the wide dial strip 200 × 100): no exception, and a buffer length of exactly width × height × 4 (Task 1 test).
- **A loco id that no longer exists** in a feedback option: return `{}` (no image) instead of throwing (Task 2 test).
- **A very slow loco** (V = 1 of 100): the bar shows at least 1 px, so "moving" never looks like "stopped" (Task 1 test).
- **Connection label assumption:** presets still use `$(rocrail:...)`. This is unchanged and already documented.

---

### Task 1: Drawing primitives

**Files:**
- Create: `src/draw.ts`
- Test: `tests/draw.test.ts`

**Interfaces:**
- Produces:
  - `type Arrow = 'up' | 'down' | 'left' | 'right'`
  - `interface Drawn { buffer: Buffer; x: number; y: number; width: number; height: number }`. `buffer` is RGBA, `width * height * 4` bytes, and x/y/width/height place it on the button.
  - `drawArrow(button: { width: number; height: number }, arrow: Arrow): Drawn`: a solid white (255,255,255,255) triangle on transparent (0,0,0,0). Region: `x = round(w*0.2)`, `y = round(h*0.35)`, `width = round(w*0.6)`, `height = round(h*0.55)`. The triangle fills the region, pointing in `arrow`'s direction (for `right`: corners (0,0), (W, H/2), (0,H)).
  - `drawSpeedBar(button: { width: number; height: number }, fraction: number): Drawn`: `x = round(w*0.08)`, `width = w - 2x`, `height = max(4, round(h*0.12))`, `y = h - height - round(h*0.07)`. Columns `[0, filled)` are white opaque and the rest are black at alpha 0x80. `filled = round(clamp(fraction,0,1) * width)`, but at least 1 when fraction > 0.

- [ ] **Step 1: Write the failing tests** in `tests/draw.test.ts`:
  - `bar buffer has the size it claims`: for 72×72 and 200×100, `buffer.length === width*height*4` and `x + width <= w`, `y + height <= h`.
  - `bar fills in proportion`: at 72×72 with fraction 0.5, the pixel in column `round(width/2) - 1` is white with alpha 255, and the pixel in column `round(width/2) + 1` has alpha 0x80.
  - `bar clamps and shows slow locos`: fraction 2 → the last column is white; fraction -1 → the first column has alpha 0x80; fraction 0.01 → the first column is white.
  - `right arrow points right`: at 72×72, the region's middle row is opaque near x = width-2, and its top row at x = width-2 is transparent.
  - `left arrow mirrors right`, and `up/down arrows`: up has an opaque top-middle pixel and a transparent top-left pixel; down is the mirror image.
  - `zero size does not throw`: `drawSpeedBar({width:0,height:0}, 0.5)` and `drawArrow({width:0,height:0},'up')` return buffers of length `width*height*4`.
- [ ] **Step 2:** Run `npx vitest run tests/draw.test.ts`. Expect FAIL (module not found).
- [ ] **Step 3:** Implement `src/draw.ts`. For each pixel, test whether its centre is inside the triangle using the edge-sign test.
- [ ] **Step 4:** Run `npx vitest run tests/draw.test.ts`. Expect PASS.
- [ ] **Step 5:** Commit: `feat(M-8): RGBA drawing for arrows and speed bar`.

### Task 2: Advanced feedbacks

**Files:**
- Modify: `src/feedbacks.ts`, `src/main.ts`
- Test: `tests/feedbacks.test.ts`

**Interfaces:**
- Consumes: `drawArrow`, `drawSpeedBar`, `Drawn` from Task 1.
- Produces these feedback ids, all `type: 'advanced'`:
  - `loco_direction_arrow` (options: `id` loco): ▶ if forward, ◀ if reversed.
  - `loco_speed_bar` (options: `id` loco): fraction = `V / Vmax`.
  - `arrow_icon` (options: `arrow` dropdown up/down/left/right, default `up`): a static arrow for the speed up/down presets.
  - Each returns `{ imageBuffer: buffer.toString('base64'), imageBufferEncoding: { pixelFormat: 'RGBA' }, imageBufferPosition: { x, y, width, height } }`, or `{}` for an unknown loco.

- [ ] **Step 1: Write the failing tests** (extend the `check` helper, or add an `advanced(ctx, id, options, image?)` helper that calls `callback({ options, image } as never, {} as never)`):
  - `loco_speed_bar sizes to the button and follows speed`: SP_6706 at V 0 → decoding `imageBuffer` from base64 gives `width*height*4` bytes and the first column has alpha 0x80; after `ctx.state.setLocalSpeed('SP_6706', 100)`, the last column is white. With `image: { width: 200, height: 100 }`, `imageBufferPosition.width === 200 - 2*round(200*0.08)`.
  - `loco_direction_arrow flips with direction`: SLRG_115 (reversed in the fixture) equals `drawArrow({width:72,height:72},'left')` in base64; Amtrak_298 equals the `right` arrow.
  - `arrow_icon draws the chosen arrow`: `{ arrow: 'down' }` matches `drawArrow(..., 'down')`.
  - `unknown loco gives no image`: `loco_speed_bar` and `loco_direction_arrow` with `{ id: 'nope' }` return `{}`.
- [ ] **Step 2:** Run `npx vitest run tests/feedbacks.test.ts`. Expect FAIL (no such feedback).
- [ ] **Step 3:** Implement the three feedbacks in `src/feedbacks.ts`. In `src/main.ts`, add `'loco_direction_arrow', 'loco_speed_bar'` to both `checkFeedbacks('loco_stopped', 'loco_reversed', 'loco_function_on')` calls.
- [ ] **Step 4:** Run `npx vitest run && npx tsc --noEmit -p .`. Expect all PASS.
- [ ] **Step 5:** Commit: `feat(M-8): arrow and speed bar feedbacks`.

### Task 3: Presets and help

**Files:**
- Modify: `src/presets.ts`, `companion/HELP.md`, `docs/status.md`
- Test: `tests/presets.test.ts`

**Interfaces:**
- Consumes: the feedback ids from Task 2 and `loco_function_on` (options `{ id, fn }`).

Preset looks (`v` = the variable id, `NL` = `\\n`). Every loco preset uses `alignment: 'center:top'` and `size: '14'`, except the speed button, which uses `size: 'auto'`:

| Preset | Text | Feedbacks (in order) | Action |
|---|---|---|---|
| `lc_<v>_dir` | `<id>` | `loco_reversed` (amber, as today), `loco_direction_arrow` | `loco_dir_toggle` |
| `lc_<v>_up` | `<id>` | `arrow_icon` `{arrow:'up'}` | `loco_speed_up` |
| `lc_<v>_down` | `<id>` | `arrow_icon` `{arrow:'down'}` | `loco_speed_down` |
| `lc_<v>_stop` | `<id>NL$(rocrail:lc_<v>_speed)` | `loco_stopped` (red, as today), `loco_speed_bar` | `loco_stop` |
| `lc_<v>_lights` (new) | `<id>NLLights` | `loco_function_on` `{id, fn:0}` style `{bgcolor:0xcccc00,color:0x000000}` | `loco_function` `{id, fn:0, mode:'toggle'}` |
| `dial_<v>` | `<id>NL$(rocrail:lc_<v>_speed)` | `loco_stopped`, `loco_direction_arrow`, `loco_speed_bar` | as today |

The loco group order becomes `['dir', 'up', 'stop', 'down', 'lights']`.

- [ ] **Step 1: Write the failing tests** in `tests/presets.test.ts`:
  - `loco presets use drawn arrows and the speed bar`: `lc_SP_6706_dir.feedbacks.map(f=>f.feedbackId)` equals `['loco_reversed','loco_direction_arrow']`; `lc_SP_6706_up.feedbacks[0]` matches `{feedbackId:'arrow_icon', options:{arrow:'up'}}`; `lc_SP_6706_stop.style.text === 'SP_6706\\n$(rocrail:lc_SP_6706_speed)'` and its feedback ids are `['loco_stopped','loco_speed_bar']`; `lc_SP_6706_dir.style.text === 'SP_6706'`.
  - `lights preset toggles F0 and lights up`: `lc_SP_6706_lights.steps[0].down[0]` matches `{actionId:'loco_function', options:{id:'SP_6706', fn:0, mode:'toggle'}}`, and `feedbacks[0]` matches `{feedbackId:'loco_function_on', options:{id:'SP_6706', fn:0}, style:{bgcolor:0xcccc00, color:0x000000}}`.
  - `loco group order`: the group `loco_SP_6706` has presets `['dir','up','stop','down','lights'].map(k=>'lc_SP_6706_'+k)`.
  - `dial shows arrow and bar`: the `dial_SP_6706` feedback ids equal `['loco_stopped','loco_direction_arrow','loco_speed_bar']`.
  - The existing "every preset … exists" test must keep passing. It now covers `arrow_icon` too, which has no `id` option.
- [ ] **Step 2:** Run `npx vitest run tests/presets.test.ts`. Expect FAIL.
- [ ] **Step 3:** Update `src/presets.ts` per the table. Let `button()` accept an optional style override (`alignment`, `size`).
- [ ] **Step 4:** Run `npx vitest run && npx tsc --noEmit -p . && npm run package`. Expect all PASS and the package built.
- [ ] **Step 5:** In `companion/HELP.md`, list the three new feedbacks and the lights preset. In `docs/status.md`, mark M-8 as done on `main`. Commit: `feat(M-8): presets with drawn arrows, speed bar and lights button`.

### Task 4: Check on the real Companion (needs the user)

- [ ] **Step 1:** Push `main` and publish release `v0.1.3` (`npm version --no-git-tag-version 0.1.3`, commit, `gh release create`), then wait for the release workflow to attach `rocrail-0.1.3.tgz`.
- [ ] **Step 2:** The user imports it on garage and drags a loco's five presets onto a spare page. They check that the arrow flips with direction, the bar grows with speed, lights turns yellow, and the dial strip shows the arrow and bar. Fix anything that looks off, test-first, in a follow-up.
