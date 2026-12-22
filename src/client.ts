import { EventEmitter } from 'node:events'
import { createConnection, type Socket } from 'node:net'
import { encodeFrame, FrameDecoder } from './protocol/frame.js'
import { cmd, parseMessage } from './protocol/messages.js'

export type ClientStatus = 'connecting' | 'ok' | 'disconnected'

export interface ClientOptions {
	host: string
	port: number
	/** Interval between keep-alive state requests. Default 5 s. */
	keepAliveMs?: number
	/** Declare the link dead when nothing arrives this long after a keep-alive. Default 3 s. */
	replyTimeoutMs?: number
	/** Give up on a connection that has not delivered the lists within this time. Default 5 s. */
	connectTimeoutMs?: number
	/** Reconnect delays; the last one repeats. Default 1 s, 2 s, 4 s, 5 s. */
	reconnectDelaysMs?: number[]
}

/**
 * TCP connection to the Rocrail server.
 * Events: 'status' (ClientStatus, message?), 'event' (RocrailEvent), 'log' (level, message).
 */
export class RocrailClient extends EventEmitter {
	readonly #opts: Required<ClientOptions>
	#socket: Socket | undefined
	#ready = false
	#running = false
	#attempt = 0
	#reconnectTimer: ReturnType<typeof setTimeout> | undefined
	#keepAliveTimer: ReturnType<typeof setInterval> | undefined
	#replyTimer: ReturnType<typeof setTimeout> | undefined
	#connectTimer: ReturnType<typeof setTimeout> | undefined
	#gotLocos = false
	#gotSwitches = false

	constructor(opts: ClientOptions) {
		super()
		this.#opts = {
			keepAliveMs: 5000,
			replyTimeoutMs: 3000,
			connectTimeoutMs: 5000,
			reconnectDelaysMs: opts.reconnectDelaysMs ?? [1000, 2000, 4000, 5000],
			...opts,
		} as Required<ClientOptions>
	}

	get connected(): boolean {
		return this.#ready
	}

	start(): void {
		if (this.#running) return
		this.#running = true
		this.#connect()
	}

	async stop(): Promise<void> {
		this.#running = false
		if (this.#reconnectTimer) clearTimeout(this.#reconnectTimer)
		this.#reconnectTimer = undefined
		this.#teardown()
	}

	/** Send one command body. Returns false, and queues nothing, when not connected. */
	send(body: string): boolean {
		if (!this.#ready || !this.#socket) return false
		this.#socket.write(encodeFrame(body))
		return true
	}

	#connect(): void {
		this.#status('connecting')
		const decoder = new FrameDecoder()
		const sock = createConnection({ host: this.#opts.host, port: this.#opts.port })
		this.#socket = sock
		this.#gotLocos = this.#gotSwitches = false
		sock.setNoDelay(true)
		sock.setKeepAlive(true, 5000)

		let opened = false
		let failure: string | undefined
		this.#connectTimer = setTimeout(() => {
			failure = `Rocrail at ${this.#opts.host}:${this.#opts.port} did not answer`
			this.emit('log', 'warn', `${failure}; reconnecting`)
			sock.destroy()
		}, this.#opts.connectTimeoutMs)
		sock.on('connect', () => {
			opened = true
			this.emit('log', 'info', `connected to ${this.#opts.host}:${this.#opts.port}`)
			for (const body of [cmd.locoList(), cmd.switchList(), cmd.getState()]) sock.write(encodeFrame(body))
			this.#keepAliveTimer = setInterval(() => this.#keepAlive(), this.#opts.keepAliveMs)
		})
		sock.on('data', (chunk) => {
			if (this.#replyTimer) clearTimeout(this.#replyTimer)
			this.#replyTimer = undefined
			let bodies: string[]
			try {
				bodies = decoder.push(typeof chunk === 'string' ? Buffer.from(chunk, 'latin1') : chunk)
			} catch (e) {
				this.emit('log', 'warn', `frame decode error: ${String(e)}`)
				return
			}
			for (const body of bodies) this.#handle(body)
		})
		sock.on('error', (e) => this.emit('log', 'debug', `socket error: ${e.message}`))
		sock.on('close', () => {
			if (this.#socket !== sock) return
			this.#teardown()
			this.#status(
				'disconnected',
				failure ??
					(opened
						? 'connection to Rocrail lost'
						: `cannot connect to Rocrail at ${this.#opts.host}:${this.#opts.port}`),
			)
			this.#scheduleReconnect()
		})
	}

	#handle(body: string): void {
		const events = parseMessage(body)
		for (const ev of events) {
			if (ev.kind === 'loco-list') this.#gotLocos = true
			if (ev.kind === 'switch-list') this.#gotSwitches = true
			try {
				this.emit('event', ev)
			} catch (e) {
				this.emit('log', 'warn', `event handler error: ${String(e)}`)
			}
		}
		if (!this.#ready && this.#gotLocos && this.#gotSwitches) {
			this.#ready = true
			this.#attempt = 0
			if (this.#connectTimer) clearTimeout(this.#connectTimer)
			this.#connectTimer = undefined
			this.#status('ok')
		}
	}

	#keepAlive(): void {
		const sock = this.#socket
		if (!sock) return
		sock.write(encodeFrame(cmd.getState()))
		this.#replyTimer ??= setTimeout(() => {
			this.emit('log', 'warn', 'no reply from Rocrail; reconnecting')
			sock.destroy()
		}, this.#opts.replyTimeoutMs)
	}

	#teardown(): void {
		this.#ready = false
		if (this.#keepAliveTimer) clearInterval(this.#keepAliveTimer)
		if (this.#replyTimer) clearTimeout(this.#replyTimer)
		if (this.#connectTimer) clearTimeout(this.#connectTimer)
		this.#keepAliveTimer = this.#replyTimer = this.#connectTimer = undefined
		const sock = this.#socket
		this.#socket = undefined
		sock?.removeAllListeners('close')
		sock?.destroy()
	}

	#scheduleReconnect(): void {
		if (!this.#running) return
		const delays = this.#opts.reconnectDelaysMs
		const delay = delays[Math.min(this.#attempt, delays.length - 1)]
		this.#attempt++
		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = undefined
			if (this.#running) this.#connect()
		}, delay)
	}

	#status(s: ClientStatus, msg?: string): void {
		this.emit('status', s, msg)
	}
}
