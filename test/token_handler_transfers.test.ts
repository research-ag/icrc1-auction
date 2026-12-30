import { Actor, createIdentity, PocketIc } from '@dfinity/pic';
import { Principal } from '@dfinity/principal';
import { IDL } from '@dfinity/candid';
import { resolve } from 'node:path';
import { readFileSync } from 'fs';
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
import { idlFactory as C_IDL, init as cInit } from '../frontend/src/bindings/declarations/crypto.did.js';

// the admin functions for token-handler transfers are not in the public did
type Account = { owner: Principal; subaccount: [] | [Uint8Array] };
type Transfer = {
  kind:
    | { withdrawal: { p: [] | [Principal]; to: Account; creditAmount: bigint } }
    | { consolidation: { p: Principal } }
    | { allowanceDeposit: { p: Principal; creditAmount: bigint } };
};
type RetryResult =
  | { Ok: { executedNow: bigint } | { executedBefore: bigint } }
  | { Err: { RetriesNotAllowed: null } | { NotFound: null } | { NotRepeatable: null } | { StillUnknown: string } };
interface AdminService {
  queryTokenHandlerUnresolvedTransfers: (ledger: Principal) => Promise<[bigint, Transfer][]>;
  resolveTokenHandlerTransfer: (ledger: Principal, id: bigint, executed: boolean) => Promise<boolean>;
  retryTokenHandlerTransfer: (ledger: Principal, id: bigint) => Promise<RetryResult>;
  allowTokenHandlerRetries: (ledger: Principal, allowed: boolean) => Promise<undefined>;
  isTokenHandlerTransfersPaused: (ledger: Principal) => Promise<boolean>;
  isTokenHandlerFrozen: (ledger: Principal) => Promise<boolean>;
  resumeTokenHandlerTransfers: (ledger: Principal) => Promise<undefined>;
}
const adminIdl: IDL.InterfaceFactory = ({ IDL }) => {
  const Account = IDL.Record({ owner: IDL.Principal, subaccount: IDL.Opt(IDL.Vec(IDL.Nat8)) });
  const Transfer = IDL.Record({
    kind: IDL.Variant({
      withdrawal: IDL.Record({ p: IDL.Opt(IDL.Principal), to: Account, creditAmount: IDL.Nat }),
      consolidation: IDL.Record({ p: IDL.Principal }),
      allowanceDeposit: IDL.Record({ p: IDL.Principal, creditAmount: IDL.Nat }),
    }),
  });
  const RetryResult = IDL.Variant({
    Ok: IDL.Variant({ executedNow: IDL.Nat, executedBefore: IDL.Nat }),
    Err: IDL.Variant({
      RetriesNotAllowed: IDL.Null,
      NotFound: IDL.Null,
      NotRepeatable: IDL.Null,
      StillUnknown: IDL.Text,
    }),
  });
  return IDL.Service({
    queryTokenHandlerUnresolvedTransfers: IDL.Func([IDL.Principal], [IDL.Vec(IDL.Tuple(IDL.Nat, Transfer))], ['query']),
    resolveTokenHandlerTransfer: IDL.Func([IDL.Principal, IDL.Nat, IDL.Bool], [IDL.Bool], []),
    retryTokenHandlerTransfer: IDL.Func([IDL.Principal, IDL.Nat], [RetryResult], []),
    allowTokenHandlerRetries: IDL.Func([IDL.Principal, IDL.Bool], [], []),
    isTokenHandlerTransfersPaused: IDL.Func([IDL.Principal], [IDL.Bool], ['query']),
    isTokenHandlerFrozen: IDL.Func([IDL.Principal], [IDL.Bool], ['query']),
    resumeTokenHandlerTransfers: IDL.Func([IDL.Principal], [], []),
  });
};

