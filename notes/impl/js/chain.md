# impl/js/chain.mjs

══ THE CHAIN SERVICE — the only way this wallet talks to the network ═══════════════════════════════

★★ PORTED from the deployed wallet's `queuedFetch`, whose behaviour is not guesswork: it has survived
  contact with the free tier. What carried over, because it was right:

    | ONE QUEUE for every call       | every request, to any service, waits for the one before it |
    | a MINIMUM GAP between requests | 300 ms after each, so concurrent paths cannot burst through |
    | the URL AS GIVEN               | a page on localhost asks its own /woc/ and /banana/ paths   |
    | a 429 branch WITH BACKOFF      | 500 / 1000 / 1500 ms, three retries                        |

  ★ The one queue and the URL as given were lost in the port and are restored, his words: *"It was not supposed to regress
    the rate limiter."* · *"Use of localhost in PharLap2 must be restored. Without it, the moment 2 or more people try
    to use the wallet at the same time, the wallet will stop working for everyone for several minutes."* · *"The
    reason for localhost is to avoid all traffic to the API as being seen as coming from the same domain. The traffic
    is instead seen as coming from the user's own IP address."* The port had made a queue per host, and read a host
    from each URL, which refused the page's own paths ("not a URL"), so on localhost nothing was sent.

  ⛔ 429 IS NOT AN ERROR AND MUST NEVER BE REPORTED AS ONE. It means "ask again shortly". A verifier
    that reports *invalid* when it was merely throttled is worse than one that waits, because the
    caller acts on a wrong answer instead of a slow one.

★ An in-process promise chain is the RIGHT mechanism here, and only here. One tab is one process, so
  one variable really does see every request. The server-side sibling cannot use this and does not:
  there each request is its own process, so its queue lives in a file lock instead.

⚠ TWO DIFFERENCES from the deployed version, stated rather than smuggled in:
  1. **`Retry-After` is honoured** when the server sends one. If a service tells you exactly how long
     to wait, guessing 500 ms instead is worse for both sides.
  2. **`confirmLanded` is NOT fired automatically.** The deployed version starts it unawaited after
     every broadcast. That is right in an app, which owns the page and can log to a console; it is
     wrong in a library, which would be starting background work the caller cannot await, observe or
     cancel, and whose failures surface nowhere. ⇒ It is a method the caller starts. ⚠ The guard
     itself is NOT optional - see the note on `broadcast`, and start it.

⚠⚠ `fetchImpl` AND `sleep` ARE INJECTABLE SO ALL OF THIS IS GRADED OFFLINE. A rate limiter that has
  only ever been run against a live API has not been tested: the interesting cases - a 429 storm, a
  Retry-After header, two callers racing - are exactly the ones a service will not produce on demand.

## MIN_REQUEST_GAP_MS

★ 300 ms after each request, inside WhatsOnChain's and BananaBlocks' limit of one request every 250 ms. The
  deployed wallet waited 350 ms; shortened on purpose, his words: *"The change from 350ms to 300ms was deliberate.
  That was to speed up performance a little. The actual speed limit set by WoC and BB is 250ms."*

## BANANA_MAIN

★★ A SECOND, INDEPENDENT RELAY, and the reason is policy rather than uptime. WhatsOnChain front-ends
  ARC, which applies a stricter policy than GorillaPool's permissive miner, so a transaction one
  refuses still has a home at the other.

⚠⚠⚠ AND SAY THIS PRECISELY, BECAUSE THE LOOSE VERSION MISLEADS THE NEXT PERSON TO DEBUG A REJECTION:
  **NOTHING IN THIS PATH KNOWS WHAT A COVENANT IS.** Not ARC, not the miners. There is no covenant
  rule to fall foul of and no covenant flag to set. A covenant is an ordinary transaction whose
  script happens to be long and to use opcodes most transactions never touch.
  ⇒ So what a relay actually weighs is generic: SCRIPT SIZE, TRANSACTION SIZE, WHICH OPCODES ARE
    CONSIDERED STANDARD, FEE RATE, OUTPUT VALUES. ⇒ When a broadcast is refused, look at those
    numbers. "It is a covenant" explains nothing and points debugging in the wrong direction.
  ⚠ The deployed wallet's comment says ARC "can bounce non-standard covenant txs" and this inherited
    that imprecision until it was corrected.

★ Consensus is stable; what strands one of these transactions is POLICY. One relay is one policy,
  which is the whole reason there are two.

## class ChainError

⚠ THE ORPHAN GUARD'S CADENCE IS NOT DEFINED HERE. It belongs to the guard, which lives in the wallet
  layer; duplicating it in the transport would give two places to change and one of them would be
  missed. This module owns only what the transport itself needs.

## class RateLimiter

A serializing queue: each call waits for the previous one to FINISH, then for the gap.

⚠ The gap is enforced AFTER the request completes, not before it starts, so it is a gap between the
  end of one and the start of the next. Enforcing it beforehand would let a slow request be followed
  immediately by another, which is the burst being prevented.
⚠ A failed request still pays the gap. A service that is failing is the last one to hammer.

### RateLimiter.run

At `await this.sleep(this.minGapMs)`:

⚠ outside the try: the gap is paid whether the call succeeded or not

### ChainHttp.constructor

@param fetchImpl  defaults to the platform `fetch`
@param sleep      injectable so the suite does not spend real seconds proving the pacing

One queue (`queue`) for every request this transport sends, whatever its host, as the deployed wallet's single
`fetchQueue`. A URL is handed to `fetchImpl` as it is given, so a relative path resolves against the page.

### ChainHttp.request

At `const after = resp.headers?.get?.('retry-after')`:

★ Honour Retry-After when the service sends one - it knows, and we are guessing.
  ⚠ Capped: a service asking for an hour should not wedge the wallet for an hour.

## ``

⛔ THE `Provider` CLASS THAT STOOD HERE IS GONE, and its removal is the point rather than a tidy-up.

⚠⚠ It reimplemented eight methods of `src/walletProvider.js` — getUtxos, broadcast, relayBroadcast,
  visibleOn, awaitInMempool, confirmLanded, registerPendingTx, getRawTransaction — and not one of
  them was unique to it. That file is 614 lines of deployed code of which SEVEN touched the removed
  library; rewriting a subset of it was work that did not need doing, and it silently dropped the
  other sixteen methods, including the whole merkle-proof layer with its two-source adapters.

★★★ SO THE BOUNDARY IS: this module is the TRANSPORT. `ChainHttp` and `RateLimiter` are genuinely new
  and genuinely better than what they replace — `Retry-After`, an injectable clock.
  Everything ABOVE the transport already exists and is adapted, not rebuilt.
