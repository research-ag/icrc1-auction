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
import { AdminService, adminIdl } from './admin_api';

// Cycles withdrawals with a cycles ledger mock (test/mocks/cycles_ledger_mock.mo) at the mainnet id of the cycles ledger.
// Its `withdraw` fails to deliver the cycles and charges like the cycles ledger: two fees, or everything below that.

const TCYCLES_LEDGER = Principal.fromText('um5iw-rqaaa-aaaaq-qaaba-cai');
const FEE = 100_000_000n;

describe('Cycles withdrawals', () => {
  let pic: PocketIc;
  let ledger: Actor<LService>;
  let auction: Actor<AService>;
  let auctionPrincipal: Principal;

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const user = createIdentity('user');

  const credit = async () =>
    (await auction.icrc84_query([TCYCLES_LEDGER])).find(([p]) => p.toText() === TCYCLES_LEDGER.toText())?.[1].credit ??
    0n;
  const held = () => ledger.icrc1_balance_of({ owner: auctionPrincipal, subaccount: [] });

  beforeEach(async () => {
    const serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
    pic = await PocketIc.create(serverUrl, {
      nns: { state: { type: SubnetStateType.New } },
      fiduciary: { state: { type: SubnetStateType.New } },
      application: [{ state: { type: SubnetStateType.New } }],
    });

    const l = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/cycles_ledger_mock.wasm'),
      targetCanisterId: TCYCLES_LEDGER,
      arg: IDL.encode(lInit({ IDL }), [['TCYCLES'], [12]]),
      sender: controller.getPrincipal(),
      idlFactory: L_IDL,
    });
    ledger = l.actor as any;

    const quote = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_ledger_mock.wasm'),
      arg: IDL.encode(lInit({ IDL }), [[], []]),
      sender: controller.getPrincipal(),
      idlFactory: L_IDL,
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
    expect(await auction.registerAsset(TCYCLES_LEDGER, 1_000n)).toHaveProperty('Ok');
    auction.setIdentity(user);

    // deposit 10T cycles and let the consolidation move them to the main account
    await ledger.issueTokens(
      { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      10_000_000_000_000n,
    );
    await auction.icrc84_notify({ token: TCYCLES_LEDGER });
    await pic.advanceTime(10 * 60_000);
    for (let i = 0; i < 50; i++) await pic.tick();
    expect(await held()).toEqual(10_000_000_000_000n - FEE);
    expect(await credit()).toEqual(await held());
  });

  afterEach(async () => {
    await pic?.tearDown();
  });

  test('should charge the fees the cycles ledger kept to the user when a withdrawal fails', async () => {
    const target = Principal.fromText('aaaaa-aa');
    for (const amount of [1_000_000_000_000n, 150_000_000n]) {
      const res = await auction.cycles_withdraw({ to: target, amount });
      expect(res).toHaveProperty('Err.FailedToWithdraw');
    }
    // 1T cost two fees, 150M (below two fees) was kept completely
    expect(await held()).toEqual(10_000_000_000_000n - FEE - 2n * FEE - 150_000_000n);
    expect(await credit()).toEqual(await held());
  });

  // the cycles ledger rejected the call, so nobody can tell whether it sent the cycles
  const adminApi = () => {
    const a = pic.createActor<AdminService>({ idlFactory: adminIdl, canisterId: auctionPrincipal });
    a.setIdentity(admin);
    return a;
  };
  const failNextWithdraw = (failure: 'executed' | 'notExecuted') =>
    pic.updateCall({
      canisterId: TCYCLES_LEDGER,
      method: 'failNextWithdraw',
      arg: IDL.encode([IDL.Opt(IDL.Variant({ executed: IDL.Null, notExecuted: IDL.Null }))], [[{ [failure]: null }]]),
      sender: controller.getPrincipal(),
    });
  const target = Principal.fromText('aaaaa-aa');
  const amount = 1_000_000_000_000n;

  test('should not refund a withdrawal the cycles ledger may have executed', async () => {
    const before = await credit();
    await failNextWithdraw('executed');
    await expect(auction.cycles_withdraw({ to: target, amount })).rejects.toThrow(/outcome unknown/);
    // the cycles were sent: the credit stays deducted
    expect(await held()).toEqual(before - amount);
    expect(await credit()).toEqual(before - amount);

    const [[id, withdrawal]] = await adminApi().queryUnresolvedDirectWithdrawals();
    expect(withdrawal).toEqual({
      user: user.getPrincipal(),
      destination: { cyclesDirect: target },
      amount,
      refund: amount,
    });
    expect(await adminApi().resolveDirectWithdrawal(id, true, [])).toEqual(true);
    expect(await adminApi().queryUnresolvedDirectWithdrawals()).toEqual([]);
    expect(await credit()).toEqual(before - amount);
  });

  test('should return the credit once a withdrawal is settled as not executed', async () => {
    const before = await credit();
    await failNextWithdraw('notExecuted');
    await expect(auction.cycles_withdraw({ to: target, amount })).rejects.toThrow(/outcome unknown/);
    expect(await credit()).toEqual(before - amount);

    const [[id]] = await adminApi().queryUnresolvedDirectWithdrawals();
    expect(await adminApi().resolveDirectWithdrawal(id, false, [])).toEqual(true);
    expect(await credit()).toEqual(before);
    expect(await held()).toEqual(before);
  });

  test('should refund at once when the cycles ledger did not run the call', async () => {
    const before = await credit();
    await pic.stopCanister({ canisterId: TCYCLES_LEDGER, sender: controller.getPrincipal() });
    await expect(auction.cycles_withdraw({ to: target, amount })).rejects.toThrow(/is stopped/);
    await pic.startCanister({ canisterId: TCYCLES_LEDGER, sender: controller.getPrincipal() });
    expect(await credit()).toEqual(before);
    expect(await held()).toEqual(before);
    expect(await adminApi().queryUnresolvedDirectWithdrawals()).toEqual([]);
  });
});
