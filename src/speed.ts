import type { LayoutState } from './state.js'

export interface SpeedOptions {
	/** Minimum interval between speed commands for one loco. */
	coalesceMs: number
	/** After a local change, ignore Rocrail-reported speed for this loco for this long. */
	echoMs: number
	now?: () => number
}

interface LocoTimer {
	timer?: ReturnType<typeof setTimeout>
	pending?: number
	lastSent?: number
	lastLocal: number
}

/**
 * Turns speed actions into Rocrail commands without ever building a queue:
 * the display updates at once, the first change is sent at once, and later
 * changes inside the coalesce interval only replace the value still to send.
 */
export class SpeedController {
	readonly #state: LayoutState
	readonly #send: (locoId: string, V: number) => void
	readonly #opts: Required<SpeedOptions>
	readonly #locos = new Map<string, LocoTimer>()

	constructor(state: LayoutState, send: (locoId: string, V: number) => void, opts: SpeedOptions) {
		this.#state = state
		this.#send = send
		this.#opts = { now: () => Date.now(), ...opts }
	}

	set(locoId: string, V: number): void {
		const loco = this.#state.loco(locoId)
		if (!loco) return
		const target = Math.min(loco.Vmax, Math.max(0, Math.round(V)))
		this.#state.setLocalSpeed(locoId, target)

		const t = this.#locos.get(locoId) ?? { lastLocal: 0 }
		this.#locos.set(locoId, t)
		t.lastLocal = this.#opts.now()

		if (t.timer) {
			t.pending = target
			return
		}
		this.#transmit(locoId, t, target)
	}

	step(locoId: string, delta: number): void {
		const loco = this.#state.loco(locoId)
		if (!loco) return
		this.set(locoId, loco.V + delta)
	}

	acceptRemoteSpeed(locoId: string): boolean {
		const t = this.#locos.get(locoId)
		return !t || this.#opts.now() - t.lastLocal >= this.#opts.echoMs
	}

	cancelAll(): void {
		for (const t of this.#locos.values()) {
			if (t.timer) clearTimeout(t.timer)
			t.timer = undefined
			t.pending = undefined
		}
	}

	#transmit(locoId: string, t: LocoTimer, V: number): void {
		this.#send(locoId, V)
		t.lastSent = V
		t.pending = undefined
		t.timer = setTimeout(() => {
			t.timer = undefined
			const p = t.pending
			if (p !== undefined && p !== t.lastSent) this.#transmit(locoId, t, p)
			else t.pending = undefined
		}, this.#opts.coalesceMs)
	}
}
