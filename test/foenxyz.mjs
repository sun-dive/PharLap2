// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * foenxyz eggs and birds, beta 6 of their covenant. `src/foenxyz.js` builds each one's locking script byte for byte as
 * Bitcoin BASIC 1.4 beta compiles it, and reads every field back (test/foenxyz-vectors.json, made from the covenant's
 * own source by tools/gen-foenxyz-vectors.mjs). Anything else is not a foenxyz token.
 *
 *   node test/foenxyz.mjs
 */
import { link } from './link.mjs'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { fromHex, toHex } from '../impl/js/bytes.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }
const throws = (f) => { try { f(); return false } catch { return true } }

const tmp = mkdtempSync(join(tmpdir(), 'fx-'))
const out = join(tmp, 'foenxyz.mjs')
await link({ entryPoints: [join(HERE, '..', 'src', 'foenxyz.js')], outfile: out })
const F = await import(pathToFileURL(out).href)

// ⚠ NOT IN THE REPOSITORY — vectors are local; tools/gen-foenxyz-vectors.mjs makes them. ⇒ SKIP loudly rather than pass silently.
let V = null
try { V = JSON.parse(readFileSync(join(HERE, 'foenxyz-vectors.json'), 'utf8')) } catch {}
if (V === null) {
  console.log('⚪  SKIPPED  [foenxyz · vectors not present locally: node tools/gen-foenxyz-vectors.mjs <compiler> <beta 6 source>]')
  rmSync(tmp, { recursive: true, force: true })
  process.exit(0)
}
const BYTE_FIELDS = new Set(['owner', 'holder', 'born', 'traits'])
const toState = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, BYTE_FIELDS.has(k) ? fromHex(v) : v]))
const asJson = (s) => s && JSON.stringify(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v instanceof Uint8Array ? toHex(v) : v]).sort()))

// ── 1 · EVERY STATE, AS THE COMPILER WRITES IT ──────────────────────────────────────────────────────────────────
{
  let built = 0, read = 0
  const tryIt = (f) => { try { return f() } catch (e) { return `threw: ${e.message}` } }
  for (const c of V.cases) {
    const b = tryIt(() => toHex(F.foenxyzScript(toState(c.state))))
    if (b === c.script) built++; else console.log(`  ✗ built differently: ${c.name}${b.startsWith('threw') ? ` (${b})` : ''}`)
    const r = tryIt(() => asJson(F.parseFoenxyzScript(fromHex(c.script))))
    if (r === asJson(c.state)) read++; else console.log(`  ✗ read differently: ${c.name}`)
  }
  ok(built === V.cases.length, `★★★ all ${V.cases.length} states built byte for byte as ${V.basic} compiles them`)
  ok(read === V.cases.length, `★★★ and every field read back, by the design's names for an egg or a phoenix`)
  ok(F.FOENXYZ_SCRIPT_BYTES === V.scriptBytes && V.scriptBytes === 1063 && F.FOENXYZ_FIELDS_BYTES === 175 && F.FOENXYZ_TRAITS === 42,
     `a beta 6 token's script is ${V.scriptBytes} bytes: its fields ${F.FOENXYZ_FIELDS_BYTES}, its traits ${F.FOENXYZ_TRAITS}`)
  const first = tryIt(() => F.foenxyzScript(toState(V.cases[0].state)))
  ok(first instanceof Uint8Array && createHash('sha256').update(first.slice(F.FOENXYZ_FIELDS_BYTES)).digest('hex') === V.code, '★★ the code shipped here is the compiled code, by its hash')
}

// ── 2 · ANYTHING ELSE IS NOT A FOENXYZ TOKEN ────────────────────────────────────────────────────────────────────
{
  const good = fromHex(V.cases[3].script)
  const changed = (at, b) => { const s = Uint8Array.from(good); s[at] = b ?? (s[at] ^ 0x01); return s }
  ok(F.parseFoenxyzScript(good) != null, 'a phoenix reads')
  ok([F.FOENXYZ_FIELDS_BYTES, 600, F.FOENXYZ_SCRIPT_BYTES - 1].every(i => F.parseFoenxyzScript(changed(i)) === null), '★★ one byte of the code changed: not a foenxyz token (first, middle, last)')
  ok(F.parseFoenxyzScript(changed(0, 0x20)) === null, 'a field pushed at another width: not one')
  ok(F.parseFoenxyzScript(good.slice(0, F.FOENXYZ_SCRIPT_BYTES - 1)) === null && F.parseFoenxyzScript(Uint8Array.from([...good, 0x00])) === null, 'a byte short or a byte over: not one')
  ok(F.parseFoenxyzScript(changed(83, 3)) === null && F.parseFoenxyzScript(changed(83, 0)) === null, 'a phase other than 1 (egg) or 2 (phoenix): not one')
  ok(F.parseFoenxyzScript(new Uint8Array(0)) === null && F.parseFoenxyzScript(fromHex('76a914' + '00'.repeat(20) + '88ac')) === null, 'an ordinary address script: not one')
}

