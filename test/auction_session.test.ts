import { Actor, createIdentity, PocketIc, SubnetStateType, type Identity } from '@dfinity/pic';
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
  AuctionQuerySelection,
  idlFactory as A_IDL,
  init as aInit,
} from '../frontend/src/bindings/declarations/icrc1_auction.did.js';
import { idlFactory as C_IDL, init as cInit } from '../frontend/src/bindings/declarations/crypto.did.js';

// Sessions that don't fit into one message: a session stops after an asset when it has used 1B instructions and goes
// on with the next asset in a new message (a chunk).
describe('auction sessions', () => {
  let serverUrl: string;
  let pic: PocketIc;

  let auction: Actor<AService>;
  let auctionPrincipal: Principal;
  let cryptoPrincipal: Principal;
  const ledgers: { id: Principal; actor: Actor<LService> }[] = [];

  const controller = createIdentity('controller');
  const admin = createIdentity('admin');
  const buyer = createIdentity('buyer');
  const seller = createIdentity('seller');

  const selection: AuctionQuerySelection = {
    bids: [],
    credits: [],
    asks: [],
    dark_order_books: [],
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
  };

  const sessionCounter = async () => (await auction.nextSession()).counter;
  // the session that the token is waiting for: one more than the session counter once the token is settled
  const tokenSession = async (token: Principal) =>
    (await auction.auction_query([token], { ...selection, session_numbers: [true] })).session_numbers[0][1];
  // price history entries of the token for a session, one per settlement
  const settlements = async (token: Principal, session: bigint) =>
    (await auction.auction_query([token], { ...selection, price_history: [[1000n, 0n, false]] })).price_history.filter(
      ([, s]) => s === session,
    ).length;
  const metric = async (name: string) => {
    const metrics = await auction
      .http_request({ method: 'GET', url: '/metrics?', body: new Uint8Array(), headers: [] })
      .then(r => new TextDecoder().decode(r.body as Uint8Array));
    return metrics.match(new RegExp(`^${name}\\{[^}]*\\} (\\d+)`, 'm'))?.[1];
  };

  // while held, the crypto canister doesn't answer decrypt_vetkey
  const setHold = (hold: boolean) =>
    pic.updateCall({
      canisterId: cryptoPrincipal,
      method: 'set_hold',
      arg: IDL.encode([IDL.Bool], [hold]),
      sender: controller.getPrincipal(),
    });

  const runSession = async () => {
    const expected = (await sessionCounter()) + 1n;
    await pic.advanceTime(30 * 60_000);
    for (let i = 0; i < 50 && (await sessionCounter()) < expected; i++) await pic.tick();
    expect(await sessionCounter()).toEqual(expected);
  };

  const prepareDeposit = async (identity: Identity, ledger: number, amount: bigint) => {
    await ledgers[ledger].actor.issueTokens(
      { owner: auctionPrincipal, subaccount: await auction.principalToSubaccount(identity.getPrincipal()) },
      amount,
    );
    auction.setIdentity(identity);
    await auction.icrc84_notify({ token: ledgers[ledger].id });
  };

  // matching orders for the first base token: settling them takes about 1.4B instructions, more than one chunk
  const PAIRS = 12_000;
  const placeMatchingOrders = async () => {
    const token = ledgers[1].id;
    for (const [identity, place, basePrice] of [
      [buyer, auction.placeBids, 5],
      [seller, auction.placeAsks, 1],
    ] as const) {
      auction.setIdentity(identity);
      for (let start = 0; start < PAIRS; start += 1000) {
        const orders = Array.from(
          { length: 1000 },
          (_, i) => [token, { delayed: null }, 5_000n, basePrice + (start + i) * 0.0001] as const,
        );
        const results = await place(orders as any, []);
        expect(results.filter(r => !('Ok' in r))).toEqual([]);
      }
    }
  };

  beforeAll(() => {
    serverUrl = readFileSync(resolve(tmpdir(), 'pic_server_url.txt'), 'utf-8');
  });

  beforeEach(async () => {
    // the crypto canister on another subnet, as on mainnet: calls to it take a few rounds
    pic = await PocketIc.create(serverUrl, {
      application: [{ state: { type: SubnetStateType.New } }, { state: { type: SubnetStateType.New } }],
    });
    await pic.setTime(1711029457000);
    const [auctionSubnet, cryptoSubnet] = await pic.getApplicationSubnets();

    ledgers.length = 0;
    for (let i = 0; i < 3; i++) {
      const l = await pic.setupCanister({
        wasm: resolve(__dirname, '../.mops/.build/icrc1_ledger_mock.wasm'),
        targetSubnetId: auctionSubnet.id,
        arg: IDL.encode(lInit({ IDL }), [[`MCK_${i}`], []]),
        sender: controller.getPrincipal(),
        idlFactory: L_IDL,
      });
      ledgers.push({ id: l.canisterId, actor: l.actor as any });
    }

    const c = await pic.setupCanister({
      wasm: resolve(__dirname, '../target/wasm32-unknown-unknown/release/crypto_mock.wasm'),
      targetSubnetId: cryptoSubnet.id,
      arg: IDL.encode(cInit({ IDL }), ['123qwe']),
      sender: controller.getPrincipal(),
      idlFactory: C_IDL,
    });
    cryptoPrincipal = c.canisterId;

    const a = await pic.setupCanister({
      wasm: resolve(__dirname, '../.mops/.build/icrc1_auction_development.wasm'),
      targetSubnetId: auctionSubnet.id,
      arg: IDL.encode(aInit({ IDL }), [[ledgers[0].id], [admin.getPrincipal()], [c.canisterId]]),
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
    expect(await auction.registerAsset(ledgers[1].id, 1_000n)).toEqual({ Ok: 1n });
    expect(await auction.registerAsset(ledgers[2].id, 1_000n)).toEqual({ Ok: 2n });

    await prepareDeposit(buyer, 0, 1_000_000_000_000n);
    await prepareDeposit(seller, 1, 1_000_000_000_000n);
    await prepareDeposit(seller, 2, 1_000_000_000_000n);
    await runSession();
  });

  afterEach(async () => {
    await pic?.tearDown();
  });

  test('should settle a session in several chunks', async () => {
    await placeMatchingOrders();
    auction.setIdentity(buyer);
    await auction.placeBids([[ledgers[2].id, { delayed: null }, 5_000n, 3]], []);
    auction.setIdentity(seller);
    await auction.placeAsks([[ledgers[2].id, { delayed: null }, 5_000n, 2]], []);
    const session = await sessionCounter();

    await runSession();

    expect(await metric('session_chunks')).toEqual('2');
    expect(await settlements(ledgers[1].id, session)).toEqual(1);
    expect(await settlements(ledgers[2].id, session)).toEqual(1);
    auction.setIdentity(seller);
    expect((await auction.auction_query([], { ...selection, asks: [true] })).asks).toEqual([]);
  }, 120_000);

  // Regression test: only the first chunk of a session ran under the scheduler's lock. When a later chunk waited
  // longer than the session interval, the next session started alongside it and settled the same token twice.
  test('should not start a session while the previous one is still running', async () => {
    await placeMatchingOrders();
    // a dark order book for the second base token: its chunk waits for the crypto canister
    auction.setIdentity(buyer);
    const book = Uint8Array.from(Buffer.from('bid:5000:3', 'utf-8'));
    await auction.manageDarkOrderBooks([[ledgers[2].id, [[book, book]]]], []);
    const session = await sessionCounter();

    // start the session, the second chunk waits for the crypto canister until it is released
    await setHold(true);
    await pic.advanceTime(30 * 60_000);
    let attemptsLeft = 50;
    while ((await tokenSession(ledgers[1].id)) === session) {
      if (--attemptsLeft === 0) throw new Error('First chunk did not finish');
      await pic.tick();
    }

    // the next session is due while the second chunk still waits
    await pic.advanceTime(30 * 60_000);
    for (let i = 0; i < 30; i++) await pic.tick();
    expect(await sessionCounter()).toEqual(session);

    await setHold(false);
    for (let i = 0; i < 30; i++) await pic.tick();

    expect(await sessionCounter()).toEqual(session + 1n);
    // the second base token was settled once, in this session
    expect(await tokenSession(ledgers[2].id)).toEqual(session + 1n);
    expect(await settlements(ledgers[2].id, session)).toEqual(1);

    // later sessions run as usual
    await runSession();
    expect(await settlements(ledgers[2].id, session + 1n)).toEqual(1);
  }, 120_000);
});
