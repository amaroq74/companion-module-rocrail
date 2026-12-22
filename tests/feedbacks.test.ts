import { expect, test } from 'vitest'
import { drawArrow } from '../src/draw.js'
import { buildFeedbacks } from '../src/feedbacks.js'
import { testCtx } from './ctx.js'

function check(ctx: ReturnType<typeof testCtx>, id: string, options: Record<string, unknown> = {}) {
	const def = buildFeedbacks(ctx)[id]
	if (!def || def.type !== 'boolean') throw new Error(`no boolean feedback ${id}`)
	return def.callback({ options } as never, {} as never)
}

test('switch_thrown feedback true for turnout with 0x999900 default style', () => {
	const ctx = testCtx()
	expect(check(ctx, 'switch_thrown', { id: 'Coal Mine' })).toBe(true)
	expect(check(ctx, 'switch_thrown', { id: 'Mountain Yard' })).toBe(false)
	const def = buildFeedbacks(ctx).switch_thrown
	expect(def && def.type === 'boolean' && def.defaultStyle).toEqual({ bgcolor: 0x999900, color: 0x000000 })
})

test('loco_stopped true at V 0', () => {
	const ctx = testCtx()
	expect(check(ctx, 'loco_stopped', { id: 'SP_6706' })).toBe(true)
	ctx.state.setLocalSpeed('SP_6706', 10)
	expect(check(ctx, 'loco_stopped', { id: 'SP_6706' })).toBe(false)
})

test('loco_reversed, power_on and connected', () => {
	const ctx = testCtx()
	expect(check(ctx, 'loco_reversed', { id: 'SLRG_115' })).toBe(true)
	expect(check(ctx, 'power_on')).toBe(false)
	expect(check(ctx, 'connected')).toBe(true)
	ctx.setConnected(false)
	expect(check(ctx, 'connected')).toBe(false)
})

test('loco_function_on follows the reported function state (M-5)', () => {
	const ctx = testCtx()
	expect(check(ctx, 'loco_function_on', { id: 'SP_6706', fn: 0 })).toBe(true)
	expect(check(ctx, 'loco_function_on', { id: 'SP_6706', fn: 1 })).toBe(false)
	ctx.state.apply({ kind: 'functions', id: 'SP_6706', functions: { 1: true } })
	expect(check(ctx, 'loco_function_on', { id: 'SP_6706', fn: 1 })).toBe(true)
})

function advanced(
	ctx: ReturnType<typeof testCtx>,
	id: string,
	options: Record<string, unknown>,
	image?: { width: number; height: number },
) {
	const def = buildFeedbacks(ctx)[id]
	if (!def || def.type !== 'advanced') throw new Error(`no advanced feedback ${id}`)
	return def.callback({ options, image } as never, {} as never) as {
		imageBuffer?: string
		imageBufferEncoding?: { pixelFormat: string }
		imageBufferPosition?: { x: number; y: number; width: number; height: number }
	}
}
const alphaAt = (r: ReturnType<typeof advanced>, col: number) => Buffer.from(r.imageBuffer!, 'base64')[col * 4 + 3]

test('loco_speed_bar sizes to the button and follows speed (M-8)', () => {
	const ctx = testCtx()
	const r = advanced(ctx, 'loco_speed_bar', { id: 'SP_6706' })
	const pos = r.imageBufferPosition!
	expect(r.imageBufferEncoding).toEqual({ pixelFormat: 'RGBA' })
	expect(Buffer.from(r.imageBuffer!, 'base64').length).toBe(pos.width * pos.height * 4)
	expect(alphaAt(r, 0)).toBe(0x80)
	ctx.state.setLocalSpeed('SP_6706', 100)
	const full = advanced(ctx, 'loco_speed_bar', { id: 'SP_6706' })
	expect(alphaAt(full, full.imageBufferPosition!.width - 1)).toBe(255)
	const wide = advanced(ctx, 'loco_speed_bar', { id: 'SP_6706' }, { width: 200, height: 100 })
	expect(wide.imageBufferPosition!.width).toBe(200 - 2 * Math.round(200 * 0.08))
})

test('loco_direction_arrow flips with direction (M-8)', () => {
	const ctx = testCtx()
	const B = { width: 72, height: 72 }
	expect(advanced(ctx, 'loco_direction_arrow', { id: 'SLRG_115' }).imageBuffer).toBe(
		drawArrow(B, 'left').buffer.toString('base64'),
	)
	expect(advanced(ctx, 'loco_direction_arrow', { id: 'Amtrak_298' }).imageBuffer).toBe(
		drawArrow(B, 'right').buffer.toString('base64'),
	)
})

test('arrow_icon draws the chosen arrow (M-8)', () => {
	const ctx = testCtx()
	const r = advanced(ctx, 'arrow_icon', { arrow: 'down' })
	expect(r.imageBuffer).toBe(drawArrow({ width: 72, height: 72 }, 'down').buffer.toString('base64'))
	expect(r.imageBufferPosition).toMatchObject({ x: 22, y: 42, width: 29, height: 23 })
})

test('unknown loco gives no image (M-8)', () => {
	const ctx = testCtx()
	expect(advanced(ctx, 'loco_speed_bar', { id: 'nope' })).toEqual({})
	expect(advanced(ctx, 'loco_direction_arrow', { id: 'nope' })).toEqual({})
})

test('loco_direction_arrow honours the side placement (review)', () => {
	const ctx = testCtx()
	const r = advanced(ctx, 'loco_direction_arrow', { id: 'Amtrak_298', placement: 'side' })
	expect(r.imageBuffer).toBe(drawArrow({ width: 72, height: 72 }, 'right', 'side').buffer.toString('base64'))
})
