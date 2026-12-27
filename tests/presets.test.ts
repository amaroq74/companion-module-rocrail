import { expect, test } from 'vitest'
import { buildVarIds } from '../src/ids.js'
import { buildPresets } from '../src/presets.js'
import { buildActions } from '../src/actions.js'
import { buildFeedbacks } from '../src/feedbacks.js'
import { testCtx } from './ctx.js'
import { loadedState } from './helpers.js'

function built() {
	const s = loadedState()
	return { s, ...buildPresets(s, buildVarIds(s.switchIds()), buildVarIds(s.locoIds())) }
}

type AnyPreset = {
	type: string
	style: { text: string; bgcolor: number; color: number }
	steps: {
		down: { actionId: string; options: Record<string, unknown> }[]
		rotate_left?: { actionId: string }[]
		rotate_right?: { actionId: string }[]
	}[]
	feedbacks: { feedbackId: string; options: Record<string, unknown>; style?: { bgcolor?: number; color?: number } }[]
}
const presetList = (p: Record<string, unknown>) => Object.entries(p) as [string, AnyPreset][]

test('one switch preset per switch in plan order', () => {
	const { s, structure, presets } = built()
	const section = structure.find((x) => x.id === 'switches')!
	const group = section.definitions[0] as { presets: string[] }
	const ids = group.presets.map((id) => (presets[id] as unknown as AnyPreset).steps[0].down[0].options.id)
	expect(ids).toEqual(s.switchIds())
})

test('switch preset uses switch_thrown feedback with 0x999900', () => {
	const { presets } = built()
	const p = presets['sw_City_Loop'] as unknown as AnyPreset
	expect(p.style.text).toBe('City Loop\\n$(rocrail:sw_City_Loop)')
	expect(p.steps[0].down[0].actionId).toBe('switch_toggle')
	expect(p.feedbacks[0]).toMatchObject({
		feedbackId: 'switch_thrown',
		options: { id: 'City Loop' },
		style: { bgcolor: 0x999900, color: 0x000000 },
	})
})

test('one dial preset per loco with rotate actions', () => {
	const { s, presets } = built()
	const dials = presetList(presets).filter(([id]) => id.startsWith('dial_'))
	expect(dials).toHaveLength(s.locoIds().length)
	const [, d] = dials.find(([id]) => id === 'dial_SP_6706')!
	expect(d.steps[0].rotate_right?.[0].actionId).toBe('loco_dial_up')
	expect(d.steps[0].rotate_left?.[0].actionId).toBe('loco_dial_down')
	expect(d.steps[0].down[0].actionId).toBe('loco_stop')
})

test('pressing the loco speed gauge sets 50%', () => {
	const { presets } = built()
	expect(P(presets, 'lc_SP_6706_stop').steps[0].down).toEqual([
		{ actionId: 'loco_speed_percent', options: { id: 'SP_6706', percent: 50 } },
	])
})

test('power and all stop presets', () => {
	const { presets } = built()
	expect((presets['all_stop'] as unknown as AnyPreset).style.bgcolor).toBe(0xff0000)
	expect((presets['power_toggle'] as unknown as AnyPreset).feedbacks[0].feedbackId).toBe('power_on')
})

test('every preset in the structure exists and no preset references an id absent from the plan', () => {
	const { s, structure, presets } = built()
	const known = new Set([...s.switchIds(), ...s.locoIds()])
	for (const section of structure)
		for (const g of section.definitions as { presets: string[] }[])
			for (const id of g.presets) expect(presets[id]).toBeDefined()
	for (const [, p] of presetList(presets)) {
		const refs = [
			...p.steps.flatMap((st) => [...st.down, ...(st.rotate_left ?? []), ...(st.rotate_right ?? [])]),
			...p.feedbacks,
		]
		for (const r of refs as { options: Record<string, unknown> }[])
			if ('id' in r.options) expect(known.has(String(r.options.id))).toBe(true)
	}
})

const P = (presets: Record<string, unknown>, id: string) =>
	presets[id] as unknown as AnyPreset & { style: { alignment?: string; size?: unknown } }

