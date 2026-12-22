import { readFileSync } from 'node:fs'
import { parseMessage } from '../src/protocol/messages.js'
import { LayoutState } from '../src/state.js'

export const fixture = (n: string): string => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8').trim()

/** A LayoutState loaded with the loco and switch lists captured from the real layout. */
export function loadedState(): LayoutState {
	const s = new LayoutState()
	for (const ev of [...parseMessage(fixture('lclist.xml')), ...parseMessage(fixture('swlist.xml'))]) s.apply(ev)
	return s
}
