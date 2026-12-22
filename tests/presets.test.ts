import { expect, test } from 'vitest'
import { buildVarIds } from '../src/ids.js'
import { buildPresets } from '../src/presets.js'
import { loadedState } from './helpers.js'

function built() {
	const s = loadedState()
	return { s, ...buildPresets(s, buildVarIds(s.switchIds()), buildVarIds(s.locoIds())) }
}

type AnyPreset = {
	type: string
	style: { text: string; bgcolor: number; color: number }
	steps: { down: { actionId: string; options: Record<string, unknown> }[]; rotate_left?: { actionId: string }[]; rotate_right?: { actionId: string }[] }[]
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
	expect(p.feedbacks[0]).toMatchObject({ feedbackId: 'switch_thrown', options: { id: 'City Loop' }, style: { bgcolor: 0x999900, color: 0x000000 } })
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

test('power and all stop presets', () => {
	const { presets } = built()
	expect((presets['all_stop'] as unknown as AnyPreset).style.bgcolor).toBe(0xff0000)
	expect((presets['power_toggle'] as unknown as AnyPreset).feedbacks[0].feedbackId).toBe('power_on')
})

test('every preset in the structure exists and no preset references an id absent from the plan', () => {
	const { s, structure, presets } = built()
	const known = new Set([...s.switchIds(), ...s.locoIds()])
	for (const section of structure)
		for (const g of section.definitions as { presets: string[] }[]) for (const id of g.presets) expect(presets[id]).toBeDefined()
	for (const [, p] of presetList(presets)) {
		const refs = [...p.steps.flatMap((st) => [...st.down, ...(st.rotate_left ?? []), ...(st.rotate_right ?? [])]), ...p.feedbacks]
		for (const r of refs as { options: Record<string, unknown> }[]) if ('id' in r.options) expect(known.has(String(r.options.id))).toBe(true)
	}
})
