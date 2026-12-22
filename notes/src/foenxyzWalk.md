# src/foenxyzWalk.js

Proves a foenxyz egg or phoenix genuine by simplified payment verification, as the white paper describes it: an
unforged history, back from its outpoint, input by input, to the very first egg. Each step must be a spend that puts a
token where the covenant puts one, and each hatch's header must be its egg's own block (or a block lost beside it).
Every transaction's Merkle proof must reach its block's root.

Nothing between is taken on trust. Each transaction read must hash to its id, so its Merkle proof proves what was read.
Anyone can write an output with the token's script, so no index is trusted: the walk is what tells a token from a copy.
Its answers come from whatever it is given (`deps`), so any block explorer or node can supply them. What it does take
from them is which block is at each height (`getHeader`) and which block holds an egg's birth (`getBlockOf`).

`test/foenxyz-walk.mjs` replays a walk run once on mainnet and builds each cheat from those real transactions. The
recording is `test/foenxyz-walk-vectors.json` (local), made by `tools/gen-foenxyz-walk-vectors.mjs`.

## FOENXYZ_GENESIS

```ts
export const FOENXYZ_GENESIS = 'c5a2785d…d29735:0'
```

The first egg's outpoint, where every walk ends: the genesis egg, minted by the sun-dive wallet (design doc §4) as a
BRC-226 collection's second transaction, its collection `96926d1b…05d65f` (the template, the file, the storefront); an
egg of generation 1 whose replicas each pay 1 sat to its owner and 1 sat to their holder.

## FOENXYZ_COLLECTION

```ts
export const FOENXYZ_COLLECTION = '96926d1b…05d65f'
```

The genesis egg's collection, every egg's and phoenix's: the cover notes of eggs name it, as a BRC-226 copy's name its
own collection.

## TOKEN_OUTPUTS

```ts
const TOKEN_OUTPUTS: Record<number, number[]>
```

Where each spend puts a token:

| Spend | Token outputs |
|---|---|
| replicate (1) | 0 and 1 |
| transfer, hatch, price, buy, advance, burst | 0 |
| burn (4) | none |

The spender's own outputs are free, so the token's script anywhere else is not a token. `SPEND_NAME` names each spend
in a reason.

## pushedNumber

```ts
function pushedNumber(chunk): number | null
```

The number a chunk pushes: opcodes 0, -1 and 1 to 16, or a script number's bytes (little-endian, the top bit its sign).

## tokenOutputsOf

```ts
export function tokenOutputsOf(tx, txid: string, vout: number): number[]
```

Where the transaction's spend of `txid:vout` puts tokens, by the spend in that input's unlock (`TOKEN_OUTPUTS`); none
when it does not spend that outpoint, or spends it without the covenant's unlock. Its first is the token's own
continuation: a replication's egg back, at output 0.

## targetOf

```ts
export function targetOf(header: Uint8Array): bigint
```

A header's target, from its bits: the low 23 bits shifted by the size byte.

## hasWork

```ts
export const hasWork = (header: Uint8Array): boolean
```

The header's hash, read as a number, is at most its target.

## hatchHeaderFault

```ts
async function hatchHeaderFault(header: Uint8Array, egg, deps): Promise<string | null>
```

Why a hatch's header fails, or null when it passes. The egg's block is the block of `born`, or of the transaction the
egg sits in if it never moved. The header passes when it is that block's. Any other header passes only as a block
lost in a reorg would:

- it builds on the same block the egg's block builds on;
- it carries real work;
- its target is within 2 times the egg's block's.

So no other real block passes, and a hatcher cannot pick the block with the best dice.

## walkFoenxyz

```ts
export async function walkFoenxyz(outpoint: string, deps, { genesis = FOENXYZ_GENESIS, script = null, known = null } = {}):
  Promise<{ result: 'proved' | 'waiting' | 'not proved'; steps: number; waiting?: number; reason?: string;
    proved: [outpoint: string, steps: number, script: string][] }>
```

With `script`, the token shown (its script, in hex) must be the one at the outpoint on chain.

Verified once, kept. With `known` (`has(outpoint)`, `get(outpoint)` → its steps back to the first egg, already
proved), a walk stops at a known outpoint: nothing below it is read again. It gives back `proved`: every outpoint it
proved on the way, with its steps and the script it proved, for the caller to keep. A walk waiting for a block still
gives back what below it is proved.

`deps`:

| Call | Answer |
|---|---|
| `getTx(txid)` | the transaction; it must hash to `txid` |
| `getProof(txid)` | `{ txId, blockHeight, merkleRoot, path }`, or null when not yet in a block |
| `getHeader(height)` | `{ merkleRoot }` |
| `getBlockOf(txid)` | `{ blockHeight, blockHash }`, or null |
| `getHeaderBytes(blockHash)` | the block's 80 bytes |

Each step:

1. reads the transaction, checks it hashes to its id, and checks its output is a foenxyz token;
2. takes each input that could spend a token: an unlock of the covenant's pushes or more (`FOENXYZ_UNLOCK_PUSHES`),
   whose output is a token;
3. reads the spend from that input's unlock, and for a hatch its header, each where the covenant's input line puts it
   (`foenxyzUnlockPush`);
4. checks the output is where that spend puts a token, and for a hatch, its header (`hatchHeaderFault`);
5. walks that input back the same way, and stops at the first one proved.

The covenant does not fix which input a token is spent from. So a copy of a token spent beside it in the same
transaction is tried too, and cannot hide the real one: the step is proved if any of its token inputs is.

Once a step's history holds back to the genesis outpoint, its own Merkle proof is checked. It must be that
transaction's own, its path must reach its root, and the root must be its block's. A transaction not yet in a block
makes the result "waiting", never "not proved". So the proofs are checked from the first egg forward.

`steps` counts the spends from the first egg, and a reason names the first thing that fails. A history longer than
100,000 steps is not followed.
