import Prim "mo:prim";
import Principal "mo:core/Principal";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt } "./test.util";

// Regression test: decrypted dark orders must pass the same validation as regular orders.
// Invalid ones are skipped, valid ones in the same book still execute.

do {
  Prim.debugPrint("invalid dark orders should be skipped...");
  let (auction, runtime, buyer) = init(0, 3, 5);
  let ft = createFt(auction);
  let darkUser = Principal.fromBlob("\03");
  ignore auction.appendCredit(buyer, 0, 1_000_000);
  ignore auction.appendCredit(darkUser, 0, 1_000_000); // dark order book lock
  ignore auction.appendCredit(darkUser, ft, 100_000);
  ignore auction.placeOrder(buyer, #bid, ft, #delayed, 100_000, 2.0, null, runtime);
  ignore auction.manageDarkOrderBooks(darkUser, [(ft, ?("\00", "\00"))], null, runtime);
  auction.assets.getAsset(ft).darkOrderBooks.decrypted := ?[(
    darkUser,
    ("\00", "\00"),
    [
      { kind = #ask; price = 1.0; volume = 0 }, // zero volume
      { kind = #ask; price = 1.23456; volume = 10_000 }, // more than 5 price digits
      { kind = #ask; price = 1.0; volume = 10 }, // below min ask volume (20)
      { kind = #ask; price = 1.0; volume = 1_500 }, // violates volume step 1_000
      { kind = #ask; price = 1.0; volume = 5_000 }, // valid
    ],
  )];

  auction.processAsset(ft, runtime);

  // only the valid dark ask executed
  assert auction.getCredit(darkUser, ft).total == 95_000;
  assert auction.getCredit(buyer, ft).total == 5_000;
};
