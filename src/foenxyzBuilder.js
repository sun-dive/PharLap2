// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { Tx, preimage, dsha256, SIGHASH } from '../impl/js/transaction.mjs'
import { applyFee } from '../impl/js/coins.mjs'
import { scriptForAddress } from '../impl/js/address.mjs'
import { Signer, txidToWire, wireToTxid } from '../impl/js/signer.mjs'
import { toHex, fromHex, reversed } from '../impl/js/bytes.mjs'
import { sha256 } from '../vendor/noble-hashes/sha2.js'
import { p2pkhScript, serializeOutput } from './covenant.js'
import { hash160Bytes } from './bytes.js'
import {
  PHARLAP_OUTPUT_SATS, DEFAULT_FEE_PER_KB, addFunding, signFunding, UNLOCK_P2PKH, getSafeUtxos, fundByBuilding, firstThatPays, standInKey,
  STAND_IN_SATS, spentSats, SPEND_CANCELLED, sendRebuilding,
} from './collectionBuilder.js'
import { foenxyzScript, parseFoenxyzScript, withFoenxyzFields, FOENXYZ_PHASE, FOENXYZ_INPUTS } from './foenxyz.js'
import { tokenNote } from './sellerNote.js'
import { FOENXYZ_COLLECTION } from './foenxyzWalk.js'

const { EGG, PHOENIX } = FOENXYZ_PHASE
const SCOPE = SIGHASH.ALL_FORKID
const MAX_SIG_LEN = 73
const FIT_TRIES = 1000
const ZERO32 = new Uint8Array(32)
const WHAT = {
  newHolder: "the new holder's key", lockTime: 'its lock time', header: "its block's header",
  newPrice: 'its price', newFee: "the eggs' fee", newReward: "the holders' reward",
}

export const FOENXYZ_SPEND = { replicate: 1, transfer: 2, hatch: 3, burn: 4, price: 5, buy: 6, advance: 7, burst: 8 }

function scriptNumber(n, name) {
  if (!Number.isSafeInteger(n)) throw new Error(`foenxyz: ${name} = ${n} is not a whole number this page can hold exactly`)
  const out = []
  for (let x = Math.abs(n); x > 0; x = Math.floor(x / 256)) out.push(x % 256)
  if (out.length > 0 && out[out.length - 1] & 0x80) out.push(n < 0 ? 0x80 : 0x00)
  else if (n < 0) out[out.length - 1] |= 0x80
  return out
}

function push(data) {
  const d = Array.from(data)
  const n = d.length
  if (n === 0) return [0x00]
  if (n <= 0x4b) return [n, ...d]
  if (n <= 0xff) return [0x4c, n, ...d]
  if (n <= 0xffff) return [0x4d, n & 0xff, n >> 8, ...d]
  return [0x4e, n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24, ...d]
}

export function foenxyzUnlock({ sig = [], inputs = {}, spenderOutputs = [], preimage: pre }) {
  if (pre == null) throw new Error('foenxyz: the preimage is what the frame checks; it is required')
  const parts = [push(sig)]
  for (const [name, kind] of FOENXYZ_INPUTS) {
    const v = inputs[name]
    parts.push(push(v == null ? [] : kind === 'number' ? scriptNumber(v, name) : v))
  }
  parts.push(push(spenderOutputs), push(pre))
  return Uint8Array.from(parts.flat())
}

export const foenxyzDigestFits = (d) =>
  d[31] <= 0x7e && ((d[0] >= 0x01 && d[0] <= 0x7f) || (d[0] === 0x00 && d[1] >= 0x80))

export function fitFoenxyzDigest(tx, lockBytes, satoshis) {
  const funding = tx.inputs[1]
  if (funding === undefined) throw new Error("foenxyz: the frame counts a funding input's nSequence down, and this spend has none")
  const lock = Uint8Array.from(lockBytes)
  for (let n = 0; n < FIT_TRIES; n++) {
    funding.sequence = 0xffffffff - n
    if (foenxyzDigestFits(dsha256(preimage(tx, 0, lock, satoshis, SCOPE)))) return n + 1
  }
  throw new Error(`foenxyz: no digest the frame signs in ${FIT_TRIES} tries`)
}

