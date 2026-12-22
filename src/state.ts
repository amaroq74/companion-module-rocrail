import type { RocrailEvent, SwitchPos } from './protocol/messages.js'

export interface LocoState {
	id: string
	V: number
	forward: boolean
	Vmax: number
}

export interface Change {
	power?: true
	switches: string[]
	locos: string[]
	planReplaced?: true
}

/** The module's copy of what Rocrail has reported. */
export class LayoutState {
	power = false
	#switches = new Map<string, SwitchPos | undefined>()
	#locos = new Map<string, LocoState>()
	#functions = new Map<string, boolean>()

	apply(ev: RocrailEvent): Change {
		switch (ev.kind) {
			case 'power': {
				const changed = this.power !== ev.on
				this.power = ev.on
				return changed ? { power: true, switches: [], locos: [] } : { switches: [], locos: [] }
			}
			case 'switch': {
				const changed = !this.#switches.has(ev.id) || this.#switches.get(ev.id) !== ev.pos
				this.#switches.set(ev.id, ev.pos)
				return { switches: changed ? [ev.id] : [], locos: [] }
			}
			case 'switch-list':
				this.#switches = new Map(ev.switches.map((s) => [s.id, s.pos]))
				return { switches: [...this.#switches.keys()], locos: [], planReplaced: true }
			case 'loco': {
				const prev = this.#locos.get(ev.loco.id)
				this.#mergeLoco(ev.loco)
				const next = this.#locos.get(ev.loco.id)!
				const changed = !prev || prev.V !== next.V || prev.forward !== next.forward || prev.Vmax !== next.Vmax
				return { switches: [], locos: changed ? [ev.loco.id] : [] }
			}
			case 'loco-list':
				this.#locos = new Map()
				for (const l of ev.locos) this.#mergeLoco(l)
				return { switches: [], locos: [...this.#locos.keys()], planReplaced: true }
		}
	}

	switchIds(): string[] {
		return [...this.#switches.keys()]
	}

	locoIds(): string[] {
		return [...this.#locos.keys()]
	}

	switchPos(id: string): SwitchPos | undefined {
		return this.#switches.get(id)
	}

	hasSwitch(id: string): boolean {
		return this.#switches.has(id)
	}

	loco(id: string): LocoState | undefined {
		return this.#locos.get(id)
	}

	/** Last known on/off state of a loco function (as last sent; Rocrail does not report it in lists). */
	functionOn(id: string, fn: number): boolean {
		return this.#functions.get(`${id}\u0000${fn}`) ?? false
	}

	setFunction(id: string, fn: number, on: boolean): void {
		this.#functions.set(`${id}\u0000${fn}`, on)
	}

	setLocalDirection(id: string, forward: boolean): void {
		const l = this.#locos.get(id)
		if (l) l.forward = forward
	}

	setLocalSpeed(id: string, V: number): void {
		const l = this.#locos.get(id)
		if (l) l.V = V
	}

	#mergeLoco(info: { id: string; V?: number; forward?: boolean; Vmax?: number; Vmode?: 'percent' | 'kmh' }): void {
		const prev = this.#locos.get(info.id)
		const next: LocoState = prev ? { ...prev } : { id: info.id, V: 0, forward: true, Vmax: 100 }
		if (info.V !== undefined) next.V = info.V
		if (info.forward !== undefined) next.forward = info.forward
		if (info.Vmode !== undefined || info.Vmax !== undefined) {
			next.Vmax = info.Vmode === 'kmh' && info.Vmax !== undefined && info.Vmax > 0 ? info.Vmax : 100
		}
		this.#locos.set(info.id, next)
	}
}
