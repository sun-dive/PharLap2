// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { Tx } from '../impl/js/transaction.mjs'
import { applyFee } from '../impl/js/coins.mjs'
import { scriptForAddress } from '../impl/js/address.mjs'
import { DEFAULT_FEE_PER_KB, getSafeUtxos, fundByBuilding, standInKey, addFunding, signFunding, UNLOCK_P2PKH } from './collectionBuilder.js'

export function assertValidAddress(addr) {
  try { scriptForAddress(addr) } catch { throw new Error('Invalid BSV address') }
}

export async function buildPaymentTx(opts) {
  assertValidAddress(opts.toAddress)
  if (opts.funding.length === 0) throw new Error('No spendable funds')
  if (!opts.sendMax && (!Number.isFinite(opts.amountSats) || opts.amountSats < 1)) {
    throw new Error('Enter an amount of at least 1 sat')
  }
  const toScript = scriptForAddress(opts.toAddress)
  const tx = new Tx(1, [], [], 0)
  addFunding(tx, opts.funding)

  let changeVout = null
  let absorbVout
  if (opts.sendMax) {
    absorbVout = 0
    tx.outputs.push({ value: 0, script: toScript })
  } else {
    tx.outputs.push({ value: opts.amountSats, script: toScript })
    if (opts.change !== false) {
      changeVout = tx.outputs.length
      tx.outputs.push({ value: 0, script: opts.key.lockingScript() })
    }
    absorbVout = changeVout
  }

  try {
    applyFee(tx, {
      inputValues: opts.funding.map(f => f.utxo.satoshis),
      unlockingSizes: opts.funding.map(() => UNLOCK_P2PKH),
      changeVout: absorbVout,
      satPerKb: opts.feePerKb ?? DEFAULT_FEE_PER_KB,
    })
  } catch (e) {
    if (opts.sendMax && Number.isInteger(e?.short)) throw Object.assign(new Error('Funds too small to cover the network fee'), { short: e.short })
    throw e
  }
  signFunding(tx, opts.key, opts.funding)

  const sentSats = opts.sendMax ? tx.outputs[0].value : opts.amountSats
  const changeSats = changeVout != null ? tx.outputs[changeVout].value : 0
  return { tx, txId: tx.txid(), sentSats, changeVout: changeSats > 0 ? changeVout : null, changeSats }
}

export async function planPayment(provider, opts, key = standInKey()) {
  const safe = await getSafeUtxos(provider)
  if (opts.sendMax) {
    const funding = safe.map(utxo => ({ utxo }))
    return { funding, built: await buildPaymentTx({ ...opts, key, funding }) }
  }
  const { funding, built } = await fundByBuilding(safe, (funding, change) => buildPaymentTx({ ...opts, key, funding, change }))
  return { funding, built }
}

export async function sendPayment(
  provider,
  key,
  opts,
) {
  const { funding, built: result } = await planPayment(provider, opts, key)
  await provider.broadcast(result.tx.hex())
  provider.registerPendingTx(
    result.txId,
    funding.map(f => ({ txId: f.utxo.txId, outputIndex: f.utxo.outputIndex })),
    result.changeVout != null ? { outputIndex: result.changeVout, satoshis: result.changeSats } : undefined,
  )
  return result
}
