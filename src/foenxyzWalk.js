// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { Script } from '../impl/js/script.mjs'
import { dsha256 } from '../impl/js/transaction.mjs'
import { toHex, reversed, readU32LE } from '../impl/js/bytes.mjs'
import { wireToTxid } from '../impl/js/signer.mjs'
import { parseFoenxyzScript, FOENXYZ_UNLOCK_PUSHES, foenxyzUnlockPush } from './foenxyz.js'
import { verifyMerkleProof } from './tokenProtocol.js'

export const FOENXYZ_GENESIS = 'c5a2785dd4eefc19fdf71a4b42b76214e89977ef4df0eef9f5826b76e1d29735:0'
export const FOENXYZ_COLLECTION = '96926d1b33bf7e1865250cbdf8f591a5eba92e7882d6318d2c2757536c05d65f'
const TOKEN_OUTPUTS = { 1: [0, 1], 2: [0], 3: [0], 5: [0], 6: [0], 7: [0], 8: [0] }
const SPEND_NAME = { 1: 'replication', 2: 'transfer', 3: 'hatch', 4: 'burn', 5: 'price change', 6: 'buy', 7: 'advance', 8: 'burst' }
const MAX_STEPS = 100000
const RANK = { proved: 2, waiting: 1, 'not proved': 0 }
const short = (id) => `${id.slice(0, 10)}…`

function pushedNumber(chunk) {
  if (chunk == null) return null
  if (chunk.data == null) {
    if (chunk.op === 0x00) return 0
    if (chunk.op === 0x4f) return -1
    if (chunk.op >= 0x51 && chunk.op <= 0x60) return chunk.op - 0x50
    return null
  }
  const d = chunk.data
  let n = 0
  for (let i = d.length - 1; i >= 0; i--) n = n * 256 + (i === d.length - 1 ? d[i] & 0x7f : d[i])
  return d.length > 0 && (d[d.length - 1] & 0x80) ? -n : n
}

export function tokenOutputsOf(tx, txid, vout) {
  const input = tx.inputs.find((i) => i.vout === vout && wireToTxid(i.txid) === txid)
  if (input == null) return []
  const chunks = Script.fromBinary(Uint8Array.from(input.script)).chunks
  return chunks.length < FOENXYZ_UNLOCK_PUSHES ? [] : (TOKEN_OUTPUTS[pushedNumber(foenxyzUnlockPush(chunks, 'spend'))] ?? [])
}

export function targetOf(header) {
  const bits = readU32LE(header, 72)
  const size = bits >>> 24
  const mantissa = BigInt(bits & 0x007fffff)
  return size <= 3 ? mantissa >> BigInt(8 * (3 - size)) : mantissa << BigInt(8 * (size - 3))
}

export const hasWork = (header) => BigInt('0x' + toHex(reversed(dsha256(header)))) <= targetOf(header)

async function hatchHeaderFault(header, egg, deps) {
  if (header.length !== 80) return 'its hatch brought no 80-byte header'
  const born = egg.state.born.every((b) => b === 0) ? egg.txid : toHex(reversed(egg.state.born))
  const block = await deps.getBlockOf(born)
  if (block?.blockHash == null) return `its egg's birth, ${short(born)}, is in no block`
  if (toHex(reversed(dsha256(header))) === block.blockHash) return null
  const own = await deps.getHeaderBytes(block.blockHash)
  if (toHex(header.subarray(4, 36)) !== toHex(own.subarray(4, 36))) {
    return `its hatch's header is not its egg's block, ${block.blockHeight}, nor a block lost beside it`
  }
  if (!hasWork(header)) return "its hatch's header has too little work"
  const mine = targetOf(header), theirs = targetOf(own)
  if (mine > 2n * theirs || theirs > 2n * mine) return "its hatch's header is not at its egg's block's difficulty"
  return null
}

