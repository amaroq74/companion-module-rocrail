/**
 * Map Rocrail object ids to Companion-safe variable id fragments.
 * Anything outside [A-Za-z0-9_] becomes '_'; collisions get '_2', '_3', ... in input order.
 */
export function buildVarIds(ids: string[]): Map<string, string> {
	const out = new Map<string, string>()
	const used = new Set<string>()
	for (const id of ids) {
		const base = id.replace(/[^A-Za-z0-9_]/g, '_') || '_'
		let candidate = base
		for (let n = 2; used.has(candidate); n++) candidate = `${base}_${n}`
		used.add(candidate)
		out.set(id, candidate)
	}
	return out
}
