// Live protocol capture tool.
// Usage: npx tsx tools/probe.ts <host> <port> <outfile> [--no-plan]
// Appends every byte received from Rocrail to <outfile>, raw.
// Each stdin line "<tag-body>" is sent framed as <xmlh><xml size="N" name="tag"/></xmlh><body>.
import { appendFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'

const [host, portStr, outfile, flag] = process.argv.slice(2)
if (!host || !portStr || !outfile) {
	console.error('usage: probe.ts <host> <port> <outfile> [--no-plan]')
	process.exit(2)
}

function frame(body: string): string {
	const name = /^<\s*([A-Za-z_][\w-]*)/.exec(body)?.[1] ?? 'unknown'
	return `<xmlh><xml size="${Buffer.byteLength(body, 'utf8')}" name="${name}"/></xmlh>${body}`
}

const sock = createConnection({ host, port: Number(portStr) }, () => {
	console.error(`connected to ${host}:${portStr}`)
	if (flag !== '--no-plan') {
		const f = frame('<model cmd="plan"/>')
		appendFileSync(outfile, `\n>>>SENT ${f}\n`)
		sock.write(f)
	}
})
sock.on('data', (d) => {
	appendFileSync(outfile, d)
	console.error(`rx ${d.length} bytes`)
})
sock.on('error', (e) => console.error('socket error', e.message))
sock.on('close', () => {
	console.error('closed')
	process.exit(0)
})

createInterface({ input: process.stdin }).on('line', (line) => {
	const body = line.trim()
	if (!body) return
	const f = frame(body)
	appendFileSync(outfile, `\n>>>SENT ${f}\n`)
	sock.write(f)
	console.error(`sent ${f}`)
})
