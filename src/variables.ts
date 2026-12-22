import type { CompanionVariableDefinitions, CompanionVariableValues } from '@companion-module/base'
import type { LayoutState } from './state.js'

export function buildVariableDefinitions(
	state: LayoutState,
	sw: Map<string, string>,
	lc: Map<string, string>,
): CompanionVariableDefinitions {
	const defs: CompanionVariableDefinitions = {
		connected: { name: 'Connected to Rocrail' },
		power: { name: 'Track power (on/off)' },
	}
	for (const id of state.switchIds()) {
		const v = sw.get(id)
		if (v) defs[`sw_${v}`] = { name: `Switch ${id} (Thrown/Closed)` }
	}
	for (const id of state.locoIds()) {
		const v = lc.get(id)
		if (!v) continue
		defs[`lc_${v}_speed`] = { name: `Loco ${id} speed` }
		defs[`lc_${v}_dir`] = { name: `Loco ${id} direction (Forward/Reverse)` }
	}
	return defs
}

export function buildVariableValues(
	state: LayoutState,
	sw: Map<string, string>,
	lc: Map<string, string>,
	connected: boolean,
): CompanionVariableValues {
	const values: CompanionVariableValues = { connected, power: state.power ? 'on' : 'off' }
	for (const id of state.switchIds()) {
		const v = sw.get(id)
		if (!v) continue
		const pos = state.switchPos(id)
		values[`sw_${v}`] = pos === 'turnout' ? 'Thrown' : pos === 'straight' ? 'Closed' : ''
	}
	for (const id of state.locoIds()) {
		const v = lc.get(id)
		const loco = state.loco(id)
		if (!v || !loco) continue
		values[`lc_${v}_speed`] = loco.V
		values[`lc_${v}_dir`] = loco.forward ? 'Forward' : 'Reverse'
	}
	return values
}
