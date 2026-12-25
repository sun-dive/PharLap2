// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { LockingScript, Script } from '../impl/js/script.mjs'
import { Tx } from '../impl/js/transaction.mjs'
import { applyFee } from '../impl/js/coins.mjs'
import { toHex, fromHex, reversed, concat, fromUtf8 } from '../impl/js/bytes.mjs'
import { Node } from '../impl/js/bip32.mjs'
import { decodePoint } from '../impl/js/ecdsa.mjs'
import { serP, ser256 } from '../impl/js/secp256k1.mjs'
import { Signer, txidToWire, wireToTxid } from '../impl/js/signer.mjs'
import { sha256 } from '../vendor/noble-hashes/sha2.js'
import { addressFromPubHex, hash160Bytes } from './bytes.js'
import { p2pkhScript } from './covenant.js'
import { buildNoteScript, parseNoteScript } from './tokenCodec.js'
import {
  PHARLAP_OUTPUT_SATS, DEFAULT_FEE_PER_KB, UNLOCK_P2PKH, getSafeUtxos, fundByBuilding, addFunding, signFunding,
} from './collectionBuilder.js'

export const MAX_NOTE_BYTES = 3072
const MAX_HISTORY_SCAN = 30
export const MAX_LINE_HOPS = 30
const NOTE_CHAIN = 'phar lap note'

function utf8Len(s) {
  return new TextEncoder().encode(s).length
}

const MAX_HEADING_BYTES = 120
const MAX_TAGS_BYTES = 160

export function noteHasContent(n) {
  return (n.text?.trim().length ?? 0) > 0 || (n.bonusValue?.trim().length ?? 0) > 0 ||
    (n.heading?.trim().length ?? 0) > 0 || (n.tags != null && n.tags.length > 0)
}

const chainOf = (collectionId) => sha256(concat(fromUtf8(NOTE_CHAIN), fromHex(collectionId)))
const scriptHashOf = (script) => toHex(reversed(sha256(Uint8Array.from(script))))
const pointOf = (pubKeyHex) => {
  const point = decodePoint(fromHex(pubKeyHex))
  if (point == null) throw new Error('not a public key')
  return point
}

export function noteKeyOf(writerPubKeyHex, collectionId) {
  const pub = serP(new Node(null, pointOf(writerPubKeyHex), chainOf(collectionId)).child(0).K)
  return { pubKeyHex: toHex(pub), script: Uint8Array.from(p2pkhScript(hash160Bytes(pub))) }
}

export function noteSignerOf(key, collectionId) {
  return Signer.fromPrivateKey(ser256(new Node(key.d, null, chainOf(collectionId)).child(0).k))
}

async function heldAt(provider, script) {
  try { return await provider.getUnspentByScriptHash(scriptHashOf(script)) } catch { return [] }
}

