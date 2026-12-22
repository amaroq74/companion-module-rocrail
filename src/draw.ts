// Tiny RGBA drawing for button graphics, so the module needs no image library.
// Each function returns a pixel buffer plus where Companion should place it on the button.

export type Arrow = 'up' | 'down' | 'left' | 'right'

export interface Drawn {
	/** RGBA pixels, width × height × 4 bytes. */
	buffer: Buffer
	x: number
	y: number
	width: number
	height: number
}

interface Size {
	width: number
	height: number
}

const TRACK_ALPHA = 0x80

function dims(b: Size): { w: number; h: number } {
	return { w: Math.max(0, Math.floor(b.width) || 0), h: Math.max(0, Math.floor(b.height) || 0) }
}

function barHeight(h: number): number {
	return Math.min(h, Math.max(3, Math.round(h * 0.08)))
}

function barTop(h: number): number {
	return Math.max(0, h - barHeight(h) - Math.round(h * 0.04))
}

/**
 * A solid white triangle pointing in `arrow`'s direction, on transparent.
 * 'center' is small and low, below a name of up to two lines (for buttons with no speed bar).
 * 'side' sits on the right and ends above the speed bar, leaving the left free for text; wide images
 * (the Stream Deck + strip) always use it.
 */
export function drawArrow(button: Size, arrow: Arrow, placement: 'center' | 'side' = 'center'): Drawn {
	const { w, h } = dims(button)
	const wide = w > h * 1.3
	const side = wide || placement === 'side'
	const x = Math.round(w * (side ? 0.6 : 0.3))
	const y = Math.round(h * (wide ? 0.1 : side ? 0.3 : 0.58))
	const width = Math.round(w * (side ? 0.3 : 0.4))
	const height = side ? Math.max(0, barTop(h) - y - Math.max(2, Math.round(h * 0.04))) : Math.round(h * 0.32)
	const buffer = Buffer.alloc(width * height * 4)

	// Corners in region coordinates, chosen so the triangle fills the region.
	const W = width
	const H = height
	const tri: [number, number][] =
		arrow === 'right'
			? [
					[0, 0],
					[W, H / 2],
					[0, H],
				]
			: arrow === 'left'
				? [
						[W, 0],
						[0, H / 2],
						[W, H],
					]
				: arrow === 'up'
					? [
							[0, H],
							[W / 2, 0],
							[W, H],
						]
					: [
							[0, 0],
							[W / 2, H],
							[W, 0],
						]

	const edge = (a: [number, number], b: [number, number], px: number, py: number) =>
		(b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])
	for (let py = 0; py < height; py++) {
		for (let px = 0; px < width; px++) {
			const cx = px + 0.5
			const cy = py + 0.5
			const e0 = edge(tri[0], tri[1], cx, cy)
			const e1 = edge(tri[1], tri[2], cx, cy)
			const e2 = edge(tri[2], tri[0], cx, cy)
			const inside = (e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0)
			if (inside) buffer.fill(255, (py * width + px) * 4, (py * width + px) * 4 + 4)
		}
	}
	return { buffer, x, y, width, height }
}

/** A horizontal bar: white for the filled part, translucent black for the rest. */
export function drawSpeedBar(button: Size, fraction: number): Drawn {
	const { w, h } = dims(button)
	const x = Math.round(w * 0.08)
	const width = Math.max(0, w - 2 * x)
	const height = barHeight(h)
	const y = barTop(h)

	const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0
	let filled = Math.round(f * width)
	if (f > 0 && filled === 0 && width > 0) filled = 1

	const buffer = Buffer.alloc(width * height * 4)
	for (let py = 0; py < height; py++) {
		for (let px = 0; px < width; px++) {
			const i = (py * width + px) * 4
			if (px < filled) buffer.fill(255, i, i + 4)
			else buffer[i + 3] = TRACK_ALPHA
		}
	}
	return { buffer, x, y, width, height }
}
