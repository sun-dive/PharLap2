// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * foenxyz's spends, beta 8 of their covenant, built as Phar Lap 2 builds a BRC-226 replication (src/foenxyzBuilder.js):
 * the token first, the wallet's coins, the covenant's outputs, the spender's own, the change last; the unlock sized for
 * the fee, the frame's digest fitted by counting the first coin's nSequence down, the unlock made over the final
 * transaction, the coins signed last. Every spend is judged by jetmora's SV interpreter (basic/test/spend-sv.php, run as
 * it is): the token's input, and for a spend the wallet built, each coin's too.
 *
 *   1 · the unlock as the compiler writes it, and the frame's verdict on a digest (test/foenxyz-vectors.json)
 *   2 · every spend the wallet builds, in the covenant test's shapes, accepted, and its fee measured from its bytes
 *   3 · every forbidden spend refused: an accepted spend with one thing changed, its digest fitted and its unlock made
 *       again by this wallet's own code (unchanged, the same bytes as the builder's), so the covenant's rule refuses it,
 *       not the frame; or a spend the builder was asked for that the covenant does not allow
 *   4 · one life in order: the first egg minted, replicated, given, hatched, priced, bought, advanced, burst into an egg,
 *       that egg replicated and burned, each spend spending the token the one before made
 *   5 · what the builder will not write
 *   6 · what a wallet finds in its own history (Check Incoming): what it holds at each point of the life, and nothing
 *       it gave away, sold, burned or saw spent
 *   7 · each spend through the wallet's coins, its confirm and its broadcast
 *   8 · the genesis egg, minted as any BRC-226 is (createCollection): its collection first, then the egg, paid from the
 *       first's change; the standard mint's own second transaction unchanged
 *   9 · a cover note carried by a transfer or a replica, as a BRC-226 collection's is, naming the genesis collection;
 *       and read back by Check Incoming
 *  10 · gift links: an egg's claimed by a replica paid from the link alone, the friend's hatch paid from its change,
 *       their fees measured against what the link holds; a bird's given to the link's key with the claim's sats in its
 *       notice, claimed and taken back; claimFoenxyzGift as the page calls it
 *  11 · messaging, on the life of 4: each egg's line for its Threads room, birth to birth and through the bird that laid
 *       its family, to the genesis egg; the corridor it reads; the egg sales the Sales tab and 👥 Buyers find
 *
 *   node test/foenxyz-builder.mjs [jetmora's basic/test/spend-sv.php]
 */
import { link } from './link.mjs'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { Signer, wireToTxid } from '../impl/js/signer.mjs'
import { Tx, preimage, dsha256 } from '../impl/js/transaction.mjs'
import { fromHex, toHex, reversed, readU32LE } from '../impl/js/bytes.mjs'
import { LockingScript } from '../impl/js/script.mjs'
import { hash160 } from '../impl/js/bip32.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }

// ⚠ NOT IN THE REPOSITORY — the vectors are local, and the judge is jetmora's. ⇒ SKIP loudly rather than pass silently.
const skip = (why) => { console.log(`⚪  SKIPPED  [foenxyz spends · ${why}]`); process.exit(0) }
let V = null
try { V = JSON.parse(readFileSync(join(HERE, 'foenxyz-vectors.json'), 'utf8')) } catch {}
if (V?.unlocks == null) skip('vectors not present locally: node tools/gen-foenxyz-vectors.mjs <compiler> <beta 8 source>')
const JUDGE = resolve(process.argv[2] ?? join(HERE, '..', '..', 'jetmora', 'basic', 'test', 'spend-sv.php'))
if (!existsSync(JUDGE)) skip(`jetmora's judge is not at ${JUDGE}: node test/foenxyz-builder.mjs <spend-sv.php>`)
try { execFileSync('php', ['-v'], { stdio: 'pipe' }) } catch { skip('php is not installed, and the judge is PHP') }
const judge = (cases) => JSON.parse(execFileSync('php', [JUDGE, 'judge'], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString())

const tmp = mkdtempSync(join(tmpdir(), 'fxb-'))
for (const m of ['foenxyzBuilder', 'foenxyz', 'collectionBuilder', 'tokenCodec', 'compress', 'foenxyzWalk', 'discussion', 'editionBuilder', 'sellerNote']) await link({ entryPoints: [join(HERE, '..', 'src', `${m}.js`)], outfile: join(tmp, `${m}.mjs`) })
const B = await import(pathToFileURL(join(tmp, 'foenxyzBuilder.mjs')).href)
const F = await import(pathToFileURL(join(tmp, 'foenxyz.mjs')).href)
const CB = await import(pathToFileURL(join(tmp, 'collectionBuilder.mjs')).href)
const TC = await import(pathToFileURL(join(tmp, 'tokenCodec.mjs')).href)
const Z = await import(pathToFileURL(join(tmp, 'compress.mjs')).href)
const W = await import(pathToFileURL(join(tmp, 'foenxyzWalk.mjs')).href)
const DS = await import(pathToFileURL(join(tmp, 'discussion.mjs')).href)
const EB = await import(pathToFileURL(join(tmp, 'editionBuilder.mjs')).href)
const SN = await import(pathToFileURL(join(tmp, 'sellerNote.mjs')).href)
const tryIt = async (f) => { try { return await f() } catch (e) { return e } }

// ── 1 · THE UNLOCK AND THE FRAME, AS THE COMPILER WRITES THEM ────────────────────────────────────────────────────────
{
  const fromJson = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' ? fromHex(v) : v]))
  let same = 0
  for (const u of V.unlocks) {
    const mine = await tryIt(() => toHex(B.foenxyzUnlock({ sig: fromHex(u.sig), inputs: fromJson(u.inputs), spenderOutputs: fromHex(u.spenderOutputs), preimage: fromHex(u.preimage) })))
    if (mine === u.unlock) same++; else console.log(`  ✗ unlocked differently: ${u.name}${mine instanceof Error ? ` (${mine.message})` : ''}`)
  }
  ok(same === V.unlocks.length, `★★★ every spend's unlock written byte for byte as ${V.basic} writes it: all ${V.unlocks.length} shapes`)
  ok(V.layout.signed === true && V.layout.inputs.join() === 'spend,newHolder,header,newPrice,newFee,newReward' &&
     F.FOENXYZ_INPUTS.map(([name]) => name).join() === V.layout.inputs.join() && F.FOENXYZ_UNLOCK_PUSHES === V.layout.inputs.length + 3,
     'the covenant is signed and takes its six inputs in this order, a waiting spend pushing no time: the script reads its lock time; ' +
     'the wallet writes and the walk reads them in that order')
  const agree = V.fits.filter((f) => B.foenxyzDigestFits(fromHex(f.digest)) === f.fits).length
  ok(agree === V.fits.length && V.fits.some((f) => f.fits) && V.fits.some((f) => !f.fits),
     `★★ the frame's rule on a digest, as the compiler's: ${agree} of ${V.fits.length}, at and around every edge`)
}

// ── the tokens and the keys ──────────────────────────────────────────────────────────────────────────────────────
const keyOf = (n) => Signer.fromPrivateKey(new Uint8Array(32).fill(n))
const pub = (k) => k.publicKey()
const HOLDER = keyOf(1), OWNER = keyOf(2), BUYER = keyOf(3), STRANGER = keyOf(9)
// block 979,171's header: the hatch's dice and its clock
const HEADER = fromHex('00e0ca206aebc02ad1195fb209d2ca4fba5a6affeda99b31d3a49f0c000000000000000088a5e0186e9fe4d14a6ade77ded17ba7b39785cef29e8a6dc79be6aa592ee6ab8e2c1a6bd4fe181838b5badb')
const T = readU32LE(HEADER, 68)
const sha = (s) => Uint8Array.from(createHash('sha256').update(s).digest())
const PREV = sha('the transaction the token sits in')          // as its bytes run in an outpoint
const PREV_ID = toHex(reversed(PREV))                            // as a txid is displayed
const BORN = sha('the transaction an egg was replicated in')
const Z32 = new Uint8Array(32)
const PLAIN = new Uint8Array(F.FOENXYZ_TRAITS).fill(63)
const L = T - 2040                                               // a hatch's earliest lock time: the block's time less 34 minutes
const H = L + 600                                                // when the birds here hatched
const RECYCLE = H + 1814400
const egg = { phase: 1, owner: pub(OWNER), holder: pub(HOLDER), fee: 500, reward: 200, traits: PLAIN, generation: 1, born: Z32, laid: T - 86400, stage: 0 }
const bird = { phase: 2, owner: pub(OWNER), holder: pub(HOLDER), price: 0, traits: B.hatchTraits(PLAIN, HEADER), generation: 1, born: BORN, hatched: H, advanced: H, stage: 0 }
const forSale = { ...bird, price: 5000 }
ok(toHex(bird.traits) !== toHex(PLAIN) && bird.traits.every((t) => t >= 62 && t <= 64), "the header's dice move the traits, each a step at most")

let coins = 0
const coin = (satoshis = 100000) => ({ utxo: { txId: toHex(sha(`coin ${++coins}`)), outputIndex: 0, satoshis, script: '' } })
const tokenOf = (state, txId = PREV_ID) => ({ txId, outputIndex: 0, satoshis: 1, lockBytes: F.foenxyzScript(state) })
const OUTPUTS = { replicate: 4, buy: 2, burn: 0 }
const SIGNED = new Set(['transfer', 'hatch', 'burn', 'price', 'advance', 'burst'])
const NOT_BEFORE = new Set(['hatch', 'advance', 'burst'])

/** A spend as the wallet builds it, and what it was given: the inputs (a waiting spend's lock time among them, which it
 *  does not push), the covenant's outputs, who signed. */
async function build(spend, state, key, o = {}) {
  const token = o.token ?? tokenOf(state)
  const funding = [coin()]
  const r = await B.buildFoenxyzSpendTx({ spend, token, key, funding, ...o })
  const inputs = { spend: B.FOENXYZ_SPEND[spend] }
  if (['replicate', 'buy', 'transfer'].includes(spend)) inputs.newHolder = o.newHolderPubKey ?? pub(key)
  for (const k of ['lockTime', 'header', 'newPrice', 'newFee', 'newReward']) if (o[k] != null) inputs[k] = o[k]
  return { ...r, spend, key, token, funding, inputs, covenantOutputs: OUTPUTS[spend] ?? 1, signer: SIGNED.has(spend) ? key : null }
}

/** The spend again, with one thing changed, then its digest fitted and its unlock made by the wallet's own code. */
function again(r, change = () => {}) {
  const t = { tx: Tx.parse(r.tx.serialize()), lock: Uint8Array.from(r.token.lockBytes), bond: r.token.satoshis, inputs: { ...r.inputs }, signer: r.signer }
  change(t)
  B.fitFoenxyzDigest(t.tx, t.lock, t.bond)
  t.tx.inputs[0].script = B.unlockFoenxyzSpend(t.tx, { lockBytes: t.lock, satoshis: t.bond, inputs: t.inputs, covenantOutputs: r.covenantOutputs, signer: t.signer })
  return t
}
const withOut = (t, i, changes) => { t.tx.outputs[i].script = F.withFoenxyzFields(t.tx.outputs[i].script, changes) }
/** The token spent is another (a phoenix where an egg should be), its outputs written from it as the spend writes them. */
const asToken = (t, state, outs) => { t.lock = F.foenxyzScript(state); for (const [i, changes] of outs) t.tx.outputs[i].script = F.withFoenxyzFields(t.lock, changes) }

const cases = []
const accepted = (kind, name, r) => cases.push({ kind, name, want: true, r, tx: r.tx, lock: r.token.lockBytes, bond: r.token.satoshis })
const refusedAsBuilt = (kind, name, r) => cases.push({ kind, name, want: false, tx: r.tx, lock: r.token.lockBytes, bond: r.token.satoshis })
const changed = new Set()
const refused = (kind, name, r, change) => {
  changed.add(r)
  const t = again(r, change)
  cases.push({ kind, name, want: false, tx: t.tx, lock: t.lock, bond: t.bond })
}

// replicate (1): anyone, from an egg
const rep = await build('replicate', egg, BUYER)
accepted('replicate', 'replicate', rep)
accepted('replicate', 'replicate an egg that has moved (born kept)', await build('replicate', { ...egg, born: BORN }, BUYER))
refused('replicate', 'replicate: the fee one sat short', rep, (t) => { t.tx.outputs[2].value -= 1 })
refused('replicate', 'replicate: the reward one sat short', rep, (t) => { t.tx.outputs[3].value -= 1 })
refused('replicate', 'replicate: the fee to someone else', rep, (t) => { t.tx.outputs[2].script = BUYER.lockingScript() })
refused('replicate', 'replicate: the new egg for another key', rep, (t) => withOut(t, 1, { holder: pub(OWNER) }))
refused('replicate', 'replicate: born as the txid is displayed', rep, (t) => withOut(t, 0, { born: reversed(PREV) }))
refused('replicate', 'replicate: the egg back changed', rep, (t) => withOut(t, 0, { holder: pub(BUYER) }))
refused('replicate', 'replicate a phoenix', rep, (t) => asToken(t, bird, [[0, { born: BORN }], [1, { holder: pub(BUYER), born: Z32 }]]))

// transfer (2): its holder, free
const give = await build('transfer', egg, HOLDER, { newHolderPubKey: pub(BUYER) })
const giveBird = await build('transfer', forSale, HOLDER, { newHolderPubKey: pub(BUYER) })
accepted('transfer', 'transfer an egg', give)
accepted('transfer', 'transfer a phoenix for sale (its price back to 0)', giveBird)
refused('transfer', 'transfer: signed by a stranger', give, (t) => { t.signer = STRANGER })
refused('transfer', 'transfer: not signed', give, (t) => { t.signer = null })
refused('transfer', 'transfer: the price kept', giveBird, (t) => withOut(t, 0, { price: 5000 }))
refused('transfer', 'transfer: born left at zero', give, (t) => withOut(t, 0, { born: Z32 }))

// hatch (3): its holder, from its block's time less 34 minutes, with that block's header
const toHatch = { ...egg, born: BORN }
const hatch = await build('hatch', toHatch, HOLDER, { header: HEADER, lockTime: L })
const stepOff = Uint8Array.from(bird.traits); stepOff[7] += 1
accepted('hatch', 'hatch', hatch)
accepted('hatch', 'hatch an egg that never moved: the transaction it sits in is its birth', await build('hatch', egg, HOLDER, { header: HEADER, lockTime: L }))
accepted('hatch', 'hatch a bred egg (traits already off plain)', await build('hatch', { ...toHatch, traits: PLAIN.map((_, i) => [0, 1, 125, 126, 63][i % 5]) }, HOLDER, { header: HEADER, lockTime: L }))
accepted('hatch', 'hatch at a later lock time', await build('hatch', toHatch, HOLDER, { header: HEADER, lockTime: L + 86400 }))
// every trait at its end that the header's dice push further: the wallet's child keeps each at 0 or 126, as the covenant does
const pushes = Array.from(B.hatchTraits(PLAIN, HEADER), (v) => v - 63)
const atEnds = Uint8Array.from(pushes, (p) => (p > 0 ? 126 : p < 0 ? 0 : 63))
const endsHatch = await build('hatch', { ...toHatch, traits: atEnds }, HOLDER, { header: HEADER, lockTime: L })
accepted('hatch', `hatch: every trait at its end pushed further (${pushes.filter((p) => p > 0).length} at 126 up, ${pushes.filter((p) => p < 0).length} at 0 down): each stays`, endsHatch)
ok(toHex(F.parseFoenxyzScript(endsHatch.tx.outputs[0].script).traits) === toHex(atEnds), "the wallet's child at the ends: every trait kept at 0 or 126, none past")
refused('hatch', 'hatch: by a stranger', hatch, (t) => { t.signer = STRANGER })
refusedAsBuilt('hatch', 'hatch: one second early', await build('hatch', toHatch, HOLDER, { header: HEADER, lockTime: L - 1 }))
refused('hatch', 'hatch: a lock time stated that the real one does not reach', hatch, (t) => { t.tx.locktime = L - 1 })
refused('hatch', 'hatch: a final sequence', hatch, (t) => { t.tx.inputs[0].sequence = 0xffffffff })
refusedAsBuilt('hatch', 'hatch: a block from before its family was laid', await build('hatch', { ...toHatch, laid: T + 1 }, HOLDER, { header: HEADER, lockTime: L }))
refused('hatch', 'hatch: the wrong traits (one a step off)', hatch, (t) => withOut(t, 0, { traits: stepOff }))
refused('hatch', "hatch: the traits left as the parent's", hatch, (t) => withOut(t, 0, { traits: PLAIN }))
refused('hatch', 'hatch a phoenix', hatch, (t) => asToken(t, bird, [[0, { phase: 2, traits: B.hatchTraits(bird.traits, HEADER), born: BORN, hatched: L, price: 0, advanced: L }]]))
refused('hatch', 'hatch: a header of 79 bytes', hatch, (t) => { t.inputs.header = HEADER.slice(0, 79) })

// burn (4): an egg only, its holder
const burn = await build('burn', egg, HOLDER)
accepted('burn', 'burn an egg', burn)
refused('burn', 'burn a phoenix', burn, (t) => { t.lock = F.foenxyzScript(bird) })
refused('burn', 'burn: by a stranger', burn, (t) => { t.signer = STRANGER })

// price (5): its holder sets what the phoenix sells for
const price = await build('price', bird, HOLDER, { newPrice: 5000 })
accepted('price', 'price a phoenix', price)
accepted('price', 'price back to 0 (not for sale)', await build('price', forSale, HOLDER, { newPrice: 0 }))
refused('price', 'price: by a stranger', price, (t) => { t.signer = STRANGER })
refused('price', 'price: an egg', price, (t) => asToken(t, egg, [[0, { fee: 5000 }]]))
refusedAsBuilt('price', 'price: below 0', await build('price', bird, HOLDER, { newPrice: -5 }))

// buy (6): anyone who pays the price to its holder
const buy = await build('buy', forSale, BUYER)
accepted('buy', 'buy a phoenix for sale', buy)
refused('buy', 'buy: one sat below the price', buy, (t) => { t.tx.outputs[1].value -= 1 })
refused('buy', 'buy: the price paid to someone else', buy, (t) => { t.tx.outputs[1].script = BUYER.lockingScript() })
refused('buy', 'buy: the price kept on the bird', buy, (t) => withOut(t, 0, { price: 5000 }))
refused('buy', 'buy: a phoenix not for sale', buy, (t) => { asToken(t, bird, [[0, { holder: pub(BUYER), price: 0 }]]); t.tx.outputs[1].value = 1 })
refused('buy', 'buy: an egg', buy, (t) => { asToken(t, egg, [[0, { holder: pub(BUYER), fee: 0 }]]); t.tx.outputs[1].value = 500 })

// advance (7): its holder, not before 21 hours after the last, to stage 21
const adv = await build('advance', bird, HOLDER, { lockTime: H + 75600 })
accepted('advance', 'advance, 21 hours after the hatch', adv)
accepted('advance', 'advance from stage 20 to 21', await build('advance', { ...bird, stage: 20, advanced: H + 20 * 75600 }, HOLDER, { lockTime: H + 21 * 75600 }))
refusedAsBuilt('advance', 'advance: one second early', await build('advance', bird, HOLDER, { lockTime: H + 75599 }))
refusedAsBuilt('advance', 'advance: past stage 21', await build('advance', { ...bird, stage: 21 }, HOLDER, { lockTime: H + 75600 }))
refused('advance', 'advance: a lock time stated that the real one does not reach', adv, (t) => { t.tx.locktime = H + 75599 })
refused('advance', 'advance: by a stranger', adv, (t) => { t.signer = STRANGER })
refused('advance', 'advance: two stages at once', adv, (t) => withOut(t, 0, { stage: 2 }))
refused('advance', 'advance an egg', adv, (t) => asToken(t, egg, [[0, { stage: 1, reward: H + 75600 }]]))

// burst (8): its holder, once fully grown and not before its last advance: an egg, the holder its owner, the fees it sets
const grown = { ...bird, stage: 21, advanced: H + 21 * 75600 }
const BURST = { lockTime: RECYCLE, newFee: 700, newReward: 300 }
const burst = await build('burst', grown, HOLDER, BURST)
accepted('burst', 'burst, fully grown', burst)
accepted('burst', 'burst a phoenix grown to stage 21 and for sale', await build('burst', { ...forSale, stage: 21, advanced: H + 21 * 75600 }, HOLDER, BURST))
accepted('burst', 'burst at its last advance, 18 days from its hatch', await build('burst', grown, HOLDER, { ...BURST, lockTime: grown.advanced }))
refusedAsBuilt('burst', 'burst: one second before its last advance', await build('burst', grown, HOLDER, { ...BURST, lockTime: grown.advanced - 1 }))
refusedAsBuilt('burst', 'burst: at stage 20', await build('burst', { ...grown, stage: 20 }, HOLDER, BURST))
refusedAsBuilt('burst', 'burst: a fee of 0', await build('burst', grown, HOLDER, { ...BURST, newFee: 0 }))
refusedAsBuilt('burst', 'burst: a reward of 0', await build('burst', grown, HOLDER, { ...BURST, newReward: 0 }))
refused('burst', 'burst: by a stranger', burst, (t) => { t.signer = STRANGER })
refused('burst', "burst: the egg's traits changed", burst, (t) => withOut(t, 0, { traits: PLAIN }))
refused('burst', 'burst: the generation kept', burst, (t) => withOut(t, 0, { generation: 1 }))
refused('burst', "burst: its egg holding the phoenix's 1 sat, not its generation's 2", burst, (t) => { t.tx.outputs[0].value = 1 })
refused('burst', 'burst: its egg holding 3 sats', burst, (t) => { t.tx.outputs[0].value = 3 })
refused('burst', 'burst an egg', burst, (t) => asToken(t, egg, [[0, { owner: pub(HOLDER), fee: 700, reward: 300, generation: 2, born: Z32, laid: RECYCLE, stage: 0 }]]))

// no such spend
refused('other', 'spend 9', burst, (t) => { t.inputs.spend = 9 })
refused('other', 'spend 0', rep, (t) => { t.inputs.spend = 0 })

// ── 4 · ONE LIFE, IN ORDER ───────────────────────────────────────────────────────────────────────────────────────
const [A, Bk, C, D, E] = [11, 12, 13, 14, 15].map(keyOf)
const first = { phase: 1, owner: pub(A), holder: pub(A), fee: 500, reward: 200, traits: PLAIN, generation: 1, born: Z32, laid: T - 86400, stage: 0 }
const mint = await B.buildFoenxyzMintTx({ key: A, funding: [coin()], state: first })
const life = []
let at = { txId: mint.txId, outputIndex: 0, satoshis: mint.tx.outputs[0].value, lockBytes: mint.tx.outputs[0].script }
const live = async (spend, key, o = {}, next = 0) => {
  const r = await build(spend, null, key, { ...o, token: at })
  life.push(r)
  if (r.tokenVouts.includes(next)) at = { txId: r.txId, outputIndex: next, satoshis: r.tx.outputs[next].value, lockBytes: r.tx.outputs[next].script }
  return r
}
const lr = await live('replicate', Bk, {}, 1)
const lt = await live('transfer', Bk, { newHolderPubKey: pub(C) })
const lh = await live('hatch', C, { header: HEADER, lockTime: L })
const lp = await live('price', C, { newPrice: 5000 })
const lb = await live('buy', D)
const la = await live('advance', D, { lockTime: L + 75600 })
let lg = la
for (let stage = 2; stage <= 21; stage++) lg = await live('advance', D, { lockTime: L + stage * 75600 })
const ls = await live('burst', D, { lockTime: L + 21 * 75600, newFee: 700, newReward: 300 })
const le = await live('replicate', E, {}, 1)
const lx = await live('burn', E)
for (const r of life) cases.push({ kind: 'life', name: `the life: ${r.spend}`, want: true, r, tx: r.tx, lock: r.token.lockBytes, bond: r.token.satoshis })

// ── judged ───────────────────────────────────────────────────────────────────────────────────────────────────────
const coinCases = cases.filter((c) => c.r).flatMap((c) => c.r.funding.map((f, i) => ({ c, input: 1 + i, lock: c.r.key.lockingScript(), amount: f.utxo.satoshis })))
coinCases.push({ c: { name: 'the mint', tx: mint.tx }, input: 0, lock: A.lockingScript(), amount: 100000 })
const verdicts = judge([
  ...cases.map((c) => ({ tx: c.tx.hex(), input: 0, lock: toHex(c.lock), amount: c.bond, unlock: toHex(c.tx.inputs[0].script) })),
  ...coinCases.map((k) => ({ tx: k.c.tx.hex(), input: k.input, lock: toHex(k.lock), amount: k.amount, unlock: toHex(k.c.tx.inputs[k.input].script) })),
])
const coinVerdicts = verdicts.slice(cases.length)
cases.forEach((c, i) => { c.ok = verdicts[i].ok; c.error = verdicts[i].error })
for (const c of cases) ok(c.ok === c.want, `${c.name}: ${c.ok ? 'accepted' : `refused (${c.error})`}, wanted ${c.want ? 'accepted' : 'refused'}`)
const badCoins = coinCases.filter((_, i) => !coinVerdicts[i].ok)
ok(badCoins.length === 0, `★★ every coin the wallet signed is accepted too: ${coinCases.length - badCoins.length} of ${coinCases.length}${badCoins.length ? ` (not: ${badCoins.map((k) => k.c.name).join(', ')})` : ''}`)

// ── 2 · AS THE WALLET BUILDS THEM ────────────────────────────────────────────────────────────────────────────────
const built = cases.filter((c) => c.r)
{
  const fits = (c) => B.foenxyzDigestFits(dsha256(preimage(c.tx, 0, Uint8Array.from(c.lock), c.bond, 0x41)))
  ok(cases.every(fits), "★ every spend's digest is one the frame signs, so a refusal is the covenant's rule, not the frame")
  ok([...changed].every((r) => again(r).tx.hex() === r.tx.hex()),
     `★★ each of the ${changed.size} spends changed in 3, made again unchanged by the wallet's own code: the same bytes as the builder's`)
  const shaped = built.every(({ r }) => {
    const t = r.tx
    const last = t.outputs[t.outputs.length - 1]
    return t.version === 2 && toHex(t.inputs[0].txid) === toHex(reversed(fromHex(r.token.txId))) && t.inputs.length === 1 + r.funding.length &&
      toHex(last.script) === toHex(r.key.lockingScript()) && r.changeVout === t.outputs.length - 1 &&
      (NOT_BEFORE.has(r.spend) ? t.locktime === r.inputs.lockTime && t.inputs[0].sequence === 0xfffffffe : t.locktime === 0 && t.inputs[0].sequence === 0xffffffff)
  })
  ok(shaped, 'the token first, then the coins; the change last, to the wallet; a time-locked spend locked to its time, its token not final')
  const fees = built.map(({ r }) => {
    const size = r.tx.serialize().length
    const paid = [r.token.satoshis, ...r.funding.map((f) => f.utxo.satoshis)].reduce((a, b) => a + b) - r.tx.outputs.reduce((a, o) => a + o.value, 0)
    return { r, size, paid, floor: Math.ceil(size * 100 / 1000) }
  })
  ok(fees.every((f) => f.paid >= f.floor && f.paid <= f.floor + Math.ceil(f.size / 1000) + 2),
     `★★ every fee measured from the spend's own bytes: at least 100 sat/KB, and at most a few sats over (${fees.map((f) => f.paid - f.floor).join(' ')})`)
  globalThis.FEES = fees

  const read = (r, i) => F.parseFoenxyzScript(r.tx.outputs[i].script)
  const same = (a, b) => toHex(a) === toHex(b)
  const r0 = read(rep, 0), r1 = read(rep, 1)
  ok(same(r0.born, PREV) && same(r0.holder, pub(HOLDER)) && same(r1.holder, pub(BUYER)) && same(r1.born, Z32) && rep.tokenVouts.join() === '0,1' &&
     rep.tx.outputs[2].value === 500 && same(rep.tx.outputs[2].script, OWNER.lockingScript()) && rep.tx.outputs[3].value === 200 && same(rep.tx.outputs[3].script, HOLDER.lockingScript()),
     'a replication: the egg back, its born written; the new egg for the replicator, born 0; the fee to the owner, the reward to the holder')
  ok(give.tx.outputs[1].value === 1 && same(give.tx.outputs[1].script, BUYER.lockingScript()) && same(read(give, 0).holder, pub(BUYER)) && read(giveBird, 0).price === 0,
     "a transfer: the token for its new holder, a phoenix's price back to 0, and the wallet's 1-sat notice to the new holder at output 1")
  const h = read(hatch, 0)
  ok(h.phase === 2 && same(h.traits, bird.traits) && h.hatched === L && h.advanced === L && h.price === 0 && same(h.born, BORN), "a hatch: a phoenix, its traits the header's dice on its egg's, hatched and advanced at the spend's lock time")
  ok(burn.tokenVouts.length === 0 && burn.tx.outputs.length === 1, 'a burn: no token; the bond goes with the change')
  const s = read(burst, 0)
  ok(s.phase === 1 && same(s.owner, pub(HOLDER)) && s.fee === 700 && s.reward === 300 && s.generation === 2 && s.laid === RECYCLE && same(s.born, Z32) && s.stage === 0 && same(s.traits, bird.traits) &&
     burst.tx.outputs[0].value === 2 && burst.token.satoshis === 1,
     "a burst: an egg with the phoenix's traits, its holder now its owner, the fees it set, laid at the spend's lock time, holding its generation, 2 sats, where the phoenix held 1")
  ok(buy.tx.outputs[1].value === 5000 && same(buy.tx.outputs[1].script, HOLDER.lockingScript()) && same(read(buy, 0).holder, pub(BUYER)) && read(buy, 0).price === 0,
     'a buy: the phoenix for the buyer, not for sale again, its price to its holder')
}

// ── 4 · THE LIFE, READ ───────────────────────────────────────────────────────────────────────────────────────────
{
  const read = (r, i) => F.parseFoenxyzScript(r.tx.outputs[i].script)
  const same = (a, b) => toHex(a) === toHex(b)
  const wire = (r) => reversed(fromHex(r.txId))
  ok(life.every((r, i) => (i === 0 ? r.token.txId === mint.txId : r.token.txId === life[i - 1].txId)), 'each spend in the life spends the token the one before it made')
  ok(same(read(lr, 0).born, wire(mint)) && same(read(lr, 1).holder, pub(Bk)) && same(read(lr, 1).owner, pub(A)),
     "the first egg replicated: A's back, born the mint's transaction; B's new, A its owner")
  ok(same(read(lt, 0).born, wire(lr)) && same(read(lt, 0).holder, pub(C)), "given to C: its born written the first time it moves, the replication's transaction")
  ok(same(read(lh, 0).born, wire(lr)) && read(lh, 0).phase === 2, "hatched by C: born stays the replication's")
  ok(read(lp, 0).price === 5000 && same(read(lb, 0).holder, pub(D)) && lb.tx.outputs[1].value === 5000 && same(lb.tx.outputs[1].script, C.lockingScript()), 'priced at 5,000 by C, bought by D: the price to C')
  ok(read(la, 0).stage === 1 && read(lg, 0).stage === 21 && read(ls, 0).phase === 1 && same(read(ls, 0).owner, pub(D)) && read(ls, 0).generation === 2 &&
     ls.tx.outputs[0].value === 2, 'advanced by D 21 times, 21 hours apart, to stage 21; burst into an egg D owns, generation 2, holding 2 sats')
  ok(le.tx.outputs[0].value === 2 && le.tx.outputs[1].value === 2, "D's egg and E's replica of it each hold 2 sats, their generation")
  ok(same(read(le, 1).holder, pub(E)) && le.tx.outputs[2].value === 700 && same(le.tx.outputs[2].script, D.lockingScript()) && le.tx.outputs[3].value === 300,
     "D's egg replicated by E: the fee and the reward D set, to D")
  ok(lx.tokenVouts.length === 0, "E's egg burned")
}

// ── 5 · WHAT THE BUILDER WILL NOT WRITE ──────────────────────────────────────────────────────────────────────────
{
  const refuses = async (o, like) => { const e = await tryIt(() => B.buildFoenxyzSpendTx({ key: HOLDER, funding: [coin()], ...o })); return e instanceof Error && like.test(e.message) }
  const p2pkhToken = { txId: PREV_ID, outputIndex: 0, satoshis: 1, lockBytes: HOLDER.lockingScript() }
  ok(await refuses({ spend: 'replicate', token: p2pkhToken }, /not a token this wallet reads/), 'not a foenxyz token')
  ok(await refuses({ spend: 'fly', token: tokenOf(egg) }, /no spend called fly/), 'a spend the covenant does not have')
  let phases = 0
  for (const [spend, state] of [['replicate', bird], ['hatch', bird], ['burn', bird], ['price', egg], ['buy', egg], ['advance', egg], ['burst', egg]]) {
    if (await refuses({ spend, token: tokenOf(state), newHolderPubKey: pub(BUYER), lockTime: RECYCLE, header: HEADER, newPrice: 1, newFee: 1, newReward: 1 }, /spends an? (egg|phoenix)/)) phases++
  }
  ok(phases === 7, `★ a spend of the other phase, whose fields the token does not have (${phases} of 7)`)
  ok(await refuses({ spend: 'buy', token: tokenOf(bird), key: BUYER }, /payment of 0 sats/), 'a buy of a phoenix not for sale: a payment of 0 cannot be sent')
  ok(await refuses({ spend: 'transfer', token: tokenOf(egg) }, /needs the new holder's key/), 'a transfer with no one to give it to')
  ok(await refuses({ spend: 'hatch', token: tokenOf(egg), lockTime: L }, /needs its block's header/) && await refuses({ spend: 'hatch', token: tokenOf(egg), header: HEADER }, /needs its lock time/),
     'a hatch with no header, or no lock time')
  ok(await refuses({ spend: 'hatch', token: tokenOf(egg), header: HEADER.slice(0, 79), lockTime: L }, /80 bytes/), 'a header that is not 80 bytes')
  ok(await refuses({ spend: 'burst', token: tokenOf(bird), lockTime: RECYCLE, newFee: 700 }, /holders' reward/), 'a burst with no reward set')
  ok(await refuses({ spend: 'replicate', token: tokenOf(egg), funding: [] }, /./), 'a spend with no coin to pay for it')
  const noBond = await tryIt(() => B.buildFoenxyzMintTx({ key: A, funding: [coin()], state: first, satoshis: 0 }))
  ok(noBond instanceof Error && /at least 1 sat/.test(noBond.message), 'a first egg holding 0 sats')
}

// ── 6 · WHAT A WALLET FINDS IN ITS OWN HISTORY (Check Incoming) ─────────────────────────────────────────────────────
{
  const hashOf = (script) => toHex(Uint8Array.from(createHash('sha256').update(script).digest()).reverse())
  /** The network as a wallet sees it, from the life's transactions: its history is every one that pays its address; an
   *  index that lags (`stale`) still lists outputs already spent. */
  const networkFor = (key, txs, { history = true, stale = [] } = {}) => {
    const mine = toHex(key.lockingScript())
    const byId = new Map(txs.map((tx) => [tx.txid(), tx]))
    const spent = new Set(txs.flatMap((tx) => tx.inputs.map((i) => `${toHex(reversed(i.txid))}:${i.vout}`)))
    return {
      getFullAddressHistory: async () => (history ? txs.filter((tx) => tx.outputs.some((o) => toHex(o.script) === mine)).map((tx) => ({ txId: tx.txid(), blockHeight: 0 })) : []),
      getUtxos: async () => [],
      getSourceTransaction: async (id) => { const tx = byId.get(id); if (tx == null) throw new Error('no such transaction'); return tx },
      getUnspentByScriptHash: async (hash) => txs.flatMap((tx) => tx.outputs.map((o, i) => ({ o, i, id: tx.txid() })))
        .filter((x) => hashOf(x.o.script) === hash && (!spent.has(`${x.id}:${x.i}`) || stale.includes(`${x.id}:${x.i}`)))
        .map((x) => ({ txId: x.id, outputIndex: x.i, satoshis: x.o.value, script: '', height: 0 })),
    }
  }
  const finds = async (key, txs, cache, opts) => (await B.scanIncomingFoenxyz(networkFor(key, txs, opts), toHex(pub(key)), cache)).map((f) => `${f.txId}:${f.outputIndex}`).sort().join(' ')
  const at = (r, i) => `${r.txId}:${i}`
  const all = [mint.tx, ...life.map((r) => r.tx)]
  ok(await finds(A, all) === at(lr, 0), "★★ at the life's end, A finds the egg it got back when B replicated, and nothing it spent")
  ok(await finds(Bk, all) === '' && await finds(C, all) === '' && await finds(E, all) === '', 'B, C and E find nothing: given away, sold, burned')
  ok(await finds(D, all) === at(le, 0), "D finds the egg it got back when E replicated the one it burst into")
  ok(await finds(C, all.slice(0, 5)) === at(lp, 0), 'midway, before the buy, C finds its phoenix for sale')
  ok(await finds(C, all, undefined, { stale: [at(lp, 0)] }) === '',
     "an index that still lists C's sold phoenix as unspent: the sale is in C's history, so the scan leaves it out")
  ok(await finds(D, all, { scripts: [toHex(le.tx.outputs[0].script)], sinceHeight: 100 }, { history: false }) === at(le, 0),
     'a quick check finds a held token by its script alone, with no history read')
  ok(lr.tokenVouts.join() === '0,1' && (await B.scanIncomingFoenxyz(networkFor(A, all), toHex(pub(A)))).every((f) => f.lockHex === toHex(lr.tx.outputs[0].script) && f.satoshis === 1),
     'what it finds carries its script and its bond')
}

// ── 7 · THROUGH THE WALLET'S COINS, ITS CONFIRM AND ITS BROADCAST (spendFoenxyz, as replicateEdition) ──────────────
{
  const coinOf = (key) => toHex(sha(`a coin of ${toHex(pub(key))}`))
  const walletOf = (key) => {
    const sent = [], pending = []
    return { sent, pending, provider: {
      getUtxos: async () => [{ txId: toHex(sha('a 1-sat marker')), outputIndex: 1, satoshis: 1, script: '' }, { txId: coinOf(key), outputIndex: 0, satoshis: 50000, script: '' }],
      broadcast: async (hex) => { sent.push(hex); return 'WoC' },
      registerPendingTx: (txId, spent, change) => { pending.push({ txId, spent, change }) },
    } }
  }
  const asks = [
    ['replicate', egg, BUYER, {}], ['transfer', egg, HOLDER, { newHolderPubKey: pub(BUYER) }], ['hatch', toHatch, HOLDER, { header: HEADER, lockTime: L }],
    ['burn', egg, HOLDER, {}], ['price', bird, HOLDER, { newPrice: 5000 }], ['buy', forSale, BUYER, {}],
    ['advance', bird, HOLDER, { lockTime: H + 75600 }], ['burst', grown, HOLDER, BURST],
  ]
  const done = []
  for (const [spend, state, key, o] of asks) {
    const w = walletOf(key), token = tokenOf(state)
    let asked = null
    const r = await tryIt(() => B.spendFoenxyz(w.provider, key, { spend, token, ...o, confirmSpend: async (total) => { asked = total; return true } }))
    if (r instanceof Error) { ok(false, `${spend}: ${r.message}`); continue }
    done.push({ spend, key, token, w, r, asked, tx: Tx.parse(fromHex(w.sent[0] ?? '')) })
  }
  const verdicts = judge(done.flatMap((d) => [
    { tx: d.w.sent[0], input: 0, lock: toHex(d.token.lockBytes), amount: d.token.satoshis, unlock: toHex(d.tx.inputs[0].script) },
    ...d.tx.inputs.slice(1).map((inp, i) => ({ tx: d.w.sent[0], input: 1 + i, lock: toHex(d.key.lockingScript()), amount: 50000, unlock: toHex(inp.script) })),
  ]))
  ok(done.length === asks.length && verdicts.every((v) => v.ok),
     `★★★ every spend, sent through the wallet's coins and broadcast, accepted whole by the judge: ${done.length} spends, ${verdicts.filter((v) => v.ok).length} of ${verdicts.length} inputs`)
  ok(done.every((d) => d.w.sent.length === 1 && d.tx.inputs.length === 2 && toHex(reversed(d.tx.inputs[1].txid)) === coinOf(d.key)),
     '★★ each paid from the wallet\'s coin, never its 1-sat marker')
  ok(done.every((d) => d.asked === 50000 - d.tx.outputs[d.r.changeVout].value), 'the confirm asks with what leaves the wallet: its coin less the change')
  ok(done.every((d) => d.w.pending[0]?.txId === d.r.txId && d.w.pending[0].spent[0].txId === d.token.txId && d.w.pending[0].spent[1].txId === coinOf(d.key) &&
     d.w.pending[0].change.outputIndex === d.r.changeVout), 'each recorded as pending: the token and the coin spent, the change the wallet\'s next coin')
  const w = walletOf(BUYER)
  const e = await tryIt(() => B.spendFoenxyz(w.provider, BUYER, { spend: 'replicate', token: tokenOf(egg), confirmSpend: async () => false }))
  ok(e instanceof Error && e.message === 'SPEND_CANCELLED' && w.sent.length === 0 && w.pending.length === 0, 'cancelled at the confirm: nothing broadcast, nothing recorded')
}

// ── 8 · THE GENESIS EGG, MINTED AS ANY BRC-226 IS (createCollection, its second transaction the egg's) ──────────────
{
  const COIN = 600000, coinId = toHex(sha("the minter's coin"))
  const walletFor = () => {
    const sent = [], pending = []
    return { sent, pending, provider: {
      getUtxos: async () => [{ txId: toHex(sha('a 1-sat marker')), outputIndex: 1, satoshis: 1, script: '' }, { txId: coinId, outputIndex: 0, satoshis: COIN, script: '' }],
      broadcast: async (hex) => { sent.push(hex); return 'WoC' },
      registerPendingTx: (txId, spent, change) => { pending.push({ txId, spent, change }) },
    } }
  }
  const genesis = { phase: 1, owner: pub(HOLDER), holder: pub(HOLDER), fee: 1, reward: 1, traits: PLAIN, generation: 1, born: Z32, laid: T - 86400, stage: 0 }
  const lock = F.foenxyzScript(genesis)
  const bmc = Array.from(new TextEncoder().encode('a BMC: here any bytes that gzip smaller. '.repeat(200)))
  const cover = { mimeType: 'image/webp', fileName: 'front.webp', bytes: Array.from(sha('the front cover')) }
  const backCover = { mimeType: 'image/webp', fileName: 'back.webp', bytes: Array.from(sha('the back cover')) }
  const NAME = 'foenxyz: the egg that fell from the sky', LICENCE = 'MIT AND Apache-2.0', STORY = 'No one knows where the very first egg came from.'
  const w = walletFor()
  let asked = null
  const r = await tryIt(() => CB.createCollection(w.provider, HOLDER, {
    tokenName: NAME, supply: 0, restrictions: TC.RESTRICTION_REPLICABLE, covenantScript: toHex(lock),
    file: { mimeType: 'application/x.bmc', fileName: 'foenxyz.bmc', bytes: bmc }, description: STORY, cover, backCover, license: LICENCE,
    genesisTx: (o) => B.buildFoenxyzGenesisTx({ ...o, state: genesis }),
    confirmSpend: async (total) => { asked = total; return true },
  }))
  if (r instanceof Error) ok(false, `the genesis mint: ${r.message}`)
  else {
    const [t1, t2] = w.sent.map((h) => Tx.parse(fromHex(h)))
    const fields = (parse, o) => parse(LockingScript.fromBinary(o.script))?.fields
    const tpl = fields(TC.parseTemplateScript, t1.outputs[0]), f = fields(TC.parseFileScript, t1.outputs[1]), s = fields(TC.parseStorefrontScript, t1.outputs[2])
    const rules = tpl && TC.decodeTokenRules(tpl.tokenRules)
    const unzipped = f && await Z.decompress(Array.from(f.fileBytes))
    const same = (a, b) => a != null && b != null && toHex(Uint8Array.from(a)) === toHex(Uint8Array.from(b))
    const mine = toHex(HOLDER.lockingScript())
    ok(w.sent.length === 2 && t2.inputs.length === 1 && toHex(reversed(t2.inputs[0].txid)) === t1.txid() && t2.inputs[0].vout === 3 &&
       r.collectionId === t1.txid() && r.tx1Id === t1.txid() && r.tx2Id === t2.txid() &&
       r.tokenOutpoints.length === 1 && r.tokenOutpoints[0].txId === t2.txid() && r.tokenOutpoints[0].outputIndex === 0,
       "★★★ two transactions, as any BRC-226 mint: the collection's, then the egg's, paid from the first's change")
    ok(t1.outputs.length === 4 && t1.outputs.slice(0, 3).every((o) => o.value === 1) && toHex(t1.outputs[3].script) === mine &&
       toHex(reversed(t1.inputs[0].txid)) === coinId && t1.inputs.length === 1,
       "the collection's: template, file, storefront, 1 sat each, the change back to the minter; paid from its coin, never its 1-sat marker")
    ok(tpl?.tokenName === NAME && tpl.license === LICENCE && tpl.covenantScript === toHex(lock) && tpl.fileHash === CB.sha256Hex(bmc) &&
       rules?.supply === 0 && rules.isReplicable && rules.isCompressed && !rules.isEncrypted,
       "★★ its template: the name, the licence, the egg's script as its covenant, the file's hash; replicable, the file gzipped")
    ok(f?.mimeType === 'application/x.bmc' && f.fileName === 'foenxyz.bmc' && f.fileBytes.length < bmc.length && same(unzipped, bmc),
       '★★ its file: the BMC gzipped, and back byte for byte')
    ok(s?.description === STORY && same(s.coverBytes, cover.bytes) && s.coverMimeType === 'image/webp' && same(s.backCoverBytes, backCover.bytes) &&
       s.backCoverMimeType === 'image/webp', '★★ its storefront: the description, and both covers byte for byte')
    const e = F.parseFoenxyzScript(t2.outputs[0].script)
    ok(toHex(t2.outputs[0].script) === toHex(lock) && t2.outputs[0].value === 1 && e?.phase === 1 && e.generation === 1 && e.fee === 1 && e.reward === 1 &&
       e.traits.every((t) => t === 63) && toHex(e.owner) === toHex(pub(HOLDER)) && toHex(e.holder) === toHex(pub(HOLDER)) &&
       t2.outputs.length === 2 && toHex(t2.outputs[1].script) === mine,
       "★★★ the egg's: the genesis egg alone at output 0, its state written whole, holding 1 sat; the change back to the minter")
    const v = judge([
      { tx: w.sent[0], input: 0, lock: mine, amount: COIN, unlock: toHex(t1.inputs[0].script) },
      { tx: w.sent[1], input: 0, lock: mine, amount: t1.outputs[3].value, unlock: toHex(t2.inputs[0].script) },
    ])
    ok(v.length === 2 && v.every((x) => x.ok), `★★★ both judged whole by jetmora's SV interpreter: ${v.filter((x) => x.ok).length} of ${v.length} inputs`)
    ok(asked === COIN - t2.outputs[1].value && w.pending.length === 2 && w.pending[0].txId === t1.txid() && w.pending[0].spent[0].txId === coinId &&
       w.pending[0].change.outputIndex === 3 && w.pending[1].txId === t2.txid() && w.pending[1].spent[0].txId === t1.txid() && w.pending[1].change.outputIndex === 1,
       "the confirm asks with what leaves the wallet; both recorded as pending, the egg's change the wallet's next coin")
  }
  const plain = walletFor()
  const p = await tryIt(() => CB.createCollection(plain.provider, HOLDER, { tokenName: 'a limited run', supply: 1, description: 'two', confirmSpend: async () => true }))
  const p1 = !(p instanceof Error) && Tx.parse(fromHex(plain.sent[0]))
  const own = p1 && await CB.buildGenesisTx({ key: HOLDER, tx1Id: p1.txid(), mintCount: 1, stateData: '', outputSats: 1, feePerKb: CB.DEFAULT_FEE_PER_KB,
    funding: [{ utxo: { txId: p1.txid(), outputIndex: p1.outputs.length - 1, satoshis: p1.outputs[p1.outputs.length - 1].value, script: '' } }] })
  ok(own != null && plain.sent[1] === own.tx.hex(), "★ without one, the standard mint's second transaction is buildGenesisTx's, byte for byte")
}

// ── 9 · A COVER NOTE IS WRITTEN ONCE, WHERE ITS WRITER'S 1 SAT SITS: NO SPEND CARRIES ONE ───────────────────────────
{
  const NOTE = { text: 'A copy of the very first egg.', heading: 'The genesis egg', tags: ['foenxyz', 'genesis'], bonusKind: 'code', bonusValue: 'EGG1' }
  const noteOf = (o) => TC.parseNoteScript(LockingScript.fromBinary(o.script))
  const eggTx = new Tx(2, [{ txid: new Uint8Array(32).fill(9), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }], [{ value: 1, script: F.foenxyzScript(egg) }], 0)
  const at = { txId: eggTx.txid(), outputIndex: 0, satoshis: 1, lockBytes: eggTx.outputs[0].script }
  coins = 0
  const given = await build('transfer', null, HOLDER, { token: at, newHolderPubKey: pub(BUYER) })
  coins = 0
  const handed = await build('transfer', null, HOLDER, { token: at, newHolderPubKey: pub(BUYER), note: NOTE })
  ok(given.tx.outputs.length === 3 && handed.tx.hex() === given.tx.hex() && given.tx.outputs.every((o) => noteOf(o) == null),
     '★★★ a transfer writes no note, even handed one: byte for byte the transfer without it, its notice and its change')
  const copied = await build('replicate', null, BUYER, { token: at, note: NOTE })
  ok(copied.tx.outputs.length === 5 && copied.tx.outputs.every((o) => noteOf(o) == null), "★★★ …nor does a replica: the covenant's four outputs and its change")
  const v = judge([given, copied].flatMap((r) => [
    { tx: r.tx.hex(), input: 0, lock: toHex(r.token.lockBytes), amount: r.token.satoshis, unlock: toHex(r.tx.inputs[0].script) },
    ...r.tx.inputs.slice(1).map((inp, i) => ({ tx: r.tx.hex(), input: 1 + i, lock: toHex(r.key.lockingScript()), amount: r.funding[i].utxo.satoshis, unlock: toHex(inp.script) })),
  ]))
  ok(v.length === 4 && v.every((x) => x.ok), `★★★ both judged whole by jetmora's SV interpreter: ${v.filter((x) => x.ok).length} of ${v.length} inputs`)
  const sent = new Map([[eggTx.txid(), eggTx], [given.tx.txid(), given.tx]])
  const spentNow = () => new Set([...sent.values()].flatMap((tx) => tx.inputs.map((i) => `${wireToTxid(i.txid)}:${i.vout}`)))
  const net = {
    getUtxos: async () => [{ txId: toHex(sha("the giver's coin for a note")), outputIndex: 0, satoshis: 50000, script: '' }],
    broadcast: async (hex) => { const tx = Tx.parse(hex); sent.set(tx.txid(), tx); return tx.txid() },
    registerPendingTx: () => {},
    getFullAddressHistory: async () => [{ txId: given.tx.txid(), blockHeight: 0 }],
    getSourceTransaction: async (id) => { const tx = sent.get(id); if (tx == null) throw new Error('no such transaction'); return tx },
    getUnspentByScriptHash: async (hash) => [...sent.values()].flatMap((tx) => tx.outputs.map((o, i) => ({ o, i, id: tx.txid() })))
      .filter((x) => B.scriptHashOf(x.o.script) === hash && !spentNow().has(`${x.id}:${x.i}`))
      .map((x) => ({ txId: x.id, outputIndex: x.i, satoshis: x.o.value, script: '', height: 0 })),
  }
  await SN.publishSellerNote(net, HOLDER, W.FOENXYZ_COLLECTION, NOTE)
  const found = await B.scanIncomingFoenxyz(net, toHex(pub(BUYER)))
  ok(found.length === 1 && found[0].outputIndex === 0 && found[0].sellerNote?.text === NOTE.text && found[0].sellerNote.heading === NOTE.heading &&
     found[0].sellerNote.bonusValue === 'EGG1' && found[0].sellerNote.writer === toHex(pub(HOLDER)),
     "★★★ Check Incoming finds the egg, and its giver's note where the giver's 1 sat sits")
}

// ── 10 · GIFT LINKS: AN EGG'S AND A BIRD'S, CLAIMED WITH NOTHING BUT THE LINK'S OWN SATS ──────────────────────────────
{
  const GIFT = keyOf(40), FRIEND = keyOf(41)
  const p2pkh = (k) => toHex(k.lockingScript())
  const linkCoin = (txId, outputIndex, satoshis) => ({ utxo: { txId, outputIndex, satoshis, script: '' } })
  const paid = (r, ins) => ins.reduce((a, b) => a + b, 0) - r.tx.outputs.reduce((a, o) => a + o.value, 0)
  const tokenCase = (r, lockBytes) => ({ tx: r.tx.hex(), input: 0, lock: toHex(lockBytes), amount: 1, unlock: toHex(r.tx.inputs[0].script) })
  const coinCase = (r, lockHex, amount, i = 1) => ({ tx: r.tx.hex(), input: i, lock: lockHex, amount, unlock: toHex(r.tx.inputs[i].script) })

  const eggToken = tokenOf(egg)
  const eggSats = await B.foenxyzGiftSats(eggToken)
  const linkId = toHex(sha("an egg's gift link"))
  const claim = await B.buildFoenxyzSpendTx({ spend: 'replicate', token: eggToken, key: GIFT, funding: [linkCoin(linkId, 0, eggSats)], newHolderPubKey: pub(FRIEND), changeAddress: FRIEND.address() })
  const copy = F.parseFoenxyzScript(claim.tx.outputs[1].script)
  const change = claim.changeVout != null ? claim.tx.outputs[claim.changeVout] : null
  ok(copy != null && toHex(copy.holder) === toHex(pub(FRIEND)) && claim.tx.outputs[2].value === egg.fee && claim.tx.outputs[3].value === egg.reward &&
     change != null && toHex(change.script) === p2pkh(FRIEND),
     "★★ an egg's link claimed: a copy the friend's, the owner's fee and the holder's reward paid, the rest the friend's")
  const theirs = { txId: claim.txId, outputIndex: 1, satoshis: claim.tx.outputs[1].value, lockBytes: claim.tx.outputs[1].script }
  const hatchFrom = (change) => tryIt(() => B.buildFoenxyzSpendTx({ spend: 'hatch', token: theirs, key: FRIEND, funding: [linkCoin(claim.txId, claim.changeVout, claim.tx.outputs[claim.changeVout].value)], header: HEADER, lockTime: L, change }))
  const hatchIt = await hatchFrom(false), kept = await hatchFrom(true)
  const forFees = eggSats - egg.fee - egg.reward - eggToken.satoshis
  const fees = hatchIt instanceof Error ? null : paid(claim, [eggToken.satoshis, eggSats]) + paid(hatchIt, [theirs.satoshis, change.value])
  ok(!(hatchIt instanceof Error) && F.parseFoenxyzScript(hatchIt.tx.outputs[0].script)?.phase === 2 && hatchIt.tx.outputs.length === 1 &&
     fees === forFees && fees === claim.fee + hatchIt.fee,
     `★★★ "enough sats to claim the egg and hatch it", and no more: the friend hatches it from the claim's change with nothing left; the two network fees ` +
     `${fees} sats (${claim.tx.hex().length / 2} and ${hatchIt.tx?.hex().length / 2} bytes) are all the link holds beyond the claim's outputs`)
  ok(kept instanceof Error && kept.short > 0, `…and the hatch keeps no change output: its own fee and 1 sat are not in the link (${kept.short} short)`)
  const hatchSent = []
  const friendsWallet = {
    getUtxos: async () => [{ txId: claim.txId, outputIndex: claim.changeVout, satoshis: change.value, script: p2pkh(FRIEND) }],
    broadcast: async (hex) => { hatchSent.push(hex); return 'ok' }, registerPendingTx: () => {},
  }
  const viaApp = await tryIt(() => B.spendFoenxyz(friendsWallet, FRIEND, { spend: 'hatch', token: theirs, header: HEADER, lockTime: L, confirmSpend: async () => true }))
  ok(!(viaApp instanceof Error) && hatchSent.length === 1 && hatchSent[0] === hatchIt.tx.hex(),
     "★★★ the wallet's own Hatch, holding nothing but the claim's change, sends that same hatch: no headroom asked beyond its fee")
  const asked = []
  const handedNet = { getUnspentByScriptHash: async (h) => (h === B.scriptHashOf(GIFT.lockingScript()) ? [{ txId: linkId, outputIndex: 0, satoshis: eggSats, script: '' }] : []),
    broadcast: async (hex) => { asked.push(hex); return 'ok' }, registerPendingTx: () => {} }
  await B.claimFoenxyzGift(handedNet, FRIEND, { giftWif: GIFT.toWif(), token: eggToken, note: { text: 'from the farm, with love' } })
  ok(asked.length === 1 && asked[0] === claim.tx.hex(), '★★ a claim writes no note, even handed one: the same claim, byte for byte')

  const birdSats = await B.foenxyzGiftSats(tokenOf(bird))
  const given = await build('transfer', bird, HOLDER, { newHolderPubKey: pub(GIFT), noticeSats: birdSats })
  ok(toHex(F.parseFoenxyzScript(given.tx.outputs[0].script).holder) === toHex(pub(GIFT)) && given.tx.outputs[1].value === birdSats &&
     toHex(given.tx.outputs[1].script) === p2pkh(GIFT), "★★ a bird's link: the bird moved to the link's key, its notice carrying the claim's sats")
  const atLink = { txId: given.txId, outputIndex: 0, satoshis: given.tx.outputs[0].value, lockBytes: given.tx.outputs[0].script }
  const claimTo = (key) => B.buildFoenxyzSpendTx({ spend: 'transfer', token: atLink, key: GIFT, funding: [linkCoin(given.txId, 1, birdSats)], newHolderPubKey: pub(key), changeAddress: key.address(), change: false })
  const claimBird = await claimTo(FRIEND), takeBack = await claimTo(HOLDER)
  ok(toHex(F.parseFoenxyzScript(claimBird.tx.outputs[0].script).holder) === toHex(pub(FRIEND)) && claimBird.changeVout === null && claimBird.tx.outputs.length === 2 &&
     paid(claimBird, [1, birdSats]) === birdSats - 1 && paid(claimBird, [1, birdSats]) === claimBird.fee,
     `★★ its claim: the bird the friend's, paid from the notice alone and all of it: ${paid(claimBird, [1, birdSats])} sats of fee and the friend's 1-sat notice`)
  ok(toHex(F.parseFoenxyzScript(takeBack.tx.outputs[0].script).holder) === toHex(pub(HOLDER)), 'taken back while unclaimed: the same claim, to its giver')

  const v = judge([
    tokenCase(claim, eggToken.lockBytes), coinCase(claim, p2pkh(GIFT), eggSats),
    tokenCase(hatchIt, theirs.lockBytes), coinCase(hatchIt, p2pkh(FRIEND), change.value),
    tokenCase(given, given.token.lockBytes), coinCase(given, p2pkh(HOLDER), given.funding[0].utxo.satoshis),
    tokenCase(claimBird, atLink.lockBytes), coinCase(claimBird, p2pkh(GIFT), birdSats),
    tokenCase(takeBack, atLink.lockBytes), coinCase(takeBack, p2pkh(GIFT), birdSats),
  ])
  ok(v.length === 10 && v.every((x) => x.ok), `★★★ the egg's claim and hatch, the bird's gift, claim and taking back, judged whole by jetmora's SV interpreter: ${v.filter((x) => x.ok).length} of ${v.length} inputs`)

  const sent = [], pending = []
  const net = {
    getUnspentByScriptHash: async (hash) => (hash === B.scriptHashOf(GIFT.lockingScript()) ? [{ txId: linkId, outputIndex: 0, satoshis: eggSats, script: '' }] : []),
    broadcast: async (hex) => { sent.push(hex); return 'ok' },
    registerPendingTx: (txId, spent, ch) => { pending.push({ txId, spent, ch }) },
  }
  const viaPage = await B.claimFoenxyzGift(net, FRIEND, { giftWif: GIFT.toWif(), token: eggToken })
  ok(sent.length === 1 && sent[0] === claim.tx.hex() && viaPage.tokenVout === 1 && pending[0].ch?.outputIndex === claim.changeVout &&
     pending[0].spent.some((o) => o.txId === linkId), "★ claimFoenxyzGift, as the page calls it: the link's coin found by its key, that same claim sent, the change the friend's next coin")
  const none = await tryIt(() => B.claimFoenxyzGift({ ...net, getUnspentByScriptHash: async () => [] }, FRIEND, { giftWif: GIFT.toWif(), token: eggToken }))
  ok(none instanceof Error && none.message === 'This gift has already been claimed.' && sent.length === 1, 'a link already claimed says so, and nothing is sent')

  // Many links from one egg: every claim spends the egg's one output and makes it anew, so claims sent close together
  // meet on it. The net below refuses a spend of an output already spent, with the relays' own words.
  const realTimeout = globalThis.setTimeout, pauses = []
  globalThis.setTimeout = (f, ms) => { pauses.push(ms); return realTimeout(f, 0) }
  const spends = (tx) => tx.inputs.map((i) => `${wireToTxid(i.txid)}:${i.vout}`)
  const SPENT = (tx) => `Broadcast rejected by all relays (${tx.txid()}): WoC 400: 258: txn-mempool-conflict | BananaBlocks 400: Missing inputs`
  const links = [43, 44, 45].map((n) => ({ key: keyOf(n), coin: { txId: toHex(sha(`link ${n}`)), outputIndex: 0, satoshis: eggSats, script: '' } }))
  const people = [46, 47, 48].map(keyOf)
  const crowd = { spent: new Set(), sent: [], registerPendingTx: () => {} }
  crowd.getUnspentByScriptHash = async (hash) =>
    links.filter((l) => B.scriptHashOf(l.key.lockingScript()) === hash && !crowd.spent.has(`${l.coin.txId}:0`)).map((l) => l.coin)
  crowd.broadcast = async (hex) => {
    const tx = Tx.parse(hex)
    if (spends(tx).some((o) => crowd.spent.has(o))) throw new Error(SPENT(tx))
    for (const o of spends(tx)) crowd.spent.add(o)
    crowd.sent.push(tx)
    return tx.txid()
  }
  const eggAt = (tx) => ({ txId: tx.txid(), outputIndex: 0, satoshis: tx.outputs[0].value, lockBytes: tx.outputs[0].script })
  const claimBy = (i, latest) => tryIt(() => B.claimFoenxyzGift(crowd, people[i], { giftWif: links[i].key.toWif(), token: eggToken, latest }))
  await claimBy(0, async () => eggToken)
  const e1 = eggAt(crowd.sent[0])
  const second = await claimBy(1, async () => e1)
  const e2 = crowd.sent[1] ? eggAt(crowd.sent[1]) : null
  ok(!(second instanceof Error) && crowd.sent.length === 2 && spends(crowd.sent[1])[0] === `${e1.txId}:0` && pauses.length === 0,
     "★★ two links from one egg, the second opened before the first was claimed: the egg read again just before sending, so the second claims from the egg the first left, sent once")
  let reads = 0
  const third = await claimBy(2, async () => (reads++ === 0 ? e1 : e2))
  const landed = crowd.sent[2]
  ok(!(third instanceof Error) && e2 != null && landed != null && spends(landed)[0] === `${e2.txId}:0` && pauses.length === 1 &&
     toHex(F.parseFoenxyzScript(landed.outputs[1].script).holder) === toHex(pub(people[2])),
     `★★★ a claim beaten to the egg by a moment: refused, the egg read again after a pause (${pauses[0]} ms), sent again on its new output, the copy the third person's`)

  const shared = keyOf(49), sharedCoin = { txId: toHex(sha('a shared link')), outputIndex: 0, satoshis: eggSats, script: '' }
  let left = [sharedCoin], sends = 0
  const takenMeanwhile = {
    getUnspentByScriptHash: async () => left,
    broadcast: async (hex) => { sends++; left = []; throw new Error(SPENT(Tx.parse(hex))) },
    registerPendingTx: () => {},
  }
  const lost = await tryIt(() => B.claimFoenxyzGift(takenMeanwhile, people[0], { giftWif: shared.toWif(), token: eggToken, latest: async () => eggToken }))
  ok(lost instanceof Error && lost.message === 'This gift has already been claimed.' && sends === 1,
     '★★ one link, shared, claimed by someone else between tries: first to claim wins, and the other is told so')
  const refusing = (why) => ({ getUnspentByScriptHash: async () => [sharedCoin], broadcast: async () => { sends++; throw new Error(why) }, registerPendingTx: () => {} })
  sends = 0
  const other = await tryIt(() => B.claimFoenxyzGift(refusing('Broadcast rejected by all relays (x): WoC 400: 16: mandatory-script-verify-flag-failed'), people[0],
    { giftWif: shared.toWif(), token: eggToken, latest: async () => eggToken }))
  ok(other instanceof Error && /mandatory-script-verify-flag-failed/.test(other.message) && sends === 1, 'a refusal for any other reason is shown as it is, and not sent again')
  sends = 0
  const beaten = await tryIt(() => B.claimFoenxyzGift(refusing('Broadcast rejected by all relays (x): WoC 400: 258: txn-mempool-conflict'), people[0],
    { giftWif: shared.toWif(), token: eggToken, latest: async () => eggToken }))
  ok(beaten instanceof Error && /txn-mempool-conflict/.test(beaten.message) && sends === CB.CLAIM_TRIES,
     `beaten on every try: it stops after ${CB.CLAIM_TRIES} and shows the refusal`)
  sends = 0
  const once = await tryIt(() => B.claimFoenxyzGift(refusing('Broadcast rejected by all relays (x): WoC 400: Missing inputs'), people[0], { giftWif: shared.toWif(), token: eggToken }))
  ok(once instanceof Error && sends === 1, 'with no way to read the egg again, a refused claim is sent once, as before')
  globalThis.setTimeout = realTimeout
}

// ── 11 · MESSAGING: AN EGG'S LINE FOR ITS THREADS ROOM, AND THE EGG SALES THE SALES TAB AND 👥 BUYERS FIND ───────────
{
  const hx = (b) => (b == null ? '' : Buffer.from(Uint8Array.from(b)).toString('hex'))
  const keptByD = await build('replicate', null, D, { token: { txId: le.txId, outputIndex: 0, satoshis: le.tx.outputs[0].value, lockBytes: le.tx.outputs[0].script } })
  const spent = [mint, ...life, keptByD]
  const all = new Map(spent.map((r) => [r.txId, r.tx]))
  let read = new Set()
  const net = { getSourceTransaction: async (id) => { read.add(id); const tx = all.get(id); if (tx == null) throw new Error('no such transaction'); return tx } }
  const lineOf = async (r, v) => { read = new Set(); const l = await DS.walkFoenxyzAncestors(net, r.txId, v); return { ...l, reads: read.size } }
  const births = (l) => l.nodes.map((n) => `${n.birthTxId}:${n.birthVout}`).join(' ')
  const ofE = await lineOf(le, 1), ofD = await lineOf(le, 0), grown = await lineOf(lg, 0), genesis = await lineOf(lr, 0)
  ok(ofE.complete && births(ofE) === `${mint.txId}:0 ${lr.txId}:1 ${ls.txId}:0 ${le.txId}:1` && ofE.familyId === ls.txId &&
     ofE.nodes[0]?.isGenesis === true && ofE.nodes.slice(1).every((n) => !n.isGenesis),
     "★★ E's copy: its line back through D's egg, the bird that laid D's family and the egg B replicated, to the genesis egg; its family D's")
  ok(ofE.nodes.map((n) => n.ownerPubKeyHex).join() === [A, Bk, D, E].map((k) => toHex(pub(k))).join(), 'each egg on the line named by who held it at its birth: A, B, D, E')
  ok(ofE.reads <= ofE.nodes.length + 1, `★ one transaction read for each egg on the line, and one for the bird: ${ofE.reads} transactions, for a life of ${life.length} spends`)
  ok(ofD.complete && births(ofD) === `${mint.txId}:0 ${lr.txId}:1 ${ls.txId}:0` && ofD.familyId === ls.txId, "D's egg, kept by E's replication: the same line, ending at itself")
  ok(grown.complete && births(grown) === `${mint.txId}:0 ${lr.txId}:1` && grown.familyId === mint.txId, "the bird, fully grown: its egg's line, in the genesis family")
  ok(genesis.complete && births(genesis) === `${mint.txId}:0` && genesis.familyId === mint.txId, 'the genesis egg: itself alone')
  const cut = await DS.walkFoenxyzAncestors({ getSourceTransaction: async (id) => { if (id === lr.txId) throw new Error('not answered'); return net.getSourceTransaction(id) } }, le.txId, 1)
  ok(!cut.complete, 'a line the network could not give whole is not complete, so the wallet walks it again')

  const corridor = (l) => (l.complete ? DS.corridorOf(l.nodes, W.FOENXYZ_COLLECTION, l.familyId) : [])
  const cE = corridor(ofE), cBird = corridor(grown)
  ok(cE[0]?.isRoot && hx(cE[0]?.feedHash160) === hx(DS.rootFeedHash160(ls.txId)) && hx(cBird[0]?.feedHash160) === hx(DS.rootFeedHash160(mint.txId)) && cE[0]?.ref === ls.txId,
     "📣 everyone is the family's: E's room reaches D's family, the bird's the genesis family's")
  ok(hx(cE[2]?.feedHash160) === hx(cBird[2]?.feedHash160) && hx(cE[2]?.feedHash160) === hx(DS.nodeFeedHash160(W.FOENXYZ_COLLECTION, lr.txId, 1)) && cE[4]?.isSelf && cE.length === 5,
     "★ B's egg is one room for every line through it: E's corridor and the bird's read the same feed")

  const outHex = (id, i) => { const o = all.get(id)?.outputs[i]; return o == null ? null : toHex(o.script) }
  const paidTo = (k) => spent.filter((r) => r.tx.outputs.some((o) => toHex(o.script) === toHex(k.lockingScript()))).map((r) => r.txId)
  const walletOf = (k) => ({
    getAddressHistory: async () => paidTo(k).map((txId) => ({ txId, blockHeight: 0 })), getUtxos: async () => [],
    getOutputScriptHexCapped: async (id, i) => outHex(id, i), getSourceTransaction: net.getSourceTransaction, getTxConfirmation: async () => null,
  })
  const salesOf = async (k) => (await EB.scanMySales(walletOf(k), { myPubKeyHex: toHex(pub(k)), myHash: toHex(hash160(pub(k))) })).sales
  const [ofDsales, ofAsales] = [await salesOf(D), await salesOf(A)]
  ok(ofDsales.length === 1 && ofDsales[0].txId === le.txId && ofDsales[0].kind === 'foenxyz' && ofDsales[0].buyerPubKeyHex === toHex(pub(E)) &&
     ofDsales[0].publisherFeeSats === 700 && ofDsales[0].holderFeeSats === 300 && ofDsales[0].generation === 2 && ofDsales[0].ownerPubKeyHex === toHex(pub(D)) &&
     ofDsales[0].sourceBirthTxId === ls.txId && ofDsales[0].collectionId === F.foenxyzCopyKey(le.tx.outputs[1].script),
     "★★ D's Sales tab: E's replication once, D's fee and reward, its family the copies card's, from the egg D gave links from; D's own replication of its egg no sale")
  ok(ofAsales.length === 1 && ofAsales[0].buyerPubKeyHex === toHex(pub(Bk)) && ofAsales[0].publisherFeeSats === 500 && ofAsales[0].holderFeeSats === 200 &&
     ofAsales[0].sourceBirthTxId === mint.txId, "A's: B's replication of the genesis egg, A both its owner and its holder")
  const buyersOf = async (k, lockBytes) => (await EB.scanCollectionBuyers(walletOf(k), { foenxyzLockHex: toHex(lockBytes) })).buyers.map((b) => b.pubKeyHex)
  ok((await buyersOf(D, ls.tx.outputs[0].script)).join() === toHex(pub(E)) && (await buyersOf(D, mint.tx.outputs[0].script)).length === 0 &&
     (await buyersOf(A, mint.tx.outputs[0].script)).join() === toHex(pub(Bk)),
     "★ 👥 Buyers: D's family, E; the genesis family seen from D's history, no one; from A's, B")
}

rmSync(tmp, { recursive: true, force: true })
const kinds = [...new Set(cases.map((c) => c.kind))]
for (const k of kinds) {
  const cs = cases.filter((c) => c.kind === k)
  const f = globalThis.FEES.find((x) => x.r.spend === k && k !== 'life')
  console.log(`${k.padEnd(10)} ${cs.filter((c) => c.want && c.ok).length} accepted, ${cs.filter((c) => !c.want && !c.ok).length} refused, ${cs.filter((c) => c.want !== c.ok).length} wrong` +
    (f ? `   tx ${f.size} bytes, unlock ${f.r.tx.inputs[0].script.length}, fee ${f.paid} sats` : ''))
}
console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [foenxyz spends · ${cases.length} judged by jetmora's SV interpreter, and ${coinCases.length} coins]`)
process.exit(fail === 0 ? 0 : 1)
