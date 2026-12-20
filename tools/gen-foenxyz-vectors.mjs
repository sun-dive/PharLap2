// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * Vectors for `src/foenxyz.js`: foenxyz eggs and birds as the Bitcoin BASIC compiler given compiles them from the beta of
 * their covenant given. The oracle is the compiler that makes the covenant, run on its own source: `src/foenxyz.js` must build the
 * same locking script byte for byte and read every field back.
 *
 * A token's state is written with the design's names; three slots are each shared by a field only an egg uses and one
 * only a phoenix uses (laid/hatched, fee/price, reward/advanced), so each state is put into the covenant's slots before
 * it is compiled, as the covenant's own test does.
 *
 * For the spends (`src/foenxyzBuilder.js`), the same compiler's unlocking scripts (covenantUnlock) for each spend's
 * shape, and its frame's verdict (digestFits) on digests at and around each edge it draws.
 *
 *   node tools/gen-foenxyz-vectors.mjs <basic-sv-1.5-beta.mjs> <foenxyz-beta-7.bas>
 *     writes test/foenxyz-vectors.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const [compilerPath, sourcePath] = process.argv.slice(2)
if (!compilerPath || !sourcePath) { console.error('usage: node tools/gen-foenxyz-vectors.mjs <basic-sv-1.N-beta.mjs> <foenxyz-beta-N.bas>'); process.exit(2) }
const { compileCovenant, covenantUnlock, toBytes, digestFits, BASIC_SV_VERSION } = await import(pathToFileURL(resolve(compilerPath)).href)
const SRC = readFileSync(sourcePath, 'utf8')
const sha256 = (b) => createHash('sha256').update(b).digest('hex')
const hex = (b) => Buffer.from(b).toString('hex')

const SHARED = { laidOrHatched: ['laid', 'hatched'], feeOrPrice: ['fee', 'price'], rewardOrAdvanced: ['reward', 'advanced'] }
const SLOTS = SRC.match(/^DIM (.*)$/m)[1].split(',').map((f) => f.trim().match(/^\w+/)[0])
const slots = (s) => Object.fromEntries(SLOTS.map((f) => [f, SHARED[f] ? s[SHARED[f][s.phase === 1 ? 0 : 1]] : s[f]]))

let seed = 0x5eed2026
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1))
const bytes = (n) => Array.from({ length: n }, () => int(0, 255))
const key = () => [int(2, 3), ...bytes(32)]
const TRAITS = Number(SRC.match(/\btraits\$(\d+)/)[1])
const traits = () => Array.from({ length: TRAITS }, () => int(0, 126))
const fill = (n, b) => Array(n).fill(b)

const k1 = key(), k2 = key(), k3 = key()
const T = 1797000000
const egg = { phase: 1, owner: k1, holder: k1, born: fill(32, 0), fee: 1, reward: 1, laid: T, stage: 0, generation: 1, traits: fill(TRAITS, 63) }
const bird = { phase: 2, owner: k1, holder: k2, born: bytes(32), price: 0, hatched: T + 3600, advanced: T + 3600, stage: 0, generation: 2, traits: traits() }
const named = [
  ['a first egg, never moved', egg],
  ['an egg replicated: its born written, a new holder', { ...egg, holder: k2, born: bytes(32), fee: 700, reward: 300 }],
  ['an egg at the top of every number', { ...egg, holder: k3, generation: 32767, fee: 2 ** 53 - 1, reward: 2 ** 53 - 1, laid: 2 ** 39 - 1, traits: Array.from({ length: TRAITS }, (_, i) => (i % 2 ? 126 : 0)) }],
  ['a phoenix just hatched: stage 0, not for sale', bird],
  ['a phoenix grown to stage 21, for sale', { ...bird, stage: 21, price: 5000, advanced: T + 3600 + 21 * 75600 }],
  ['a phoenix at the top of every number', { ...bird, stage: 127, generation: 32767, price: 2 ** 53 - 1, hatched: 2 ** 39 - 1, advanced: 2 ** 53 - 1 }],
]
for (let i = 0; i < 24; i++) {
  const phase = 1 + (i % 2)
  const common = { phase, owner: key(), holder: key(), born: rand() < 0.3 ? fill(32, 0) : bytes(32), stage: phase === 1 ? 0 : int(0, 21), generation: int(1, 32767), traits: traits() }
  named.push([`random ${phase === 1 ? 'egg' : 'phoenix'} ${i + 1}`, phase === 1
    ? { ...common, fee: int(1, 1e9), reward: int(1, 1e9), laid: int(T - 9e7, T + 9e7) }
    : { ...common, price: rand() < 0.5 ? 0 : int(1, 1e9), hatched: int(T - 9e7, T + 9e7), advanced: int(T - 9e7, T + 9e7) }])
}

const asJson = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? hex(v) : v]))
const cases = named.map(([name, state]) => ({ name, state: asJson(state), script: hex(compileCovenant(SRC, { state: slots(state) }).script) }))
const FIELDS_BYTES = SRC.match(/^DIM (.*)$/m)[1].split(',').reduce((n, f) => n + 1 + Number(f.trim().match(/(\d+)$/)[1]), 0)
const code = cases[0].script.slice(FIELDS_BYTES * 2)

