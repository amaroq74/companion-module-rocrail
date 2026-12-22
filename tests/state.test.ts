import { describe, expect, test } from 'vitest'
import { LayoutState } from '../src/state.js'
import { loadedState } from './helpers.js'

describe('LayoutState', () => {
	test('lists populate state', () => {
		const s = loadedState()
		expect(s.locoIds()).toEqual(['CalTrain_914', 'SLRG_115', 'SP_5017', 'SP_999', 'Amtrak_298', 'SP_6706'])
		expect(s.switchIds()).toHaveLength(21)
		expect(s.switchPos('Coal Mine')).toBe('turnout')
		expect(s.loco('SLRG_115')).toEqual({ id: 'SLRG_115', V: 0, forward: false, Vmax: 100 })
	})

	test('list event reports planReplaced', () => {
		const s = new LayoutState()
		const ch = s.apply({ kind: 'switch-list', switches: [{ id: 'A', pos: 'straight' }] })
		expect(ch.planReplaced).toBe(true)
		expect(ch.switches).toEqual(['A'])
	})

	test('switch event updates pos and reports change', () => {
		const s = loadedState()
		const ch = s.apply({ kind: 'switch', id: 'City Loop', pos: 'turnout' })
		expect(s.switchPos('City Loop')).toBe('turnout')
		expect(ch).toEqual({ switches: ['City Loop'], locos: [] })
	})

	test('power event', () => {
		const s = new LayoutState()
		expect(s.power).toBe(false)
		const ch = s.apply({ kind: 'power', on: true })
		expect(s.power).toBe(true)
		expect(ch.power).toBe(true)
	})

	test('lc without V keeps previous V', () => {
		const s = loadedState()
		s.apply({ kind: 'loco', loco: { id: 'SP_6706', V: 30 } })
		s.apply({ kind: 'loco', loco: { id: 'SP_6706', forward: false } })
		expect(s.loco('SP_6706')).toMatchObject({ V: 30, forward: false })
	})

	test('new loco defaults V 0 forward', () => {
		const s = new LayoutState()
		s.apply({ kind: 'loco', loco: { id: 'X' } })
		expect(s.loco('X')).toEqual({ id: 'X', V: 0, forward: true, Vmax: 100 })
	})

	test('kmh loco uses V_max as Vmax', () => {
		const s = new LayoutState()
		s.apply({ kind: 'loco-list', locos: [{ id: 'K', Vmode: 'kmh', Vmax: 160 }] })
		expect(s.loco('K')?.Vmax).toBe(160)
	})

	test('percent loco Vmax 100', () => {
		const s = new LayoutState()
		s.apply({ kind: 'loco-list', locos: [{ id: 'P', Vmode: 'percent', Vmax: 80 }] })
		expect(s.loco('P')?.Vmax).toBe(100)
	})

	test('list replaces stale ids', () => {
		const s = loadedState()
		s.apply({ kind: 'loco-list', locos: [{ id: 'Only' }] })
		expect(s.locoIds()).toEqual(['Only'])
		expect(s.loco('SP_6706')).toBeUndefined()
		expect(s.switchIds()).toHaveLength(21)
	})

	test('setLocalSpeed updates V', () => {
		const s = loadedState()
		s.setLocalSpeed('SP_6706', 42)
		expect(s.loco('SP_6706')?.V).toBe(42)
	})
})

describe('LayoutState functions', () => {
	test('function state defaults off and is remembered per loco', () => {
		const s = loadedState()
		expect(s.functionOn('SP_6706', 0)).toBe(false)
		s.setFunction('SP_6706', 0, true)
		expect(s.functionOn('SP_6706', 0)).toBe(true)
		expect(s.functionOn('Amtrak_298', 0)).toBe(false)
	})

	test('repeated reports with nothing new report no change (M-9)', () => {
		const s = loadedState()
		s.apply({ kind: 'power', on: true })
		s.apply({ kind: 'switch', id: 'City Loop', pos: 'turnout' })
		s.apply({ kind: 'loco', loco: { id: 'SP_6706', V: 30, forward: false } })
		expect(s.apply({ kind: 'power', on: true })).toEqual({ switches: [], locos: [] })
		expect(s.apply({ kind: 'switch', id: 'City Loop', pos: 'turnout' })).toEqual({ switches: [], locos: [] })
		expect(s.apply({ kind: 'loco', loco: { id: 'SP_6706', V: 30, forward: false } })).toEqual({
			switches: [],
			locos: [],
		})
	})
})
