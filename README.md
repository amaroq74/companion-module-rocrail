# companion-module-rocrail

A [Bitfocus Companion](https://bitfocus.io/companion) module for controlling a [Rocrail](https://wiki.rocrail.net) model railroad server from a Stream Deck: track power, switches and locomotives, including Stream Deck + dials for loco speed.

It talks directly to the Rocrail server over its TCP client protocol (default port 8051). Switches and locos are discovered from the server, so nothing about your layout is hard-coded.

See [`companion/HELP.md`](companion/HELP.md) for the actions, feedbacks, variables and presets.

See the [project page](https://amaroq.com/ryan/rocrail-streamdeck/) for how I use it on my own layout.

## Requirements

- Companion 5.1 or later (module API `@companion-module/base` 2.2)
- Node.js 22.20+ or 26.5+ to build
- A Rocrail server with its client port reachable from the Companion machine

## Build

```sh
npm install
npm test
npm run package   # writes pkg/rocrail and rocrail-<version>.tgz
```

## Install in Companion (developer module)

1. Run `npm run package`.
2. In Companion, open **Settings → Advanced → Developer modules path**. Point it at a folder that contains the built `pkg/rocrail` folder, or at this repository's `pkg` folder.
3. Add a connection of type **Rocrail**, and set the host and port of your Rocrail server.

Alternatively, import `rocrail-<version>.tgz` from Companion's **Modules** page.

## Protocol notes

The protocol facts were verified against a live server and are recorded in [`docs/protocol-notes.md`](docs/protocol-notes.md). The most important one: `<model cmd="plan"/>` makes the server drop the connection, so the module requests `lclist`, `swlist` and `sys getstate` instead.

## License

MIT