// ── the spends: the unlocking script for each shape, and the frame's verdict on a digest ─────────────────────────────
const cov = compileCovenant(SRC, { state: slots(egg) })
const outs = (n) => bytes(n)
const shapes = [
  ['replicate', { inputs: { spend: 1, newHolder: k2 }, spenderOutputs: outs(34) }],
  ['replicate with no spender outputs', { inputs: { spend: 1, newHolder: k3 } }],
  ['transfer', { sig: bytes(71), inputs: { spend: 2, newHolder: k2 }, spenderOutputs: outs(68) }],
  ['hatch', { sig: bytes(72), inputs: { spend: 3, lockTime: T - 2040, header: bytes(80) }, spenderOutputs: outs(34) }],
  ['burn', { sig: bytes(70), inputs: { spend: 4 }, spenderOutputs: outs(34) }],
  ['price', { sig: bytes(71), inputs: { spend: 5, newPrice: 5000 }, spenderOutputs: outs(34) }],
  ['price back to 0', { sig: bytes(71), inputs: { spend: 5, newPrice: 0 }, spenderOutputs: outs(34) }],
  ['a price below 0', { sig: bytes(71), inputs: { spend: 5, newPrice: -5 }, spenderOutputs: outs(34) }],
  ['buy', { inputs: { spend: 6, newHolder: k3 }, spenderOutputs: outs(34) }],
  ['advance', { sig: bytes(73), inputs: { spend: 7, lockTime: T + 75600 }, spenderOutputs: outs(34) }],
  ['burst', { sig: bytes(71), inputs: { spend: 8, lockTime: T + 1814400, newFee: 700, newReward: 300 }, spenderOutputs: outs(34) }],
  ['numbers of one byte, 1 to 16 among them, and 128', { sig: bytes(71), inputs: { spend: 8, lockTime: 16, newFee: 1, newReward: 128 }, spenderOutputs: outs(34) }],
  ['numbers at the top of their fields', { sig: bytes(71), inputs: { spend: 8, lockTime: 2 ** 39 - 1, newPrice: 2 ** 53 - 1, newFee: 2 ** 53 - 1, newReward: -(2 ** 53 - 1) }, spenderOutputs: outs(34) }],
  ['spender outputs past 255 bytes', { sig: bytes(71), inputs: { spend: 2, newHolder: k1 }, spenderOutputs: outs(300) }],
  ['every input given', { sig: bytes(72), inputs: { spend: 3, newHolder: k1, lockTime: T, header: bytes(80), newPrice: 1, newFee: 2, newReward: 3 }, spenderOutputs: outs(34) }],
]
const unlocks = shapes.map(([name, a]) => {
  const preimage = bytes(1201)
  const unlock = hex(toBytes(covenantUnlock(cov, { sig: a.sig ?? [], inputs: a.inputs, spenderOutputs: a.spenderOutputs ?? [], preimage })))
  const inputs = Object.fromEntries(Object.entries(a.inputs).map(([k, v]) => [k, Array.isArray(v) ? hex(v) : v]))
  return { name, sig: hex(a.sig ?? []), inputs, spenderOutputs: hex(a.spenderOutputs ?? []), preimage: hex(preimage), unlock }
})
const edge = (first, second, last) => { const d = bytes(32); d[0] = first; d[1] = second; d[31] = last; return d }
const digests = [
  ...[0x00, 0x01, 0x7f, 0x80, 0xff].flatMap((f) => [0x00, 0x7f, 0x80].flatMap((s) => [0x00, 0x7e, 0x7f, 0xff].map((l) => edge(f, s, l)))),
  ...Array.from({ length: 200 }, () => bytes(32)),
]
const fits = digests.map((d) => ({ digest: hex(d), fits: digestFits(d) }))

const out = {
  about: `foenxyz eggs and birds, ${SRC.match(/\bbeta \d+\b/)[0]} of their covenant, as Bitcoin BASIC compiles them: each state and its locking script; ` +
    'each spend\'s unlocking script and the frame\'s verdict on a digest',
  basic: BASIC_SV_VERSION,
  source: sha256(SRC),
  code: sha256(Buffer.from(code, 'hex')),
  scriptBytes: cases[0].script.length / 2,
  cases,
  layout: { signed: cov.signed, inputs: cov.inputs.map((i) => i.name) },
  unlocks,
  fits,
}
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'foenxyz-vectors.json')
writeFileSync(file, JSON.stringify(out, null, 1) + '\n')
console.log(`${cases.length} cases, ${out.scriptBytes}-byte scripts, BASIC ${BASIC_SV_VERSION}, source ${out.source.slice(0, 12)}…, code ${out.code.slice(0, 12)}…; ` +
  `${unlocks.length} unlocks, ${fits.length} digests (${fits.filter((f) => f.fits).length} fit) → ${file}`)