// Transfers whose outcome is unknown: the ledger rejected the call, so nobody can tell whether the tokens moved.
// token-handler keeps such a transfer until an admin settles it; the user's credit must follow the decision.
describe('token-handler transfers with an unknown outcome', () => {
  let serverUrl: string;
  let pic: PocketIc;

  let ledger: Actor<LService>;
  let ledgerPrincipal: Principal;
  let auction: Actor<AService>;
  let adminActor: Actor<AdminService>;

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const user = createIdentity('user');
  const userAccount = { owner: user.getPrincipal(), subaccount: [] as [] };

  const credit = async () => {
    auction.setIdentity(user);
    return (await auction.icrc84_query([ledgerPrincipal]))[0]?.[1].credit ?? 0n;
  };
  const withdraw = (amount: bigint) => {
    auction.setIdentity(user);
    return auction.icrc84_withdraw({ token: ledgerPrincipal, to: userAccount, amount, expected_fee: [] });
  };
  const unresolved = () => adminActor.queryTokenHandlerUnresolvedTransfers(ledgerPrincipal);

  beforeAll(() => {
    serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
  });

  beforeEach(async () => {
    pic = await PocketIc.create(serverUrl);
    await pic.setTime(1711029457000);

    const setupLedger = () =>
      pic.setupCanister({
        wasm: resolve(__dirname, '../.mops/.build/icrc1_ledger_mock.wasm'),
        arg: IDL.encode(lInit({ IDL }), [[], []]),
        sender: controller.getPrincipal(),
        idlFactory: L_IDL,
      });
    const quote = await setupLedger();
    const l = await setupLedger();
    ledgerPrincipal = l.canisterId;
    ledger = l.actor as any;

    const c = await pic.setupCanister({
      wasm: resolve(__dirname, '../target/wasm32-unknown-unknown/release/crypto_mock.wasm'),
      arg: IDL.encode(cInit({ IDL }), ['123qwe']),
      sender: controller.getPrincipal(),
      idlFactory: C_IDL,
    });
    const a = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_auction_development.wasm'),
      arg: IDL.encode(aInit({ IDL }), [[quote.canisterId], [admin.getPrincipal()], [c.canisterId]]),
      sender: controller.getPrincipal(),
      idlFactory: A_IDL,
    });
    auction = a.actor as any;
    adminActor = pic.createActor<AdminService>({ idlFactory: adminIdl, canisterId: a.canisterId });
    adminActor.setIdentity(admin);

    let attemptsLeft = 50;
    while ((await auction.icrc84_supported_tokens()).length === 0) {
      if (--attemptsLeft === 0) throw new Error('Timed out waiting for quote token to be registered');
      await pic.tick();
    }
    auction.setIdentity(admin);
    expect(await auction.registerAsset(ledgerPrincipal, 1_000n)).toEqual({ Ok: 1n });

    await ledger.issueTokens(
      { owner: a.canisterId, subaccount: await auction.principalToSubaccount(user.getPrincipal()) },
      10_000n,
    );
    auction.setIdentity(user);
    await auction.icrc84_notify({ token: ledgerPrincipal });
    expect(await credit()).toEqual(10_000n);
  });

  afterEach(async () => {
    await pic?.tearDown();
  });

  test('should give the credit back when the withdrawal was not executed', async () => {
    await ledger.failNextTransfer([{ notExecuted: null }]);
    await expect(withdraw(4_000n)).rejects.toThrow(/outcome unknown/);
    expect(await credit()).toEqual(6_000n);

    const [[id, transfer]] = await unresolved();
    expect(transfer.kind).toEqual({
      withdrawal: { p: [user.getPrincipal()], to: { ...userAccount, subaccount: [] }, creditAmount: 4_000n },
    });
    expect(await adminActor.resolveTokenHandlerTransfer(ledgerPrincipal, id, false)).toEqual(true);

    expect(await credit()).toEqual(10_000n);
    expect(await unresolved()).toEqual([]);
    expect(await withdraw(10_000n)).toHaveProperty('Ok');
    expect(await ledger.icrc1_balance_of(userAccount)).toEqual(10_000n);
  });

  test('should keep the credit deducted when the withdrawal was executed', async () => {
    await ledger.failNextTransfer([{ executed: null }]);
    await expect(withdraw(4_000n)).rejects.toThrow(/outcome unknown/);
    expect(await ledger.icrc1_balance_of(userAccount)).toEqual(4_000n);

    const [[id]] = await unresolved();
    expect(await adminActor.resolveTokenHandlerTransfer(ledgerPrincipal, id, true)).toEqual(true);
    // settled only once
    expect(await adminActor.resolveTokenHandlerTransfer(ledgerPrincipal, id, false)).toEqual(false);

    expect(await credit()).toEqual(6_000n);
    expect(await adminActor.isTokenHandlerFrozen(ledgerPrincipal)).toEqual(false);
    expect(await withdraw(6_000n)).toHaveProperty('Ok');
    expect(await ledger.icrc1_balance_of(userAccount)).toEqual(10_000n);
  });

  test('should settle a withdrawal with a retry once retries are allowed', async () => {
    await ledger.failNextTransfer([{ notExecuted: null }]);
    await expect(withdraw(4_000n)).rejects.toThrow(/outcome unknown/);
    const [[id]] = await unresolved();

    expect(await adminActor.retryTokenHandlerTransfer(ledgerPrincipal, id)).toEqual({
      Err: { RetriesNotAllowed: null },
    });
    await adminActor.allowTokenHandlerRetries(ledgerPrincipal, true);
    expect(await adminActor.retryTokenHandlerTransfer(ledgerPrincipal, id)).toHaveProperty('Ok.executedNow');

    expect(await ledger.icrc1_balance_of(userAccount)).toEqual(4_000n);
    expect(await credit()).toEqual(6_000n);
    expect(await unresolved()).toEqual([]);
  });

  test('should credit an allowance deposit once it is settled as executed', async () => {
    await ledger.issueTokens(userAccount, 5_000n);
    await ledger.failNextTransfer([{ executed: null }]);
    auction.setIdentity(user);
    await expect(
      auction.icrc84_deposit({ token: ledgerPrincipal, amount: 3_000n, from: userAccount, expected_fee: [] }),
    ).rejects.toThrow(/outcome unknown/);
    expect(await credit()).toEqual(10_000n);

    const [[id, transfer]] = await unresolved();
    expect(transfer.kind).toEqual({ allowanceDeposit: { p: user.getPrincipal(), creditAmount: 3_000n } });
    expect(await adminActor.resolveTokenHandlerTransfer(ledgerPrincipal, id, true)).toEqual(true);

    expect(await credit()).toEqual(13_000n);
    expect(await ledger.icrc1_balance_of(userAccount)).toEqual(2_000n);
  });

  test('should keep the credit while transfers are paused', async () => {
    // three unknown outcomes in a row pause the transfers of this token
    for (let i = 0; i < 3; i++) {
      await ledger.failNextTransfer([{ notExecuted: null }]);
      await expect(withdraw(1_000n)).rejects.toThrow(/outcome unknown/);
    }
    expect(await adminActor.isTokenHandlerTransfersPaused(ledgerPrincipal)).toEqual(true);
    expect(await credit()).toEqual(7_000n);

    expect(await withdraw(1_000n)).toEqual({ Err: { CallLedgerError: { message: 'Try later' } } });
    expect(await credit()).toEqual(7_000n);

    await adminActor.resumeTokenHandlerTransfers(ledgerPrincipal);
    expect(await withdraw(1_000n)).toHaveProperty('Ok');
    expect(await credit()).toEqual(6_000n);
    expect(await unresolved()).toHaveLength(3);
  });
});
