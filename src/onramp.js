// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
export const SWAPS = ['changenow', 'simpleswap']

const NAME = { changenow: 'ChangeNOW', simpleswap: 'SimpleSwap' }
const PARAM = { changenow: 'affcn', simpleswap: 'aff' }
const IN_LINK = { changenow: /[?&#]link_id=([^&#\s]+)/i, simpleswap: /[?&#](?:ref|referral)=([^&#\s]+)/i }
const CODE = /^[A-Za-z0-9_-]{3,64}$/

export function swapName(swap) { return NAME[swap] }

export function swapUrl(swap, code) {
  const c = code ? encodeURIComponent(code) : ''
  if (swap === 'changenow') return 'https://changenow.io/exchange?from=btc&to=bsv&fiatMode=false&amount=0.001' + (c ? '&link_id=' + c : '')
  return 'https://simpleswap.io/?' + (c ? 'ref=' + c + '&' : '') + 'from=btc-btc&to=bsv-bsv&amount=0.001'
}

export function codeFrom(swap, input) {
  const s = input.trim()
  const m = s.match(IN_LINK[swap])
  let code = s
  if (m) { try { code = decodeURIComponent(m[1]) } catch { return null } }
  return CODE.test(code) ? code : null
}

export function codesFrom(params) {
  const out = {}
  for (const s of SWAPS) { const v = params.get(PARAM[s]); out[s] = v != null && CODE.test(v) ? v : null }
  return out
}

export function codeParams(codes) {
  const out = {}
  for (const s of SWAPS) if (codes[s]) out[PARAM[s]] = codes[s]
  return out
}

export function withCodes(url, codes) {
  return Object.entries(codeParams(codes)).reduce((u, [k, v]) => `${u}&${k}=${encodeURIComponent(v)}`, url)
}
