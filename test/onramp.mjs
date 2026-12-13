// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * Buy BSV's two swap services, and the referral codes that ride on shared and gift links.
 *
 * ★ The links must come out exactly as the services read them: SimpleSwap's exactly as it was before ChangeNOW was
 *   added, so nothing changes for it, and ChangeNOW's with its `link_id` (the name its widget documents).
 * ⚠ A link shared before ChangeNOW was added carries `aff=`, and it must still mean SimpleSwap.
 *
 *   node test/onramp.mjs
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const O = await import(pathToFileURL(join(HERE, '..', 'src', 'onramp.js')).href)

let pass = 0, fail = 0
const ok = (c, w) => { c ? pass++ : (fail++, console.log(`  ✗ ${w}`)) }
const eq = (got, want, w) => ok(JSON.stringify(got) === JSON.stringify(want), `${w}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

// the order shown: ChangeNOW first, the default
eq(O.SWAPS, ['changenow', 'simpleswap'], 'ChangeNOW first')
eq(O.SWAPS.map(O.swapName), ['ChangeNOW', 'SimpleSwap'], 'names')

// the links
eq(O.swapUrl('simpleswap', null), 'https://simpleswap.io/?from=btc-btc&to=bsv-bsv&amount=0.001', 'SimpleSwap, no code, as before')
eq(O.swapUrl('simpleswap', 'efe9f9694b4f'), 'https://simpleswap.io/?ref=efe9f9694b4f&from=btc-btc&to=bsv-bsv&amount=0.001', 'SimpleSwap, a code, as before')
eq(O.swapUrl('changenow', null), 'https://changenow.io/exchange?from=btc&to=bsv&fiatMode=false&amount=0.001', 'ChangeNOW, no code')
eq(O.swapUrl('changenow', 'a1b2c3d4e5f6'), 'https://changenow.io/exchange?from=btc&to=bsv&fiatMode=false&amount=0.001&link_id=a1b2c3d4e5f6', 'ChangeNOW, a code')
eq(O.swapUrl('changenow', ''), O.swapUrl('changenow', null), 'an empty code is no code')

// a code pasted into Earn referrals: a link or the bare code
eq(O.codeFrom('simpleswap', 'https://simpleswap.io/?ref=efe9f9694b4f'), 'efe9f9694b4f', 'SimpleSwap exchange link')
eq(O.codeFrom('simpleswap', 'https://simpleswap.io/customer-account/signup?referral=DzckoPqltw'), 'DzckoPqltw', 'SimpleSwap signup link')
eq(O.codeFrom('simpleswap', '  efe9f9694b4f  '), 'efe9f9694b4f', 'a bare code, trimmed')
eq(O.codeFrom('changenow', 'https://changenow.io/?link_id=a1b2c3d4e5f6'), 'a1b2c3d4e5f6', 'ChangeNOW link')
eq(O.codeFrom('changenow', 'https://changenow.io/exchange?from=btc&to=bsv&link_id=Ab12_cd-34'), 'Ab12_cd-34', 'ChangeNOW link, code last')
eq(O.codeFrom('changenow', 'a1b2c3d4e5f6'), 'a1b2c3d4e5f6', 'a bare ChangeNOW code')
eq(O.codeFrom('simpleswap', 'https://simpleswap.io/'), null, 'a link with no code')
eq(O.codeFrom('simpleswap', 'https://changenow.io/?link_id=a1b2c3d4e5f6'), null, "ChangeNOW's link in SimpleSwap's box")
eq(O.codeFrom('changenow', 'https://simpleswap.io/?ref=efe9f9694b4f'), null, "SimpleSwap's link in ChangeNOW's box")
eq(O.codeFrom('simpleswap', 'ab'), null, 'too short')
eq(O.codeFrom('simpleswap', 'a'.repeat(65)), null, 'too long')
eq(O.codeFrom('changenow', 'https://changenow.io/?link_id=%E0%A4%A'), null, 'a broken escape')

// codes read from a link that was opened
const read = (hash) => O.codesFrom(new URLSearchParams(hash))
eq(read('c=ab&h=cd&aff=efe9f9694b4f&affcn=a1b2c3d4e5f6'), { changenow: 'a1b2c3d4e5f6', simpleswap: 'efe9f9694b4f' }, 'both codes')
eq(read('c=ab&h=cd&aff=efe9f9694b4f'), { changenow: null, simpleswap: 'efe9f9694b4f' }, '⚠ an older link: aff= is SimpleSwap')
eq(read('c=ab&h=cd'), { changenow: null, simpleswap: null }, 'no codes')
eq(read('aff=%3Cscript%3E&affcn=a%20b'), { changenow: null, simpleswap: null }, 'anything but a code is dropped')

// codes put on a link being shared, and on a gift link
eq(O.codeParams({ changenow: 'a1b2c3d4e5f6', simpleswap: null }), { affcn: 'a1b2c3d4e5f6' }, 'only the codes there are')
const base = 'https://smartnfts.com/c/' + 'ab'.repeat(32) + '#h=02cd&g=L1voucher'
eq(O.withCodes(base, { changenow: null, simpleswap: null }), base, 'no codes: the link unchanged')
const shared = O.withCodes(base, { changenow: 'a1b2c3d4e5f6', simpleswap: 'efe9f9694b4f' })
eq(shared, base + '&affcn=a1b2c3d4e5f6&aff=efe9f9694b4f', 'both codes added')
eq(read(shared.split('#')[1]), { changenow: 'a1b2c3d4e5f6', simpleswap: 'efe9f9694b4f' }, 'a gift link carries both codes back')
eq(new URLSearchParams(shared.split('#')[1]).get('g'), 'L1voucher', 'the voucher untouched')

console.log(`\n${fail === 0 ? '✅' : '⚠'}  ${pass} passed · ${fail} failed   [Buy BSV · two swap services]`)
process.exit(fail === 0 ? 0 : 1)
