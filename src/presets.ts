import type { CompanionPresetDefinitions, CompanionPresetSection, CompanionSimplePresetDefinition } from '@companion-module/base'
import type { LayoutState } from './state.js'

// Default look (spec §7.7). Companion button text uses a literal "\n" for a line break.
const NL = '\\n'
const WHITE = 0xffffff
const BLACK = 0x000000
const GREY = 0x333333
const GREEN = 0x006600
const DARK_RED = 0x660000
const RED = 0x990000
const BRIGHT_RED = 0xff0000
const AMBER = 0xcc6600
const THROWN = 0x999900

type Step = CompanionSimplePresetDefinition['steps'][number]
type Feedback = CompanionSimplePresetDefinition['feedbacks'][number]

function button(name: string, text: string, bgcolor: number, color: number, step: Partial<Step>, feedbacks: Feedback[] = []): CompanionSimplePresetDefinition {
	return {
		type: 'simple',
		name,
		style: { text, size: 'auto', color, bgcolor, show_topbar: false },
		steps: [{ down: [], up: [], ...step }],
		feedbacks,
	}
}

const act = (actionId: string, options: Record<string, string | number> = {}) => ({ actionId, options })

/** Presets generated from the current layout. Variable references assume the connection label "rocrail". */
export function buildPresets(
	state: LayoutState,
	sw: Map<string, string>,
	lc: Map<string, string>,
): { structure: CompanionPresetSection[]; presets: CompanionPresetDefinitions } {
	const presets: CompanionPresetDefinitions = {}

	presets.power_on = button('Power on', 'Power\\nOn', GREY, WHITE, { down: [act('power_on')] }, [
		{ feedbackId: 'power_on', options: {}, style: { bgcolor: GREEN, color: WHITE } },
	])
	presets.power_off = button('Power off', 'Power\\nOff', GREY, WHITE, { down: [act('power_off')] }, [
		{ feedbackId: 'power_on', options: {}, isInverted: true, style: { bgcolor: DARK_RED, color: WHITE } },
	])
	presets.power_toggle = button('Power toggle', `Power${NL}$(rocrail:power)`, DARK_RED, WHITE, { down: [act('power_toggle')] }, [
		{ feedbackId: 'power_on', options: {}, style: { bgcolor: GREEN, color: WHITE } },
	])
	presets.all_stop = button('All stop (emergency)', 'All Stop', BRIGHT_RED, WHITE, { down: [act('emergency_stop')] })

	const switchPresets: string[] = []
	for (const id of state.switchIds()) {
		const v = sw.get(id)
		if (!v) continue
		const pid = `sw_${v}`
		presets[pid] = button(`Switch ${id}`, `${id}${NL}$(rocrail:sw_${v})`, GREY, WHITE, { down: [act('switch_toggle', { id })] }, [
			{ feedbackId: 'switch_thrown', options: { id }, style: { bgcolor: THROWN, color: BLACK } },
		])
		switchPresets.push(pid)
	}

	const locoGroups: { id: string; type: 'simple'; name: string; presets: string[] }[] = []
	const dialPresets: string[] = []
	for (const id of state.locoIds()) {
		const v = lc.get(id)
		if (!v) continue
		const speedVar = `$(rocrail:lc_${v}_speed)`
		const dirVar = `$(rocrail:lc_${v}_dir)`
		const stopped = { feedbackId: 'loco_stopped', options: { id }, style: { bgcolor: RED, color: WHITE } }
		const reversed = { feedbackId: 'loco_reversed', options: { id }, style: { bgcolor: AMBER, color: BLACK } }

		presets[`lc_${v}_dir`] = button(`${id} direction`, `${id}${NL}Dir${NL}${dirVar}`, GREY, WHITE, { down: [act('loco_dir_toggle', { id })] }, [reversed])
		presets[`lc_${v}_stop`] = button(`${id} stop`, `${id}${NL}Stop${NL}${speedVar}`, GREEN, WHITE, { down: [act('loco_stop', { id })] }, [stopped])
		presets[`lc_${v}_up`] = button(`${id} speed up`, `${id}${NL}Speed${NL}Up`, GREY, WHITE, { down: [act('loco_speed_up', { id })] })
		presets[`lc_${v}_down`] = button(`${id} speed down`, `${id}${NL}Speed${NL}Down`, GREY, WHITE, { down: [act('loco_speed_down', { id })] })
		locoGroups.push({ id: `loco_${v}`, type: 'simple', name: id, presets: ['dir', 'stop', 'up', 'down'].map((k) => `lc_${v}_${k}`) })

		presets[`dial_${v}`] = button(
			`${id} dial (Stream Deck +)`,
			`${id}${NL}${speedVar} ${dirVar}`,
			GREEN,
			WHITE,
			{
				down: [act('loco_stop', { id })],
				rotate_left: [act('loco_dial_down', { id })],
				rotate_right: [act('loco_dial_up', { id })],
			},
			[stopped],
		)
		dialPresets.push(`dial_${v}`)
	}

	const structure: CompanionPresetSection[] = [
		{
			id: 'power',
			name: 'Power',
			definitions: [{ id: 'power', type: 'simple', name: 'Power', presets: ['power_on', 'power_off', 'power_toggle', 'all_stop'] }],
		},
		{ id: 'switches', name: 'Switches', definitions: [{ id: 'switches', type: 'simple', name: 'Switches', presets: switchPresets }] },
		{ id: 'locos', name: 'Locos', definitions: locoGroups },
		{
			id: 'dials',
			name: 'Dials (Stream Deck +)',
			definitions: [{ id: 'dials', type: 'simple', name: 'One dial per loco', presets: dialPresets }],
		},
	]
	return { structure, presets }
}