export function unlockFoenxyzSpend(tx, { lockBytes, satoshis, inputs, covenantOutputs, signer = null, forSizing = false }) {
  const lock = Uint8Array.from(lockBytes)
  const sig = signer == null ? [] : forSizing ? new Array(MAX_SIG_LEN).fill(0) : signer.signInput(tx, 0, lock, satoshis, SCOPE)
  const spenderOutputs = tx.outputs.slice(covenantOutputs).flatMap((o) => serializeOutput(o.value, Array.from(o.script)))
  return foenxyzUnlock({ sig, inputs, spenderOutputs, preimage: preimage(tx, 0, lock, satoshis, SCOPE) })
}

export function hatchTraits(traits, header) {
  if (header.length !== 80) throw new Error('foenxyz: a block header is 80 bytes')
  const dice = sha256(dsha256(Uint8Array.from(header)))
  const first = dice.subarray(0, 20)
  const halves = [...Array.from(first, (b) => b >> 4), ...Array.from(first, (b) => b & 15)]
  for (let k = 20; halves.length < traits.length; k++) halves.push(dice[k] >> 4, dice[k] & 15)
  return Uint8Array.from(traits, (t, i) => {
    if (t > 126) throw new Error('foenxyz: a trait is 0 to 126')
    return Math.max(0, Math.min(126, t + (halves[i] < 5 ? -1 : halves[i] < 11 ? 0 : 1)))
  })
}

function payTo(value, pub) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`foenxyz: a payment of ${value} sats cannot be sent`)
  return { value, script: Uint8Array.from(p2pkhScript(hash160Bytes(pub))) }
}

const SPENDS = {
  replicate: {
    phase: EGG, inputs: ['newHolder'],
    outputs: (t) => [t.keep({ born: t.birth }), t.keep({ holder: t.newHolder, born: ZERO32 }), payTo(t.s.fee, t.s.owner), payTo(t.s.reward, t.s.holder)],
  },
  transfer: {
    phase: null, signed: true, inputs: ['newHolder'],
    outputs: (t) => [t.keep(t.s.phase === EGG ? { holder: t.newHolder, born: t.birth } : { holder: t.newHolder, born: t.birth, price: 0 })],
  },
  hatch: {
    phase: EGG, signed: true, notBefore: true, inputs: ['header'],
    outputs: (t) => [t.keep({ phase: PHOENIX, traits: hatchTraits(t.s.traits, t.header), born: t.birth, hatched: t.lockTime, price: 0, advanced: t.lockTime })],
  },
  burn: { phase: EGG, signed: true, inputs: [], outputs: () => [] },
  price: { phase: PHOENIX, signed: true, inputs: ['newPrice'], outputs: (t) => [t.keep({ price: t.newPrice })] },
  buy: {
    phase: PHOENIX, inputs: ['newHolder'],
    outputs: (t) => [t.keep({ holder: t.newHolder, price: 0 }), payTo(t.s.price, t.s.holder)],
  },
  advance: {
    phase: PHOENIX, signed: true, notBefore: true, inputs: [],
    outputs: (t) => [t.keep({ stage: t.s.stage + 1, advanced: t.lockTime })],
  },
  burst: {
    phase: PHOENIX, signed: true, notBefore: true, inputs: ['newFee', 'newReward'],
    outputs: (t) => [t.hold(t.s.generation + 1, { phase: EGG, owner: t.s.holder, fee: t.newFee, reward: t.newReward, generation: t.s.generation + 1, born: ZERO32, laid: t.lockTime, stage: 0 })],
  },
}

const changeScript = (opts) => (opts.changeAddress != null ? scriptForAddress(opts.changeAddress) : opts.key.lockingScript())