// ── 3 · NUMBERS AS THE SCRIPT READS THEM ────────────────────────────────────────────────────────────────────────
{
  const s = toState(V.cases[3].state)
  ok(throws(() => F.foenxyzScript({ ...s, generation: 32768 })) && throws(() => F.foenxyzScript({ ...s, stage: 128 })),
     '★ a number too wide for its field is refused, as the compiler refuses it')
  ok(throws(() => F.foenxyzScript({ ...s, price: 2 ** 53 })) && throws(() => F.foenxyzScript({ ...s, stage: 1.5 })), 'and a number this page cannot hold exactly')
  ok(throws(() => F.foenxyzScript({ ...s, holder: s.holder.slice(1) })) && throws(() => F.foenxyzScript({ ...s, traits: new Uint8Array(41) })),
     'a key or traits of the wrong length are refused')
  const neg = fromHex(V.cases[3].script); neg[94] = 0x81
  ok(F.parseFoenxyzScript(neg)?.stage === -1, 'a field whose top bit is set reads as a negative number, as the script reads it')
}

// ── 4 · A SPEND'S TOKEN: THE ONE SPENT, COPIED, ITS CHANGED FIELDS WRITTEN IN PLACE (as BRC-226's swapEditionOwner) ──
{
  const scripts = V.cases.map((c) => c.script)
  ok(scripts.every((s) => s.slice(F.FOENXYZ_FIELDS_BYTES * 2) === scripts[0].slice(F.FOENXYZ_FIELDS_BYTES * 2)),
     `★★ every token's code is the same, whatever its fees or price: ${V.cases.length} tokens, one code`)
  const from = fromHex(V.cases[0].script)
  let swapped = 0
  const tryIt = (f) => { try { return f() } catch (e) { return `threw: ${e.message}` } }
  for (const c of V.cases) {
    const s = tryIt(() => toHex(F.withFoenxyzFields(from, toState(c.state))))
    if (s === c.script) swapped++; else console.log(`  ✗ swapped differently: ${c.name}${s.startsWith('threw') ? ` (${s})` : ''}`)
  }
  ok(swapped === V.cases.length, `★★★ any token becomes any other by its fields alone, byte for byte: all ${V.cases.length}`)
  const egg = fromHex(V.cases[0].script), newHolder = fromHex(V.cases[5].state.holder), born = fromHex('ab'.repeat(32))
  const child = tryIt(() => F.withFoenxyzFields(egg, { holder: newHolder, born }))
  const read = child instanceof Uint8Array ? F.parseFoenxyzScript(child) : null
  const others = (s) => [...s.slice(0, 1), ...s.slice(34, 35), ...s.slice(67)]
  ok(read != null && toHex(read.holder) === toHex(newHolder) && toHex(read.born) === toHex(born) && toHex(others(child)) === toHex(others(egg)),
     '★★ a replication\'s new egg: its holder and born written, every other byte the egg\'s own')
  const hatched = tryIt(() => F.withFoenxyzFields(egg, { phase: 2, hatched: 1797003600, price: 0, advanced: 1797003600, stage: 0 }))
  const bird = hatched instanceof Uint8Array ? F.parseFoenxyzScript(hatched) : null
  ok(bird?.phase === 2 && bird.hatched === 1797003600 && bird.price === 0 && bird.advanced === 1797003600 && !('fee' in bird),
     'a hatch: the egg becomes a phoenix, read by a phoenix\'s names')
  ok(throws(() => F.withFoenxyzFields(fromHex('76a914' + '00'.repeat(20) + '88ac'), { holder: newHolder })), 'not a foenxyz token: refused')
  ok(throws(() => F.withFoenxyzFields(egg, { colour: 1 })), 'a field it does not have: refused')
  ok(throws(() => F.withFoenxyzFields(egg, { fee: 1, price: 2 })), 'two fields sharing one place: refused')
  ok(throws(() => F.withFoenxyzFields(egg, { phase: 3 })), 'a change that would not read back as a token: refused')
  ok(throws(() => F.withFoenxyzFields(egg, { holder: newHolder.slice(1) })), 'a key of the wrong length: refused')
}

rmSync(tmp, { recursive: true, force: true })
console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [foenxyz · beta 6's eggs and birds, as the compiler writes them]`)
process.exit(fail === 0 ? 0 : 1)
