import { describe, expect, test, vi } from 'vitest'
import { buildActions } from '../src/actions.js'
import { testCtx } from './ctx.js'

async function run(ctx: ReturnType<typeof testCtx>, actionId: string, options: Record<string, unknown> = {}) {
	const def = buildActions(ctx)[actionId]
	if (!def) throw new Error(`no action ${actionId}`)
	await def.callback({ id: 'x', controlId: 'c', actionId, options } as never, {} as never)
}

describe('actions', () => {
	test('switch_toggle sends turnout when straight and straight when turnout', async () => {
		const ctx = testCtx()
		expect(ctx.state.switchPos('Mountain Yard')).toBe('straight')
		await run(ctx, 'switch_toggle', { id: 'Mountain Yard' })
		expect(ctx.state.switchPos('Coal Mine')).toBe('turnout')
		await run(ctx, 'switch_toggle', { id: 'Coal Mine' })
		expect(ctx.sent).toEqual(['<sw id="Mountain Yard" cmd="turnout"/>', '<sw id="Coal Mine" cmd="straight"/>'])
	})

	test('switch_straight and switch_turnout are absolute', async () => {
		const ctx = testCtx()
		await run(ctx, 'switch_straight', { id: 'Coal Mine' })
		await run(ctx, 'switch_turnout', { id: 'Coal Mine' })
		expect(ctx.sent).toEqual(['<sw id="Coal Mine" cmd="straight"/>', '<sw id="Coal Mine" cmd="turnout"/>'])
	})

	test('loco_dir_toggle sends absolute direction', async () => {
		const ctx = testCtx()
		expect(ctx.state.loco('SLRG_115')?.forward).toBe(false)
		await run(ctx, 'loco_dir_toggle', { id: 'SLRG_115' })
		await run(ctx, 'loco_reverse', { id: 'Amtrak_298' })
		await run(ctx, 'loco_forward', { id: 'Amtrak_298' })
		expect(ctx.sent).toEqual([
			'<lc id="SLRG_115" V="0" dir="true"/>',
			'<lc id="Amtrak_298" V="0" dir="false"/>',
			'<lc id="Amtrak_298" V="0" dir="true"/>',
		])
	})

	test('loco_speed_up uses buttonStep 5', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_speed_up', { id: 'SP_6706' })
		expect(ctx.sent).toEqual(['<lc id="SP_6706" V="5" dir="true"/>'])
	})

	test('loco_speed_up honours a step option', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_speed_up', { id: 'SP_6706', step: 10 })
		expect(ctx.state.loco('SP_6706')?.V).toBe(10)
	})

	test('loco_speed_set, loco_speed_down and loco_stop', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_speed_set', { id: 'SP_6706', V: 50 })
		expect(ctx.state.loco('SP_6706')?.V).toBe(50)
		await run(ctx, 'loco_speed_down', { id: 'SP_6706' })
		expect(ctx.state.loco('SP_6706')?.V).toBe(45)
		await run(ctx, 'loco_stop', { id: 'SP_6706' })
		expect(ctx.state.loco('SP_6706')?.V).toBe(0)
	})

	test('loco_speed_percent sets a share of the loco maximum', async () => {
		const ctx = testCtx()
		ctx.state.apply({
			kind: 'loco-list',
			locos: [
				{ id: 'K', V: 0, Vmode: 'kmh', Vmax: 160 },
				{ id: 'P', V: 90, Vmode: 'percent' },
			],
		})
		await run(ctx, 'loco_speed_percent', { id: 'K', percent: 50 })
		await run(ctx, 'loco_speed_percent', { id: 'P', percent: 50 })
		expect(ctx.state.loco('K')?.V).toBe(80)
		expect(ctx.state.loco('P')?.V).toBe(50)
	})

	test('loco_dial_up uses dialStep 2', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_dial_up', { id: 'SP_6706' })
		await run(ctx, 'loco_dial_down', { id: 'Amtrak_298' })
		expect(ctx.state.loco('SP_6706')?.V).toBe(2)
		expect(ctx.state.loco('Amtrak_298')?.V).toBe(0)
	})

	test('loco_function on, off and toggle', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_function', { id: 'SP_6706', fn: 0, mode: 'on' })
		await run(ctx, 'loco_function', { id: 'SP_6706', fn: 0, mode: 'toggle' })
		await run(ctx, 'loco_function', { id: 'SP_6706', fn: 3, mode: 'toggle' })
		expect(ctx.sent).toEqual([
			'<fn id="SP_6706" fnchanged="0" f0="true"/>',
			'<fn id="SP_6706" fnchanged="0" f0="false"/>',
			'<fn id="SP_6706" fnchanged="3" f3="true"/>',
		])
	})

	test('loco_function toggles from the reported state and refreshes the display (M-5)', async () => {
		const ctx = testCtx()
		// The loco list reports SP_6706 F0 on, so a toggle turns it off.
		await run(ctx, 'loco_function', { id: 'SP_6706', fn: 0, mode: 'toggle' })
		expect(ctx.sent).toEqual(['<fn id="SP_6706" fnchanged="0" f0="false"/>'])
		expect(ctx.changes).toEqual(['SP_6706'])
	})

	test('power actions', async () => {
		const ctx = testCtx()
		await run(ctx, 'power_on')
		await run(ctx, 'power_off')
		await run(ctx, 'emergency_stop')
		expect(ctx.sent).toEqual(['<sys cmd="go"/>', '<sys cmd="stop"/>', '<sys cmd="ebreak"/>'])
	})

	test('power_toggle sends stop when on', async () => {
		const ctx = testCtx()
		ctx.state.apply({ kind: 'power', on: true })
		await run(ctx, 'power_toggle')
		expect(ctx.sent).toEqual(['<sys cmd="stop"/>'])
	})

	test('drops commands while disconnected', async () => {
		const ctx = testCtx()
		ctx.setConnected(false)
		await run(ctx, 'switch_toggle', { id: 'Coal Mine' })
		await run(ctx, 'loco_speed_up', { id: 'SP_6706' })
		expect(ctx.sent).toEqual([])
		expect(ctx.state.loco('SP_6706')?.V).toBe(0)
		expect(ctx.logs.some((l) => l.startsWith('warn'))).toBe(true)
	})

	test('unknown id is a logged no-op', async () => {
		const ctx = testCtx()
		await run(ctx, 'switch_toggle', { id: 'Gone' })
		await run(ctx, 'loco_speed_up', { id: 'Ghost' })
		expect(ctx.sent).toEqual([])
		expect(ctx.logs.filter((l) => l.startsWith('warn'))).toHaveLength(2)
	})

	test('id dropdowns list the plan', () => {
		const ctx = testCtx()
		const defs = buildActions(ctx)
		const def = defs.switch_toggle as { options: { id: string; choices?: { id: string }[] }[] }
		const opt = def.options.find((o) => o.id === 'id') as { choices: { id: string }[] }
		expect(opt.choices.map((c) => c.id)).toContain('City Loop')
	})
})