export async function buildFoenxyzSpendTx(opts) {
  const kind = SPENDS[opts.spend]
  if (kind === undefined) throw new Error(`foenxyz: no spend called ${opts.spend}`)
  const bond = opts.token.satoshis
  const lockBytes = Uint8Array.from(opts.token.lockBytes)
  const s = parseFoenxyzScript(lockBytes)
  if (s == null) throw new Error('foenxyz: not a token this wallet reads')
  if (kind.phase != null && s.phase !== kind.phase) throw new Error(`foenxyz: a ${opts.spend} spends ${kind.phase === EGG ? 'an egg' : 'a phoenix'}`)
  const txid = txidToWire(opts.token.txId)
  const t = {
    s,
    birth: s.born.every((b) => b === 0) ? txid : s.born,
    newHolder: opts.newHolderPubKey != null ? Uint8Array.from(opts.newHolderPubKey) : opts.spend === 'transfer' ? null : opts.key.publicKey(),
    lockTime: opts.lockTime,
    header: opts.header != null ? Uint8Array.from(opts.header) : null,
    newPrice: opts.newPrice,
    newFee: opts.newFee,
    newReward: opts.newReward,
    hold: (value, changes) => ({ value, script: withFoenxyzFields(lockBytes, changes) }),
    keep: (changes) => t.hold(bond, changes),
  }
  for (const name of [...kind.inputs, ...(kind.notBefore ? ['lockTime'] : [])]) if (t[name] == null) throw new Error(`foenxyz: a ${opts.spend} needs ${WHAT[name]}`)
  const tx = new Tx(2, [], [], kind.notBefore ? t.lockTime : 0)

  tx.inputs.push({ txid, vout: opts.token.outputIndex, script: new Uint8Array(0), sequence: kind.notBefore ? 0xfffffffe : 0xffffffff })
  addFunding(tx, opts.funding)

  const covenantOutputs = kind.outputs(t)
  tx.outputs.push(...covenantOutputs)
  if (opts.spend === 'transfer') tx.outputs.push(payTo(opts.noticeSats ?? PHARLAP_OUTPUT_SATS, t.newHolder))
  const changeVout = opts.change === false ? null : tx.outputs.length
  if (changeVout != null) tx.outputs.push({ value: 0, script: changeScript(opts) })

  const unlockOpts = {
    lockBytes, satoshis: bond, covenantOutputs: covenantOutputs.length, signer: kind.signed ? opts.key : null,
    inputs: Object.fromEntries([['spend', FOENXYZ_SPEND[opts.spend]], ...kind.inputs.map((n) => [n, t[n]])]),
  }
  const sizedUnlock = unlockFoenxyzSpend(tx, { ...unlockOpts, forSizing: true }).length
  const { fee } = applyFee(tx, {
    inputValues: [bond, ...opts.funding.map((f) => f.utxo.satoshis)],
    unlockingSizes: [sizedUnlock, ...opts.funding.map(() => UNLOCK_P2PKH)],
    changeVout,
    satPerKb: opts.feePerKb ?? DEFAULT_FEE_PER_KB,
  })
  fitFoenxyzDigest(tx, lockBytes, bond)
  const finalUnlock = unlockFoenxyzSpend(tx, unlockOpts)
  if (finalUnlock.length > sizedUnlock || (!kind.signed && finalUnlock.length !== sizedUnlock)) {
    throw new Error(`foenxyz: the ${opts.spend}'s unlock moved between fee and signing (${sizedUnlock} → ${finalUnlock.length}): the fee would be wrong`)
  }
  tx.inputs[0].script = finalUnlock
  signFunding(tx, opts.key, opts.funding, 1)

  const changeSats = changeVout == null ? 0 : tx.outputs[changeVout].value
  return {
    tx, txId: tx.txid(),
    tokenVouts: covenantOutputs.flatMap((o, i) => (parseFoenxyzScript(o.script) != null ? [i] : [])),
    changeVout: changeSats > 0 ? changeVout : null,
    fee,
  }
}

async function sendFromWallet(provider, params, build, spent = []) {
  const feePerKb = params.feePerKb ?? DEFAULT_FEE_PER_KB
  const { selected, built: r } = await fundByBuilding(await getSafeUtxos(provider), (funding, change) => build(funding, feePerKb, change))
  const change = r.changeVout != null ? r.tx.outputs[r.changeVout].value : 0
  if (params.confirmSpend != null && !(await params.confirmSpend(spentSats(selected, change)))) throw new Error(SPEND_CANCELLED)
  await provider.broadcast(r.tx.hex())
  provider.registerPendingTx(r.txId, [...spent, ...selected.map((u) => ({ txId: u.txId, outputIndex: u.outputIndex }))],
    r.changeVout != null ? { outputIndex: r.changeVout, satoshis: change } : undefined)
  return r
}

