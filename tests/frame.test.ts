import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { encodeFrame, FrameDecoder } from '../src/protocol/frame.js'

const PROLOG = '<?xml version="1.0" encoding="UTF-8"?>\n'

function serverFrame(body: string): Buffer {
	const b = Buffer.concat([Buffer.from(body, 'utf8'), Buffer.from('\n\0', 'latin1')])
	return Buffer.concat([Buffer.from(`${PROLOG}<xmlh>\n  <xml size="${b.length}"/>\n</xmlh>`, 'utf8'), b])
}

describe('encodeFrame', () => {
	test('encodes header with byte size including newline and NUL', () => {
		const f = encodeFrame('<sys cmd="go"/>')
		expect(f.toString('latin1')).toBe(`${PROLOG}<xmlh>\n  <xml size="17"/>\n</xmlh><sys cmd="go"/>\n\0`)
	})

	test('size counts utf-8 bytes', () => {
		const body = '<sw id="Brücke" cmd="turnout"/>'
		const f = encodeFrame(body).toString('utf8')
		expect(f).toContain(`size="${Buffer.byteLength(body, 'utf8') + 2}"`)
	})
})

describe('FrameDecoder', () => {
	test('decodes one frame', () => {
		const d = new FrameDecoder()
		expect(d.push(serverFrame('<auto cmd="off"/>'))).toEqual(['<auto cmd="off"/>'])
	})

	test('decodes frame split across 3 chunks', () => {
		const f = serverFrame('<sw id="City Loop" state="turnout"/>')
		const d = new FrameDecoder()
		expect(d.push(f.subarray(0, 10))).toEqual([])
		expect(d.push(f.subarray(10, 60))).toEqual([])
		expect(d.push(f.subarray(60))).toEqual(['<sw id="City Loop" state="turnout"/>'])
	})

	test('decodes two frames in one chunk', () => {
		const d = new FrameDecoder()
		const out = d.push(Buffer.concat([serverFrame('<a/>'), serverFrame('<b/>')]))
		expect(out).toEqual(['<a/>', '<b/>'])
	})

	test('decodes captured server stream', () => {
		const d = new FrameDecoder()
		const out = d.push(readFileSync(new URL('./fixtures/server-stream.bin', import.meta.url)))
		expect(out).toHaveLength(2)
		expect(out[0]).toMatch(/^<state power="false"/)
		expect(out[1]).toBe('<auto cmd="off"/>')
	})

	test('decodes frame without prolog', () => {
		const d = new FrameDecoder()
		expect(d.push(Buffer.from('<xmlh><xml size="4"/></xmlh><a/>'))).toEqual(['<a/>'])
	})

	test('resyncs after garbage', () => {
		const d = new FrameDecoder()
		const out = d.push(Buffer.concat([Buffer.from('junk</xmlh>more'), serverFrame('<a/>')]))
		expect(out).toEqual(['<a/>'])
	})

	test('split inside multibyte char', () => {
		const f = serverFrame('<sw id="Brücke" state="turnout"/>')
		const cut = f.indexOf(Buffer.from('ü', 'utf8')) + 1
		const d = new FrameDecoder()
		expect(d.push(f.subarray(0, cut))).toEqual([])
		expect(d.push(f.subarray(cut))).toEqual(['<sw id="Brücke" state="turnout"/>'])
	})

	test('a header with a huge bogus size does not stall later frames (M-7)', () => {
		const d = new FrameDecoder()
		const bogus = Buffer.from(`${PROLOG}<xmlh>\n  <xml size="999999999"/>\n</xmlh><broken/>`, 'utf8')
		expect(d.push(bogus)).toEqual([])
		expect(d.push(serverFrame('<state power="true"/>'))).toEqual(['<state power="true"/>'])
	})
})