describe('review fixes', () => {
	test('speed commands carry the loco direction (I-1)', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_speed_up', { id: 'SLRG_115' })
		expect(ctx.sent).toEqual(['<lc id="SLRG_115" V="5" dir="false"/>'])
	})

	test('speed and direction actions report a local change (I-2)', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_dial_up', { id: 'SP_6706' })
		await run(ctx, 'loco_dir_toggle', { id: 'SP_6706' })
		expect(ctx.changes).toEqual(['SP_6706', 'SP_6706'])
	})

	test('two quick direction toggles flip back (M-6)', async () => {
		const ctx = testCtx()
		await run(ctx, 'loco_dir_toggle', { id: 'Amtrak_298' })
		await run(ctx, 'loco_dir_toggle', { id: 'Amtrak_298' })
		expect(ctx.sent).toEqual(['<lc id="Amtrak_298" V="0" dir="false"/>', '<lc id="Amtrak_298" V="0" dir="true"/>'])
	})

	test('emergency stop cancels a pending dial value (I-4)', async () => {
		vi.useFakeTimers()
		const ctx = testCtx()
		await run(ctx, 'loco_dial_up', { id: 'SP_6706' })
		await run(ctx, 'loco_dial_up', { id: 'SP_6706' })
		await run(ctx, 'emergency_stop')
		vi.advanceTimersByTime(200)
		vi.useRealTimers()
		expect(ctx.sent).toEqual(['<lc id="SP_6706" V="2" dir="true"/>', '<sys cmd="ebreak"/>'])
		expect(ctx.state.loco('SP_6706')?.V).toBe(0)
	})

	test('power off cancels a pending dial value (I-4)', async () => {
		vi.useFakeTimers()
		const ctx = testCtx()
		await run(ctx, 'loco_dial_up', { id: 'SP_6706' })
		await run(ctx, 'loco_dial_up', { id: 'SP_6706' })
		await run(ctx, 'power_off')
		vi.advanceTimersByTime(200)
		vi.useRealTimers()
		expect(ctx.sent).toEqual(['<lc id="SP_6706" V="2" dir="true"/>', '<sys cmd="stop"/>'])
	})
})
