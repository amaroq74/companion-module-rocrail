import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { SpeedController } from '../src/speed.js'
import { LayoutState } from '../src/state.js'

let state: LayoutState
let sent: [string, number][]
let speed: SpeedController

beforeEach(() => {
	vi.useFakeTimers()
	state = new LayoutState()
	state.apply({ kind: 'loco-list', locos: [{ id: 'A', V: 0, Vmode: 'percent' }, { id: 'B', V: 0 }, { id: 'K', Vmode: 'kmh', Vmax: 120 }] })
	sent = []
	speed = new SpeedController(state, (id, V) => sent.push([id, V]), { coalesceMs: 50, echoMs: 300, now: () => Date.now() })
})
afterEach(() => vi.useRealTimers())

describe('SpeedController', () => {
	test('first change sends immediately', () => {
		speed.set('A', 10)
		expect(sent).toEqual([['A', 10]])
		expect(state.loco('A')?.V).toBe(10)
	})

	test('20 steps within 40ms send at most 2 commands and last equals final value', () => {
		for (let i = 0; i < 20; i++) {
			speed.step('A', 2)
			vi.advanceTimersByTime(2)
		}
		expect(state.loco('A')?.V).toBe(40)
		vi.advanceTimersByTime(100)
		expect(sent).toEqual([
			['A', 2],
			['A', 40],
		])
	})

	test('no trailing send when value unchanged', () => {
		speed.set('A', 10)
		vi.advanceTimersByTime(200)
		expect(sent).toEqual([['A', 10]])
	})

	test('locos coalesce independently', () => {
		speed.set('A', 10)
		speed.set('B', 20)
		expect(sent).toEqual([
			['A', 10],
			['B', 20],
		])
	})

	test('clamps at Vmax and 0', () => {
		speed.set('A', 150)
		expect(state.loco('A')?.V).toBe(100)
		speed.set('K', 500)
		expect(state.loco('K')?.V).toBe(120)
		speed.set('B', -5)
		expect(state.loco('B')?.V).toBe(0)
	})

	test('step below zero stays 0 and never touches direction', () => {
		speed.step('A', -5)
		expect(state.loco('A')).toMatchObject({ V: 0, forward: true })
	})

	test('step on unknown V starts from 0', () => {
		state.apply({ kind: 'loco', loco: { id: 'N' } })
		speed.step('N', 5)
		expect(sent).toEqual([['N', 5]])
	})

	test('unknown loco is ignored', () => {
		speed.step('Nope', 5)
		expect(sent).toEqual([])
	})

	test('remote V suppressed within 300ms', () => {
		speed.set('A', 10)
		vi.advanceTimersByTime(299)
		expect(speed.acceptRemoteSpeed('A', 10)).toBe(false)
	})

	test('remote V accepted after suppression window', () => {
		speed.set('A', 10)
		expect(speed.acceptRemoteSpeed('B', 10)).toBe(true)
		vi.advanceTimersByTime(301)
		expect(speed.acceptRemoteSpeed('A', 10)).toBe(true)
	})

	test('cancelAll stops pending send', () => {
		speed.set('A', 10)
		speed.set('A', 30)
		speed.cancelAll()
		vi.advanceTimersByTime(200)
		expect(sent).toEqual([['A', 10]])
	})
})

describe('review fixes', () => {
	test('local change callback fires on every set (I-2)', () => {
		const changed: string[] = []
		const s2 = new SpeedController(state, () => {}, { coalesceMs: 50, echoMs: 300, onLocalChange: (id) => changed.push(id) })
		s2.step('A', 2)
		s2.step('A', 2)
		expect(changed).toEqual(['A', 'A'])
	})

	test('a remote value we never sent is accepted inside the window (I-3)', () => {
		speed.set('A', 40)
		vi.advanceTimersByTime(100)
		expect(speed.acceptRemoteSpeed('A', 0)).toBe(true)
	})

	test('an echo of a value we sent is suppressed inside the window (I-3)', () => {
		speed.step('A', 2)
		vi.advanceTimersByTime(10)
		speed.step('A', 2)
		expect(speed.acceptRemoteSpeed('A', 2)).toBe(false)
		vi.advanceTimersByTime(301)
		expect(speed.acceptRemoteSpeed('A', 2)).toBe(true)
	})

	test('stop sends 0 immediately even while coalescing (I-4)', () => {
		speed.set('A', 10)
		speed.set('A', 30)
		speed.stop('A')
		expect(sent).toEqual([
			['A', 10],
			['A', 0],
		])
		vi.advanceTimersByTime(200)
		expect(sent.at(-1)).toEqual(['A', 0])
		expect(state.loco('A')?.V).toBe(0)
	})
})
