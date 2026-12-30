import { Actor, createIdentity, PocketIc, SubnetStateType } from '@dfinity/pic';
import { IDL } from '@dfinity/candid';
import { Principal } from '@dfinity/principal';
import { readFileSync } from 'fs';
import { resolve } from 'node:path';
import { tmpdir } from 'os';

import {
  idlFactory as L_IDL,
  init as lInit,
} from '../node_modules/@icp-sdk/canisters/declarations/ledger-icrc/icrc_ledger.idl.js';
import {
  idlFactory as MockL_IDL,
  init as mockLInit,
} from '../frontend/src/bindings/declarations/icrc1_ledger_mock.did.js';
import {
  _SERVICE as AService,
  idlFactory as A_IDL,
  init as aInit,
} from '../frontend/src/bindings/declarations/icrc1_auction.did.js';
import { AdminService, adminIdl } from './admin_api';

// BTC withdrawals with the DFINITY ICRC-1 ledger at the mainnet id of the ckBTC ledger,
// and a ckBTC minter mock (test/mocks/ckbtc_minter_mock.mo).

const CKBTC_LEDGER = Principal.fromText('mxzaz-hqaaa-aaaar-qaada-cai');
const CKBTC_MINTER = Principal.fromText('mqygn-kiaaa-aaaar-qaadq-cai');

