import Prim "mo:prim";
import Principal "mo:core/Principal";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt } "./test.util";

// Regression tests: dark (encrypted) orders must be consumed during settlement,
// i.e. each dark order executes at most its own volume, only once per session.

do {
  Prim.debugPrint("dark ask should be filled only once, regular ask at the same price gets the rest...");
  let (auction, runtime, buyer) = init(0, 3, 5);
  let ft = createFt(auction);
  let darkSeller = Principal.fromBlob("\01");
  let seller = Principal.fromBlob("\02");

  ignore auction.appendCredit(darkSeller, 0, 1_000_000); // for dark order book lock
  ignore auction.appendCredit(darkSeller, ft, 30_000);
  ignore auction.appendCredit(seller, ft, 10_000);
  ignore auction.appendCredit(buyer, 0, 100_000);

  ignore auction.manageDarkOrderBooks(darkSeller, [(ft, ?("\00", "\00"))], null, runtime);
  ignore auction.placeOrder(seller, #ask, ft, #delayed, 10_000, 1.0, null, runtime);
  ignore auction.placeOrder(buyer, #bid, ft, #delayed, 20_000, 1.0, null, runtime);
  // what decryption would produce: dark ask 10_000 @ 1.0
  auction.assets.getAsset(ft).darkOrderBooks.decrypted := ?[(darkSeller, ("\00", "\00"), [{ kind = #ask; price = 1.0; volume = 10_000 }])];

  auction.processAsset(ft, runtime);

  assert auction.getCredit(darkSeller, ft).total == 20_000; // sold exactly 10_000
  assert auction.getCredit(seller, ft).total == 0; // regular ask fully executed
  assert auction.getCredit(buyer, ft).total == 20_000;
};

do {
  Prim.debugPrint("dark bid should be filled only once, regular bid at the same price gets the rest...");
  let (auction, runtime, seller) = init(0, 3, 5);
  let ft = createFt(auction);
  let darkBuyer = Principal.fromBlob("\01");
  let buyer = Principal.fromBlob("\02");

  ignore auction.appendCredit(darkBuyer, 0, 1_100_000); // dark order book lock + funds for bids
  ignore auction.appendCredit(buyer, 0, 100_000);
  ignore auction.appendCredit(seller, ft, 20_000);

  ignore auction.manageDarkOrderBooks(darkBuyer, [(ft, ?("\00", "\00"))], null, runtime);
  ignore auction.placeOrder(buyer, #bid, ft, #delayed, 10_000, 1.0, null, runtime);
  ignore auction.placeOrder(seller, #ask, ft, #delayed, 20_000, 1.0, null, runtime);
  auction.assets.getAsset(ft).darkOrderBooks.decrypted := ?[(darkBuyer, ("\00", "\00"), [{ kind = #bid; price = 1.0; volume = 10_000 }])];

  auction.processAsset(ft, runtime);

  assert auction.getCredit(darkBuyer, ft).total == 10_000; // bought exactly 10_000
  assert auction.getCredit(buyer, ft).total == 10_000; // regular bid fully executed
  assert auction.getCredit(seller, ft).total == 0;
};

do {
  Prim.debugPrint("zero-volume dark order should not block settlement...");
  let (auction, runtime, buyer) = init(0, 3, 5);
  let ft = createFt(auction);
  let darkSeller = Principal.fromBlob("\01");
  let seller = Principal.fromBlob("\02");

  ignore auction.appendCredit(darkSeller, 0, 1_000_000);
  ignore auction.appendCredit(darkSeller, ft, 1);
  ignore auction.appendCredit(seller, ft, 10_000);
  ignore auction.appendCredit(buyer, 0, 100_000);

  ignore auction.manageDarkOrderBooks(darkSeller, [(ft, ?("\00", "\00"))], null, runtime);
  ignore auction.placeOrder(seller, #ask, ft, #delayed, 10_000, 1.0, null, runtime);
  ignore auction.placeOrder(buyer, #bid, ft, #delayed, 10_000, 1.0, null, runtime);
  // zero-volume dark ask at the best price
  auction.assets.getAsset(ft).darkOrderBooks.decrypted := ?[(darkSeller, ("\00", "\00"), [{ kind = #ask; price = 0.5; volume = 0 }])];

  auction.processAsset(ft, runtime);

  assert auction.getCredit(seller, ft).total == 0;
  assert auction.getCredit(buyer, ft).total == 10_000;
  assert auction.getCredit(darkSeller, ft).total == 1;
};
