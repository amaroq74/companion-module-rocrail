import { expect, test } from 'vitest'
import Mod from '../src/main.js'

test('module default export is a class', () => {
	expect(typeof Mod).toBe('function')
})