export async function spendFoenxyz(provider, key, params) {
  return sendFromWallet(provider, params, (funding, feePerKb, change) => buildFoenxyzSpendTx({ ...params, key, funding, feePerKb, change }),
    [{ txId: params.token.txId, outputIndex: params.token.outputIndex }])
}

const paidBeyond = (r, first) => r.tx.outputs.reduce((s, o, i) => (i >= first && i !== r.changeVout ? s + o.value : s), 0)
const standInCoin = (token) => [{ utxo: { txId: token.txId, outputIndex: 0, satoshis: STAND_IN_SATS, script: '' } }]

async function hatchSats(egg, feePerKb) {
  const s = parseFoenxyzScript(Uint8Array.from(egg.lockBytes))
  const hatch = await buildFoenxyzSpendTx({
    spend: 'hatch', token: egg, key: standInKey(), header: new Uint8Array(80), lockTime: s.laid, funding: standInCoin(egg), feePerKb, change: false,
  })
  return hatch.fee
}

export async function foenxyzGiftSats(token, opts = {}) {
  const s = parseFoenxyzScript(Uint8Array.from(token.lockBytes))
  if (s == null) throw new Error('foenxyz: not a token this wallet reads')
  const friend = standInKey()
  const claim = await buildFoenxyzSpendTx({
    spend: s.phase === EGG ? 'replicate' : 'transfer', token, key: standInKey(), funding: standInCoin(token),
    newHolderPubKey: friend.publicKey(), changeAddress: friend.address(), feePerKb: opts.feePerKb, change: s.phase === EGG,
  })
  return paidBeyond(claim, 1) + claim.fee + (s.phase === EGG ? await hatchSats(token, opts.feePerKb) : 0)
}

export async function claimFoenxyzGift(provider, recipientKey, params) {
  const giftKey = Signer.fromWif(params.giftWif)
  const { token, coins, spend, ...r } = await sendRebuilding(provider, async () => {
    const coins = await provider.getUnspentByScriptHash(scriptHashOf(p2pkhScript(hash160Bytes(giftKey.publicKey()))))
    if (coins.length === 0) throw new Error('This gift has already been claimed.')
    const token = params.latest == null ? params.token : await params.latest()
    const s = parseFoenxyzScript(Uint8Array.from(token.lockBytes))
    if (s == null) throw new Error('foenxyz: not a token this wallet reads')
    const spend = s.phase === EGG ? 'replicate' : 'transfer'
    const claim = (change) => () => buildFoenxyzSpendTx({
      spend, token, key: giftKey, funding: coins.map((utxo) => ({ utxo })), newHolderPubKey: recipientKey.publicKey(),
      changeAddress: recipientKey.address(), feePerKb: params.feePerKb, change,
    })
    const built = await firstThatPays([claim(true), claim(false)])
    return { ...built, token, coins, spend }
  }, params.latest != null)
  provider.registerPendingTx(r.txId, [{ txId: token.txId, outputIndex: token.outputIndex }, ...coins.map((u) => ({ txId: u.txId, outputIndex: u.outputIndex }))],
    r.changeVout != null ? { outputIndex: r.changeVout, satoshis: r.tx.outputs[r.changeVout].value } : undefined)
  return { ...r, tokenVout: spend === 'replicate' ? 1 : 0 }
}

