import Prim "mo:prim";
import Principal "mo:core/Principal";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt; generateUsers } "./test.util";

// Regression test: quote volumes between 2^52 and 2^53 must not make the quote surplus negative.

do {
  Prim.debugPrint("quote volumes in [2^52, 2^53) should not produce negative surplus...");
  let (auction, runtime, _) = init(0, 3, 5);
  let ft = createFt(auction);
  let users = generateUsers(4);
  let volume = 4_053_280_197_435_900;
  let price = 1.1111;

  for (i in [0, 1, 2].vals()) {
    ignore auction.appendCredit(users[i], 0, 10 ** 30);
    ignore auction.placeOrder(users[i], #bid, ft, #delayed, volume, price, null, runtime);
  };
  ignore auction.appendCredit(users[3], ft, 10 ** 30);
  ignore auction.placeOrder(users[3], #ask, ft, #delayed, 3 * volume, price, null, runtime);

  auction.processAsset(ft, runtime);

  assert auction.getCredit(users[3], ft).total == 10 ** 30 - 3 * volume;
};
