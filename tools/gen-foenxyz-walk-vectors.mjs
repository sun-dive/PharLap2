// © 2026 sun-dive — Business Source License 1.1 (see LICENSE).
/**
 * Vectors for `src/foenxyzWalk.js`: the walk run once against the chain, through Phar Lap 2's own provider (its one
 * queue, BananaBlocks first), every answer it was given recorded, so `test/foenxyz-walk.mjs` replays the real walk
 * offline and builds each cheat from real transactions. Also kept: the header of the block before the first hatch's
 * egg's block, a real block that is not the egg's.
 *
 *   node tools/gen-foenxyz-walk-vectors.mjs <txid:vout> [<txid:vout> …]
 *     writes test/foenxyz-walk-vectors.json
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WalletProvider } from '../src/walletProvider.js'
import { walkFoenxyz, FOENXYZ_GENESIS } from '../src/foenxyzWalk.js'
import { toHex } from '../impl/js/bytes.mjs'

const outpoints = process.argv.slice(2)
if (outpoints.length === 0 || !outpoints.every((o) => /^[0-9a-f]{64}:\d+$/.test(o))) {
  console.error('usage: node tools/gen-foenxyz-walk-vectors.mjs <txid:vout> [<txid:vout> …]'); process.exit(2)
}
const provider = new WalletProvider('1BitcoinEaterAddressDontSendf59kuE')
const seen = { tx: {}, proof: {}, header: {}, blockOf: {}, headerBytes: {} }
const deps = {
  getTx: async (id) => { const tx = await provider.getSourceTransaction(id); seen.tx[id] = tx.hex(); return tx },
  getProof: async (id) => { const p = await provider.getMerkleProof(id); seen.proof[id] = p ?? null; return p },
  getHeader: async (h) => { const x = await provider.getBlockHeader(h); seen.header[h] = { merkleRoot: x.merkleRoot, hash: x.hash }; return x },
  getBlockOf: async (id) => { const c = await provider.getTxConfirmation(id); seen.blockOf[id] = c ?? null; return c },
  getHeaderBytes: async (hash) => { const b = await provider.getBlockHeaderBytes(hash); seen.headerBytes[hash] = toHex(b); return b },
}
const walks = []
for (const outpoint of outpoints) {
  const result = await walkFoenxyz(outpoint, deps)
  walks.push({ outpoint, result })
  console.log(`${outpoint.slice(0, 12)}…:${outpoint.split(':')[1]}  ${result.result}, ${result.steps} steps${result.reason ? `: ${result.reason}` : ''}`)
}
const hatchBlocks = Object.values(seen.blockOf).filter(Boolean)
const before = []
for (const b of hatchBlocks) {
  const h = await provider.getBlockHeader(b.blockHeight - 1)
  before.push({ height: b.blockHeight - 1, header: toHex(await provider.getBlockHeaderBytes(h.hash)) })
}
const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'foenxyz-walk-vectors.json')
writeFileSync(file, JSON.stringify({ about: "foenxyz's walk, run once against the chain: every answer it was given", genesis: FOENXYZ_GENESIS, walks, seen, before }, null, 1) + '\n')
console.log(`${Object.keys(seen.tx).length} transactions, ${Object.keys(seen.proof).length} proofs, ${Object.keys(seen.header).length} headers → ${file}`)