test('loco presets use drawn arrows and the speed bar (M-8)', () => {
	const { presets } = built()
	const dir = P(presets, 'lc_SP_6706_dir')
	expect(dir.style.text).toBe('SP_6706')
	expect(dir.style).toMatchObject({ alignment: 'center:top', size: '14' })
	expect(dir.feedbacks.map((f) => f.feedbackId)).toEqual(['loco_reversed', 'loco_direction_arrow'])
	expect(P(presets, 'lc_SP_6706_up').feedbacks[0]).toMatchObject({ feedbackId: 'arrow_icon', options: { arrow: 'up' } })
	expect(P(presets, 'lc_SP_6706_down').feedbacks[0]).toMatchObject({
		feedbackId: 'arrow_icon',
		options: { arrow: 'down' },
	})
	const stop = P(presets, 'lc_SP_6706_stop')
	expect(stop.style.text).toBe('SP_6706\\n$(rocrail:lc_SP_6706_speed)')
	// A fixed size keeps the two text lines clear of the bar (review finding).
	// 14 px keeps a two-line name plus the speed above the bar (user feedback; was 18).
	expect(stop.style).toMatchObject({ alignment: 'center:top', size: '14' })
	expect(stop.feedbacks.map((f) => f.feedbackId)).toEqual(['loco_stopped', 'loco_speed_bar'])
})

test('lights preset toggles F0 and lights up (M-8)', () => {
	const { presets } = built()
	const l = P(presets, 'lc_SP_6706_lights')
	expect(l.style.text).toBe('SP_6706\\nLights')
	expect(l.steps[0].down[0]).toMatchObject({
		actionId: 'loco_function',
		options: { id: 'SP_6706', fn: 0, mode: 'toggle' },
	})
	expect(l.feedbacks[0]).toMatchObject({
		feedbackId: 'loco_function_on',
		options: { id: 'SP_6706', fn: 0 },
		style: { bgcolor: 0xcccc00, color: 0x000000 },
	})
})

test('loco group order (M-8)', () => {
	const { structure } = built()
	const group = (structure.find((x) => x.id === 'locos')!.definitions as { id: string; presets: string[] }[]).find(
		(g) => g.id === 'loco_SP_6706',
	)!
	expect(group.presets).toEqual(['dir', 'up', 'stop', 'down', 'lights'].map((k) => `lc_SP_6706_${k}`))
})

test('dial shows arrow and bar (M-8)', () => {
	const { presets } = built()
	expect(P(presets, 'dial_SP_6706').feedbacks.map((f) => f.feedbackId)).toEqual([
		'loco_stopped',
		'loco_direction_arrow',
		'loco_speed_bar',
	])
})

test('dial uses small text and the side arrow, so text, arrow and bar never overlap (review)', () => {
	const { presets } = built()
	const d = P(presets, 'dial_SP_6706')
	expect(d.style).toMatchObject({ alignment: 'left:top', size: '14' })
	expect(d.feedbacks.find((f) => f.feedbackId === 'loco_direction_arrow')!.options).toEqual({
		id: 'SP_6706',
		placement: 'side',
	})
})

test('presets leave the top bar to Companion, so the button number shows (user feedback)', () => {
	const { presets } = built()
	for (const [, p] of presetList(presets)) expect(p.style).not.toHaveProperty('show_topbar')
})

test('every preset feedback and action sets all of its options (user feedback)', () => {
	const { presets } = built()
	const ctx = testCtx()
	const fbDefs = buildFeedbacks(ctx)
	const actDefs = buildActions(ctx)
	const missing: string[] = []
	for (const [pid, p] of presetList(presets)) {
		for (const f of p.feedbacks)
			for (const o of (fbDefs[f.feedbackId] || { options: [] }).options)
				if (!(o.id in f.options)) missing.push(`${pid} feedback ${f.feedbackId}.${o.id}`)
		for (const st of p.steps)
			for (const a of [...st.down, ...(st.rotate_left ?? []), ...(st.rotate_right ?? [])] as {
				actionId: string
				options: Record<string, unknown>
			}[])
				for (const o of (actDefs[a.actionId] || { options: [] }).options)
					if (!(o.id in a.options)) missing.push(`${pid} action ${a.actionId}.${o.id}`)
	}
	expect([...new Set(missing.map((m) => m.replace(/^\S+ /, '')))]).toEqual([])
})
