import { createServer, type Socket } from 'node:net'
import { encodeFrame, FrameDecoder } from '../src/protocol/frame.js'
import { fixture } from './helpers.js'

export interface FakeRocrail {
	port: number
	received: string[]
	broadcast(body: string): void
	broadcastRaw(bytes: Buffer): void
	dropClients(): void
	/** Stop answering requests (simulates a half-open link). */
	mute(): void
	close(): Promise<void>
}

/** A minimal Rocrail server: answers lclist/swlist/getstate from the captured fixtures. */
export async function startFakeRocrail(): Promise<FakeRocrail> {
	const clients = new Set<Socket>()
	const received: string[] = []
	let muted = false
	const replies: Record<string, string[]> = {
		'<model cmd="lclist"/>': [fixture('lclist.xml')],
		'<model cmd="swlist"/>': [fixture('swlist.xml')],
		'<sys cmd="getstate"/>': fixture('broadcasts.txt').split('\n'),
	}
	const server = createServer((sock) => {
		clients.add(sock)
		const dec = new FrameDecoder()
		sock.on('data', (d) => {
			for (const body of dec.push(typeof d === 'string' ? Buffer.from(d) : d)) {
				received.push(body)
				if (!muted) for (const r of replies[body] ?? []) sock.write(encodeFrame(r))
			}
		})
		sock.on('close', () => clients.delete(sock))
		sock.on('error', () => clients.delete(sock))
	})
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
	const addr = server.address()
	if (!addr || typeof addr === 'string') throw new Error('no port')
	return {
		port: addr.port,
		received,
		broadcast: (body) => clients.forEach((c) => c.write(encodeFrame(body))),
		broadcastRaw: (bytes) => clients.forEach((c) => c.write(bytes)),
		dropClients: () => clients.forEach((c) => c.destroy()),
		mute: () => {
			muted = true
		},
		close: () =>
			new Promise<void>((r) => {
				clients.forEach((c) => c.destroy())
				server.close(() => r())
			}),
	}
}
