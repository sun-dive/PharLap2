// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * Vectors for `src/foenxyz.js`: foenxyz eggs and birds as Bitcoin BASIC 1.4 beta compiles them from beta 5 of their
 * covenant. The oracle is the compiler that makes the covenant, run on its own source: `src/foenxyz.js` must build the
 * same locking script byte for byte and read every field back.
 *
 * A token's state is written with the design's names; three slots are each shared by a field only an egg uses and one
 * only a phoenix uses (laid/hatched, fee/price, reward/advanced), so each state is put into the covenant's slots before
 * it is compiled, as the covenant's own test does.
 *
 *   node tools/gen-foenxyz-vectors.mjs <basic-sv-1.4-beta.mjs> <foenxyz-beta-5.bas>
 *     writes test/foenxyz-vectors.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const [compilerPath, sourcePath] = process.argv.slice(2)
if (!compilerPath || !sourcePath) { console.error('usage: node tools/gen-foenxyz-vectors.mjs <basic-sv-1.4-beta.mjs> <foenxyz-beta-5.bas>'); process.exit(2) }
const { compileCovenant, BASIC_SV_VERSION } = await import(pathToFileURL(resolve(compilerPath)).href)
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
const traits = () => Array.from({ length: 40 }, () => int(0, 126))
const fill = (n, b) => Array(n).fill(b)

const k1 = key(), k2 = key(), k3 = key()
const T = 1797000000
const egg = { phase: 1, owner: k1, holder: k1, born: fill(32, 0), fee: 1, reward: 1, laid: T, stage: 0, generation: 1, traits: fill(40, 63) }
const bird = { phase: 2, owner: k1, holder: k2, born: bytes(32), price: 0, hatched: T + 3600, advanced: T + 3600, stage: 0, generation: 2, traits: traits() }
const named = [
  ['a first egg, never moved', egg],
  ['an egg replicated: its born written, a new holder', { ...egg, holder: k2, born: bytes(32), fee: 700, reward: 300 }],
  ['an egg at the top of every number', { ...egg, holder: k3, generation: 32767, fee: 2 ** 53 - 1, reward: 2 ** 53 - 1, laid: 2 ** 39 - 1, traits: Array.from({ length: 40 }, (_, i) => (i % 2 ? 126 : 0)) }],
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
const code = cases[0].script.slice(173 * 2)
const out = {
  about: 'foenxyz eggs and birds, beta 5 of their covenant, as Bitcoin BASIC compiles them: each state and its locking script',
  basic: BASIC_SV_VERSION,
  source: sha256(SRC),
  code: sha256(Buffer.from(code, 'hex')),
  scriptBytes: cases[0].script.length / 2,
  cases,
}
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'foenxyz-vectors.json')
writeFileSync(file, JSON.stringify(out, null, 1) + '\n')
console.log(`${cases.length} cases, ${out.scriptBytes}-byte scripts, BASIC ${BASIC_SV_VERSION}, source ${out.source.slice(0, 12)}…, code ${out.code.slice(0, 12)}… → ${file}`)
