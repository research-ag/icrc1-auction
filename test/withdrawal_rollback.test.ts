import { Actor, createIdentity, PocketIc, SubnetStateType } from '@dfinity/pic';
import { IDL } from '@dfinity/candid';
import { Principal } from '@dfinity/principal';
import { readFileSync } from 'fs';
import { resolve } from 'node:path';
import { tmpdir } from 'os';

import {
  _SERVICE as LService,
  idlFactory as L_IDL,
  init as lInit,
} from '../frontend/src/bindings/declarations/icrc1_ledger_mock.did.js';
import {
  _SERVICE as AService,
  idlFactory as A_IDL,
  init as aInit,
} from '../frontend/src/bindings/declarations/icrc1_auction.did.js';

// Regression tests: when the external call of a direct withdrawal is rejected (callee stopped, trapped, missing method...),
// the deducted credit must be returned to the user.
// The ICRC1 ledger mock is installed at the mainnet ids of the cycles ledger and the ckBTC ledger. It has neither
// `withdraw` nor `icrc2_approve`, and the ckBTC minter does not exist, so those calls are rejected.

const TCYCLES_LEDGER = Principal.fromText('um5iw-rqaaa-aaaaq-qaaba-cai');
const CKBTC_LEDGER = Principal.fromText('mxzaz-hqaaa-aaaar-qaada-cai');

describe('Direct withdrawals with rejected external calls', () => {
  let pic: PocketIc;
  let auction: Actor<AService>;
  let auctionPrincipal: Principal;
  const ledgers: Record<string, Actor<LService>> = {};

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const user = createIdentity('user');

  const setupLedger = async (targetCanisterId?: Principal) => {
    const f = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_ledger_mock.wasm'),
      arg: IDL.encode(lInit({ IDL }), [[], []]),
      sender: controller.getPrincipal(),
      idlFactory: L_IDL,
      targetCanisterId,
    });
    ledgers[f.canisterId.toText()] = f.actor as any;
    return f.canisterId;
  };

  const deposit = async (ledger: Principal, amount: bigint) => {
    await ledgers[ledger.toText()].issueTokens(
      { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      amount,
    );
    auction.setIdentity(user);
    await auction.icrc84_notify({ token: ledger });
  };

  const credit = async (ledger: Principal) =>
    (await auction.icrc84_query([ledger])).find(([p]) => p.toText() === ledger.toText())?.[1].credit ?? 0n;

  beforeEach(async () => {
    const serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
    pic = await PocketIc.create(serverUrl, {
      nns: { state: { type: SubnetStateType.New } },
      fiduciary: { state: { type: SubnetStateType.New } },
      application: [{ state: { type: SubnetStateType.New } }],
    });
    await pic.setTime(1711029457000);

    const quoteLedger = await setupLedger();
    await setupLedger(TCYCLES_LEDGER);
    await setupLedger(CKBTC_LEDGER);

    const f = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_auction_development.wasm'),
      arg: IDL.encode(aInit({ IDL }), [[quoteLedger], [admin.getPrincipal()], []]),
      sender: controller.getPrincipal(),
      idlFactory: A_IDL,
    });
    auctionPrincipal = f.canisterId;
    auction = f.actor as any;
    auction.setIdentity(admin);

    let attemptsLeft = 50;
    while ((await auction.icrc84_supported_tokens()).length === 0) {
      if (--attemptsLeft === 0) throw new Error('Timed out waiting for quote token to be registered');
      await pic.tick();
    }
    expect(await auction.registerAsset(TCYCLES_LEDGER, 1_000n)).toHaveProperty('Ok');
    expect(await auction.registerAsset(CKBTC_LEDGER, 1_000n)).toHaveProperty('Ok');
  });

  afterEach(async () => {
    await pic.tearDown();
  });

  test('cycles_withdraw should return credit when the cycles ledger call is rejected', async () => {
    await deposit(TCYCLES_LEDGER, 1_000_000_000n);
    expect(await credit(TCYCLES_LEDGER)).toEqual(1_000_000_000n);

    await expect(auction.cycles_withdraw({ to: user.getPrincipal(), amount: 500_000_000n })).rejects.toThrow();

    expect(await credit(TCYCLES_LEDGER)).toEqual(1_000_000_000n);
  });

  test('btc_withdraw should return credit when the ckBTC ledger call is rejected', async () => {
    await deposit(CKBTC_LEDGER, 1_000_000n);
    expect(await credit(CKBTC_LEDGER)).toEqual(1_000_000n);

    // the approval failed, so no tokens can have moved: a refusal, not an unknown outcome
    expect(
      await auction.btc_withdraw({ to: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', amount: 500_000n }),
    ).toHaveProperty('Err.TemporarilyUnavailable');

    expect(await credit(CKBTC_LEDGER)).toEqual(1_000_000n);
  });
});
