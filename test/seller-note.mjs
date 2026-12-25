// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * Seller notes — the seller's mutable listing text, and what "mutable" actually means here.
 *
 * ★★★ THE CENTRAL CLAIM IS ABOUT THE RESOLVER, NOT THE CHAIN. A seller can "overwrite" their note, but
 *   nothing is ever removed: every note they have published is still on chain, and the newest simply
 *   wins the scan. ⇒ That is worth a test rather than a comment, because a wallet that says "edit" while
 *   the previous text remains publicly readable is making a promise it cannot keep.
 *
 * ⚠⚠ AND THE ORDERING IS THE WHOLE MECHANISM. "Newest" here means unconfirmed first, then descending
 *   block height. Get that backwards and the storefront shows a buyer a note the seller replaced months
 *   ago, with nothing anywhere reporting an error.
 */
import { link } from './link.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { Signer, txidToWire, wireToTxid } from '../impl/js/signer.mjs'
import { Tx } from '../impl/js/transaction.mjs'
import { Script } from '../impl/js/script.mjs'
import { toHex, reversed } from '../impl/js/bytes.mjs'
import { sha256 } from '@noble/hashes/sha2.js'

const HERE = dirname(fileURLToPath(import.meta.url))
let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }

const tmp = mkdtempSync(join(tmpdir(), 'sn-'))
for (const m of ['sellerNote', 'bytes', 'tokenCodec']) {
  await link({ entryPoints: [join(HERE, '..', 'src', `${m}.js`)], outfile: join(tmp, `${m}.mjs`) })
}
const SN = await import(pathToFileURL(join(tmp, 'sellerNote.mjs')).href)
const BY = await import(pathToFileURL(join(tmp, 'bytes.mjs')).href)
const TC = await import(pathToFileURL(join(tmp, 'tokenCodec.mjs')).href)

const seller = Signer.fromSeed(new Uint8Array(64).fill(51))
const COLLECTION = 'ee'.repeat(31) + '07'

/**
 * ⚠ HEIGHTS ARE PART OF THE FIXTURE, not decoration. Each publish is given a height one higher than the
 *   last so "newest" is a real question the resolver has to answer, and `height:0` models the mempool.
 */
function net(owner, { unconfirmed = new Set() } = {}) {
  const sent = []
  let nextHeight = 800000
  return {
    sent,
    heights: new Map(),
    async getUtxos() { return [{ txId: 'cd'.repeat(31) + '01', outputIndex: 0, satoshis: 200000, script: '' }] },
    async broadcast(hex) {
      const id = Tx.parse(hex).txid()
      sent.push(hex)
      this.heights.set(id, unconfirmed.has(sent.length - 1) ? 0 : nextHeight++)
      return id
    },
    registerPendingTx() {},
    async getAddressHistory(a) {
      if (a !== owner) return []
      return sent.map(h => Tx.parse(h).txid()).filter(id => this.heights.get(id) !== 0)
        .map(id => ({ txId: id, blockHeight: this.heights.get(id) }))
    },
    async getRecentTxIdsForAddress(a) {
      if (a !== owner) return []
      return sent.map(h => Tx.parse(h).txid()).filter(id => this.heights.get(id) === 0)
    },
    async getSourceTransaction(id) {
      const h = sent.find(x => Tx.parse(x).txid() === id)
      if (h === undefined) throw new Error('not found')
      return Tx.parse(h)
    },
    async getUnspentByScriptHash(hash) {
      const txs = sent.map(h => Tx.parse(h))
      const spent = new Set(txs.flatMap(tx => tx.inputs.map(i => `${wireToTxid(i.txid)}:${i.vout}`)))
      return txs.flatMap(tx => tx.outputs.map((o, i) => ({ o, i, id: tx.txid() })))
        .filter(x => hashOf(x.o.script) === hash && !spent.has(`${x.id}:${x.i}`))
        .map(x => ({ txId: x.id, outputIndex: x.i, satoshis: x.o.value, script: '', height: this.heights.get(x.id) }))
    },
  }
}
const hashOf = (script) => toHex(reversed(sha256(Uint8Array.from(script))))

const NOTE = { text: 'Signed first pressing. Includes the lyric sheet.', heading: 'First pressing', tags: ['vinyl', 'signed'] }

