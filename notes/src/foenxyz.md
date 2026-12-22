# src/foenxyz.js

foenxyz eggs and birds, beta 8 of their covenant: one script with a phase field, 1 an egg and 2 a phoenix, its state
in ten fields pushed at the front of the script, each at its own fixed width, and after them the same 854 bytes of
code for every token. A token's fees are not fixed (a bird's holder sets its eggs' fees at the burst, and a bird's
price at will), but they are fields, not code, so the code stays the same; a BRC-226 edition's fees are written into
its code, which is why its code varies. Tokens are handled as Phar Lap 2 handles BRC-226's: a spend's token is the
token spent, copied, its changed fields written in their places (withFoenxyzFields, as swapEditionOwner), and only
the first egg is written whole (foenxyzScript). Written in Bitcoin BASIC 1.5 beta and compiled by it; the source and the game's design are kept
with the game, and the compiled code is shipped here. `test/foenxyz.mjs` holds this file to the compiler's output:
`test/foenxyz-vectors.json`, made by `tools/gen-foenxyz-vectors.mjs` from the covenant's own source, gives 30 states
and the script the compiler writes for each, and this file must build every one byte for byte and read every field
back.

A beta is not the final covenant: the final one never changes, so it follows betas and their tests.

## CODE

```ts
const CODE: Uint8Array
```

Beta 8's code, the 854 bytes after its fields. Its SHA-256 is recorded in the vectors and checked by the test.

## SLOTS

```ts
const SLOTS: [name: string, width: number, kind: 'bytes' | 'number'][]
```

The covenant's fields, in the order its DIM line declares them, each with its width in bytes. Each is pushed with a
push opcode equal to its width, so the fields take 175 bytes and the code starts at byte 175. `traits` is 42 bytes: 40,
and two spare whose meaning is yet to be chosen.

## SHARED

```ts
const SHARED: Record<string, [eggName: string, phoenixName: string]>
```

Three slots are each shared by a field only an egg uses and one only a phoenix uses: laid and hatched, the owner's
fee and the price, the holder's reward and the last advance's lock time. The phase says which.

## SLOT_OF

```ts
const SLOT_OF: Record<string, string>
```

The slot each shared name is kept in: `laid` and `hatched` in `laidOrHatched`, and so on.

## PLACE

```ts
const PLACE: Record<string, { at: number; width: number; kind: 'bytes' | 'number' }>
```

Where each slot's value starts in the script, after its push opcode, and its width.

## FOENXYZ_PHASE

```ts
export const FOENXYZ_PHASE = { EGG: 1, PHOENIX: 2 }
```

## FOENXYZ_SCRIPT_BYTES

```ts
export const FOENXYZ_SCRIPT_BYTES: number
```

A beta 8 token's locking script length: 1,029 bytes. `FOENXYZ_FIELDS_BYTES` is its fields' 175, `FOENXYZ_TRAITS` its
traits' 42, so nothing else in the wallet writes either number by hand.

## FOENXYZ_INPUTS

```ts
export const FOENXYZ_INPUTS: [name: string, kind: 'number' | 'bytes'][]
```

The covenant's INPUT line, in its order: what every spend pushes. A spend that does not use one pushes nothing for it.
No time is among them: a hatch, an advance or a burst is locked to its time, and the covenant reads that lock time.
The builder writes a spend's unlock from it, and the walk reads one back by it.

## FOENXYZ_UNLOCK_PUSHES

```ts
export const FOENXYZ_UNLOCK_PUSHES: number
```

How many items a token input's unlock pushes, bottom first: the signature (empty for a spend anyone may make), each
input, the spender's outputs, the preimage. Beta 8's nine.

## foenxyzUnlockPush

```ts
export const foenxyzUnlockPush = (chunks, name: string) =>
```

The item a token input's unlock pushes for one of the covenant's inputs, counted from the unlock's end, so it is found
wherever the unlock is.

## nameOf

```ts
const nameOf = (slot: string, phase: number): string =>
```

The design's name for a slot, for an egg or a phoenix.

## numberBytes

```ts
function numberBytes(n: number, width: number, name: string): Uint8Array
```

A number as the script reads it, in its field's full width: little-endian, the top bit of the last byte the sign. A
number too wide for its field is refused, as the compiler refuses it, and so is one this page cannot hold exactly.

## readNumber

```ts
function readNumber(b: Uint8Array): number | null
```

A field read as the script reads it, its top bit the sign. Null when it is beyond what this page can hold exactly.

## foenxyzScript

```ts
export function foenxyzScript(state: FoenxyzState): Uint8Array
```

A token's locking script, from its state by the design's names: `phase`, `owner`, `holder`, `born`, `generation`,
`traits`, `stage`, and for an egg `fee`, `reward`, `laid`, for a phoenix `price`, `advanced`, `hatched`. Keys are
whole 33-byte public keys, `born` a 32-byte transaction id as the covenant keeps it, `traits` 42 bytes, each trait 0
to 126. Throws when a field is the wrong length or a number does not fit. Used to write the first egg, where no
token is spent; every later token is withFoenxyzFields.

## parseFoenxyzScript

```ts
export function parseFoenxyzScript(script: Uint8Array): FoenxyzState | null
```

A token's state by the design's names, or null when the script is not a foenxyz token of this covenant: every field
pushed at its own width, the 854 code bytes exactly, and a phase of 1 or 2. Anyone can write an output with this script and
any state; reading it says what it holds, not that it is genuine. That is the walk's, back to the first egg.

## withFoenxyzFields

```ts
export function withFoenxyzFields(lockBytes: Uint8Array, changes: Partial<FoenxyzState>): Uint8Array
```

A spend's token, as Phar Lap 2 writes BRC-226's (swapEditionOwner): the token being spent, copied, each changed field
written in its place by the design's names (a replication's new egg: `holder` and `born`; a hatch: `phase`,
`traits`, `hatched`, `price`, `advanced`, `stage`), every other byte the spent token's own. It is the output the
covenant works out for itself when the spend is judged, and must match it byte for byte. Throws when the script is
not a token this wallet reads, a name is not a field, two fields sharing one place are both changed, a value does not fit, or
the result would not read back as a token.

## foenxyzCopyKey

```ts
export const foenxyzCopyKey = (lockBytes: Uint8Array): string =>
```

An egg's copy key: its script, hex, with its holder and its birth left out. Every copy of one egg has the same
key, since a replication changes only those two, so the key names the family: the wallet groups copies by it, and
the Sales tab and 👥 Buyers find a family's sales by it.

