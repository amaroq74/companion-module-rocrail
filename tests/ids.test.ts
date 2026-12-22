import { expect, test } from 'vitest'
import { buildVarIds } from '../src/ids.js'

test('buildVarIds handles spaces and collisions', () => {
	const m = buildVarIds(['Main Yard 1', 'Main_Yard_1', 'A&B', 'Brücke'])
	expect([...m.values()]).toEqual(['Main_Yard_1', 'Main_Yard_1_2', 'A_B', 'Br_cke'])
})
