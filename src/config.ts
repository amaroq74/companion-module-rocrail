import { Regex, type SomeCompanionConfigField } from '@companion-module/base'

// A type alias (not an interface) so it satisfies Companion's JsonObject constraint.
export type ModuleConfig = {
	host: string
	port: number
	buttonStep: number
	dialStep: number
}

export const DEFAULT_CONFIG: ModuleConfig = { host: '127.0.0.1', port: 8051, buttonStep: 5, dialStep: 2 }

/** Fill gaps in a stored config with defaults. */
export function withDefaults(config: Partial<ModuleConfig> | undefined): ModuleConfig {
	return { ...DEFAULT_CONFIG, ...Object.fromEntries(Object.entries(config ?? {}).filter(([, v]) => v !== undefined && v !== '')) }
}

export function getConfigFields(): SomeCompanionConfigField[] {
	return [
		{ type: 'textinput', id: 'host', label: 'Rocrail server host', width: 8, default: DEFAULT_CONFIG.host, regex: Regex.HOSTNAME },
		{ type: 'number', id: 'port', label: 'Client port', width: 4, min: 1, max: 65535, default: DEFAULT_CONFIG.port },
		{ type: 'number', id: 'buttonStep', label: 'Speed step for buttons', width: 6, min: 1, max: 50, default: DEFAULT_CONFIG.buttonStep },
		{ type: 'number', id: 'dialStep', label: 'Speed step per dial click', width: 6, min: 1, max: 50, default: DEFAULT_CONFIG.dialStep },
	]
}
