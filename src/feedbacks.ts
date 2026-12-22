import type { CompanionFeedbackDefinitions, SomeCompanionFeedbackInputField } from '@companion-module/base'
import type { Ctx } from './actions.js'

function idField(label: string, ids: string[]): SomeCompanionFeedbackInputField {
	return {
		type: 'dropdown',
		id: 'id',
		label,
		choices: ids.map((id) => ({ id, label: id })),
		default: ids[0] ?? '',
		allowCustom: true,
	}
}

export function buildFeedbacks(ctx: Ctx): CompanionFeedbackDefinitions {
	const sw = idField('Switch', ctx.state.switchIds())
	const lc = idField('Locomotive', ctx.state.locoIds())
	const loco = (o: Record<string, unknown>) => ctx.state.loco(String(o.id ?? ''))
	return {
		connected: {
			type: 'boolean',
			name: 'Connected to Rocrail',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [],
			callback: () => ctx.client.connected,
		},
		power_on: {
			type: 'boolean',
			name: 'Track power is on',
			defaultStyle: { bgcolor: 0x006600, color: 0xffffff },
			options: [],
			callback: () => ctx.state.power,
		},
		switch_thrown: {
			type: 'boolean',
			name: 'Switch is thrown',
			defaultStyle: { bgcolor: 0x999900, color: 0x000000 },
			options: [sw],
			callback: (fb) => ctx.state.switchPos(String(fb.options.id ?? '')) === 'turnout',
		},
		loco_reversed: {
			type: 'boolean',
			name: 'Loco is in reverse',
			defaultStyle: { bgcolor: 0xcc6600, color: 0x000000 },
			options: [lc],
			callback: (fb) => loco(fb.options)?.forward === false,
		},
		loco_function_on: {
			type: 'boolean',
			name: 'Loco function is on',
			defaultStyle: { bgcolor: 0xcccc00, color: 0x000000 },
			options: [lc, { type: 'number', id: 'fn', label: 'Function number (F0 = lights)', default: 0, min: 0, max: 28 }],
			callback: (fb) => ctx.state.functionOn(String(fb.options.id ?? ''), Math.round(Number(fb.options.fn) || 0)),
		},
		loco_stopped: {
			type: 'boolean',
			name: 'Loco is stopped',
			defaultStyle: { bgcolor: 0x990000, color: 0xffffff },
			options: [lc],
			callback: (fb) => loco(fb.options)?.V === 0,
		},
	}
}
