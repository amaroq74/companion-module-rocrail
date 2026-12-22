import { Regex, type SomeCompanionConfigField } from '@companion-module/base'

// A type alias (not an interface) so it satisfies Companion's JsonObject constraint.
export type ModuleConfig = {
	host: string
	port: number
	buttonStep: number
	dialStep: number
}

export const DEFAULT_CONFIG: ModuleConfig = { host: '127.0.0.1', port: 8051, buttonStep: 5, dialStep: 2 }

/** Fill gaps in a stored config with defaults, and turn numeric fields into numbers. */
export function withDefaults(config: Partial<ModuleConfig> | undefined): ModuleConfig {
	const c = (config ?? {}) as Record<string, unknown>
	const num = (key: 'port' | 'buttonStep' | 'dialStep'): number => {
		const v = c[key]
		const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
		return typeof n === 'number' && Number.isFinite(n) ? n : DEFAULT_CONFIG[key]
	}
	return {
		host: typeof c.host === 'string' && c.host.trim() !== '' ? c.host.trim() : DEFAULT_CONFIG.host,
		port: num('port'),
		buttonStep: num('buttonStep'),
		dialStep: num('dialStep'),
	}
}

export function getConfigFields(): SomeCompanionConfigField[] {
	return [
		{
			type: 'textinput',
			id: 'host',
			label: 'Rocrail server host',
			width: 8,
			default: DEFAULT_CONFIG.host,
			regex: Regex.HOSTNAME,
		},
		{ type: 'number', id: 'port', label: 'Client port', width: 4, min: 1, max: 65535, default: DEFAULT_CONFIG.port },
		{
			type: 'number',
			id: 'buttonStep',
			label: 'Speed step for buttons',
			width: 6,
			min: 1,
			max: 50,
			default: DEFAULT_CONFIG.buttonStep,
		},
		{
			type: 'number',
			id: 'dialStep',
			label: 'Speed step per dial click',
			width: 6,
			min: 1,
			max: 50,
			default: DEFAULT_CONFIG.dialStep,
		},
	]
}
