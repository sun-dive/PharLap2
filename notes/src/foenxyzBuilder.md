# src/foenxyzBuilder.js

foenxyz's spends, beta 8 of their covenant, built as Phar Lap 2 builds a BRC-226 replication (`buildReplicateTx`,
`editionBuilder.js`): the token's input first, then the wallet's coins; the covenant's outputs, the spender's own after
them, the change last; the unlock sized for the fee; the frame's digest fitted; the unlock made over the final
transaction; the coins signed last. The token in each output is the one spent, copied, its changed fields written in
place (`withFoenxyzFields`); only the first egg is written whole (`foenxyzScript`). Transactions are version 2, as
every covenant spend here is (Chronicle's rules).

The frame Bitcoin BASIC writes from 1.4 beta on signs only a digest that fits (`foenxyzDigestFits`), so before the
unlock is made, the first coin's nSequence is counted down from ffffffff until the covenant's digest fits. The fee is
set first, since the outputs are in the digest, and the coins are signed after, since their sequence is too.

The builder writes what each spend writes and leaves every rule to the covenant: a lock time too early, a fee of 0 at
a burst, a price below 0 are built and refused by the covenant when judged. It refuses only what it cannot write: a
token that is not one, a spend of the other phase (whose fields the token does not have), a payment of 0 sats, a
header that is not 80 bytes, an input the spend needs and was not given.

`test/foenxyz-builder.mjs` holds it to the compiler (its unlocks and its frame's rule, from `test/foenxyz-vectors.json`)
and has jetmora's SV interpreter judge every spend: the covenant test's spends, each forbidden one refused, and one
life in order.

## FOENXYZ_SPEND

```ts
export const FOENXYZ_SPEND = { replicate: 1, transfer: 2, hatch: 3, burn: 4, price: 5, buy: 6, advance: 7, burst: 8 }
```

The spend numbers the covenant reads from its first input.

## scriptNumber

```ts
function scriptNumber(n: number, name: string): number[]
```

A number as Script writes it, its shortest form: little-endian, the top bit of the last byte the sign; 0 is no bytes.

## push

```ts
function push(data: ArrayLike<number>): number[]
```

A push of any length, as the compiler writes one: OP_0 for none, then a direct push, PUSHDATA1, PUSHDATA2, PUSHDATA4.
A byte from 1 to 16 is a direct push, not OP_1 to OP_16, so the unlock is the compiler's byte for byte.

## foenxyzUnlock

```ts
export function foenxyzUnlock({ sig, inputs, spenderOutputs, preimage }): Uint8Array
```

A spend's unlocking script, bottom first, as the compiler's covenantUnlock writes it: the signature (empty for a
replicate or a buy, which anyone may make), each input in the covenant's order (`FOENXYZ_INPUTS`, `foenxyz.js`), the
spender's outputs serialized, the preimage.

## foenxyzDigestFits

```ts
export const foenxyzDigestFits = (digest: Uint8Array): boolean =>
```

Whether the frame signs a spend whose digest (HASH256 of its preimage) is this: its first byte 01 to 7f, or 00 before
one from 80, and its last 00 to 7e. The frame writes the signature's s from the digest's own bytes, and DER takes only
these.

## fitFoenxyzDigest

```ts
export function fitFoenxyzDigest(tx: Tx, lockBytes: Uint8Array, satoshis: number): number
```

Counts the first coin's nSequence down from ffffffff until the token input's digest fits; returns the tries, about
four on average. A sequence that high has BIP 68's disable bit set, so no relative lock time is made.

## unlockFoenxyzSpend

```ts
export function unlockFoenxyzSpend(tx: Tx, { lockBytes, satoshis, inputs, covenantOutputs, signer, forSizing }): Uint8Array
```

The token input's unlock over the transaction as it stands: the preimage (SIGHASH_ALL | FORKID), the holder's
signature when the spend is signed (73 zero bytes when sizing, the longest a signature runs), and the outputs after the
covenant's own as the spender's.

## hatchTraits

```ts
export function hatchTraits(traits: Uint8Array, header: Uint8Array): Uint8Array
```

The phoenix's traits from its egg's and its block's header, as the covenant works them out: SHA-256 of the block's hash,
the high halves of its first 20 bytes then their low halves for the first 40 traits, and its 21st byte's high half then
its low half for the two spare; below 5 a step down, from 11 a step up, none between; never below 0 or above 126.

## payTo

```ts
function payTo(value: number, pub: Uint8Array): { value: number; script: Uint8Array }
```

An output paying a key's address, as the covenant's PAY writes it. Refuses a payment below 1 sat, which the network
would refuse.

## SPENDS

```ts
const SPENDS: Record<string, { phase, signed, notBefore, inputs, outputs }>
```

Each spend as the covenant states it: the phase it spends (none for a transfer, which spends either), whether the
holder signs, whether it waits for a lock time (its token's input then not final, the transaction locked to the time),
the inputs it pushes, and the outputs it writes from the token's own fields. A token output holds the token's own
sats, but for the burst's egg, which holds its generation: one sat more than its phoenix.

## buildFoenxyzSpendTx

```ts
export async function buildFoenxyzSpendTx(opts): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A spend of a token: `spend`, its name; `token`, `{ txId, outputIndex, satoshis, lockBytes }`; `key`, the wallet's,
which pays and, for a signed spend, signs; `funding`, its coins; and as the spend needs them `newHolderPubKey` (a
replicate's or a buy's new holder, the wallet's own unless given; a transfer's, always given), `lockTime`, `header`,
`newPrice`, `newFee`, `newReward`. A transfer adds the wallet's 1-sat notice to the new holder at output 1, as Phar Lap
2's BRC-226 transfer does; with `noticeSats` the notice carries that many (a bird's gift link rides on it), the covenant
taking it as one of the spender's own outputs. `changeAddress`, when given, takes the change in place of `key`. With `note` (a cover note with content), a transfer or a replica carries it next, as a BRC-226
transfer or replica does: a 1-sat note record naming `FOENXYZ_COLLECTION`, its author the new holder; the covenant takes
it as one of the spender's own outputs. `tokenVouts` are the outputs holding a token.

## SPEND_BYTES

```ts
const SPEND_BYTES = 4000
```

The most a spend is expected to take, a replication with one coin being about 3,700 bytes: the fee the coins are
picked to cover before the spend is built and its real fee set.

## sendFromWallet

```ts
async function sendFromWallet(provider, params, pays: number, build, spent = []): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A transaction sent from the wallet, as `replicateEdition` sends a BRC-226 replication: its coins picked from
`getSafeUtxos` (never a 1-sat coin) to cover `pays`, the fee for `SPEND_BYTES` and 1,000 sats to spare; the
transaction built from them (`build`); `confirmSpend` asked with what leaves the wallet, and nothing sent if it says no
(`SPEND_CANCELLED`); then broadcast, and what it spent (`spent`, and the coins) recorded, its change as the wallet's
next coin (`registerPendingTx`).

## spendFoenxyz

```ts
export async function spendFoenxyz(provider, key, params): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A spend sent from the wallet (`sendFromWallet`), paying out what it pays: a replica's fee, reward and bond, a buy's
price, a transfer's notice (1 sat, or `noticeSats`), a burst's one sat more for its egg's bond, and a carried cover
note's 1 sat; the token it spends recorded as spent.

## foenxyzGiftSats

```ts
export function foenxyzGiftSats(s: FoenxyzState, bond: number, feePerKb = DEFAULT_FEE_PER_KB): number
```

What one gift link holds, fixed, as Phar Lap 2 funds a collection's gift links: for an egg, a replica's fee, reward and
bond, a cover note's 1 sat, and the fees of two spends (`SPEND_BYTES` each), enough to claim a copy and hatch it; for a
phoenix, the claim's 1-sat notice and one spend's fee. Measured on real spends (test 10): an egg's claim and hatch cost
639 sats of the 808 held for them.

## claimFoenxyzGift

```ts
export async function claimFoenxyzGift(provider, recipientKey, params: { giftWif, token, note?, feePerKb?, latest?: () => Promise<token> }): Promise<{ tx, txId, tokenVouts, changeVout, tokenVout }>
```

A gift link claimed, paid by the link's own coins alone (found by its key's script), as `claimGiftEdition` claims a
collection's: an egg is replicated, its copy (output 1) the recipient's; a phoenix, held by the link's key, is
transferred to the recipient. The change is the recipient's, recorded as the wallet's next coin. A link with no coins
left says it has been claimed. Its giver takes a bird back the same way, as its own recipient.

With `latest`, the token is read just before the claim is built, not taken from `token`, and a claim that another got
in ahead of is built again on the token's new output (`sendRebuilding`): many links from one egg can be claimed at
once. The link's coins are read again each time, so a link claimed meanwhile says so: first to claim wins.

## buildFoenxyzMintTx

```ts
export async function buildFoenxyzMintTx(opts): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A first token: `state` written whole at output 0, holding `satoshis` (1 unless given), paid by the coins given. The
wallet offers no mint; the tests make their first tokens with it.

## buildFoenxyzGenesisTx

```ts
export async function buildFoenxyzGenesisTx(opts): Promise<{ tx, tx2Id, tokenVouts, changeVout, changeSats }>
```

The genesis egg as a BRC-226 collection's second transaction (`createCollection`'s `genesisTx`): `buildFoenxyzMintTx`
with `opts.state`, paid by the first transaction's change, the egg holding `outputSats`; its result in
`buildGenesisTx`'s shape.

## scriptHashOf

```ts
export const scriptHashOf = (lockBytes: Uint8Array): string =>
```

A script's hash as WhatsOnChain indexes it: SHA-256, its bytes reversed, in hex.

## scanIncomingFoenxyz

```ts
export async function scanIncomingFoenxyz(provider, pubKeyHex: string, cache?: { scripts, sinceHeight }, extraTxIds = []): Promise<{ txId, outputIndex, lockHex, satoshis, sellerNote?, height? }[]>
```

The foenxyz tokens this wallet holds, found as Phar Lap 2 finds its BRC-226 editions (`scanIncomingEditions`): every
transaction in its history is read, each output that is a token held by this wallet's key is noted, and each noted
script asked for where it is unspent. A token's state is in its script, so a script names one state; twins, which
share one, are each found. One the history shows spent is left out, even where an index still lists it. With `cache` (a check since
the last), only transactions above `sinceHeight` are read, and the scripts already held are asked for again. A cover
note carried in a token's transaction comes with it (`sellerNote`), as with an edition.
