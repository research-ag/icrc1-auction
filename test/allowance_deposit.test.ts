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
  _SERVICE as AService,
  idlFactory as A_IDL,
  init as aInit,
} from '../frontend/src/bindings/declarations/icrc1_auction.did.js';
import { idlFactory as C_IDL, init as cInit } from '../frontend/src/bindings/declarations/crypto.did.js';

// Deposits by allowance against the real DFINITY ICRC-1 ledger (scripts/fetch-icrc1-ledger.sh).
// The ledger mock has no ICRC-2, so these flows are tested here only.
describe('Allowance deposits with the ICRC-1 ledger', () => {
  const FEE = 10_000n;

  let serverUrl: string;
  let pic: PocketIc;
  let ledger: Actor<any>;
  let ledgerPrincipal: Principal;
  let auction: Actor<AService>;
  let auctionPrincipal: Principal;

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const user = createIdentity('user');

  const auctionMethod = (method: string) =>
    A_IDL({ IDL })._fields.find(([name]) => name === method)![1] as IDL.FuncClass;
  const submit = (method: string, args: any[]) =>
    pic.submitCall({
      canisterId: auctionPrincipal,
      method,
      arg: IDL.encode(auctionMethod(method).argTypes, args),
      sender: user.getPrincipal(),
    });
  const decode = (method: string, bytes: Uint8Array) => IDL.decode(auctionMethod(method).retTypes, bytes)[0];
  const credit = async () => (await auction.icrc84_query([ledgerPrincipal]))[0]?.[1].credit ?? 0n;
  const balance = (owner: Principal, subaccount: [] | [Uint8Array | number[]] = []) =>
    ledger.icrc1_balance_of({ owner, subaccount }) as Promise<bigint>;

  beforeAll(() => {
    serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
  });

  beforeEach(async () => {
    // the ledger on its own subnet, as on mainnet: ledger calls then take rounds
    pic = await PocketIc.create(serverUrl, {
      application: [{ state: { type: SubnetStateType.New } }, { state: { type: SubnetStateType.New } }],
    });
    const [auctionSubnet, ledgerSubnet] = await pic.getApplicationSubnets();

    const l = await pic.setupCanister({
      wasm: resolve(__dirname, 'wasm/ic-icrc1-ledger.wasm.gz'),
      targetSubnetId: ledgerSubnet.id,
      arg: IDL.encode(lInit({ IDL }), [
        {
          Init: {
            minting_account: { owner: controller.getPrincipal(), subaccount: [] },
            fee_collector_account: [],
            transfer_fee: FEE,
            decimals: [6],
            max_memo_length: [],
            token_symbol: 'TST',
            token_name: 'Test',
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
    ledgerPrincipal = l.canisterId;
    ledger = l.actor as any;
    ledger.setIdentity(user);

    const c = await pic.setupCanister({
      wasm: resolve(__dirname, '../target/wasm32-unknown-unknown/release/crypto_mock.wasm'),
      targetSubnetId: auctionSubnet.id,
      arg: IDL.encode(cInit({ IDL }), ['123qwe']),
      sender: controller.getPrincipal(),
      idlFactory: C_IDL,
    });

    const a = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_auction_development.wasm'),
      targetSubnetId: auctionSubnet.id,
      arg: IDL.encode(aInit({ IDL }), [[ledgerPrincipal], [admin.getPrincipal()], [c.canisterId]]),
      sender: controller.getPrincipal(),
      idlFactory: A_IDL,
    });
    auctionPrincipal = a.canisterId;
    auction = a.actor as any;

    // wait for the quote token to be registered (by timer)
    let attemptsLeft = 50;
    while ((await auction.icrc84_supported_tokens()).length === 0) {
      if (--attemptsLeft === 0) throw new Error('Timed out waiting for quote token to be registered');
      await pic.tick();
    }
    auction.setIdentity(user);
  });

  afterEach(async () => {
    await pic?.tearDown();
  });

  test('should credit a deposit from an approved account', async () => {
    const approved = await ledger.icrc2_approve({
      spender: { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      amount: 1_000_000n,
      fee: [],
      memo: [],
      from_subaccount: [],
      created_at_time: [],
      expected_allowance: [],
      expires_at: [],
    });
    expect(approved).toHaveProperty('Ok');
    const res = await auction.icrc84_deposit({
      token: ledgerPrincipal,
      amount: 1_000_000n - FEE,
      from: { owner: user.getPrincipal(), subaccount: [] },
      expected_fee: [],
    });
    expect(res).toHaveProperty('Ok');
    expect(await credit()).toEqual(1_000_000n - FEE);
    expect(await balance(auctionPrincipal)).toEqual(1_000_000n - FEE);
  });

  test('should not accept a deposit source owned by the auction', async () => {
    const subaccount = (await auction.principalToSubaccount(user.getPrincipal()))[0]!;
    const results: any[] = [];
    // notify, then deposit from the deposit subaccount after 0..8 rounds, to hit the window before the consolidation
    for (let delay = 0; delay <= 8; delay++) {
      await ledger.icrc1_transfer({
        to: { owner: auctionPrincipal, subaccount: [subaccount] },
        amount: 1_000_000n,
        fee: [],
        memo: [],
        from_subaccount: [],
        created_at_time: [],
      });
      const notifyCall = await submit('icrc84_notify', [{ token: ledgerPrincipal }]);
      for (let i = 0; i < delay; i++) await pic.tick();
      const depositCall = await submit('icrc84_deposit', [
        {
          token: ledgerPrincipal,
          amount: 1_000_000n - FEE,
          from: { owner: auctionPrincipal, subaccount: [subaccount] },
          expected_fee: [],
        },
      ]);
      results.push(decode('icrc84_deposit', await pic.awaitCall(depositCall)));
      await pic.awaitCall(notifyCall);
      for (let i = 0; i < 10; i++) await pic.tick();
    }

    expect(results.filter(r => 'Ok' in r)).toEqual([]);
    expect(await credit()).toEqual(9n * (1_000_000n - FEE));
    // every credit is backed by tokens of the auction
    const held = (await balance(auctionPrincipal)) + (await balance(auctionPrincipal, [subaccount]));
    expect(held).toBeGreaterThanOrEqual(await credit());
  });

  test('should know the ledger fee right after registering the asset', async () => {
    expect((await auction.icrc84_token_info(ledgerPrincipal)).deposit_fee).toEqual(FEE);
  });

  test('should keep accepting deposits when the ledger fee changes', async () => {
    const subaccount = (await auction.principalToSubaccount(user.getPrincipal()))[0]!;
    const deposit = async (amount: bigint) => {
      await ledger.icrc1_transfer({
        to: { owner: auctionPrincipal, subaccount: [subaccount] },
        amount,
        fee: [],
        memo: [],
        from_subaccount: [],
        created_at_time: [],
      });
      const res = await auction.icrc84_notify({ token: ledgerPrincipal });
      // let the consolidation run
      await pic.advanceTime(10 * 60_000);
      for (let i = 0; i < 50; i++) await pic.tick();
      return res;
    };
    expect(await deposit(1_000_000n)).toHaveProperty('Ok');

    // the ledger raises its fee while the next deposit waits for consolidation
    await ledger.icrc1_transfer({
      to: { owner: auctionPrincipal, subaccount: [subaccount] },
      amount: 500_000n,
      fee: [],
      memo: [],
      from_subaccount: [],
      created_at_time: [],
    });
    await pic.upgradeCanister({
      canisterId: ledgerPrincipal,
      wasm: resolve(__dirname, 'wasm/ic-icrc1-ledger.wasm.gz'),
      arg: IDL.encode(lInit({ IDL }), [
        {
          Upgrade: [
            {
              change_archive_options: [],
              token_symbol: [],
              transfer_fee: [2n * FEE],
              metadata: [],
              change_fee_collector: [],
              max_memo_length: [],
              index_principal: [],
              token_name: [],
              feature_flags: [],
            },
          ],
        },
      ]),
      sender: controller.getPrincipal(),
    });
    expect(await auction.icrc84_notify({ token: ledgerPrincipal })).toHaveProperty('Ok');
    await pic.advanceTime(10 * 60_000);
    for (let i = 0; i < 50; i++) await pic.tick();

    // later deposits are still detected, and the credit can be withdrawn. The pending deposit was credited
    // with the old fee and consolidated with the new one: token-handler books the difference to its handler pool
    expect(await deposit(300_000n)).toHaveProperty('Ok');
    const shortfall = FEE;
    expect(await balance(auctionPrincipal)).toEqual((await credit()) - shortfall);
    const res = await auction.icrc84_withdraw({
      token: ledgerPrincipal,
      to: { owner: user.getPrincipal(), subaccount: [] },
      amount: (await credit()) - shortfall,
      expected_fee: [],
    });
    expect(res).toHaveProperty('Ok');
    expect(await credit()).toEqual(shortfall);
  }, 120_000);

  // a withdrawal to the minting account would be a burn
  test('should not withdraw to the minting account', async () => {
    await ledger.icrc2_approve({
      spender: { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      amount: 1_000_000n,
      fee: [],
      memo: [],
      from_subaccount: [],
      created_at_time: [],
      expected_allowance: [],
      expires_at: [],
    });
    await auction.icrc84_deposit({
      token: ledgerPrincipal,
      amount: 1_000_000n - FEE,
      from: { owner: user.getPrincipal(), subaccount: [] },
      expected_fee: [],
    });
    const fees = await auction.icrc84_token_info(ledgerPrincipal);

    // the minting account is the controller, and no subaccount is the same as 32 zero bytes
    for (const subaccount of [[], [new Uint8Array(32)]] as ([] | [Uint8Array])[]) {
      const res = await auction.icrc84_withdraw({
        token: ledgerPrincipal,
        to: { owner: controller.getPrincipal(), subaccount },
        amount: 500_000n,
        expected_fee: [],
      });
      expect(res).toEqual({ Err: { CallLedgerError: { message: 'Unsupported destination account' } } });
    }

    expect(await credit()).toEqual(1_000_000n - FEE);
    expect(await auction.icrc84_token_info(ledgerPrincipal)).toEqual(fees);
    // other accounts of the minting account's owner are ordinary accounts
    const other = new Uint8Array(32).fill(1);
    expect(
      await auction.icrc84_withdraw({
        token: ledgerPrincipal,
        to: { owner: controller.getPrincipal(), subaccount: [other] },
        amount: 500_000n,
        expected_fee: [],
      }),
    ).toHaveProperty('Ok');
    expect(await balance(controller.getPrincipal(), [other])).toEqual(500_000n - FEE);
  });

  test('should record token handler events in the journal', async () => {
    await ledger.icrc1_transfer({
      to: { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      amount: 1_000_000n,
      fee: [],
      memo: [],
      from_subaccount: [],
      created_at_time: [],
    });
    expect(await auction.icrc84_notify({ token: ledgerPrincipal })).toHaveProperty('Ok');
    // queryTokenHandlerJournal is not in the candid file: call it directly and skip the event contents
    const readJournal = async (ledgerId: Principal, limit: bigint) => {
      const types = [IDL.Principal, IDL.Nat, IDL.Nat];
      const res = await pic.queryCall({
        canisterId: auctionPrincipal,
        method: 'queryTokenHandlerJournal',
        arg: IDL.encode(types, [ledgerId, limit, 0n]),
      });
      return IDL.decode([IDL.Vec(IDL.Tuple(IDL.Principal, IDL.Reserved))], res)[0] as unknown[];
    };
    expect((await readJournal(ledgerPrincipal, 100n)).length).toBeGreaterThan(0);
    expect(await readJournal(auctionPrincipal, 100n)).toEqual([]);
  });
});
