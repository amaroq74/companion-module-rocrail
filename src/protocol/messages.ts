import { XMLParser, XMLValidator } from 'fast-xml-parser'

export type SwitchPos = 'straight' | 'turnout'

export interface LocoInfo {
	id: string
	V?: number
	forward?: boolean
	Vmax?: number
	Vmode?: 'percent' | 'kmh'
	/** Reported function states by number (F0 = lights). Only the numbers present in the message. */
	functions?: Functions
}

export type Functions = Record<number, boolean>

/** Highest function number the module tracks (matches the action's limit). */
export const MAX_FN = 28

export type RocrailEvent =
	| { kind: 'loco-list'; locos: LocoInfo[] }
	| { kind: 'switch-list'; switches: { id: string; pos?: SwitchPos }[] }
	| { kind: 'power'; on: boolean }
	| { kind: 'switch'; id: string; pos: SwitchPos }
	| { kind: 'loco'; loco: LocoInfo }
	| { kind: 'functions'; id: string; functions: Functions }

type Attrs = Record<string, string | undefined>

const parser = new XMLParser({
	ignoreAttributes: false,
	attributeNamePrefix: '',
	parseAttributeValue: false, // keep strings: ids like "007" must not become numbers
	parseTagValue: false,
	processEntities: true,
	htmlEntities: true, // also decodes numeric references like &#252;
	isArray: (name) => name === 'lc' || name === 'sw',
})

/** Parse one message body. Never throws: malformed or unknown input yields []. */
export function parseMessage(xml: string): RocrailEvent[] {
	try {
		if (XMLValidator.validate(xml) !== true) return []
		const doc = parser.parse(xml) as Record<string, unknown>
		const out: RocrailEvent[] = []
		for (const [tag, value] of Object.entries(doc)) {
			if (tag.startsWith('?')) continue
			out.push(...toEvents(tag, value))
		}
		return out
	} catch {
		return []
	}
}

function toEvents(tag: string, value: unknown): RocrailEvent[] {
	switch (tag) {
		case 'lclist': {
			const locos = children(value, 'lc')
				.map(toLocoInfo)
				.filter((l): l is LocoInfo => l !== undefined)
			return [{ kind: 'loco-list', locos }]
		}
		case 'swlist': {
			const switches = children(value, 'sw')
				.filter((a) => a.id)
				.map((a) => ({ id: a.id as string, pos: toPos(a.state) }))
			return [{ kind: 'switch-list', switches }]
		}
		case 'state': {
			const a = asAttrs(value)
			return a.power === undefined ? [] : [{ kind: 'power', on: a.power === 'true' }]
		}
		case 'sw':
			return asList(value).flatMap((a): RocrailEvent[] => {
				const pos = toPos(a.state)
				return a.id && pos ? [{ kind: 'switch', id: a.id, pos }] : []
			})
		case 'lc':
			return asList(value).flatMap((a): RocrailEvent[] => {
				const loco = toLocoInfo(a)
				return loco ? [{ kind: 'loco', loco }] : []
			})
		case 'fn':
			// Rocrail broadcasts f0…f30; its echo of a command carries only the changed fN plus fn (= F0).
			return asList(value).flatMap((a): RocrailEvent[] => {
				if (!a.id) return []
				const functions: Functions = {}
				for (const [k, v] of Object.entries(a)) {
					const m = /^f(\d+)$/.exec(k)
					if (m && Number(m[1]) <= MAX_FN) functions[Number(m[1])] = v === 'true'
				}
				if (functions[0] === undefined && a.fn !== undefined) functions[0] = a.fn === 'true'
				return Object.keys(functions).length ? [{ kind: 'functions', id: a.id, functions }] : []
			})
		default:
			return []
	}
}

function toLocoInfo(a: Attrs): LocoInfo | undefined {
	if (!a.id) return undefined
	const info: LocoInfo = { id: a.id }
	const V = num(a.V)
	if (V !== undefined) info.V = V
	if (a.dir !== undefined) info.forward = a.dir === 'true'
	const Vmax = num(a.V_max)
	if (Vmax !== undefined) info.Vmax = Vmax
	if (a.V_mode === 'percent' || a.V_mode === 'kmh') info.Vmode = a.V_mode
	// fn is F0; fx (loco list only) is a bitmask of F1 and up, bit 0 = F1.
	const functions: Functions = {}
	if (a.fn !== undefined) functions[0] = a.fn === 'true'
	const fx = num(a.fx)
	if (fx !== undefined) for (let i = 1; i <= MAX_FN; i++) functions[i] = ((fx >>> (i - 1)) & 1) === 1
	if (Object.keys(functions).length) info.functions = functions
	return info
}

function toPos(s: string | undefined): SwitchPos | undefined {
	return s === 'straight' || s === 'turnout' ? s : undefined
}

function num(s: string | undefined): number | undefined {
	if (s === undefined || s.trim() === '') return undefined
	const n = Number(s)
	return Number.isFinite(n) ? n : undefined
}

function asAttrs(v: unknown): Attrs {
	return v && typeof v === 'object' ? (v as Attrs) : {}
}

function asList(v: unknown): Attrs[] {
	return (Array.isArray(v) ? v : [v]).map(asAttrs)
}

function children(v: unknown, tag: string): Attrs[] {
	const c = asAttrs(v)[tag] as unknown
	return c === undefined ? [] : asList(c)
}

function esc(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export const cmd = {
	locoList: (): string => '<model cmd="lclist"/>',
	switchList: (): string => '<model cmd="swlist"/>',
	getState: (): string => '<sys cmd="getstate"/>',
	power: (on: boolean): string => `<sys cmd="${on ? 'go' : 'stop'}"/>`,
	emergencyStop: (): string => '<sys cmd="ebreak"/>',
	switch: (id: string, pos: SwitchPos): string => `<sw id="${esc(id)}" cmd="${pos}"/>`,
	// Speed and direction always travel together, so Rocrail never falls back to a default for the other one.
	locoSpeed: (id: string, V: number, forward: boolean): string =>
		`<lc id="${esc(id)}" V="${Math.round(V)}" dir="${forward}"/>`,
	locoDirection: (id: string, forward: boolean, V: number): string =>
		`<lc id="${esc(id)}" V="${Math.round(V)}" dir="${forward}"/>`,
	// Verified live 2026-12-22 for F0 and F1.
	locoFunction: (id: string, fn: number, on: boolean): string =>
		`<fn id="${esc(id)}" fnchanged="${fn}" f${fn}="${on}"/>`,
}
