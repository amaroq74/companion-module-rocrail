# Rocrail

Controls a [Rocrail](https://wiki.rocrail.net) model railroad server directly over its TCP client protocol, the same one Rocview uses. No MQTT broker or relay is needed.

Switches and locomotives are read from the Rocrail server when the module connects. Anything you add in Rocrail appears here automatically after a reconnect.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| Rocrail server host | `127.0.0.1` | Host running the Rocrail server |
| Client port | `8051` | Rocrail's client TCP port (set in `rocrail.ini`) |
| Speed step for buttons | `5` | Change per press of *speed up* / *speed down* |
| Speed step per dial click | `2` | Change per click of a Stream Deck + dial |

The connection status turns red when Rocrail is unreachable. The module reconnects by itself, then reloads the layout.

## Actions

- **Power:** on, off, toggle, emergency stop (all). Power off and emergency stop discard any speed change that is still waiting to be sent.
- **Switch:** toggle, straight (closed), turnout (thrown).
- **Loco:** set speed, set speed as a percentage of the loco's maximum, speed up, speed down, stop (sent at once, overriding any pending dial value), toggle direction, forward, reverse, function (F0–F28: on, off or toggle). Speed and direction are always sent together.
- **Loco dial:** speed up and speed down by the dial step. These are meant for the *rotate right* and *rotate left* steps of a Stream Deck + dial.

Speed is always sent as an absolute value from the module's own copy of the layout:

- The button shows the new value at once.
- Fast presses or dial spins are combined so Rocrail is never flooded.
- The final value is always sent.
- Speed stops at 0; it never reverses the direction.

## Feedbacks

- Connected
- Track power is on
- Switch is thrown (default: yellow background, black text)
- Loco is in reverse
- Loco is stopped
- Loco function is on (choose the loco and function number; the state comes from Rocrail, so changes made in Rocview show too)
- Loco direction arrow (drawn ▶ or ◀ on the button)
- Loco speed bar (drawn along the bottom of the button, filled in proportion to the speed)
- Arrow icon (a fixed drawn arrow: up, down, left or right)

## Variables

Names are built from the Rocrail ID. Characters other than letters, digits and `_` become `_`, so `Main Yard 1` becomes `Main_Yard_1`.

| Variable | Values |
|---|---|
| `$(rocrail:connected)` | `true` / `false` |
| `$(rocrail:power)` | `on` / `off` |
| `$(rocrail:sw_<id>)` | `Thrown` / `Closed` |
| `$(rocrail:lc_<id>_speed)` | the current speed |
| `$(rocrail:lc_<id>_dir)` | `Forward` / `Reverse` |

## Presets

- **Power:** on, off, toggle, All Stop.
- **Switches:** one toggle button per switch, which shows its state.
- **Locos:** five buttons for each loco: direction (a drawn ▶ or ◀, amber when reversed), speed up (▲), speed gauge (the speed with a bar that fills with speed, red when stopped; press to set 50% of the loco's maximum), speed down (▼), and lights (toggles F0, yellow when on).
- **Dials (Stream Deck +):** one dial per loco. Rotate to change speed and press to stop. The screen above the dial shows the speed, a direction arrow and a speed bar.

Buttons you already placed are copies and do not change when the presets do; drag in the new presets to get the new look.

Preset text uses the `rocrail:` variable prefix. If you rename the connection, update the prefix on the buttons.

The Stream Deck + touch strip is not mapped by the presets. Add a *Loco: toggle direction* action to it yourself if you want one.
