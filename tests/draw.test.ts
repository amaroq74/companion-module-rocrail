import { describe, expect, test } from 'vitest'
import { drawArrow, drawSpeedBar, type Drawn } from '../src/draw.js'

const B72 = { width: 72, height: 72 }

/** RGBA of pixel (x, y) inside a drawn region. */
function px(d: Drawn, x: number, y: number): [number, number, number, number] {
	const i = (y * d.width + x) * 4
	return [d.buffer[i], d.buffer[i + 1], d.buffer[i + 2], d.buffer[i + 3]]
}
const WHITE = [255, 255, 255, 255]

describe('drawSpeedBar', () => {
	test('bar buffer has the size it claims', () => {
		for (const b of [B72, { width: 200, height: 100 }]) {
			const d = drawSpeedBar(b, 0.3)
			expect(d.buffer.length).toBe(d.width * d.height * 4)
			expect(d.x + d.width).toBeLessThanOrEqual(b.width)
			expect(d.y + d.height).toBeLessThanOrEqual(b.height)
			expect(d.width).toBe(b.width - 2 * Math.round(b.width * 0.08))
			expect(d.height).toBe(Math.max(3, Math.round(b.height * 0.08)))
			expect(d.y).toBe(b.height - d.height - Math.round(b.height * 0.04))
		}
	})

	test('bar fills in proportion', () => {
		const d = drawSpeedBar(B72, 0.5)
		const half = Math.round(d.width / 2)
		expect(px(d, half - 1, 0)).toEqual(WHITE)
		expect(px(d, half + 1, 0)[3]).toBe(0x80)
	})

	test('bar clamps and shows slow locos', () => {
		const full = drawSpeedBar(B72, 2)
		expect(px(full, full.width - 1, full.height - 1)).toEqual(WHITE)
		const none = drawSpeedBar(B72, -1)
		expect(px(none, 0, 0)[3]).toBe(0x80)
		const slow = drawSpeedBar(B72, 0.01)
		expect(px(slow, 0, 0)).toEqual(WHITE)
		expect(px(slow, 1, 0)[3]).toBe(0x80)
	})

	test('NaN speed draws an empty bar', () => {
		expect(px(drawSpeedBar(B72, NaN), 0, 0)[3]).toBe(0x80)
	})
})

describe('drawArrow', () => {
	test('arrow region is placed as specified', () => {
		const d = drawArrow(B72, 'up')
		expect([d.x, d.y, d.width, d.height]).toEqual([22, 42, 29, 23])
		expect(d.buffer.length).toBe(d.width * d.height * 4)
	})

	test('right arrow points right', () => {
		const d = drawArrow(B72, 'right')
		const mid = Math.floor(d.height / 2)
		expect(px(d, d.width - 2, mid)[3]).toBe(255)
		expect(px(d, d.width - 2, 0)[3]).toBe(0)
		expect(px(d, 1, 1)[3]).toBe(255)
	})

	test('left arrow mirrors right', () => {
		const d = drawArrow(B72, 'left')
		const mid = Math.floor(d.height / 2)
		expect(px(d, 1, mid)[3]).toBe(255)
		expect(px(d, 1, 0)[3]).toBe(0)
		expect(px(d, d.width - 2, 1)[3]).toBe(255)
	})

	test('up and down arrows', () => {
		const up = drawArrow(B72, 'up')
		const midX = Math.floor(up.width / 2)
		expect(px(up, midX, 1)[3]).toBe(255)
		expect(px(up, 0, 0)[3]).toBe(0)
		expect(px(up, 1, up.height - 2)[3]).toBe(255)
		const down = drawArrow(B72, 'down')
		expect(px(down, midX, down.height - 2)[3]).toBe(255)
		expect(px(down, 0, down.height - 1)[3]).toBe(0)
		expect(px(down, 1, 1)[3]).toBe(255)
	})

	test('opaque arrow pixels are white', () => {
		const d = drawArrow(B72, 'right')
		expect(px(d, 1, Math.floor(d.height / 2))).toEqual(WHITE)
	})
})

test('zero size does not throw', () => {
	for (const d of [drawSpeedBar({ width: 0, height: 0 }, 0.5), drawArrow({ width: 0, height: 0 }, 'up')]) {
		expect(d.buffer.length).toBe(Math.max(0, d.width) * Math.max(0, d.height) * 4)
		expect(d.width).toBeGreaterThanOrEqual(0)
		expect(d.height).toBeGreaterThanOrEqual(0)
	}
})

test('on a wide image (dial strip) the arrow sits on the right, above the bar (M-8)', () => {
	const strip = { width: 200, height: 100 }
	const a = drawArrow(strip, 'right')
	const bar = drawSpeedBar(strip, 0.5)
	expect(a.x).toBeGreaterThanOrEqual(strip.width / 2)
	expect(a.x + a.width).toBeLessThanOrEqual(strip.width)
	expect(a.y + a.height).toBeLessThanOrEqual(bar.y)
	expect(a.buffer.length).toBe(a.width * a.height * 4)
})

test('centre arrow is small and low, leaving room for a two-line name (user feedback)', () => {
	for (const b of [B72, { width: 72, height: 58 }]) {
		const a = drawArrow(b, 'right')
		expect(a.y).toBeGreaterThanOrEqual(b.height * 0.55)
		expect(a.width).toBeLessThanOrEqual(b.width * 0.45)
		expect(a.y + a.height).toBeLessThanOrEqual(b.height)
	}
})

test('bar sits at the bottom edge, below three lines of 14 px text (user feedback)', () => {
	const d = drawSpeedBar(B72, 0.5)
	expect(d.y).toBeGreaterThanOrEqual(60)
	expect(d.y + d.height).toBeGreaterThanOrEqual(B72.height - 4)
	expect(d.height).toBeLessThanOrEqual(6)
})

test("side placement keeps a square button's left text area free (review)", () => {
	const a = drawArrow(B72, 'right', 'side')
	const bar = drawSpeedBar(B72, 1)
	expect(a.x).toBeGreaterThanOrEqual(B72.width / 2)
	expect(a.x + a.width).toBeLessThanOrEqual(B72.width)
	expect(a.y).toBeGreaterThanOrEqual(18)
	expect(a.y + a.height).toBeLessThanOrEqual(bar.y - 2)
	expect(a.buffer.length).toBe(a.width * a.height * 4)
})
