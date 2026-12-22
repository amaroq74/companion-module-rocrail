import { InstanceBase, InstanceStatus, type SomeCompanionConfigField } from '@companion-module/base'
import { buildActions, type Ctx } from './actions.js'
import { RocrailClient, type ClientStatus } from './client.js'
import { getConfigFields, withDefaults, type ModuleConfig } from './config.js'
import { buildFeedbacks } from './feedbacks.js'
import { buildVarIds } from './ids.js'
import { buildPresets } from './presets.js'
import { cmd, type RocrailEvent } from './protocol/messages.js'
import { SpeedController } from './speed.js'
import { LayoutState } from './state.js'
import { UpgradeScripts } from './upgrades.js'
import { buildVariableDefinitions, buildVariableValues } from './variables.js'

export { UpgradeScripts }

const COALESCE_MS = 50
const ECHO_MS = 300

export default class RocrailInstance extends InstanceBase {
	#config: ModuleConfig = withDefaults(undefined)
	#state = new LayoutState()
	#client: RocrailClient | undefined
	#speed: SpeedController | undefined
	#swIds = new Map<string, string>()
	#lcIds = new Map<string, string>()

	async init(config: Partial<ModuleConfig>): Promise<void> {
		await this.#restart(config)
	}

	async configUpdated(config: Partial<ModuleConfig>): Promise<void> {
		await this.#restart(config)
	}

	async destroy(): Promise<void> {
		this.#speed?.cancelAll()
		await this.#client?.stop()
		this.#client = undefined
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return getConfigFields()
	}

	async #restart(config: Partial<ModuleConfig>): Promise<void> {
		await this.destroy()
		this.#config = withDefaults(config)
		this.#state = new LayoutState()

		const client = new RocrailClient({ host: this.#config.host, port: this.#config.port })
		this.#client = client
		const state = this.#state
		this.#speed = new SpeedController(
			state,
			(id, V) => client.send(cmd.locoSpeed(id, V, state.loco(id)?.forward ?? true)),
			{
				coalesceMs: COALESCE_MS,
				echoMs: ECHO_MS,
				onLocalChange: () => this.#locoChanged(),
			},
		)

		client.on('status', (s: ClientStatus, msg?: string) => this.#onStatus(s, msg))
		client.on('event', (ev: RocrailEvent) => this.#onEvent(ev))
		client.on('log', (level: 'info' | 'warn' | 'debug', msg: string) => this.log(level, msg))

		this.#redefine()
		client.start()
	}

	#ctx(): Ctx {
		return {
			state: this.#state,
			speed: this.#speed!,
			client: this.#client!,
			config: this.#config,
			changed: () => this.#locoChanged(),
			log: (level, msg) => this.log(level, msg),
		}
	}

	#onStatus(s: ClientStatus, msg?: string): void {
		if (s === 'ok') this.updateStatus(InstanceStatus.Ok)
		else if (s === 'connecting') this.updateStatus(InstanceStatus.Connecting)
		else {
			this.#speed?.cancelAll()
			this.updateStatus(InstanceStatus.ConnectionFailure, msg ?? null)
		}
		this.#publish()
		this.checkFeedbacks('connected')
	}

	#onEvent(ev: RocrailEvent): void {
		if (
			ev.kind === 'loco' &&
			ev.loco.V !== undefined &&
			this.#speed &&
			!this.#speed.acceptRemoteSpeed(ev.loco.id, ev.loco.V)
		) {
			ev = { kind: 'loco', loco: { ...ev.loco, V: undefined } }
		}
		const change = this.#state.apply(ev)
		if (!change.power && !change.planReplaced && !change.switches.length && !change.locos.length) return
		if (change.planReplaced) this.#redefine()
		this.#publish()
		if (change.power) this.checkFeedbacks('power_on')
		if (change.switches.length) this.checkFeedbacks('switch_thrown')
		if (change.locos.length)
			this.checkFeedbacks('loco_stopped', 'loco_reversed', 'loco_function_on', 'loco_direction_arrow', 'loco_speed_bar')
	}

	/** Rebuild everything that depends on the list of switches and locos. */
	#redefine(): void {
		this.#swIds = buildVarIds(this.#state.switchIds())
		this.#lcIds = buildVarIds(this.#state.locoIds())
		const ctx = this.#ctx()
		this.setActionDefinitions(buildActions(ctx))
		this.setFeedbackDefinitions(buildFeedbacks(ctx))
		this.setVariableDefinitions(buildVariableDefinitions(this.#state, this.#swIds, this.#lcIds))
		const { structure, presets } = buildPresets(this.#state, this.#swIds, this.#lcIds)
		this.setPresetDefinitions(structure, presets)
		this.checkAllFeedbacks()
	}

	/** Show a local loco change at once, without waiting for Rocrail's broadcast. */
	#locoChanged(): void {
		this.#publish()
		this.checkFeedbacks('loco_stopped', 'loco_reversed', 'loco_function_on', 'loco_direction_arrow', 'loco_speed_bar')
	}

	#publish(): void {
		this.setVariableValues(buildVariableValues(this.#state, this.#swIds, this.#lcIds, this.#client?.connected ?? false))
	}
}
