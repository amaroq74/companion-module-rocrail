import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { cmd, parseMessage } from '../src/protocol/messages.js'

const fixture = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8').trim()

describe('parseMessage', () => {
	test('parses lclist fixture', () => {
		const [ev] = parseMessage(fixture('lclist.xml'))
		expect(ev.kind).toBe('loco-list')
		if (ev.kind !== 'loco-list') return
		expect(ev.locos.map((l) => l.id)).toEqual([
			'CalTrain_914',
			'SLRG_115',
			'SP_5017',
			'SP_999',
			'Amtrak_298',
			'SP_6706',
		])
		for (const l of ev.locos) expect(typeof l.V).toBe('number')
		const slrg = ev.locos.find((l) => l.id === 'SLRG_115')
		expect(slrg).toMatchObject({ forward: false, Vmax: 100, Vmode: 'percent' })
	})

	test('parses swlist fixture', () => {
		const [ev] = parseMessage(fixture('swlist.xml'))
		expect(ev.kind).toBe('switch-list')
		if (ev.kind !== 'switch-list') return
		expect(ev.switches).toHaveLength(21)
		expect(ev.switches.map((s) => s.id)).toContain('City Loop')
		expect(ev.switches.find((s) => s.id === 'Coal Mine')?.pos).toBe('turnout')
	})

	test('parses captured state broadcast', () => {
		const [line] = fixture('broadcasts.txt').split('\n')
		expect(parseMessage(line)).toEqual([{ kind: 'power', on: false }])
	})

	test('parses sw broadcast', () => {
		expect(parseMessage('<sw id="Crossover" state="turnout"/>')).toEqual([
			{ kind: 'switch', id: 'Crossover', pos: 'turnout' },
		])
	})

	test('sw without state ignored', () => {
		expect(parseMessage('<sw id="Crossover" cmd="turnout"/>')).toEqual([])
	})

	test('parses lc broadcast', () => {
		expect(parseMessage('<lc id="SP_6706" dir="false" V="12"/>')).toEqual([
			{ kind: 'loco', loco: { id: 'SP_6706', forward: false, V: 12 } },
		])
	})

	test('lc without V', () => {
		const [ev] = parseMessage('<lc id="SP_6706" dir="true"/>')
		expect(ev.kind === 'loco' && ev.loco.V).toBeUndefined()
	})

	test('parses power', () => {
		expect(parseMessage('<state power="true"/>')).toEqual([{ kind: 'power', on: true }])
	})

	test('decodes entities in ids', () => {
		expect(parseMessage('<sw id="A&amp;B" state="straight"/>')).toEqual([
			{ kind: 'switch', id: 'A&B', pos: 'straight' },
		])
	})

	test('decodes numeric character references in ids (M-2)', () => {
		expect(parseMessage('<sw id="Br&#252;cke" state="straight"/>')).toEqual([
			{ kind: 'switch', id: 'Brücke', pos: 'straight' },
		])
		expect(parseMessage('<sw id="Br&#xFC;cke" state="straight"/>')).toEqual([
			{ kind: 'switch', id: 'Brücke', pos: 'straight' },
		])
	})

	test('lclist carries F0 in fn and F1 and up as the fx bitmask (M-5)', () => {
		const [ev] = parseMessage('<lclist><lc id="A" fn="true" fx="5"/></lclist>')
		expect(ev.kind === 'loco-list' && ev.locos[0].functions).toMatchObject({
			0: true,
			1: true,
			2: false,
			3: true,
			4: false,
			28: false,
		})
	})

	test('lc broadcast carries F0 only (M-5)', () => {
		expect(parseMessage('<lc id="A" V="0" fn="false"/>')).toEqual([
			{ kind: 'loco', loco: { id: 'A', V: 0, functions: { 0: false } } },
		])
	})

	test('parses the full fn broadcast (M-5)', () => {
		// Captured 2026-12-22, trimmed to F4.
		const xml = '<fn id="Amtrak_298" addr="7" fncnt="4" f0="false" f1="true" f2="false" f3="false" f4="false"/>'
		expect(parseMessage(xml)).toEqual([
			{ kind: 'functions', id: 'Amtrak_298', functions: { 0: false, 1: true, 2: false, 3: false, 4: false } },
		])
	})

	test('fn command echo takes F0 from its fn attribute (M-5)', () => {
		expect(parseMessage('<fn id="A" fnchanged="1" f1="true" fn="false"/>')).toEqual([
			{ kind: 'functions', id: 'A', functions: { 0: false, 1: true } },
		])
	})

	test('malformed returns empty', () => {
		expect(() => parseMessage('<lc id=')).not.toThrow()
		expect(parseMessage('<lc id=')).toEqual([])
	})

	test('unknown tag returns empty', () => {
		expect(parseMessage('<auto cmd="off"/>')).toEqual([])
	})
})

describe('cmd', () => {
	test('list and state requests', () => {
		expect(cmd.locoList()).toBe('<model cmd="lclist"/>')
		expect(cmd.switchList()).toBe('<model cmd="swlist"/>')
		expect(cmd.getState()).toBe('<sys cmd="getstate"/>')
	})
	test('power', () => {
		expect(cmd.power(true)).toBe('<sys cmd="go"/>')
		expect(cmd.power(false)).toBe('<sys cmd="stop"/>')
		expect(cmd.emergencyStop()).toBe('<sys cmd="ebreak"/>')
	})
	test('switch', () => {
		expect(cmd.switch('City Loop', 'turnout')).toBe('<sw id="City Loop" cmd="turnout"/>')
	})
	test('loco speed and direction', () => {
		expect(cmd.locoSpeed('SP_6706', 25, true)).toBe('<lc id="SP_6706" V="25" dir="true"/>')
		expect(cmd.locoDirection('SP_6706', false, 0)).toBe('<lc id="SP_6706" V="0" dir="false"/>')
	})
	test('loco function', () => {
		expect(cmd.locoFunction('SP_6706', 2, true)).toBe('<fn id="SP_6706" fnchanged="2" f2="true"/>')
	})
	test('escapes ids in commands', () => {
		expect(cmd.switch('A&"B<', 'turnout')).toContain('id="A&amp;&quot;B&lt;"')
	})
})

describe('cmd carries both speed and direction (review I-1)', () => {
	test('speed command keeps direction', () => {
		expect(cmd.locoSpeed('SLRG_115', 20, false)).toBe('<lc id="SLRG_115" V="20" dir="false"/>')
	})
	test('direction command keeps speed', () => {
		expect(cmd.locoDirection('SLRG_115', true, 15)).toBe('<lc id="SLRG_115" V="15" dir="true"/>')
	})
})
