import { describe, expect, test } from 'vitest'
import { DEFAULT_CONFIG, withDefaults, type ModuleConfig } from '../src/config.js'

describe('withDefaults (M-3)', () => {
	test('numeric fields stored as strings become numbers', () => {
		const c = withDefaults({ port: '8052', buttonStep: '10' } as unknown as Partial<ModuleConfig>)
		expect(c.port).toBe(8052)
		expect(c.buttonStep).toBe(10)
	})

	test('null or non-numeric values fall back to the defaults', () => {
		const c = withDefaults({ port: null, buttonStep: 'abc', dialStep: NaN } as unknown as Partial<ModuleConfig>)
		expect(c.port).toBe(DEFAULT_CONFIG.port)
		expect(c.buttonStep).toBe(DEFAULT_CONFIG.buttonStep)
		expect(c.dialStep).toBe(DEFAULT_CONFIG.dialStep)
	})

	test('a null host falls back to the default', () => {
		expect(withDefaults({ host: null } as unknown as Partial<ModuleConfig>).host).toBe(DEFAULT_CONFIG.host)
	})
})
