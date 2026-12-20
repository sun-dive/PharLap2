// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { fromHex } from '../impl/js/bytes.mjs'

const CODE = fromHex('5a7a263044022079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798022078aa011f7f8b7e7e01417e21038ff83d8cf12121491609c4939dc11c4aa35503508fe432dc5a5c1905608b9218ad01687f820134947f587f547f01207f54b401007e557a01440120b300011879827751a169011679827755a169011479827758a169011379827758a169011279827758a1695f79607a00012080876352797768050101010101767c7e767c7e767c7e0201017e765f950115b4011779aaa80115b47654995279847c7b847c01147f7b01147f537a7b7e7b7b7e7e5a7978537955959354b7012a805379845c7954798d9357b7012a8054798454798684937c52795b959354b7012a805279845279865b7a5379017f959357b7012a80537a848494012a8001177a01177a01187a557a78519c636079519d5a795c790126b457797e5d7902e403b57e7e7e5379827701219d5a795c7954b455797e01207e000120807e5d7902e403b57e7e7e0112795880041976a9147e5d79a97e0288ac7e7e5f795880041976a9147e011479a97e0288ac7e7e6778569c636079529d01127900a0695379827701219d5a795c7954b455797e5d7901250122b37e0058807e5d7902db03b57e7e7e0112795880041976a9147e011479a97e0288ac7e7e67011979011479ad78529c635379827701219d5a795c7954b455797e01207e57797e587e01147952011479949558807e5d7902db03b57e7e7e6778549c636079519d6778559c636079529d01177900a2695a795c790147b401197958807e5d7902db03b57e7e7e6757795379a2695279040065cd1da25879040065cd1d9f9b69597904ffffffff87916978539c636079519d011879827701509d011879014454b301007e011279547902f90793a5695a795c790126b457797e587e0058807e557e547955807e517e5251807e587e547958807e5d7901600128b37e56797e5d79027803b57e7e7e6778579c636079529d5e7901159f69527960790350270193a2695a795c790158b4547958807e517e60798b51807e5d7902c803b57e7e7e6778589d6079529d01167951a26901157951a26952790112790380af1b93a2695a795c790126b4000120807e587e01187958807e557e547955807e517e5151807e587e01177958807e517e0051807e527e5f798b52807e01217e0115797e5d7902a303b57e7e7e6868686868686801147a7eaa587a87')
const SLOTS = [
  ['holder', 33, 'bytes'], ['born', 32, 'bytes'], ['feeOrPrice', 8, 'number'], ['laidOrHatched', 5, 'number'],
  ['phase', 1, 'number'], ['rewardOrAdvanced', 8, 'number'], ['stage', 1, 'number'], ['generation', 2, 'number'],
  ['owner', 33, 'bytes'], ['traits', 42, 'bytes'],
]
const SHARED = { laidOrHatched: ['laid', 'hatched'], feeOrPrice: ['fee', 'price'], rewardOrAdvanced: ['reward', 'advanced'] }
const SLOT_OF = Object.fromEntries(Object.entries(SHARED).flatMap(([slot, names]) => names.map((n) => [n, slot])))
const PLACE = (() => {
  const place = {}
  let i = 0
  for (const [slot, width, kind] of SLOTS) { place[slot] = { at: i + 1, width, kind }; i += 1 + width }
  return place
})()
const FIELDS_BYTES = SLOTS.reduce((n, [, width]) => n + 1 + width, 0)

export const FOENXYZ_PHASE = { EGG: 1, PHOENIX: 2 }
export const FOENXYZ_FIELDS_BYTES = FIELDS_BYTES
export const FOENXYZ_SCRIPT_BYTES = FIELDS_BYTES + CODE.length
export const FOENXYZ_TRAITS = SLOTS.find(([slot]) => slot === 'traits')[1]

const nameOf = (slot, phase) => (SHARED[slot] ? SHARED[slot][phase === FOENXYZ_PHASE.EGG ? 0 : 1] : slot)

function numberBytes(n, width, name) {
  const top = 2n ** BigInt(8 * width - 1) - 1n
  if (!Number.isSafeInteger(n) || BigInt(Math.abs(n)) > top) throw new Error(`foenxyz: ${name} = ${n} does not fit in ${width} bytes`)
  const out = new Uint8Array(width)
  let m = BigInt(Math.abs(n))
  for (let i = 0; i < width; i++) { out[i] = Number(m & 0xffn); m >>= 8n }
  if (n < 0) out[width - 1] |= 0x80
  return out
}

function readNumber(b) {
  let m = 0n
  for (let i = b.length - 1; i >= 0; i--) m = (m << 8n) | BigInt(i === b.length - 1 ? b[i] & 0x7f : b[i])
  const n = (b[b.length - 1] & 0x80) ? -m : m
  return n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null
}

export function foenxyzScript(state) {
  const out = new Uint8Array(FOENXYZ_SCRIPT_BYTES)
  let i = 0
  for (const [slot, width, kind] of SLOTS) {
    const name = nameOf(slot, state.phase)
    const bytes = kind === 'number' ? numberBytes(state[name], width, name) : Uint8Array.from(state[name] ?? [])
    if (bytes.length !== width) throw new Error(`foenxyz: ${name} is ${width} bytes`)
    out[i] = width
    out.set(bytes, i + 1)
    i += 1 + width
  }
  out.set(CODE, i)
  return out
}

export function parseFoenxyzScript(script) {
  const s = Uint8Array.from(script)
  if (s.length !== FOENXYZ_SCRIPT_BYTES) return null
  const slot = {}
  let i = 0
  for (const [name, width, kind] of SLOTS) {
    if (s[i] !== width) return null
    const b = s.slice(i + 1, i + 1 + width)
    slot[name] = kind === 'number' ? readNumber(b) : b
    if (slot[name] == null) return null
    i += 1 + width
  }
  for (let j = 0; j < CODE.length; j++) if (s[i + j] !== CODE[j]) return null
  if (slot.phase !== FOENXYZ_PHASE.EGG && slot.phase !== FOENXYZ_PHASE.PHOENIX) return null
  const state = {}
  for (const [name] of SLOTS) state[nameOf(name, slot.phase)] = slot[name]
  return state
}

export function withFoenxyzFields(lockBytes, changes) {
  if (parseFoenxyzScript(lockBytes) == null) throw new Error('foenxyz: not a token this wallet reads')
  const out = Uint8Array.from(lockBytes)
  const changed = new Set()
  for (const [name, value] of Object.entries(changes)) {
    const slot = SLOT_OF[name] ?? name
    const field = PLACE[slot]
    if (field == null) throw new Error(`foenxyz: no field ${name}`)
    if (changed.has(slot)) throw new Error(`foenxyz: ${name} shares its place with another field changed here`)
    changed.add(slot)
    const bytes = field.kind === 'number' ? numberBytes(value, field.width, name) : Uint8Array.from(value ?? [])
    if (bytes.length !== field.width) throw new Error(`foenxyz: ${name} is ${field.width} bytes`)
    out.set(bytes, field.at)
  }
  if (parseFoenxyzScript(out) == null) throw new Error('foenxyz: the changed token would not read as one')
  return out
}
