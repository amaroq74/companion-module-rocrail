import { expect, test } from 'vitest'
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
