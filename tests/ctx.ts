import { SpeedController } from '../src/speed.js'
import type { Ctx } from '../src/actions.js'
import { loadedState } from './helpers.js'

export interface TestCtx extends Ctx {
	sent: string[]
	logs: string[]
	setConnected(c: boolean): void
}

/** A Ctx over the captured layout with a recording stub client. */
export function testCtx(): TestCtx {
	const state = loadedState()
	const sent: string[] = []
	const logs: string[] = []
	let connected = true
	const client = {
		get connected() {
			return connected
		},
		send(body: string) {
			if (!connected) return false
			sent.push(body)
			return true
		},
	}
	const speed = new SpeedController(state, (id, V) => client.send(`<lc id="${id}" V="${V}"/>`), { coalesceMs: 50, echoMs: 300 })
	return {
		state,
		speed,
		client,
		config: { host: 'h', port: 8051, buttonStep: 5, dialStep: 2 },
		log: (level, msg) => logs.push(`${level}: ${msg}`),
		sent,
		logs,
		setConnected: (c) => {
			connected = c
		},
	}
}
