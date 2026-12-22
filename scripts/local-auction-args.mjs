// Prints the init args of the local dev auction: the local mock ledger as quote ledger and the local crypto canister.
// The init args in icp.yaml name mainnet canisters, which do not exist on the local network.
import { readFileSync } from 'node:fs';

const ids = JSON.parse(readFileSync(new URL('../.icp/cache/mappings/local.ids.json', import.meta.url), 'utf8'));
for (const name of ['icrc1_ledger_mock', 'crypto']) {
  if (!ids[name]) throw new Error(`canister ${name} is not deployed on the local network`);
}
console.log(`(opt principal "${ids.icrc1_ledger_mock}", opt principal "2vxsx-fae", opt principal "${ids.crypto}")`);