export async function walkFoenxyz(outpoint, deps, { genesis = FOENXYZ_GENESIS, script = null, known = null } = {}) {
  const fail = (reason, depth) => ({ result: 'not proved', reason, steps: depth })
  const proven = new Map()
  const read = new Map()
  const txOf = (id) => {
    if (!read.has(id)) read.set(id, Promise.resolve(deps.getTx(id)).then((tx) => (tx.txid() === id ? tx : null)))
    return read.get(id)
  }
  const forged = (id) => `${short(id)}'s transaction does not hash to its id`

  async function inBlock(id) {
    const proof = await deps.getProof(id)
    if (proof == null) return 'waiting'
    if (proof.txId !== id) return `${short(id)}'s Merkle proof is another transaction's`
    if (!verifyMerkleProof(proof)) return `${short(id)}'s Merkle proof does not reach its block's root`
    const header = await deps.getHeader(proof.blockHeight)
    if (header?.merkleRoot !== proof.merkleRoot) return `${short(id)}'s Merkle root is not block ${proof.blockHeight}'s`
    return null
  }

  async function parentOf(tx, txid, vout, depth) {
    let fault = null
    let best = null
    for (const input of tx.inputs) {
      const chunks = Script.fromBinary(Uint8Array.from(input.script)).chunks
      if (chunks.length < FOENXYZ_UNLOCK_PUSHES) continue
      const id = wireToTxid(input.txid)
      const spentTx = await txOf(id)
      if (spentTx == null) { fault ??= forged(id); continue }
      const state = parseFoenxyzScript(spentTx.outputs[input.vout]?.script ?? new Uint8Array(0))
      if (state == null) continue
      const spend = pushedNumber(foenxyzUnlockPush(chunks, 'spend'))
      if (!(TOKEN_OUTPUTS[spend] ?? []).includes(vout)) {
        fault ??= `output ${vout} of ${short(txid)} is not where ${SPEND_NAME[spend] ? `a ${SPEND_NAME[spend]}` : 'its spend'} puts a token`
        continue
      }
      if (spend === 3) {
        const wrong = await hatchHeaderFault(Uint8Array.from(foenxyzUnlockPush(chunks, 'header').data ?? []), { txid: id, state }, deps)
        if (wrong != null) { fault ??= wrong; continue }
      }
      const r = await from(id, input.vout, depth + 1)
      if (r.result === 'proved') return r
      if (best == null || RANK[r.result] > RANK[best.result]) best = r
    }
    return best ?? fail(fault ?? `${short(txid)} spends no foenxyz token, so it does not go back to the first egg`, depth)
  }

  async function step(txid, vout, depth) {
    const at = `${txid}:${vout}`
    if (known?.has(at)) return { result: 'proved', steps: known.get(at) }
    if (depth > MAX_STEPS) return fail('it goes back further than the walk follows', depth)
    const tx = await txOf(txid)
    if (tx == null) return fail(forged(txid), depth)
    if (parseFoenxyzScript(tx.outputs[vout]?.script ?? new Uint8Array(0)) == null) return fail(`output ${vout} of ${short(txid)} is not a foenxyz token`, depth)
    const back = `${txid}:${vout}` === genesis ? { result: 'proved', steps: -1, waiting: 0 } : await parentOf(tx, txid, vout, depth)
    if (back.result === 'not proved') return back
    const own = await inBlock(txid)
    if (own != null && own !== 'waiting') return fail(own, depth)
    const waiting = (back.waiting ?? 0) + (own === 'waiting' ? 1 : 0)
    if (waiting > 0) return { result: 'waiting', steps: back.steps + 1, waiting }
    proven.set(at, [back.steps + 1, toHex(tx.outputs[vout].script)])
    return { result: 'proved', steps: back.steps + 1 }
  }

  const walked = new Map()
  function from(txid, vout, depth) {
    const key = `${txid}:${vout}`
    if (!walked.has(key)) walked.set(key, step(txid, vout, depth))
    return walked.get(key)
  }

  const [txid, at] = outpoint.split(':')
  if (script != null) {
    const tx = await txOf(txid)
    if (tx == null) return { ...fail(forged(txid), 0), proved: [] }
    const out = tx.outputs[Number(at)]
    if (out == null || toHex(out.script) !== script.toLowerCase()) return { ...fail(`output ${at} of ${short(txid)} is not this token: its script differs`, 0), proved: [] }
  }
  const r = await from(txid, Number(at), 0)
  return { ...r, proved: [...proven].map(([o, [n, s]]) => [o, n, s]) }
}