// ── ★★★ the closed loop ─────────────────────────────────────────────────────────────────────────────
{
  const p = net(seller.address())
  const txId = await SN.publishSellerNote(p, seller, COLLECTION, NOTE)
  ok(typeof txId === 'string' && txId.length === 64, `a note is published (${txId.slice(0, 14)}…)`)

  const tx = Tx.parse(p.sent[0])
  const at = SN.noteKeyOf(toHex(seller.publicKey()), COLLECTION)
  ok(tx.outputs.length === 3, 'the note, its 1 sat and the change')
  ok(tx.outputs[0].value === 1, '★ the note output is 1 satoshi')
  ok(tx.outputs[1].value === 1 && toHex(tx.outputs[1].script) === toHex(at.script),
     "★★ the note's 1 sat, at the address anyone works out from the seller's key and the collection")
  ok(toHex(tx.outputs[2].script) === toHex(seller.lockingScript()), 'change returns to the seller')

  let verified = 0
  tx.inputs.forEach((inp, i) => {
    const sig = Script.fromBinary(inp.script).chunks[0]
    if (sig?.data && Signer.verifyInput(tx, i, seller.lockingScript(), 200000, seller.publicKey(), sig.data)) verified++
  })
  ok(verified === tx.inputs.length && verified > 0, `★★ every input verifies (${verified}/${tx.inputs.length})`)

  const got = await SN.resolveSellerNote(p, toHex(seller.publicKey()), COLLECTION)
  ok(got !== null, '★★★ and it reads back')
  ok(got.text === NOTE.text, 'the description survives')
  ok(got.heading === NOTE.heading, 'the heading survives')
  ok(JSON.stringify(got.tags) === JSON.stringify(NOTE.tags), 'the tags survive')
  ok(got.txId === txId, 'and it reports which transaction it came from')
}

// ── ★★★ "overwriting" a note, and what it does NOT do ───────────────────────────────────────────────
{
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'FIRST VERSION, later corrected' })
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'SECOND VERSION' })
  const got = await SN.resolveSellerNote(p, toHex(seller.publicKey()), COLLECTION)
  ok(got.text === 'SECOND VERSION', '★★★ the newest note wins the scan')

  // ⚠⚠ AND THE FIRST ONE IS STILL THERE, IN THE CLEAR. This is the test that stops the UI from calling
  //   this an edit: a buyer who looks at the seller's address reads both.
  const older = Buffer.from(p.sent[0], 'hex').toString('latin1')
  ok(older.includes('FIRST VERSION, later corrected'),
     '⚠⚠ …and the replaced note is STILL ON CHAIN, readable — "overwrite" is the resolver, not deletion')
  ok(p.sent.length === 2, '…because publishing a correction adds a transaction, it never removes one')
}

// ── ★★ the ordering, which is the whole mechanism ───────────────────────────────────────────────────
{
  // ⚠ the third publish is left UNCONFIRMED, and must still rank above two mined ones
  const p = net(seller.address(), { unconfirmed: new Set([2]) })
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'mined, older' })
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'mined, newer' })
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'still in the mempool' })
  const got = await SN.resolveSellerNote(p, toHex(seller.publicKey()), COLLECTION)
  ok(got.text === 'still in the mempool',
     '★★ an UNCONFIRMED note outranks mined ones — a seller sees their own edit immediately')

  const q = net(seller.address())
  await SN.publishSellerNote(q, seller, COLLECTION, { text: 'lower height' })
  await SN.publishSellerNote(q, seller, COLLECTION, { text: 'higher height' })
  ok((await SN.resolveSellerNote(q, toHex(seller.publicKey()), COLLECTION)).text === 'higher height',
     '★★ and among mined notes the HIGHER block height wins')
}

// ── ★ a note that rode in on someone else's transaction ─────────────────────────────────────────────
{
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, NOTE)
  const tx = Tx.parse(p.sent[0])
  const read = SN.readNoteFromTx(tx, COLLECTION)
  ok(read !== null && read.text === NOTE.text, '★ a note is readable straight off a transaction')
  ok(SN.readNoteFromTx(tx, 'aa'.repeat(32)) === null, '⛔ …but not when the collection does not match')
}

