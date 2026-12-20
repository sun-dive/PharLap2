// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
import { reversed, fromHex, toHex } from './bytes.mjs'
import { Tx } from './transaction.mjs'

export const MIN_REQUEST_GAP_MS = 300
export const ANSWER_WITHIN_MS = 20000
export const WOC_MAIN = 'https://api.whatsonchain.com/v1/bsv/main'
export const BANANA_MAIN = 'https://bananablocks.com/api/v1'

export class ChainError extends Error {}

export class RateLimiter {
  constructor(minGapMs = MIN_REQUEST_GAP_MS, sleep = defaultSleep) {
    this.minGapMs = minGapMs
    this.sleep = sleep
    this.chain = Promise.resolve()
  }

  run(fn) {
    return new Promise((resolve, reject) => {
      this.chain = this.chain.then(async () => {
        try { resolve(await fn()) } catch (e) { reject(e) }
        await this.sleep(this.minGapMs)
      })
    })
  }
}

const defaultSleep = ms => new Promise(r => setTimeout(r, ms))

export class ChainHttp {
  constructor({ fetchImpl, sleep = defaultSleep, minGapMs = MIN_REQUEST_GAP_MS, maxRetries = 3, answerWithinMs = ANSWER_WITHIN_MS } = {}) {
    this.fetchImpl = fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null)
    this.sleep = sleep
    this.minGapMs = minGapMs
    this.maxRetries = maxRetries
    this.answerWithinMs = answerWithinMs
    this.queue = new RateLimiter(minGapMs, sleep)
  }

  async request(url, init, { answerWithinMs = this.answerWithinMs } = {}) {
    if (this.fetchImpl === null) throw new ChainError('no fetch available and none was injected')
    for (let attempt = 0; ; attempt++) {
      const resp = await this.queue.run(() => this.answered(url, init, answerWithinMs))
      if (resp.status !== 429 || attempt >= this.maxRetries) return resp
      const after = resp.headers?.get?.('retry-after')
      const ms = after !== null && after !== undefined && after !== '' && Number.isFinite(Number(after))
        ? Number(after) * 1000
        : 500 * (attempt + 1)
      await this.sleep(Math.min(ms, 60000))
    }
  }

  answered(url, init, within) {
    if (!(within > 0) || typeof AbortController !== 'function') return this.fetchImpl(url, init)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(new ChainError(`no answer from ${url} within ${within} ms`)), within)
    const own = init?.signal
    if (own != null) {
      if (own.aborted) ctl.abort(own.reason)
      else own.addEventListener('abort', () => ctl.abort(own.reason), { once: true })
    }
    return Promise.resolve(this.fetchImpl(url, { ...init, signal: ctl.signal })).finally(() => clearTimeout(timer))
  }

  async json(url, init) {
    const r = await this.request(url, init)
    if (!r.ok) throw new ChainError(`${url} returned HTTP ${r.status}`)
    return r.json()
  }
}

