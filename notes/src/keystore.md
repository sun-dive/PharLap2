# src/keystore.js

The wallet's secret at rest: the WIF and, for a seed wallet, its words, kept SEALED (AES-GCM) under a
non-extractable AES key made in this browser, both in one IndexedDB record. The key can be used only by code
running in this site's pages, and no script can read it out as bytes; a copy of the record taken anywhere
else is locked bytes.

⚠ What the seal cannot stop: a script running in the page opens it, as the page does. secp256k1 has no
  WebCrypto form, so the signing key is plain in memory while the wallet is open. And a copy of the browser's
  profile files holds the AES key beside the sealed bytes, so it opens them; Safari alone keeps the AES key
  under one of its own, in the Keychain.

A wallet made with a BIP39 passphrase is kept LOCKED under that passphrase inside the seal, so a copy of the
profile files holds only locked bytes, and the wallet opens when the passphrase is typed. The lock is PrepSV's:
PBKDF2-SHA256 at 600,000 rounds with a fresh salt, then AES-GCM, written `passphrase:<salt>.<iv>.<ciphertext>`.
A passphrase cannot be added to existing words or a key, as it makes a different wallet, so a wallet without
one is kept as before.

## WALLET

```ts
export const WALLET = 'wallet'
```

The open wallet's record. Others are named by the caller (a wallet set aside, kept and never deleted).

## Secret

```ts
export interface Secret {
  wif: string
  /** The BIP-39 words, or null for a wallet imported from a WIF. */
  words: string | null
  /** A locked secret's wallet address, kept beside the lock, so the page can name the wallet before it opens. */
  address?: string
}
```

A secret locked under a passphrase has the locked text in `wif`, `words` null, and its address.

## UNREADABLE

```ts
export const UNREADABLE = 'unreadable'
```

A record is saved here but the browser will not open it. ⛔ Nothing may then be written over it unasked.

## openDb

```ts
function openDb(): Promise<IDBDatabase>
```

## idb

```ts
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T>
```

One request in its own transaction. ⚠ A WRITE IS DONE WHEN ITS TRANSACTION COMMITS, not when its request
succeeds: a transaction can still abort after that and keep nothing. Safari does exactly this with a key it
cannot store. So reads resolve on the request, writes on `complete`, and an abort is an error.

## loadSecret

```ts
export async function loadSecret(id = WALLET): Promise<Secret | null | typeof UNREADABLE>
```

The sealed secret, null when none is saved, or UNREADABLE when one is saved and will not open: Safari reads a
record back as null, with no error, when it cannot use the Keychain key it stored it under. Throws when this
browser has no usable IndexedDB.

## saveSecret

```ts
export async function saveSecret(secret: Secret, id = WALLET): Promise<void>
```

Seal and save, replacing what was there. Done only once it reads back and opens to the same secret, its address
included; otherwise throws, and the caller keeps its own copy.

## keepRecordAside

```ts
export async function keepRecordAside(name: string, id = WALLET): Promise<boolean>
```

Copy a record under another name exactly as it is stored, never opened: one that will not decrypt is kept for a
day it might. False when the browser hands the record back as nothing (Safari, when it cannot use the Keychain key
it stored it under), so there is nothing to keep; throws when the copy is not kept.

## forgetSecret

```ts
export async function forgetSecret(): Promise<void>
```

Remove the open wallet's sealed secret. Done once the delete commits.

## keepStorage

```ts
export async function keepStorage(): Promise<boolean | null>
```

Ask the browser to keep this site's storage rather than evict it when the disk runs short. It covers all of the
site's storage, localStorage too. Chromium grants it quietly to a site in use, Firefox asks once, Safari decides
by its own rules. True when kept, false when refused, null where the browser cannot say.

## PASS_ROUNDS

```ts
const PASS_ROUNDS = 600000
```

PBKDF2-SHA256 rounds for a passphrase, as PrepSV's. `test/passphrase.mjs` pins the number, opening a lock with a
key worked out by a second PBKDF2.

## LOCKED

```ts
const LOCKED = 'passphrase:'
```

The start of every locked text, PrepSV's form.

## passKey

```ts
async function passKey(pass: string, salt: Uint8Array): Promise<CryptoKey>
```

The AES-GCM key a passphrase and salt make, non-extractable. The passphrase is NFKD-normalised first, as BIP39
normalises it, so an accent typed either way gives the same key.

## lockText

```ts
export async function lockText(text: string, pass: string): Promise<string>
```

`text` locked under `pass`, with a fresh salt and iv each time: `passphrase:<salt>.<iv>.<ciphertext>`, in hex.
The same text locks differently every time.

## isLocked

```ts
export const isLocked = (text: unknown): boolean =>
```

Whether a kept text is locked under a passphrase.

## unlockText

```ts
export async function unlockText(text: string, pass: string): Promise<string>
```

The text a lock holds. A wrong passphrase fails AES-GCM's check and throws "That is not this wallet's passphrase."

## lockSecret

```ts
export async function lockSecret(secret: Secret, pass: string): Promise<Secret>
```

A wallet's key and words locked together, so opening the wallet costs one passphrase check, not two. Returned in
the shape every copy of a secret has, the locked text in `wif` and `words` null, so the seal and the plain copy
keep it as they keep any other.

## unlockSecret

```ts
export async function unlockSecret(secret: Secret, pass: string): Promise<Secret>
```

The key and words `lockSecret` locked. Throws on a wrong passphrase, and on a lock that holds something other
than a wallet's secret.