// ── ⛔ what is refused ───────────────────────────────────────────────────────────────────────────────
{
  const p = net(seller.address())
  const refuses = async (note, why) => {
    let msg = ''
    try { await SN.publishSellerNote(p, seller, COLLECTION, note) } catch (e) { msg = String(e.message) }
    ok(msg !== '', `⛔ ${why} (${msg.slice(0, 44)})`)
  }
  await refuses({ text: '   ' }, 'an empty note is refused')
  await refuses({ text: 'x'.repeat(SN.MAX_NOTE_BYTES + 1) }, 'a note over the cap is refused')
  await refuses({ text: 'ok', heading: 'h'.repeat(200) }, 'an oversized heading is refused')
  await refuses({ text: 'ok', tags: Array.from({ length: 40 }, (_, i) => `tag${i}`) }, 'oversized tags are refused')
  ok(SN.MAX_NOTE_BYTES === 3072, `★ the cap is ${SN.MAX_NOTE_BYTES} bytes, as deployed`)

  // ⚠ a note with NO text but a heading is valid — the emptiness check is about the whole record
  ok(typeof (await SN.publishSellerNote(p, seller, COLLECTION, { text: '', heading: 'Just a heading' })) === 'string',
     '★ a note with only a heading is accepted — "empty" means the whole record, not the description')
  ok(SN.noteHasContent({ text: '', tags: ['x'] }) === true, '★ …and noteHasContent agrees')
  ok(SN.noteHasContent({ text: '  ' }) === false, '⛔ …while whitespace alone is not content')
}

// ── ⛔ the wrong collection, and the wrong seller ────────────────────────────────────────────────────
{
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, NOTE)
  ok(await SN.resolveSellerNote(p, toHex(seller.publicKey()), 'bb'.repeat(32)) === null,
     '⛔ a note keyed to another collection is not returned')
  const stranger = Signer.fromSeed(new Uint8Array(64).fill(52))
  ok(await SN.resolveSellerNote(p, toHex(stranger.publicKey()), COLLECTION) === null,
     '⛔ and scanning a different seller finds nothing')
}

// ── ⚠⚠ the deployed inconsistency, pinned rather than fixed ──────────────────────────────────────────
// The ADDRESS is derived from a NORMALISED key, so an uncompressed one finds the right place to look.
// The RECORDS are then matched by RAW HEX, so that same uncompressed key matches nothing. ⇒ An
// uncompressed caller scans exactly the right address and comes back empty, with no error anywhere.
// ⛔ Not corrected here: normalising the comparison would change which records the application considers
//   its own, and this port's rule is that behaviour changes are decisions, not tidy-ups.
{
  const c = toHex(seller.publicKey(true)), u = toHex(seller.publicKey(false))
  ok(BY.addressFromPubHex(u) === seller.address(),
     '★★ an UNCOMPRESSED key gives the seller’s own address, because it is normalised first')
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, NOTE)
  ok(await SN.resolveSellerNote(p, c, COLLECTION) !== null, 'a compressed key finds the note')
  ok(await SN.resolveSellerNote(p, u, COLLECTION) === null,
     '⚠⚠ …and an UNCOMPRESSED one finds the right address but matches no record — deployed behaviour, pinned')
}

// ── ★★★ only a change writes: the note's 1 sat moves with each change ───────────────────────────────
{
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'first' })
  await SN.publishSellerNote(p, seller, COLLECTION, { text: 'second' })
  const [one, two] = p.sent.map(h => Tx.parse(h))
  const at = SN.noteKeyOf(toHex(seller.publicKey()), COLLECTION)
  ok(two.inputs.some(i => wireToTxid(i.txid) === one.txid() && i.vout === 1),
     "★★★ the second note spends the first's 1 sat: it moves, and only a change moves it")
  const held = await p.getUnspentByScriptHash(hashOf(at.script))
  ok(held.length === 1 && held[0].txId === two.txid(), `★★ …so its address holds one 1 sat, the newest note's (${held.length})`)
  ok(toHex(SN.noteSignerOf(seller, COLLECTION).publicKey()) === at.pubKeyHex, "★★ only the seller signs for it: their own key, tweaked for the collection")
  ok(toHex(SN.noteKeyOf(toHex(seller.publicKey(false)), COLLECTION).script) === toHex(at.script), '★ …and either form of their public key gives the same address')
}

