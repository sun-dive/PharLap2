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
export async function buildFoenxyzSpendTx(opts): Promise<{ tx, txId, tokenVouts, changeVout, fee }>
```

A spend of a token: `spend`, its name; `token`, `{ txId, outputIndex, satoshis, lockBytes }`; `key`, the wallet's,
which pays and, for a signed spend, signs; `funding`, its coins; and as the spend needs them `newHolderPubKey` (a
replicate's or a buy's new holder, the wallet's own unless given; a transfer's, always given), `lockTime`, `header`,
`newPrice`, `newFee`, `newReward`. A transfer adds the wallet's 1-sat notice to the new holder at output 1, as Phar Lap
2's BRC-226 transfer does; with `noticeSats` the notice carries that many (a bird's gift link rides on it), the covenant
taking it as one of the spender's own outputs. `changeAddress`, when given, takes the change in place of `key`; with
`change: false` there is none, what is left after the fee going to the miner. `tokenVouts` are the outputs holding a
token; `fee` is what the built size costs at the rate (`applyFee`'s), the least its coins must leave.

★★ No spend carries a cover note ([sellerNote.md](sellerNote.md)): a note is written once, by its writer's own
  transaction, and read from where its 1 satoshi sits.

## sendFromWallet

```ts
async function sendFromWallet(provider, params, build, spent = []): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A transaction sent from the wallet, as `replicateEdition` sends a BRC-226 replication: its coins picked from
`getSafeUtxos` (never a 1-sat coin) by building it (`fundByBuilding`), with change and then without, a coin added
only when it is short; `confirmSpend` asked with what leaves the wallet, and nothing sent if it says no
(`SPEND_CANCELLED`); then broadcast, and what it spent (`spent`, and the coins) recorded, its change as the wallet's
next coin (`registerPendingTx`).

## spendFoenxyz

```ts
export async function spendFoenxyz(provider, key, params): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A spend sent from the wallet (`sendFromWallet`), its coins covering whatever it pays out, as built: a replica's fee,
reward and bond, a buy's price, a transfer's notice (1 sat, or `noticeSats`), a burst's one sat more for its egg's
bond; the token it spends recorded as spent.

## paidBeyond

```ts
const paidBeyond = (r, first: number) => number
```

What a built spend pays out from output `first` on, its change left out: what a link pays beyond its token's own bond.

## standInCoin

```ts
const standInCoin = (token) => FundingInput[]
```

One stand-in coin of `STAND_IN_SATS`, for building a spend only to measure its fee.

## hatchSats

```ts
async function hatchSats(egg, feePerKb?: number): Promise<number>
```

A hatch's own fee, with no change output: measured by building one with a stand-in key, an 80-byte header and the egg's
laying time. Every egg of a family has a script of one size, so any of its eggs measures every hatch.

## foenxyzGiftSats

```ts
export async function foenxyzGiftSats(token: { txId, outputIndex, satoshis, lockBytes }, opts?: { feePerKb? }): Promise<number>
```

What one gift link holds, exactly, measured by building its claim with stand-in keys: for an egg, the replica's bond,
fee and reward, the claim's own fee and the hatch's own fee (`hatchSats`), so the claim's change is the hatch's fee and
the hatch leaves nothing; for a phoenix, the claim's 1-sat notice and its own fee, with no change. ★★ No margin, his words:
*"We should reduce it to only what is really needed."* Measured on the genesis family at 101 sat/KB: an egg's link 635
sats (2.22 held 812), a phoenix's 266 (2.22: 405).

## claimFoenxyzGift

```ts
export async function claimFoenxyzGift(provider, recipientKey, params: { giftWif, token, feePerKb?, latest?: () => Promise<token> }): Promise<{ tx, txId, tokenVouts, changeVout, tokenVout }>
```

A gift link claimed, paid by the link's own coins alone (found by its key's script), as `claimGiftEdition` claims a
collection's: an egg is replicated, its copy (output 1) the recipient's; a phoenix, held by the link's key, is
transferred to the recipient. Built with change, then without (`firstThatPays`): an egg's link holds its claim and its
hatch exactly, so the change is the hatch's fee; a phoenix's holds its claim exactly, so there is none. The change is the
recipient's, recorded as the wallet's next coin. A link with no coins left says it has been claimed. Its giver takes a
bird back the same way, as its own recipient. No claim carries a note.

With `latest`, the token is read just before the claim is built, not taken from `token`, and a claim that another got
in ahead of is built again on the token's new output (`sendRebuilding`): many links from one egg can be claimed at
once. The link's coins are read again each time, so a link claimed meanwhile says so: first to claim wins.

## buildFoenxyzMintTx

```ts
export async function buildFoenxyzMintTx(opts): Promise<{ tx, txId, tokenVouts, changeVout }>
```

A first token: `state` written whole at output 0, holding `satoshis` (1 unless given), paid by the coins given; with
`change: false`, no change output. The wallet offers no mint; the tests make their first tokens with it.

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

## foenxyzHolderOf

```ts
export const foenxyzHolderOf = (script) => string | null
```

The holder of a foenxyz token from its script, lower-case hex, or null for a script that is not one: what `tokenNote`
reads along a token's line.

## scanIncomingFoenxyz

```ts
export async function scanIncomingFoenxyz(provider, pubKeyHex: string, cache?: { scripts, sinceHeight }, extraTxIds = []): Promise<{ txId, outputIndex, lockHex, satoshis, sellerNote?, height? }[]>
```

The foenxyz tokens this wallet holds, found as Phar Lap 2 finds its BRC-226 editions (`scanIncomingEditions`): every
transaction in its history is read, each output that is a token held by this wallet's key is noted, and each noted
script asked for where it is unspent. A token's state is in its script, so a script names one state; twins, which
share one, are each found. One the history shows spent is left out, even where an index still lists it. With `cache` (a check since
the last), only transactions above `sinceHeight` are read, and the scripts already held are asked for again. Each token
comes with the cover note it shows (`sellerNote`, from `tokenNote`): its holder's, else its giver's, else its family
owner's, each read where that writer's note sits.

