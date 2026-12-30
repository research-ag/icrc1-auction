import Prim "mo:prim";
import Principal "mo:core/Principal";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt } "./test.util";

// Regression tests: settling a partially filled bid must never need more quote credit than the bid has locked.

do {
  Prim.debugPrint("partial fill of a bid should not need free credit beyond its lock...");
  let (auction, runtime, bidder) = init(0, 3, 5);
  let ft = createFt(auction);
  let asker = Principal.fromBlob("\02");
  let price = 1.0014;

  ignore auction.appendCredit(bidder, 0, 1_000_000);
  ignore auction.appendCredit(asker, ft, 100);
  ignore auction.placeOrder(bidder, #bid, ft, #delayed, 10_000, price, null, runtime);
  // bidder withdraws all free funds, only the bid lock remains
  let c = auction.getCredit(bidder, 0);
  switch (auction.deductCredit(bidder, 0, c.available, null)) {
    case (#ok(_, _, done)) done();
    case (_) assert false;
  };
  let lockedBefore = auction.getCredit(bidder, 0).locked;
  ignore auction.placeOrder(asker, #ask, ft, #delayed, 100, price, null, runtime);

  auction.processAsset(ft, runtime);

  assert auction.getCredit(bidder, ft).total == 100;
  assert auction.getCredit(asker, ft).total == 0;
  let after = auction.getCredit(bidder, 0);
  // the rest of the bid is still fully locked, and the bidder paid at least the exact price floor
  assert after.locked >= 9_900 * 10_014 / 10_000;
  assert lockedBefore - after.total >= 100 * 10_014 / 10_000;
  // the rest of the bid can be cancelled
  ignore auction.manageOrders(bidder, ?#all(null), [], null, runtime);
  assert auction.getCredit(bidder, 0).locked == 0;
};
