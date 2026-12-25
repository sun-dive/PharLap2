# src/sellerNote.js

PHAR LAP seller-note: a writer's MUTABLE note for a collection (a listing heading and description, tags,
redemption information, an optional buyer bonus). PLAN.md Step 2 (D3): the note lives OUTSIDE the frozen
covenants, so whoever writes it can change it freely; their latest note wins.

★★★ A NOTE IS WRITTEN ONCE, WHEN IT IS MADE OR CHANGED. No transfer, sale, replica or gift claim carries it.
  His words: *"The note content was never supposed to travel with the transaction."* · *"Only changes to a
  note should be written to chain."*

  WRITE    the writer's own transaction: the note's output (locked to the writer's key, keyed to the
           collection), the note's 1 satoshi at the writer's NOTE ADDRESS for that collection, and change.
           A change spends the previous note's 1 satoshi, so it moves: one sits at the address, the newest.
  READ     the writer's latest note, from where their note's 1 satoshi sits now: one lookup, however many
           transactions they have made since. Its transaction proves itself by its Merkle path.
  A TOKEN  shows its holder's own note, else the note of whoever passed it on, else its author's. A reseller's
           note overrides the author's on the copies they sell, his words: *"a holder's replicated token
           (resale) can carry their own note, overriding the author's note."*

Anyone can work out a writer's note address from the writer's public key and the collection: the BIP-32 child
of that key at index 0, its chain code the SHA-256 of `NOTE_CHAIN` and the collection's txid, derived by
`impl/js/bip32.mjs`. Only the writer can sign for it.

⚠⚠ "MUTABLE" IS A PROPERTY OF THE RESOLVER, NOT OF THE CHAIN. Nothing is ever overwritten: every note a writer
  has published is still there, and the reader returns the newest. ⇒ A writer who publishes a correction has
  not removed the original; the wallet must never imply otherwise.

⚠ Notes written before note addresses (2.22 and earlier) are still read: a writer's own from their 30 newest
  transactions, and the copies older wallets wrote into sales from the token's own transactions.

## MAX_NOTE_BYTES

```ts
export const MAX_NOTE_BYTES = 3072
```

Cap the note so it stays cheap to write. Raised 280→560 (2026-06-26), 560→2048 (2026-07-05), then 2048→3072
(2026-07-08) to fit a full listing "story" + terms with room to spare; the full text is on chain and
search-engine-indexable even when the UI truncates the visible portion. (Pre-written notes are kept ≤2 KB so the
seller has ~1 KB of room to edit before hitting the cap.)

## MAX_HISTORY_SCAN

```ts
const MAX_HISTORY_SCAN = 30
```

How far back a writer's history is scanned for a note written before note addresses.

## MAX_LINE_HOPS

```ts
export const MAX_LINE_HOPS = 30
```

How far back a token's own transactions are walked to find who passed it on. The walk steps back only where the
token continued from its spent input, so a copy stops at the transaction that made it, its seller found there; the
seller's other sales are never walked. ⚠ A holder's own spends are walked through (a phoenix's growths, an egg's
replications by its holder), so a token spent more than 30 times since it came to its holder shows its author's
note.

## NOTE_CHAIN

```ts
const NOTE_CHAIN = 'phar lap note'
```

The words in every note address's chain code, with the collection's txid. ⛔ Changing them moves every note address.

## utf8Len

```ts
function utf8Len(s: string): number
```

## SellerNote

```ts
export interface SellerNote {
  text: string
  /** Seller-authored listing heading (updatable; distinct from the immutable collection title). */
  heading?: string
  /** Category tags (slug-like, no leading '#'). */
  tags?: string[]
  bonusKind?: BonusKind
  bonusValue?: string
}
```

A resolved seller note: a listing heading + description (text) + tags + optional buyer bonus.

## MAX_HEADING_BYTES

```ts
const MAX_HEADING_BYTES = 120
```

Bound the heading / joined tags so a note stays small.

## noteHasContent

```ts
export function noteHasContent(n: SellerNote): boolean
```

True if a note carries anything worth recording (description, heading, tags, or a bonus).

## noteKeyOf

```ts
export function noteKeyOf(writerPubKeyHex: string, collectionId: string): { pubKeyHex: string, script: Uint8Array }
```

A writer's note address for a collection: the BIP-32 child's public key, and the P2PKH script its 1 satoshi sits
under. Either form of the writer's key, compressed or not, gives the same address.

## noteSignerOf

```ts
export function noteSignerOf(key: Signer, collectionId: string): Signer
```

The key that signs for the writer's note address: their own key, tweaked for the collection.

⚠ A BIP-32 child's private key and its parent's public key give the parent's private key, so this key is as
  secret as the wallet's own. It signs inside the wallet and is never shown or exported.

## heldAt

```ts
async function heldAt(provider: WalletProvider, script: Uint8Array): Promise<Utxo[]>
```

The unspent outputs at a script, or none when the lookup fails.

## publishSellerNote

```ts
export async function publishSellerNote(
  provider: WalletProvider, key: Signer, collectionId: string, note: SellerNote,
): Promise<string>
```

