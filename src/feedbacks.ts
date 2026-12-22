import type {
	CompanionAdvancedFeedbackResult,
	CompanionFeedbackDefinitions,
	SomeCompanionFeedbackInputField,
} from '@companion-module/base'
import type { Ctx } from './actions.js'
import { drawArrow, drawSpeedBar, type Arrow, type Drawn } from './draw.js'

const DEFAULT_SIZE = { width: 72, height: 72 }

/** Hand a drawn buffer to Companion, placed on the button. */
function image(d: Drawn): CompanionAdvancedFeedbackResult {
	return {
		imageBuffer: d.buffer.toString('base64'),
		imageBufferEncoding: { pixelFormat: 'RGBA' },
		imageBufferPosition: { x: d.x, y: d.y, width: d.width, height: d.height },
	}
}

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
		loco_direction_arrow: {
			type: 'advanced',
			affectedProperties: ['imageBuffer'],
			name: 'Loco direction arrow (drawn)',
			options: [
				lc,
				{
					type: 'dropdown',
					id: 'placement',
					label: 'Placement',
					choices: [
						{ id: 'center', label: 'Centre, below the name' },
						{ id: 'side', label: 'Right side, beside the text' },
					],
					default: 'center',
				},
			],
			callback: (fb) => {
				const l = loco(fb.options)
				const placement = fb.options.placement === 'side' ? 'side' : 'center'
				return l ? image(drawArrow(fb.image ?? DEFAULT_SIZE, l.forward ? 'right' : 'left', placement)) : {}
			},
		},
		loco_speed_bar: {
			type: 'advanced',
			affectedProperties: ['imageBuffer'],
			name: 'Loco speed bar (drawn)',
			options: [lc],
			callback: (fb) => {
				const l = loco(fb.options)
				return l ? image(drawSpeedBar(fb.image ?? DEFAULT_SIZE, l.Vmax > 0 ? l.V / l.Vmax : 0)) : {}
			},
		},
		arrow_icon: {
			type: 'advanced',
			affectedProperties: ['imageBuffer'],
			name: 'Arrow icon (drawn)',
			options: [
				{
					type: 'dropdown',
					id: 'arrow',
					label: 'Arrow',
					choices: [
						{ id: 'up', label: 'Up' },
						{ id: 'down', label: 'Down' },
						{ id: 'left', label: 'Left' },
						{ id: 'right', label: 'Right' },
					],
					default: 'up',
				},
			],
			callback: (fb) => {
				const a = String(fb.options.arrow ?? 'up')
				const arrow: Arrow = a === 'down' || a === 'left' || a === 'right' ? a : 'up'
				return image(drawArrow(fb.image ?? DEFAULT_SIZE, arrow))
			},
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
