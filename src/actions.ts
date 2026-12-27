import type { CompanionActionDefinitions, SomeCompanionActionInputField } from '@companion-module/base'
import type { ModuleConfig } from './config.js'
import { cmd, type SwitchPos } from './protocol/messages.js'
import type { SpeedController } from './speed.js'
import type { LayoutState } from './state.js'

export interface Ctx {
	state: LayoutState
	speed: SpeedController
	client: { readonly connected: boolean; send(body: string): boolean }
	config: ModuleConfig
	/** A loco was changed locally (direction); refresh its display. Speed changes report via SpeedController. */
	changed(locoId: string): void
	log(level: 'warn' | 'info' | 'debug', msg: string): void
}

type Opts = Record<string, unknown>

function idField(label: string, ids: string[]): SomeCompanionActionInputField {
	return {
		type: 'dropdown',
		id: 'id',
		label,
		choices: ids.map((id) => ({ id, label: id })),
		default: ids[0] ?? '',
		allowCustom: true,
	}
}

// 0 means "use the module setting", so changing the config updates every button at once.
const stepField: SomeCompanionActionInputField = {
	type: 'number',
	id: 'step',
	label: 'Step (0 = use module setting)',
	default: 0,
	min: 0,
	max: 100,
}

/** Companion action definitions for the current layout. */
export function buildActions(ctx: Ctx): CompanionActionDefinitions {
	const swField = idField('Switch', ctx.state.switchIds())
	const lcField = idField('Locomotive', ctx.state.locoIds())

	const online = (what: string): boolean => {
		if (ctx.client.connected) return true
		ctx.log('warn', `not connected to Rocrail; dropped ${what}`)
		return false
	}
	const send = (body: string): void => {
		if (online(body)) ctx.client.send(body)
	}
	const switchId = (o: Opts): string | undefined => {
		const id = String(o.id ?? '')
		if (ctx.state.hasSwitch(id)) return id
		ctx.log('warn', `unknown switch "${id}"`)
		return undefined
	}
	const locoId = (o: Opts): string | undefined => {
		const id = String(o.id ?? '')
		if (ctx.state.loco(id)) return id
		ctx.log('warn', `unknown loco "${id}"`)
		return undefined
	}
	const onSwitch = (fn: (id: string) => SwitchPos) => (e: { options: Opts }) => {
		const id = switchId(e.options)
		if (id !== undefined) send(cmd.switch(id, fn(id)))
	}
	const onLoco = (fn: (id: string, o: Opts) => void) => (e: { options: Opts }) => {
		const id = locoId(e.options)
		if (id !== undefined && online(`loco ${id}`)) fn(id, e.options)
	}
	const powerOff = (): void => {
		ctx.speed.cancelAll()
		send(cmd.power(false))
	}
	const setDirection = (id: string, forward: boolean): void => {
		ctx.state.setLocalDirection(id, forward)
		ctx.client.send(cmd.locoDirection(id, forward, ctx.state.loco(id)!.V))
		ctx.changed(id)
	}
	const step = (o: Opts, fallback: number): number => {
		const n = Number(o.step)
		return Number.isFinite(n) && n > 0 ? n : fallback
	}

	return {
		power_on: { name: 'Power: on', options: [], callback: () => send(cmd.power(true)) },
		power_off: { name: 'Power: off', options: [], callback: () => powerOff() },
		power_toggle: {
			name: 'Power: toggle',
			options: [],
			callback: () => (ctx.state.power ? powerOff() : send(cmd.power(true))),
		},
		emergency_stop: {
			name: 'Emergency stop (all)',
			options: [],
			callback: () => {
				// Pending dial values must never reach Rocrail after the emergency stop.
				ctx.speed.haltAll()
				send(cmd.emergencyStop())
			},
		},

		switch_toggle: {
			name: 'Switch: toggle',
			options: [swField],
			callback: onSwitch((id) => (ctx.state.switchPos(id) === 'turnout' ? 'straight' : 'turnout')),
		},
		switch_straight: { name: 'Switch: straight (closed)', options: [swField], callback: onSwitch(() => 'straight') },
		switch_turnout: { name: 'Switch: turnout (thrown)', options: [swField], callback: onSwitch(() => 'turnout') },

		loco_speed_set: {
			name: 'Loco: set speed',
			options: [lcField, { type: 'number', id: 'V', label: 'Speed', default: 0, min: 0, max: 500 }],
			callback: onLoco((id, o) => ctx.speed.set(id, Number(o.V) || 0)),
		},
		loco_speed_percent: {
			name: 'Loco: set speed (% of maximum)',
			options: [lcField, { type: 'number', id: 'percent', label: 'Percent', default: 50, min: 0, max: 100 }],
			callback: onLoco((id, o) => ctx.speed.set(id, (ctx.state.loco(id)!.Vmax * (Number(o.percent) || 0)) / 100)),
		},
		loco_speed_up: {
			name: 'Loco: speed up',
			options: [lcField, stepField],
			callback: onLoco((id, o) => ctx.speed.step(id, step(o, ctx.config.buttonStep))),
		},
		loco_speed_down: {
			name: 'Loco: speed down',
			options: [lcField, stepField],
			callback: onLoco((id, o) => ctx.speed.step(id, -step(o, ctx.config.buttonStep))),
		},
		loco_stop: { name: 'Loco: stop', options: [lcField], callback: onLoco((id) => ctx.speed.stop(id)) },
		loco_dial_up: {
			name: 'Loco dial: speed up (rotate right)',
			options: [lcField],
			callback: onLoco((id) => ctx.speed.step(id, ctx.config.dialStep)),
		},
		loco_dial_down: {
			name: 'Loco dial: speed down (rotate left)',
			options: [lcField],
			callback: onLoco((id) => ctx.speed.step(id, -ctx.config.dialStep)),
		},
		loco_dir_toggle: {
			name: 'Loco: toggle direction',
			options: [lcField],
			callback: onLoco((id) => setDirection(id, !ctx.state.loco(id)!.forward)),
		},
		loco_forward: { name: 'Loco: forward', options: [lcField], callback: onLoco((id) => setDirection(id, true)) },
		loco_reverse: { name: 'Loco: reverse', options: [lcField], callback: onLoco((id) => setDirection(id, false)) },
		loco_function: {
			name: 'Loco: function (lights, horn, ...)',
			options: [
				lcField,
				{ type: 'number', id: 'fn', label: 'Function number (F0 = lights)', default: 0, min: 0, max: 28 },
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Mode',
					choices: [
						{ id: 'toggle', label: 'Toggle' },
						{ id: 'on', label: 'On' },
						{ id: 'off', label: 'Off' },
					],
					default: 'toggle',
				},
			],
			callback: onLoco((id, o) => {
				const fn = Math.min(28, Math.max(0, Math.round(Number(o.fn) || 0)))
				const on = o.mode === 'on' ? true : o.mode === 'off' ? false : !ctx.state.functionOn(id, fn)
				ctx.state.setFunction(id, fn, on)
				ctx.changed(id)
				ctx.client.send(cmd.locoFunction(id, fn, on))
			}),
		},
	}
}