Publish (or change) the writer's note for a collection, with an optional bonus. Returns the note's transaction id.

At `const moving = await heldAt(provider, noteKey.script)`:

★★ The note's 1 satoshi moves: every output at the writer's note address is spent into the new note, so the address
  holds one, the newest note's. Anything else someone sent there is the writer's to spend, and goes to the change.

At `tx.outputs.push({ value: PHARLAP_OUTPUT_SATS, script: noteScript })`:

The note's content, in the same PushDrop record as before note addresses, so a reader of an older note reads this one too.

At `moving.forEach((m, i) => { tx.inputs[i].script = noteSigner.unlockP2PKH(tx, i, noteKey.script, m.satoshis) })`:

Each 1 satoshi it moves is signed by the note address's key; the funding by the writer's.

⚠ The deployed version also fetched each funding input's SOURCE TRANSACTION, because the removed library's unlocking
  template needed the parent to find the amount. We sign BIP-143, which commits the amount directly, so the parent is
  never needed: one network round trip per input, gone.

## readNoteFromTx

```ts
export function readNoteFromTx(tx: Tx, collectionId: string): SellerNote | null
```

The note a transaction carries for a collection, if any: a note's own transaction, or a copy an older wallet wrote
into a sale (2.22 and earlier copied the note into every transfer and replica).

## noteByIn

```ts
function noteByIn(tx: Tx, writerPubKeyHex: string, collectionId: string): SellerNote | null
```

The note a writer wrote in a transaction for a collection.

At `if (n && n.authorPubKeyHex.toLowerCase() === writer && n.fields.collectionRef.toLowerCase() === want) return fieldsOf(n)`:

⚠⚠ MATCHED BY RAW HEX, WHICH IS NOT WHAT THE NOTE ADDRESS IS DERIVED FROM. The same inconsistency is pinned in
  `broadcast.js`: an uncompressed caller finds exactly the right address and then matches no record. ⛔ Preserved rather
  than fixed: normalising this would change which records the application considers its own, and that is a decision,
  not a tidy-up.

## signedByOneOf

```ts
function signedByOneOf(tx: Tx, pubKeys: Set<string>): boolean
```

True if one of the transaction's inputs is signed by one of these keys: the last push of its unlock, the key the network
checked its signature against.

★★ Anyone can send 1 satoshi to a writer's note address, with a note naming the writer. A note there is the writer's only
  if its transaction spends something of theirs: their own coins, or the note's previous 1 satoshi.

## resolveNoteAt

```ts
export async function resolveNoteAt(
  provider: WalletProvider, writerPubKeyHex: string, collectionId: string,
): Promise<(SellerNote & { txId: string }) | null>
```

The writer's latest note, from where its 1 satoshi sits: newest first (unconfirmed, then descending block height), the
first one the writer signed.

## scanHistoryForNote

```ts
async function scanHistoryForNote(
  provider: WalletProvider, sellerPubKeyHex: string, collectionId: string,
): Promise<(SellerNote & { txId: string }) | null>
```

A note written before note addresses: the newest in the writer's 30 newest transactions.

At `const sellerAddress = addressFromPubHex(sellerPubKeyHex)`:

⚠ NORMALISED: an uncompressed key must resolve to the COMPRESSED key's address, or the scan looks somewhere the seller
  has never posted and finds nothing: a silent empty result, not an error.

At `const heightByTx = new Map()`:

Candidates: confirmed history (with heights) UNIONed with mempool-aware txids (a just-published note's change output
surfaces here before `/history` indexes it). Unconfirmed → height 0 → ranked newest.

At `const ordered = [...heightByTx.entries()]`:

Newest first: unconfirmed (height 0 → +inf), then descending block height.

## resolveSellerNote

```ts
export async function resolveSellerNote(
  provider: WalletProvider, sellerPubKeyHex: string, collectionId: string,
): Promise<(SellerNote & { txId: string }) | null>
```

The writer's latest note for a collection: at their note address, else in their 30 newest transactions (a note written
before note addresses).

## tokenNote

```ts
export async function tokenNote(
  provider: WalletProvider, collectionId: string, token: { txId: string, outputIndex: number, lockBytes: Uint8Array },
  opts: { holderOf: (script) => string | null, author?: string | null, cache?: Map<string, Promise> },
): Promise<(SellerNote & { txId: string, writer: string }) | null>
```

The note a token shows: its holder's own, else the nearest holder back who passed it on, else its author's, each read at
that writer's note address. `holderOf` reads a token's holder from its script (`editionHolderOf`, `foenxyzHolderOf`);
`cache` shares the lookups across one scan of many tokens.

At `if (at !== 0) break`:

A token born in this transaction (a copy, at an output past the first): its seller, the holder of the input it was copied
from, is the last passer. ★ The walk never follows the seller's own token back through their other sales.

At `if (w === thenCopy && copiedIn != null) {`:

⚠ A copy an older wallet wrote into the sale that brought the token to its holder, or into the token's own transaction
  when no one passed it on: read after that passer's note address, before the author's.