export async function publishSellerNote(
  provider, key, collectionId, note,
) {
  const trimmed = note.text.trim()
  const heading = note.heading?.trim()
  const tags = note.tags?.map(t => t.replace(/^#+/, '').trim()).filter(Boolean)
  const bonusValue = note.bonusValue?.trim()
  if (trimmed.length === 0 && !bonusValue && !heading && !(tags && tags.length > 0)) throw new Error('note is empty')
  if (utf8Len(trimmed) > MAX_NOTE_BYTES) throw new Error(`note exceeds ${MAX_NOTE_BYTES} bytes`)
  if (heading != null && utf8Len(heading) > MAX_HEADING_BYTES) throw new Error(`heading exceeds ${MAX_HEADING_BYTES} bytes`)
  if (tags != null && utf8Len(tags.join(' ')) > MAX_TAGS_BYTES) throw new Error(`tags exceed ${MAX_TAGS_BYTES} bytes`)
  if (bonusValue && utf8Len(bonusValue) > MAX_NOTE_BYTES) throw new Error(`bonus exceeds ${MAX_NOTE_BYTES} bytes`)
  const authorPub = toHex(key.publicKey())
  const noteScript = buildNoteScript(authorPub, {
    collectionRef: collectionId, text: trimmed,
    ...(heading ? { heading } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    ...(bonusValue ? { bonusKind: note.bonusKind, bonusValue } : {}),
  }).toBinary()
  const noteKey = noteKeyOf(authorPub, collectionId)
  const noteSigner = noteSignerOf(key, collectionId)
  const moving = await heldAt(provider, noteKey.script)

  const { selected, built: { tx, changeVout } } = await fundByBuilding(await getSafeUtxos(provider), (funding, change) => {
    const tx = new Tx(1, [], [], 0)
    for (const m of moving) tx.inputs.push({ txid: txidToWire(m.txId), vout: m.outputIndex, script: new Uint8Array(0), sequence: 0xffffffff })
    addFunding(tx, funding)
    tx.outputs.push({ value: PHARLAP_OUTPUT_SATS, script: noteScript })
    tx.outputs.push({ value: PHARLAP_OUTPUT_SATS, script: noteKey.script })
    const changeVout = change ? tx.outputs.length : null
    if (changeVout != null) tx.outputs.push({ value: 0, script: key.lockingScript() })
    applyFee(tx, {
      inputValues: [...moving.map(m => m.satoshis), ...funding.map(f => f.utxo.satoshis)],
      unlockingSizes: tx.inputs.map(() => UNLOCK_P2PKH),
      changeVout,
      satPerKb: DEFAULT_FEE_PER_KB,
    })
    moving.forEach((m, i) => { tx.inputs[i].script = noteSigner.unlockP2PKH(tx, i, noteKey.script, m.satoshis) })
    signFunding(tx, key, funding, moving.length)
    return { tx, changeVout }
  })
  await provider.broadcast(tx.hex())
  const txId = tx.txid()
  provider.registerPendingTx(txId, [...moving, ...selected].map(u => ({ txId: u.txId, outputIndex: u.outputIndex })),
    changeVout != null ? { outputIndex: changeVout, satoshis: tx.outputs[changeVout].value } : undefined)
  return txId
}

const fieldsOf = (n) => ({ text: n.fields.text, heading: n.fields.heading, tags: n.fields.tags, bonusKind: n.fields.bonusKind, bonusValue: n.fields.bonusValue })

export function readNoteFromTx(tx, collectionId) {
  const want = collectionId.toLowerCase()
  for (const o of tx.outputs) {
    const n = parseNoteScript(LockingScript.fromBinary(o.script))
    if (n && n.fields.collectionRef.toLowerCase() === want) return fieldsOf(n)
  }
  return null
}

function noteByIn(tx, writerPubKeyHex, collectionId) {
  const writer = writerPubKeyHex.toLowerCase()
  const want = collectionId.toLowerCase()
  for (const o of tx.outputs) {
    const n = parseNoteScript(LockingScript.fromBinary(o.script))
    if (n && n.authorPubKeyHex.toLowerCase() === writer && n.fields.collectionRef.toLowerCase() === want) return fieldsOf(n)
  }
  return null
}

function signedByOneOf(tx, pubKeys) {
  return tx.inputs.some((input) => {
    let last
    try { last = Script.fromBinary(input.script).chunks.at(-1)?.data } catch { return false }
    return last != null && pubKeys.has(toHex(last).toLowerCase())
  })
}

const newestFirst = (a, b) => (b.height || 1e12) - (a.height || 1e12)

export async function resolveNoteAt(provider, writerPubKeyHex, collectionId) {
  let noteKey, writer
  try { noteKey = noteKeyOf(writerPubKeyHex, collectionId); writer = toHex(serP(pointOf(writerPubKeyHex))) } catch { return null }
  const signers = new Set([writer, noteKey.pubKeyHex])
  for (const m of [...await heldAt(provider, noteKey.script)].sort(newestFirst)) {
    let tx
    try { tx = await provider.getSourceTransaction(m.txId) } catch { continue }
    if (!signedByOneOf(tx, signers)) continue
    const n = noteByIn(tx, writerPubKeyHex, collectionId)
    if (n != null) return { ...n, txId: m.txId }
  }
  return null
}

async function scanHistoryForNote(provider, sellerPubKeyHex, collectionId) {
  const sellerAddress = addressFromPubHex(sellerPubKeyHex)

  const heightByTx = new Map()
  try {
    for (const h of await provider.getAddressHistory(sellerAddress)) heightByTx.set(h.txId, h.blockHeight || 0)
  } catch { }
  try {
    for (const txId of await provider.getRecentTxIdsForAddress(sellerAddress)) {
      if (!heightByTx.has(txId)) heightByTx.set(txId, 0)
    }
  } catch { }
  if (heightByTx.size === 0) return null

  const ordered = [...heightByTx.entries()]
    .sort((a, b) => (b[1] || 1e12) - (a[1] || 1e12))
    .slice(0, MAX_HISTORY_SCAN)
    .map(([txId]) => txId)

  for (const txId of ordered) {
    let tx
    try { tx = await provider.getSourceTransaction(txId) } catch { continue }
    const n = noteByIn(tx, sellerPubKeyHex, collectionId)
    if (n != null) return { ...n, txId }
  }
  return null
}

export async function resolveSellerNote(
  provider, sellerPubKeyHex, collectionId,
) {
  return (await resolveNoteAt(provider, sellerPubKeyHex, collectionId)) ?? scanHistoryForNote(provider, sellerPubKeyHex, collectionId)
}

export async function tokenNote(provider, collectionId, token, { holderOf, author = null, cache = null }) {
  const holder = holderOf(token.lockBytes)
  const passers = []
  let acquired = null
  let tx = null
  try { tx = await provider.getSourceTransaction(token.txId) } catch { }
  const own = tx
  for (let hop = 0, at = token.outputIndex; tx != null && hop < MAX_LINE_HOPS; hop++) {
    const input = tx.inputs[0]
    let prev = null
    try { prev = input == null ? null : await provider.getSourceTransaction(wireToTxid(input.txid)) } catch { }
    const was = prev == null ? null : holderOf(prev.outputs[input.vout]?.script)
    if (was == null) break
    if (was !== (passers.at(-1) ?? holder)) { passers.push(was); acquired ??= tx }
    if (at !== 0) break
    tx = prev
    at = input.vout
  }
  const noteAt = (w) => {
    const k = `${w}:${collectionId.toLowerCase()}`
    if (cache == null) return resolveNoteAt(provider, w, collectionId)
    if (!cache.has(k)) cache.set(k, resolveNoteAt(provider, w, collectionId))
    return cache.get(k)
  }
  const writers = [holder, ...passers, author?.toLowerCase()].filter((w, i, all) => w != null && all.indexOf(w) === i)
  const copiedIn = acquired ?? own
  const thenCopy = passers[0] ?? holder
  for (const w of writers) {
    const n = await noteAt(w)
    if (n != null) return { ...n, writer: w }
    if (w === thenCopy && copiedIn != null) {
      const copied = readNoteFromTx(copiedIn, collectionId)
      if (copied != null) return { ...copied, txId: copiedIn.txid(), writer: w }
    }
  }
  return null
}
