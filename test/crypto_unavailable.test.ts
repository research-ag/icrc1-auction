import { Actor, createIdentity, PocketIc } from '@dfinity/pic';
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

// Regression test: dark order books that cannot be decrypted (here: no crypto canister configured)
// must not block the auction. Sessions keep running, regular orders settle, the books are cancelled
// and their locks released.

describe('Auction without a working crypto canister', () => {
  let pic: PocketIc;
  let auction: Actor<AService>;
  let auctionPrincipal: Principal;
  let quoteLedgerPrincipal: Principal;
  let ledgerPrincipal: Principal;
  const ledgers: Record<string, Actor<LService>> = {};

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const buyer = createIdentity('buyer');
  const seller = createIdentity('seller');
  const darkUser = createIdentity('darkUser');

  const setupLedger = async () => {
    const f = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_ledger_mock.wasm'),
      arg: IDL.encode(lInit({ IDL }), [[], []]),
      sender: controller.getPrincipal(),
      idlFactory: L_IDL,
    });
    ledgers[f.canisterId.toText()] = f.actor as any;
    return f.canisterId;
  };

  const deposit = async (who: ReturnType<typeof createIdentity>, ledger: Principal, amount: bigint) => {
    await ledgers[ledger.toText()].issueTokens(
      { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(who.getPrincipal()) },
      amount,
    );
    auction.setIdentity(who);
    await auction.icrc84_notify({ token: ledger });
  };

  const credit = async (who: ReturnType<typeof createIdentity>, ledger: Principal) => {
    auction.setIdentity(who);
    const [, info] = (await auction.icrc84_query([ledger]))[0] ?? [null, { credit: 0n }];
    return info.credit;
  };

  const startNewAuctionSession = async () => {
    const expectedCounter = (await auction.nextSession()).counter + 1n;
    await pic.advanceTime(30 * 60_000);
    await pic.tick();
    for (let retries = 20; (await auction.nextSession()).counter < expectedCounter; retries--) {
      if (retries === 0) throw new Error('Could not start new auction session');
      await pic.tick();
    }
  };

  beforeEach(async () => {
    const serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
    pic = await PocketIc.create(serverUrl);
    await pic.setTime(1711029457000);

    quoteLedgerPrincipal = await setupLedger();
    ledgerPrincipal = await setupLedger();

    const f = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_auction_development.wasm'),
      arg: IDL.encode(aInit({ IDL }), [[quoteLedgerPrincipal], [admin.getPrincipal()], []]),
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
    expect(await auction.registerAsset(ledgerPrincipal, 1_000n)).toHaveProperty('Ok');
    await startNewAuctionSession();
  });

  afterEach(async () => {
    await pic.tearDown();
  });

  test('should settle regular orders and cancel undecryptable dark order books', async () => {
    await deposit(buyer, quoteLedgerPrincipal, 100_000n);
    await deposit(seller, ledgerPrincipal, 10_000n);
    await deposit(darkUser, quoteLedgerPrincipal, 2_000_000n);

    auction.setIdentity(buyer);
    await auction.placeBids([[ledgerPrincipal, { delayed: null }, 10_000n, 1.0]], []);
    auction.setIdentity(seller);
    await auction.placeAsks([[ledgerPrincipal, { delayed: null }, 10_000n, 1.0]], []);
    auction.setIdentity(darkUser);
    const res = await auction.manageDarkOrderBooks(
      [[ledgerPrincipal, [[new Uint8Array([0]), new Uint8Array([0])]]]],
      [],
    );
    expect(res).toHaveProperty('Ok');

    await startNewAuctionSession();
    await startNewAuctionSession();

    expect(await credit(buyer, ledgerPrincipal)).toEqual(10_000n);
    expect(await credit(seller, ledgerPrincipal)).toEqual(0n);
    expect(await credit(darkUser, quoteLedgerPrincipal)).toEqual(2_000_000n);
    auction.setIdentity(darkUser);
    const state = await auction.auction_query([ledgerPrincipal], {
      bids: [],
      credits: [true],
      asks: [],
      dark_order_books: [true],
      deposit_history: [],
      price_history: [],
      immediate_price_history: [],
      transaction_history: [],
      session_numbers: [],
      last_prices: [],
      last_immediate_prices: [],
      order_book_info: [],
      immediate_order_book_info: [],
      reversed_history: [],
    });
    expect(state.dark_order_books).toEqual([]);
  });
});
