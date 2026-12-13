# src/onramp.js

The swap services 💵 Buy BSV offers, and the referral codes that ride on share and gift links. No page and no
storage: links and codes in, links and codes out.

## SWAPS

```js
export const SWAPS = ['changenow', 'simpleswap']
```

The services, in the order the choice shows them. The first is the default.

## NAME

```js
const NAME = { changenow: 'ChangeNOW', simpleswap: 'SimpleSwap' }
```

The name shown for each service.

## PARAM

```js
const PARAM = { changenow: 'affcn', simpleswap: 'aff' }
```

The name of each service's code in a share or gift link. `aff` is SimpleSwap's, as it has always been, so a link
shared before ChangeNOW was offered still means SimpleSwap.

## IN_LINK

```js
const IN_LINK = { changenow: /[?&#]link_id=([^&#\s]+)/i, simpleswap: /[?&#](?:ref|referral)=([^&#\s]+)/i }
```

Where each service's referral link carries its code: ChangeNOW's in `link_id`; SimpleSwap's in `ref` (its exchange
link) or `referral` (its sign-up link).

## CODE

```js
const CODE = /^[A-Za-z0-9_-]{3,64}$/
```

What counts as a code: 3 to 64 letters, digits, `-` or `_`. `shorten.php` keeps codes of the same characters, so a
code that rides on a long link also survives a short one.

## swapName

```js
export function swapName(swap)
```

## swapUrl

```js
export function swapUrl(swap, code)
```

The service's page with a swap of 0.001 BTC to BSV filled in, and the code when there is one. SimpleSwap's link
keeps the form it has always had. ChangeNOW's carries the code as `link_id`, the name its widget documents;
`fiatMode=false` asks for a coin swap rather than a card purchase.

## codeFrom

```js
export function codeFrom(swap, input)
```

The code in what was pasted for a service: its referral link or the bare code. Null when it is neither, the other
service's link included.

## codesFrom

```js
export function codesFrom(params)
```

The codes a link carries, read from its #hash parameters, one per service. Anything that is not a code is dropped.

## codeParams

```js
export function codeParams(codes)
```

The codes as link parameters, only those present.

## withCodes

```js
export function withCodes(url, codes)
```

A share or gift link with the codes added to its #hash.
