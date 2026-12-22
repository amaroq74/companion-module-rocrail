import { expect, test } from 'vitest'
import { buildVarIds } from '../src/ids.js'
import { buildVariableDefinitions, buildVariableValues } from '../src/variables.js'
import { loadedState } from './helpers.js'

test('variables show Thrown/Closed and Forward/Reverse', () => {
	const s = loadedState()
	const sw = buildVarIds(s.switchIds())
	const lc = buildVarIds(s.locoIds())
	const v = buildVariableValues(s, sw, lc, true)
	expect(v.sw_Coal_Mine).toBe('Thrown')
	expect(v.sw_Mountain_Yard).toBe('Closed')
	expect(v.lc_SLRG_115_dir).toBe('Reverse')
	expect(v.lc_Amtrak_298_dir).toBe('Forward')
	expect(v.lc_Amtrak_298_speed).toBe(0)
	expect(v.power).toBe('off')
	expect(v.connected).toBe(true)
})

test('Middle Yard and Mountain Yard get distinct variables', () => {
	const s = loadedState()
	const defs = buildVariableDefinitions(s, buildVarIds(s.switchIds()), buildVarIds(s.locoIds()))
	expect(defs).toHaveProperty('sw_Middle_Yard')
	expect(defs).toHaveProperty('sw_Mountain_Yard')
	expect(defs.sw_Middle_Yard.name).toContain('Middle Yard')
})
