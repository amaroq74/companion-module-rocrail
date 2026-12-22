import type { LayoutState } from './state.js'

export interface SpeedOptions {
	/** Minimum interval between speed commands for one loco. */
	coalesceMs: number
	/** After a local change, ignore Rocrail-reported speed for this loco for this long. */
	echoMs: number
	now?: () => number
	/** Called after every local speed change, so the display can update without waiting for Rocrail. */
	onLocalChange?: (locoId: string) => void
}

interface LocoTimer {
	timer?: ReturnType<typeof setTimeout>
	pending?: number
	lastSent?: number
	lastLocal: number
	/** Values sent recently, to recognise Rocrail's echoes of them. */
	recent: { V: number; at: number }[]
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
		this.#opts = { now: () => Date.now(), onLocalChange: () => {}, ...opts }
	}

	set(locoId: string, V: number): void {
		const loco = this.#state.loco(locoId)
		if (!loco) return
		const target = Math.min(loco.Vmax, Math.max(0, Math.round(V)))
		this.#state.setLocalSpeed(locoId, target)

		const t = this.#timerFor(locoId)
		t.lastLocal = this.#opts.now()

		if (t.timer) t.pending = target
		else this.#transmit(locoId, t, target)
		this.#opts.onLocalChange(locoId)
	}

	/** Stop one loco now: drops any pending value and sends 0 without waiting for the coalesce interval. */
	stop(locoId: string): void {
		if (!this.#state.loco(locoId)) return
		const t = this.#timerFor(locoId)
		if (t.timer) clearTimeout(t.timer)
		t.timer = undefined
		t.pending = undefined
		t.lastLocal = this.#opts.now()
		this.#state.setLocalSpeed(locoId, 0)
		this.#send(locoId, 0)
		this.#remember(t, 0)
		this.#opts.onLocalChange(locoId)
	}

	/** Emergency stop: drop every pending value and show every loco as stopped. Sends nothing. */
	haltAll(): void {
		this.cancelAll()
		for (const id of this.#state.locoIds()) {
			this.#state.setLocalSpeed(id, 0)
			this.#opts.onLocalChange(id)
		}
	}

	step(locoId: string, delta: number): void {
		const loco = this.#state.loco(locoId)
		if (!loco) return
		this.set(locoId, loco.V + delta)
	}

	/**
	 * Should a speed reported by Rocrail replace the local one? Only echoes of values this module
	 * sent within the echo window are ignored; any other value (Rocview, automation, emergency stop) is taken.
	 */
	acceptRemoteSpeed(locoId: string, V: number): boolean {
		const t = this.#locos.get(locoId)
		if (!t) return true
		const since = this.#opts.now() - this.#opts.echoMs
		t.recent = t.recent.filter((r) => r.at > since)
		return !t.recent.some((r) => r.V === V)
	}

	cancelAll(): void {
		for (const t of this.#locos.values()) {
			if (t.timer) clearTimeout(t.timer)
			t.timer = undefined
			t.pending = undefined
		}
	}

	#timerFor(locoId: string): LocoTimer {
		let t = this.#locos.get(locoId)
		if (!t) {
			t = { lastLocal: 0, recent: [] }
			this.#locos.set(locoId, t)
		}
		return t
	}

	#remember(t: LocoTimer, V: number): void {
		t.lastSent = V
		t.recent.push({ V, at: this.#opts.now() })
		if (t.recent.length > 64) t.recent.shift()
	}

	#transmit(locoId: string, t: LocoTimer, V: number): void {
		this.#send(locoId, V)
		this.#remember(t, V)
		t.pending = undefined
		t.timer = setTimeout(() => {
			t.timer = undefined
			const p = t.pending
			if (p !== undefined && p !== t.lastSent) this.#transmit(locoId, t, p)
			else t.pending = undefined
		}, this.#opts.coalesceMs)
	}
}