// ── ★★★ one lookup, however many transactions follow the note ────────────────────────────────────────
{
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, NOTE)
  for (let i = 0; i < 40; i++) await SN.publishSellerNote(p, seller, (i + 16).toString(16).repeat(32), { text: `another collection ${i}` })
  ok((await SN.resolveSellerNote(p, toHex(seller.publicKey()), COLLECTION))?.text === NOTE.text,
     '★★★ a note with 40 of the seller\'s transactions after it is found at its 1 sat, in one lookup')
  const { getUnspentByScriptHash, ...historyOnly } = p
  ok(await SN.resolveSellerNote(historyOnly, toHex(seller.publicKey()), COLLECTION) === null,
     "⚠ …which the seller's 30 newest transactions alone would have missed")
}

// ── ⛔ a 1 sat anyone can send: a note at the seller's address is theirs only if they signed it ───────
{
  const p = net(seller.address())
  await SN.publishSellerNote(p, seller, COLLECTION, NOTE)
  const forger = Signer.fromSeed(new Uint8Array(64).fill(53))
  const at = SN.noteKeyOf(toHex(seller.publicKey()), COLLECTION)
  const fake = new Tx(1, [{ txid: txidToWire('ab'.repeat(32)), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }], [
    { value: 1, script: TC.buildNoteScript(toHex(seller.publicKey()), { collectionRef: COLLECTION, text: 'FORGED' }).toBinary() },
    { value: 1, script: at.script },
  ], 0)
  fake.inputs[0].script = forger.unlockP2PKH(fake, 0, forger.lockingScript(), 1000)
  p.sent.push(fake.hex())
  p.heights.set(fake.txid(), 999999)
  const got = await SN.resolveSellerNote(p, toHex(seller.publicKey()), COLLECTION)
  ok(got?.text === NOTE.text, `⛔★★ a newer note someone else sent there, naming the seller, is passed over: signed by neither their key nor its tweak (${got?.text})`)
}

// ── ★★★ a token's note: its holder's own, else the one it came from, else its author's ──────────────
// ⚠ A stand-in token: one output whose script names its holder, so the line is all this test is about.
{
  const [A, R, B] = [54, 55, 56].map(n => Signer.fromSeed(new Uint8Array(64).fill(n)))
  const tokenScript = (k) => Uint8Array.from([0x51, 0x75, 0x21, ...k.publicKey(), 0xac])
  const holders = new Map([A, R, B].map(k => [toHex(tokenScript(k)), toHex(k.publicKey())]))
  const holderOf = (script) => (script == null ? null : holders.get(toHex(script)) ?? null)
  const p = net(A.address())
  const step = (prev, outputs) => {
    const tx = new Tx(2, [{ txid: txidToWire(prev), vout: 0, script: new Uint8Array(0), sequence: 0xffffffff }], outputs, 0)
    p.sent.push(tx.hex())
    return tx
  }
  const mint = step('cd'.repeat(32), [{ value: 1, script: tokenScript(A) }])
  const toR = step(mint.txid(), [{ value: 1, script: tokenScript(R) }])
  const copy = step(toR.txid(), [{ value: 1, script: tokenScript(R) }, { value: 1, script: tokenScript(B) }])
  const noteOf = (tx) => SN.tokenNote(p, COLLECTION, { txId: tx.txid(), outputIndex: 1, lockBytes: tokenScript(B) }, { holderOf, author: toHex(A.publicKey()) })
  ok(await noteOf(copy) === null, 'no one has written a note: none')
  await SN.publishSellerNote(p, A, COLLECTION, { text: "the author's" })
  ok((await noteOf(copy))?.text === "the author's", "★★ a copy two holders from its author shows the author's note")
  const older = step(toR.txid(), [{ value: 1, script: tokenScript(R) }, { value: 1, script: tokenScript(B) },
    { value: 1, script: TC.buildNoteScript(toHex(B.publicKey()), { collectionRef: COLLECTION, text: 'copied in by an older wallet' }).toBinary() }])
  ok((await noteOf(older))?.text === 'copied in by an older wallet', "★ a note an older wallet copied into the sale is still read, before the author's")
  await SN.publishSellerNote(p, R, COLLECTION, { text: "the reseller's" })
  ok((await noteOf(copy))?.text === "the reseller's", "★★★ the reseller's note overrides the author's on the copy they sold")
  await SN.publishSellerNote(p, B, COLLECTION, { text: "the holder's own" })
  ok((await noteOf(copy))?.text === "the holder's own", "★★ …and the holder's own note comes first")
}

rmSync(tmp, { recursive: true, force: true })
console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [seller notes · newest wins, and nothing is deleted]`)
process.exit(fail === 0 ? 0 : 1)