export async function buildFoenxyzMintTx(opts) {
  const satoshis = opts.satoshis ?? PHARLAP_OUTPUT_SATS
  if (!Number.isSafeInteger(satoshis) || satoshis < 1) throw new Error(`foenxyz: a token holds at least 1 sat, not ${satoshis}`)
  const tx = new Tx(2, [], [], 0)
  addFunding(tx, opts.funding)
  tx.outputs.push({ value: satoshis, script: foenxyzScript(opts.state) })
  const changeVout = opts.change === false ? null : tx.outputs.length
  if (changeVout != null) tx.outputs.push({ value: 0, script: changeScript(opts) })
  applyFee(tx, {
    inputValues: opts.funding.map((f) => f.utxo.satoshis),
    unlockingSizes: opts.funding.map(() => UNLOCK_P2PKH),
    changeVout,
    satPerKb: opts.feePerKb ?? DEFAULT_FEE_PER_KB,
  })
  signFunding(tx, opts.key, opts.funding)

  const changeSats = changeVout == null ? 0 : tx.outputs[changeVout].value
  return { tx, txId: tx.txid(), tokenVouts: [0], changeVout: changeSats > 0 ? changeVout : null }
}

export async function buildFoenxyzGenesisTx(opts) {
  const r = await buildFoenxyzMintTx({ key: opts.key, funding: opts.funding, state: opts.state, satoshis: opts.outputSats, feePerKb: opts.feePerKb, change: opts.change })
  return { tx: r.tx, tx2Id: r.txId, tokenVouts: r.tokenVouts, changeVout: r.changeVout, changeSats: r.changeVout == null ? 0 : r.tx.outputs[r.changeVout].value }
}

export const scriptHashOf = (lockBytes) => toHex(reversed(sha256(Uint8Array.from(lockBytes))))

export const foenxyzHolderOf = (script) => {
  const s = script == null ? null : parseFoenxyzScript(Uint8Array.from(script))
  return s == null ? null : toHex(s.holder)
}

export async function scanIncomingFoenxyz(provider, pubKeyHex, cache, extraTxIds = []) {
  const mine = pubKeyHex.toLowerCase()
  const cand = new Map(extraTxIds.map((id) => [id, 0]))
  try { for (const e of await provider.getFullAddressHistory()) cand.set(e.txId, e.blockHeight || 0) } catch { }
  try { for (const u of await provider.getUtxos()) if (!cand.has(u.txId)) cand.set(u.txId, u.height || 0) } catch { }
  const scripts = new Set(cache?.scripts ?? [])
  const since = cache?.sinceHeight ?? -1
  const alwaysRead = new Set(extraTxIds)
  const spentByRead = new Set()
  for (const [txId, h] of cand) {
    if (!alwaysRead.has(txId) && since >= 0 && h > 0 && h <= since) continue
    let tx
    try { tx = await provider.getSourceTransaction(txId) } catch { continue }
    for (const i of tx.inputs) spentByRead.add(`${wireToTxid(i.txid)}:${i.vout}`)
    for (const o of tx.outputs) {
      const s = parseFoenxyzScript(o.script)
      if (s != null && toHex(s.holder) === mine) scripts.add(toHex(o.script))
    }
  }

  const found = []
  const seen = new Set()
  const notes = new Map()
  const hashOf = new Map([...scripts].map((lockHex) => [lockHex, scriptHashOf(fromHex(lockHex))]))
  let bulk = null
  if (typeof provider.getUnspentByScriptHashes === 'function') {
    try { bulk = await provider.getUnspentByScriptHashes([...hashOf.values()]) } catch { bulk = null }
  }
  for (const [lockHex, hash] of hashOf) {
    let unspent
    if (bulk != null) { const u = bulk.get(hash); if (u == null) continue; unspent = u }
    else { try { unspent = await provider.getUnspentByScriptHash(hash) } catch { continue } }
    for (const u of unspent) {
      const key = `${u.txId}:${u.outputIndex}`
      if (seen.has(key) || spentByRead.has(key)) continue
      seen.add(key)
      let note = null
      const s = parseFoenxyzScript(fromHex(lockHex))
      try {
        note = await tokenNote(provider, FOENXYZ_COLLECTION, { txId: u.txId, outputIndex: u.outputIndex, lockBytes: fromHex(lockHex) },
          { holderOf: foenxyzHolderOf, author: s == null ? null : toHex(s.owner), cache: notes })
      } catch { }
      found.push({ txId: u.txId, outputIndex: u.outputIndex, lockHex, satoshis: u.satoshis ?? PHARLAP_OUTPUT_SATS,
        ...(note ? { sellerNote: note } : {}), ...(u.height ? { height: u.height } : {}) })
    }
  }
  return found
}
