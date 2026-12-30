import Prim "mo:prim";
import Principal "mo:core/Principal";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt } "./test.util";

// Regression test: if the dark order books could not be decrypted (crypto canister unavailable or not set),
// the session must still settle the regular orders. The undecryptable books are cancelled and their locks released.

let lockAmount = 1_000_000;

do {
  Prim.debugPrint("asset with dark order books that were not decrypted should still be processed...");
  let (auction, runtime, buyer) = init(0, 3, 5);
  let ft = createFt(auction);
  let seller = Principal.fromBlob("\02");
  let darkUser = Principal.fromBlob("\03");
  ignore auction.appendCredit(buyer, 0, 100_000);
  ignore auction.appendCredit(seller, ft, 10_000);
  ignore auction.appendCredit(darkUser, 0, 2_000_000);
  ignore auction.placeOrder(buyer, #bid, ft, #delayed, 10_000, 1.0, null, runtime);
  ignore auction.placeOrder(seller, #ask, ft, #delayed, 10_000, 1.0, null, runtime);
  ignore auction.manageDarkOrderBooks(darkUser, [(ft, ?("\00", "\00"))], null, runtime);
  assert auction.getCredit(darkUser, 0).locked == lockAmount;
  // decryption failed: `decrypted` was never set

  auction.processAsset(ft, runtime);

  // regular orders settled
  assert auction.getCredit(buyer, ft).total == 10_000;
  assert auction.getCredit(seller, ft).total == 0;
  // the dark order book is cancelled and its lock released
  assert auction.nDarkOrderBooks(ft) == 0;
  assert auction.getCredit(darkUser, 0).locked == 0;
  assert auction.getCredit(darkUser, 0).total == 2_000_000;
};
