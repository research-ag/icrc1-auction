import Prim "mo:prim";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt } "./test.util";

// Regression tests: the dark order book lock must follow the books actually stored,
// even if the same asset is listed more than once in one manageDarkOrderBooks call.

let lockAmount = 1_000_000;

do {
  Prim.debugPrint("removing the same dark order book several times in one call should unlock only once...");
  let (auction, runtime, user) = init(0, 3, 5);
  let ft1 = createFt(auction);
  let ft2 = createFt(auction);
  ignore auction.appendCredit(user, 0, 3_000_000);
  ignore auction.placeOrder(user, #bid, ft2, #delayed, 2_000_000, 1.0, null, runtime);
  ignore auction.manageDarkOrderBooks(user, [(ft1, ?("\00", "\00"))], null, runtime);
  assert auction.getCredit(user, 0).locked == 2_000_000 + lockAmount;

  ignore auction.manageDarkOrderBooks(user, [(ft1, null), (ft1, null), (ft1, null)], null, runtime);

  // only the dark book lock is released, the bid stays fully locked
  assert auction.getCredit(user, 0).locked == 2_000_000;
};

do {
  Prim.debugPrint("placing the same dark order book several times in one call should lock only once...");
  let (auction, runtime, user) = init(0, 3, 5);
  let ft = createFt(auction);
  ignore auction.appendCredit(user, 0, 3_000_000);

  ignore auction.manageDarkOrderBooks(user, [(ft, ?("\00", "\00")), (ft, ?("\01", "\01"))], null, runtime);

  assert auction.getCredit(user, 0).locked == lockAmount;
  ignore auction.manageDarkOrderBooks(user, [(ft, null)], null, runtime);
  assert auction.getCredit(user, 0).locked == 0;
};

do {
  Prim.debugPrint("placing and removing the same dark order book in one call should follow the last entry...");
  let (auction, runtime, user) = init(0, 3, 5);
  let ft = createFt(auction);
  ignore auction.appendCredit(user, 0, 3_000_000);

  ignore auction.manageDarkOrderBooks(user, [(ft, ?("\00", "\00")), (ft, null)], null, runtime);
  assert auction.getCredit(user, 0).locked == 0;

  ignore auction.manageDarkOrderBooks(user, [(ft, null), (ft, ?("\00", "\00"))], null, runtime);
  assert auction.getCredit(user, 0).locked == lockAmount;
};
