/**
 * Rocrail TCP client framing (see docs/protocol-notes.md):
 *   <?xml version="1.0" encoding="UTF-8"?>\n<xmlh>\n  <xml size="N"/>\n</xmlh><BODY>\n\0
 * N is the byte length of BODY + "\n\0".
 */

const PROLOG = '<?xml version="1.0" encoding="UTF-8"?>\n'
const TERMINATOR = Buffer.from('\n\0', 'latin1')

export function encodeFrame(body: string): Buffer {
	const payload = Buffer.concat([Buffer.from(body, 'utf8'), TERMINATOR])
	const header = Buffer.from(`${PROLOG}<xmlh>\n  <xml size="${payload.length}"/>\n</xmlh>`, 'utf8')
	return Buffer.concat([header, payload])
}

const HEADER_RE = /<xmlh>\s*<xml\b[^>]*?\bsize="(\d+)"[^>]*\/>\s*<\/xmlh>/
// Headers are tiny; anything this long without one is garbage we can drop.
const MAX_HEADER_SEARCH = 4096

export class FrameDecoder {
	#buf: Buffer = Buffer.alloc(0)

	/** Feed received bytes; returns the bodies of every frame completed by this chunk. */
	push(chunk: Buffer): string[] {
		this.#buf = this.#buf.length ? Buffer.concat([this.#buf, chunk]) : chunk
		const out: string[] = []

		for (;;) {
			const start = this.#buf.indexOf('<xmlh>', 0, 'latin1')
			if (start < 0) {
				// Keep a short tail in case "<xmlh>" is split across chunks.
				if (this.#buf.length > 5) this.#buf = this.#buf.subarray(this.#buf.length - 5)
				break
			}
			if (start > 0) this.#buf = this.#buf.subarray(start)

			// Header text is ASCII, so a latin1 view keeps byte offsets equal to string offsets.
			const view = this.#buf.toString('latin1', 0, Math.min(this.#buf.length, MAX_HEADER_SEARCH))
			const m = HEADER_RE.exec(view)
			if (!m || m.index !== 0) {
				const next = view.indexOf('<xmlh>', 1)
				if (next > 0 && (!m || next < m.index)) {
					// A newer header starts before this one finished: drop the broken one.
					this.#buf = this.#buf.subarray(next)
					continue
				}
				if (!m && view.length >= MAX_HEADER_SEARCH) {
					this.#buf = this.#buf.subarray(1)
					continue
				}
				break // incomplete header, wait for more bytes
			}

			const size = Number(m[1])
			const bodyStart = m[0].length
			if (this.#buf.length < bodyStart + size) {
				// Bodies never hold a literal "<xmlh>", so one appearing here means the size was bogus.
				const next = this.#buf.indexOf('<xmlh>', bodyStart, 'latin1')
				if (next > 0) {
					this.#buf = this.#buf.subarray(next)
					continue
				}
				break // incomplete body
			}

			const body = this.#buf.subarray(bodyStart, bodyStart + size)
			this.#buf = this.#buf.subarray(bodyStart + size)
			out.push(stripTerminator(body).toString('utf8'))
		}
		return out
	}
}

function stripTerminator(body: Buffer): Buffer {
	let end = body.length
	while (end > 0 && (body[end - 1] === 0 || body[end - 1] === 0x0a || body[end - 1] === 0x0d)) end--
	return body.subarray(0, end)
}
