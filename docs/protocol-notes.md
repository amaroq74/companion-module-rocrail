# Rocrail TCP client protocol: verified notes

Captured 2026-12-21 from the live server at `garage.amaroq.net:8051` with `tools/probe.ts` and small Python probes, while track power was off. These notes are the ground truth for `src/protocol/*`.

## Framing (verified)

Server → client, every message:

```
<?xml version="1.0" encoding="UTF-8"?>\n<xmlh>\n  <xml size="N"/>\n</xmlh><BODY>\n\0
```

- `N` is the **byte** length of `<BODY>\n\0`. The trailing newline and NUL terminator are included.
- No `name` attribute is sent by the server.
- Frames follow each other directly; the next `<?xml` starts right after the NUL.

Client → server: the server accepts the same format. It also accepted a header without the prolog, with `size` = body length and no NUL. **The client sends the server's own format** (prolog + header + body + `\n\0`, size including both).

## Requests

| Request | Result |
|---|---|
| `<model cmd="plan"/>` (with or without `disablemonitor`/`controlcode`/`slavecode`) | Returns only `<auto>`, and sometimes `<state>`, then **the server closes the connection** after about 3 s. **Do not use.** |
| `<model cmd="lclist"/>` | `<lclist>` with every `<lc>` (about 19 KB). The connection stays open. |
| `<model cmd="swlist"/>` | `<swlist>` with every `<sw>` (about 40 KB). The connection stays open. |
| `<sys cmd="getstate"/>` | `<state power="false" … automode="false" …/>`, then `<auto cmd="off"/>`. The connection stays open. **Also used as the keep-alive.** |
| An idle connection with no request | Stays open, with no unsolicited traffic seen in 12 s while the layout was idle. |

## Object attributes (verified from the lists)

- `lc`: `id`, `V` (current speed), `dir` (`true` = forward), `V_max` (100 on every loco here), `V_mode` (`percent` on every loco here), `fn` (F0 on/off), `fx` (loco list only: bitmask of F1 and up, bit 0 = F1), `fncnt`, `addr`.
- `sw`: `id`, `state` (`straight` | `turnout`), `type`.
- `state`: `power` (`true`|`false`), `automode`, `healthy`.

**Locos on this layout:** CalTrain_914, SLRG_115, SP_5017, SP_999, Amtrak_298, SP_6706.

**Switches:** 21. These include `Crossover Slave 1–3`; IDs contain spaces.

## Commands (to be verified with the user present, track power off)

The relay used these successfully over MQTT:

- `<sys cmd="go"/>`, `<sys cmd="stop"/>`, `<sys cmd="ebreak"/>`
- `<sw id=".." cmd="straight|turnout"/>`
- `<lc id=".." V="n"/>`, `<lc id=".." dir="true|false"/>`

## Loco functions (verified 2026-12-22, track power on, no locos on the track)

- Command: `<fn id="X" fnchanged="N" fN="true|false"/>` works for F0 and F1.
- Rocrail then broadcasts to every client:
  - an echo of the command plus the loco's attributes, with `fn` = F0 state;
  - `<lc id="X" … fn="…"/>` (F0 only, no `fx`);
  - one or more `<fn id="X" addr=".." fncnt="N" f0=".." f1=".." … f30=".."/>` with the full state.
- `<model cmd="lclist"/>` reflects the change: `fn` for F0, `fx` for F1 and up (`fx="1"` with only F1 on).
- A change made by another client (such as Rocview) reaches this one the same way.
