import Prim "mo:prim";
import Principal "mo:core/Principal";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";

import { init; createFt } "./test.util";

// Regression tests: dark order books are decrypted with an await before the session is processed.
// Changes users make to their books during that await must be respected by the settlement.
// The tests simulate the await: a snapshot is taken, users change books, then the decrypted data
// for the snapshot is written as decryptDarkOrderBooks would do.

let lockAmount = 1_000_000;

do {
  Prim.debugPrint("dark order book cancelled during decryption should not be unlocked twice...");
  let (auction, runtime, user) = init(0, 3, 5);
  let ft1 = createFt(auction);
  let ft2 = createFt(auction);
  let other = Principal.fromBlob("\02");
  ignore auction.appendCredit(user, 0, 4_000_000);
  ignore auction.appendCredit(other, 0, 2_000_000);
  ignore auction.placeOrder(user, #bid, ft2, #delayed, 2_000_000, 1.0, null, runtime);
  ignore auction.manageDarkOrderBooks(user, [(ft1, ?("\00", "\00"))], null, runtime);
  ignore auction.manageDarkOrderBooks(other, [(ft1, ?("\01", "\01"))], null, runtime);
  // decryption starts with [user, other], user cancels the book meanwhile
  ignore auction.manageDarkOrderBooks(user, [(ft1, null)], null, runtime);
  assert auction.getCredit(user, 0).locked == 2_000_000;
  auction.assets.getAsset(ft1).darkOrderBooks.decrypted := ?[(user, ("\00", "\00"), [{ kind = #bid; price = 1.0; volume = 1_000 }]), (other, ("\01", "\01"), [])];

  auction.processAsset(ft1, runtime);

  // the bid on ft2 is still fully locked, the cancelled dark book did not execute
  assert auction.getCredit(user, 0).locked == 2_000_000;
  assert auction.getCredit(user, ft1).total == 0;
};

do {
  Prim.debugPrint("dark order book placed during decryption should stay for the next session...");
  let (auction, runtime, user) = init(0, 3, 5);
  let ft = createFt(auction);
  let other = Principal.fromBlob("\02");
  ignore auction.appendCredit(user, 0, 2_000_000);
  ignore auction.appendCredit(other, 0, 2_000_000);
  ignore auction.manageDarkOrderBooks(other, [(ft, ?("\00", "\00"))], null, runtime);
  // decryption starts with [other], user places a book meanwhile
  ignore auction.manageDarkOrderBooks(user, [(ft, ?("\01", "\01"))], null, runtime);
  auction.assets.getAsset(ft).darkOrderBooks.decrypted := ?[(other, ("\00", "\00"), [])];

  auction.processAsset(ft, runtime);

  // user's book and its lock stay, other's book is consumed
  assert auction.nDarkOrderBooks(ft) == 1;
  assert auction.getCredit(user, 0).locked == lockAmount;
  assert auction.getCredit(other, 0).locked == 0;
};

do {
  Prim.debugPrint("dark order book replaced during decryption should not execute the old orders...");
  let (auction, runtime, user) = init(0, 3, 5);
  let ft = createFt(auction);
  let buyer = Principal.fromBlob("\02");
  ignore auction.appendCredit(user, 0, 1_000_000);
  ignore auction.appendCredit(user, ft, 10_000);
  ignore auction.appendCredit(buyer, 0, 100_000);
  ignore auction.placeOrder(buyer, #bid, ft, #delayed, 10_000, 1.0, null, runtime);
  ignore auction.manageDarkOrderBooks(user, [(ft, ?("\00", "\00"))], null, runtime);
  // decryption starts with the old book, user replaces it meanwhile
  ignore auction.manageDarkOrderBooks(user, [(ft, ?("\01", "\01"))], null, runtime);
  // decrypted old book: ask 10_000 @ 1.0
  auction.assets.getAsset(ft).darkOrderBooks.decrypted := ?[(user, ("\00", "\00"), [{ kind = #ask; price = 1.0; volume = 10_000 }])];

  auction.processAsset(ft, runtime);

  // old orders did not execute, the new book stays for the next session with its lock
  assert auction.getCredit(user, ft).total == 10_000;
  assert auction.nDarkOrderBooks(ft) == 1;
  assert auction.getCredit(user, 0).locked == lockAmount;
};
