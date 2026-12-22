# Button look and feel (M-8): design

Approved by the user on 2026-12-22.

## Intent

When running trains, the user should be able to see a loco's state on the Stream Deck at a glance, without reading words: which way it is going, how fast it is going, and whether its lights are on.

## Goals

- **Loco preset buttons** (72 px square), with the loco name small at the top:
  - **Direction:** a large ▶ for forward and ◀ for reverse. Amber when reversed, as today.
  - **Speed up / speed down:** ▲ / ▼ instead of the words.
  - **Speed/stop:** the speed number large, with a speed bar drawn along the bottom that fills in proportion to the speed (0 to Vmax). Red when stopped, as today.
  - **Lights (new):** toggles F0, and turns yellow when the lights are on. It uses the `loco_function_on` feedback, so the state comes from Rocrail.
- **Stream Deck + dial preset:** the same speed number, arrow and bar on the screen strip.

## Non-goals

- Switch, power and all-stop buttons stay as they are.
- Buttons already on the user's deck do not change. They are copies of presets, so the user drags in the new presets.
- No new actions, and no change to how the module talks to Rocrail.

## Anti-goals

- Buttons that need reading to be understood, or that look broken (for example, a symbol the font cannot draw shows up as a box).

## Approaches

1. **Speed bar drawn as an image** by a new advanced feedback that returns a raw RGBA pixel buffer and a position (`imageBuffer`, `imageBufferPosition`); arrows as text. **Chosen** (Claude's call, since the user handed over the how). It does not depend on the font, and it scales to whatever size Companion asks for, including the dial's screen strip.
2. Speed bar as a text variable built from block characters (`▓▓▓░░`). This is simpler, but whether it draws correctly depends on Companion's font, and its resolution is coarse.
3. Pre-made PNG icons for every speed step. These are heavy and inflexible. Rejected.

## Constraints and calls left to the builder

- Arrow symbols are text, so the first step is to check on the user's Companion 5.1.4 that ▲ ▼ ◀ ▶ draw correctly. If they don't, fall back to drawing the arrows as images through the same mechanism.
- The direction arrow comes from a new variable (`lc_<id>_arrow`: ▶ or ◀), so the preset text can reference it. The existing `lc_<id>_dir` (Forward/Reverse) stays for compatibility.
- The bar is drawn with no image library: the module fills an RGBA buffer itself. The bar's colours, height and margins are the builder's call. It should be readable on a 72 px button and fit under the speed number.
- Presets keep their existing ids, so a user's preset list just updates. Old buttons on the deck are left alone.
