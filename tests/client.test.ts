import { afterEach, describe, expect, test } from 'vitest'
import { RocrailClient, type ClientStatus } from '../src/client.js'
import type { RocrailEvent } from '../src/protocol/messages.js'
import { startFakeRocrail, type FakeRocrail } from './fake-rocrail.js'

let fake: FakeRocrail | undefined
let client: RocrailClient | undefined
afterEach(async () => {
	await client?.stop()
	await fake?.close()
	client = fake = undefined
})

function until(cond: () => boolean, ms = 3000): Promise<void> {
	return new Promise((resolve, reject) => {
		const t0 = Date.now()
		const tick = () => (cond() ? resolve() : Date.now() - t0 > ms ? reject(new Error('timeout')) : setTimeout(tick, 10))
		tick()
	})
}

async function connected(opts: Partial<ConstructorParameters<typeof RocrailClient>[0]> = {}) {
	fake = await startFakeRocrail()
	const statuses: ClientStatus[] = []
	const events: RocrailEvent[] = []
	client = new RocrailClient({ host: '127.0.0.1', port: fake.port, reconnectDelaysMs: [50, 100], ...opts })
	client.on('status', (s: ClientStatus) => statuses.push(s))
	client.on('event', (e: RocrailEvent) => events.push(e))
	client.start()
	await until(() => statuses.at(-1) === 'ok')
	return { statuses, events }
}

describe('RocrailClient', () => {
	test('requests lists and state on connect and reports ok', async () => {
		const { events, statuses } = await connected()
		expect(fake!.received).toEqual(['<model cmd="lclist"/>', '<model cmd="swlist"/>', '<sys cmd="getstate"/>'])
		expect(statuses[0]).toBe('connecting')
		expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(['loco-list', 'switch-list']))
	})

	test('emits switch event from broadcast', async () => {
		const { events } = await connected()
		fake!.broadcast('<sw id="City Loop" state="turnout"/>')
		await until(() => events.some((e) => e.kind === 'switch'))
		expect(events.find((e) => e.kind === 'switch')).toEqual({ kind: 'switch', id: 'City Loop', pos: 'turnout' })
	})

	test('send writes a framed command', async () => {
		await connected()
		expect(client!.send('<sys cmd="go"/>')).toBe(true)
		await until(() => fake!.received.includes('<sys cmd="go"/>'))
	})

	test('send returns false while disconnected', () => {
		client = new RocrailClient({ host: '127.0.0.1', port: 1 })
		expect(client.connected).toBe(false)
		expect(client.send('<sys cmd="go"/>')).toBe(false)
	})

	test('reconnects after server closes', async () => {
		const { statuses } = await connected()
		fake!.dropClients()
		await until(() => statuses.includes('disconnected'))
		await until(() => statuses.at(-1) === 'ok')
		expect(fake!.received.filter((b) => b === '<model cmd="lclist"/>')).toHaveLength(2)
	})

	test('survives malformed broadcast', async () => {
		const { events } = await connected()
		fake!.broadcast('<lc id=')
		fake!.broadcastRaw(Buffer.from('garbage'))
		fake!.broadcast('<sw id="Crossover" state="straight"/>')
		await until(() => events.some((e) => e.kind === 'switch' && e.id === 'Crossover'))
	})

	test('keep-alive sends getstate periodically', async () => {
		await connected({ keepAliveMs: 50 })
		await until(() => fake!.received.filter((b) => b === '<sys cmd="getstate"/>').length >= 3)
	})

	test('silent link is treated as dead', async () => {
		const { statuses } = await connected({ keepAliveMs: 50, replyTimeoutMs: 100 })
		fake!.mute()
		await until(() => statuses.includes('disconnected'), 2000)
	})

	test('a silent link is noticed once a keep-alive goes unanswered (M-1)', async () => {
		const { statuses } = await connected({ keepAliveMs: 1000, replyTimeoutMs: 100 })
		fake!.mute()
		const t0 = Date.now()
		await until(() => statuses.includes('disconnected'), 3000)
		expect(Date.now() - t0).toBeLessThan(1500)
	})

	test('a server that never answers is given up on after the connect timeout (M-1)', async () => {
		fake = await startFakeRocrail()
		fake.mute()
		const msgs: (string | undefined)[] = []
		client = new RocrailClient({ host: '127.0.0.1', port: fake.port, connectTimeoutMs: 200, reconnectDelaysMs: [5000] })
		client.on('status', (s: ClientStatus, msg?: string) => s === 'disconnected' && msgs.push(msg))
		client.start()
		await until(() => msgs.length > 0, 1500)
		expect(msgs[0]).toBe('Rocrail at 127.0.0.1:' + fake.port + ' did not answer')
	})

	test('a failed first connect says it cannot connect, not that the link was lost (M-4)', async () => {
		const msgs: (string | undefined)[] = []
		client = new RocrailClient({ host: '127.0.0.1', port: 1, reconnectDelaysMs: [5000] })
		client.on('status', (s: ClientStatus, msg?: string) => s === 'disconnected' && msgs.push(msg))
		client.start()
		await until(() => msgs.length > 0)
		expect(msgs[0]).toBe('cannot connect to Rocrail at 127.0.0.1:1')
	})

	test('a dropped link says the connection was lost (M-4)', async () => {
		fake = await startFakeRocrail()
		const msgs: (string | undefined)[] = []
		let ok = false
		client = new RocrailClient({ host: '127.0.0.1', port: fake.port, reconnectDelaysMs: [5000] })
		client.on('status', (s: ClientStatus, msg?: string) =>
			s === 'ok' ? (ok = true) : s === 'disconnected' && msgs.push(msg),
		)
		client.start()
		await until(() => ok)
		fake.dropClients()
		await until(() => msgs.length > 0)
		expect(msgs[0]).toBe('connection to Rocrail lost')
	})
})