describe('BTC withdrawals', () => {
  const FEE = 10n;

  let pic: PocketIc;
  let ledger: Actor<any>;
  let auction: Actor<AService>;
  let auctionPrincipal: Principal;

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const user = createIdentity('user');

  const credit = async () =>
    (await auction.icrc84_query([CKBTC_LEDGER])).find(([p]) => p.toText() === CKBTC_LEDGER.toText())?.[1].credit ?? 0n;
  const held = () => ledger.icrc1_balance_of({ owner: auctionPrincipal, subaccount: [] }) as Promise<bigint>;

  beforeEach(async () => {
    const serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
    pic = await PocketIc.create(serverUrl, {
      nns: { state: { type: SubnetStateType.New } },
      fiduciary: { state: { type: SubnetStateType.New } },
      application: [{ state: { type: SubnetStateType.New } }],
    });

    const l = await pic.setupCanister({
      wasm: resolve(__dirname, 'wasm/ic-icrc1-ledger.wasm.gz'),
      targetCanisterId: CKBTC_LEDGER,
      arg: IDL.encode(lInit({ IDL }), [
        {
          Init: {
            minting_account: { owner: CKBTC_MINTER, subaccount: [] },
            fee_collector_account: [],
            transfer_fee: FEE,
            decimals: [8],
            max_memo_length: [],
            token_symbol: 'ckBTC',
            token_name: 'ckBTC',
            metadata: [],
            initial_balances: [[{ owner: user.getPrincipal(), subaccount: [] }, 100_000_000n]],
            feature_flags: [{ icrc2: true, icrc152: false }],
            maximum_number_of_accounts: [],
            accounts_overflow_trim_quantity: [],
            archive_options: {
              num_blocks_to_archive: 1000n,
              max_transactions_per_response: [],
              trigger_threshold: 2000n,
              max_message_size_bytes: [],
              cycles_for_archive_creation: [],
              node_max_memory_size_bytes: [],
              controller_id: controller.getPrincipal(),
              more_controller_ids: [],
            },
            index_principal: [],
          },
        },
      ]),
      sender: controller.getPrincipal(),
      idlFactory: L_IDL,
    });
    ledger = l.actor as any;
    ledger.setIdentity(user);

    await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/ckbtc_minter_mock.wasm'),
      targetCanisterId: CKBTC_MINTER,
      sender: controller.getPrincipal(),
      idlFactory: ({ IDL }: any) => IDL.Service({}),
    });

    const quote = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_ledger_mock.wasm'),
      arg: IDL.encode(mockLInit({ IDL }), [[], []]),
      sender: controller.getPrincipal(),
      idlFactory: MockL_IDL,
    });

    const a = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_auction_development.wasm'),
      arg: IDL.encode(aInit({ IDL }), [[quote.canisterId], [admin.getPrincipal()], []]),
      sender: controller.getPrincipal(),
      idlFactory: A_IDL,
    });
    auctionPrincipal = a.canisterId;
    auction = a.actor as any;

    let attemptsLeft = 50;
    while ((await auction.icrc84_supported_tokens()).length === 0) {
      if (--attemptsLeft === 0) throw new Error('Timed out waiting for quote token to be registered');
      await pic.tick();
    }
    auction.setIdentity(admin);
    expect(await auction.registerAsset(CKBTC_LEDGER, 1_000n)).toHaveProperty('Ok');
    auction.setIdentity(user);

    // deposit 1_000_000 and let the consolidation move it to the main account
    await ledger.icrc1_transfer({
      to: { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      amount: 1_000_000n,
      fee: [],
      memo: [],
      from_subaccount: [],
      created_at_time: [],
    });
    await auction.icrc84_notify({ token: CKBTC_LEDGER });
    await pic.advanceTime(10 * 60_000);
    for (let i = 0; i < 50; i++) await pic.tick();
    expect(await credit()).toEqual(1_000_000n - FEE);
    expect(await held()).toEqual(1_000_000n - FEE);
  });

  afterEach(async () => {
    await pic?.tearDown();
  });

  test('should charge the approval fee to the user when the minter refuses the withdrawal', async () => {
    for (let i = 0; i < 5; i++) {
      expect(await auction.btc_withdraw({ to: 'not an address', amount: 100_000n })).toEqual({
        Err: { MalformedAddress: 'not an address' },
      });
    }
    // every credit stays backed by tokens: the pool did not pay the 5 approvals
    expect(await held()).toEqual(1_000_000n - FEE - 5n * FEE);
    expect(await credit()).toEqual(await held());
  });

  test('should credit minted BTC even if another UTXO was not minted', async () => {
    const before = await credit();
    expect(await auction.btc_notify()).toHaveProperty('Ok');
    expect(await credit()).toEqual(before + 500_000n - FEE);
  });

  const runTimers = async (rounds: number) => {
    for (let round = 0; round < rounds; round++) {
      await pic.advanceTime(10 * 60_000);
      for (let i = 0; i < 20; i++) await pic.tick();
    }
  };

  test('should credit a cancelled withdrawal once the minter reimbursed it', async () => {
    const before = await credit();
    expect(await auction.btc_withdraw({ to: 'bc1-tainted', amount: 100_000n })).toHaveProperty('Ok');
    expect(await credit()).toEqual(before - 100_000n);

    await runTimers(3);

    // the minter returned what it took from the approval: the amount minus the approval and transfer fees
    expect(await credit()).toEqual(before - 2n * FEE);
    expect(await credit()).toBeLessThanOrEqual(await held());
  });

  test('should not credit a confirmed withdrawal', async () => {
    const before = await credit();
    expect(await auction.btc_withdraw({ to: 'bc1-confirmed', amount: 100_000n })).toHaveProperty('Ok');
    await runTimers(3);
    expect(await credit()).toEqual(before - 100_000n);
  });

  // the minter rejected the call, so nobody can tell whether it burned the tokens
  const adminApi = () => {
    const a = pic.createActor<AdminService>({ idlFactory: adminIdl, canisterId: auctionPrincipal });
    a.setIdentity(admin);
    return a;
  };

  test('should not refund a withdrawal the minter may have executed', async () => {
    const before = await credit();
    await expect(auction.btc_withdraw({ to: 'bc1-answer-lost', amount: 100_000n })).rejects.toThrow(/outcome unknown/);
    // the minter burned the tokens (a burn has no fee): the credit stays deducted
    expect(await held()).toEqual(before - 100_000n + FEE);
    expect(await credit()).toEqual(before - 100_000n);

    const [[id, withdrawal]] = await adminApi().queryUnresolvedDirectWithdrawals();
    expect(withdrawal).toEqual({
      user: user.getPrincipal(),
      destination: { btcDirect: 'bc1-answer-lost' },
      amount: 100_000n,
      refund: 100_000n - FEE,
    });
    expect(await adminApi().resolveDirectWithdrawal(id, true, [])).toEqual(true);
    expect(await adminApi().resolveDirectWithdrawal(id, false, [])).toEqual(false);
    expect(await adminApi().queryUnresolvedDirectWithdrawals()).toEqual([]);
    expect(await credit()).toEqual(before - 100_000n);
  });

  test('should return the credit once a withdrawal is settled as not executed', async () => {
    const before = await credit();
    await expect(auction.btc_withdraw({ to: 'bc1-rejected', amount: 100_000n })).rejects.toThrow(/outcome unknown/);
    expect(await credit()).toEqual(before - 100_000n);

    const [[id]] = await adminApi().queryUnresolvedDirectWithdrawals();
    expect(await adminApi().resolveDirectWithdrawal(id, false, [])).toEqual(true);
    // the approval was paid
    expect(await credit()).toEqual(before - FEE);
    expect(await held()).toEqual(before - FEE);
  });

  test('should refund at once when the minter did not run the call', async () => {
    const before = await credit();
    await pic.stopCanister({ canisterId: CKBTC_MINTER, sender: controller.getPrincipal() });
    expect(await auction.btc_withdraw({ to: 'bc1-confirmed', amount: 100_000n })).toHaveProperty(
      'Err.TemporarilyUnavailable',
    );
    expect(await credit()).toEqual(before - FEE);
    expect(await held()).toEqual(before - FEE);
    expect(await adminApi().queryUnresolvedDirectWithdrawals()).toEqual([]);
  });
});
