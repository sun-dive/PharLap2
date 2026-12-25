// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { LockingScript } from '../impl/js/script.mjs'
import { toHex } from '../impl/js/bytes.mjs'
import { addressFromPubHex } from './bytes.js'
import { buildMessageScript, parseMessageScript } from './tokenCodec.js'
import { buildEnvelope, openPublicEnvelope } from './messageCodec.js'
import { PHARLAP_OUTPUT_SATS, getSafeUtxos, fundOutputs } from './collectionBuilder.js'

export const MAX_BROADCAST_BYTES = 480
const MAX_BROADCAST_SCAN = 50

export async function publishBroadcast(
  provider, key, collectionId, text, senderAlias,
) {
  const trimmed = text.trim()
  if (trimmed.length === 0) throw new Error('announcement is empty')
  if (new TextEncoder().encode(trimmed).length > MAX_BROADCAST_BYTES) {
    throw new Error(`announcement exceeds ${MAX_BROADCAST_BYTES} bytes`)
  }
  const pubHex = toHex(key.publicKey())
  const envelope = await buildEnvelope({
    senderPriv: key, recipientPubKeyHex: pubHex, parts: [{ kind: 'text', text: trimmed }], encrypt: false,
    senderAlias, sentAt: Date.now(),
  })

  const { selected, built: { tx, changeVout } } = await fundOutputs(await getSafeUtxos(provider), key, [{
    value: PHARLAP_OUTPUT_SATS,
    script: buildMessageScript(pubHex, { ref: collectionId, envelope }).toBinary(),
  }])
  await provider.broadcast(tx.hex())
  const txId = tx.txid()
  provider.registerPendingTx(txId, selected.map(u => ({ txId: u.txId, outputIndex: u.outputIndex })),
    changeVout != null ? { outputIndex: changeVout, satoshis: tx.outputs[changeVout].value } : undefined)
  return txId
}

export async function resolveBroadcasts(
  provider, publisherPubKeyHex, collectionId,
) {
  const address = addressFromPubHex(publisherPubKeyHex)

  const heightByTx = new Map()
  try {
    for (const h of await provider.getAddressHistory(address)) heightByTx.set(h.txId, h.blockHeight || 0)
  } catch { }
  try {
    for (const txId of await provider.getRecentTxIdsForAddress(address)) {
      if (!heightByTx.has(txId)) heightByTx.set(txId, 0)
    }
  } catch { }
  if (heightByTx.size === 0) return []

  const ordered = [...heightByTx.entries()]
    .sort((a, b) => (b[1] || 1e12) - (a[1] || 1e12))
    .slice(0, MAX_BROADCAST_SCAN)

  const publisher = publisherPubKeyHex.toLowerCase()
  const want = collectionId.toLowerCase()
  const out = []
  for (const [txId, height] of ordered) {
    let tx
    try { tx = await provider.getSourceTransaction(txId) } catch { continue }
    for (const o of tx.outputs) {
      const m = parseMessageScript(LockingScript.fromBinary(o.script))
      if (m == null) continue
      if (m.recipientPubKeyHex.toLowerCase() !== publisher) continue
      if (m.fields.ref.toLowerCase() !== want) continue
      const opened = await openPublicEnvelope(m.fields.envelope)
      if (opened == null || opened.senderPubKeyHex.toLowerCase() !== publisher) continue
      const textPart = opened.parts.find(p => p.kind === 'text')
      if (textPart && textPart.kind === 'text') out.push({ text: textPart.text, txId, height, senderAlias: opened.senderAlias })
    }
  }
  return out
}
