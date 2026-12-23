import Prim "mo:prim";

import Auction "../src/lib";

import { init; createFt } "./test.util";

// Regression tests: a rolled back withdrawal must return the credit to the user's current account,
// even if another withdrawal emptied and deleted the account in the meantime.

do {
  Prim.debugPrint("two failed withdrawals, the second one empties the account, should return all credit...");
  let (auction, _, user) = init(0, 3, 5);
  let ft = createFt(auction);
  ignore auction.appendCredit(user, ft, 100_000);

  let #ok(_, rollback1, _) = auction.deductCredit(user, ft, 50_000, null) else Prim.trap("first deduction failed");
  let #ok(_, rollback2, _) = auction.deductCredit(user, ft, 50_000, null) else Prim.trap("second deduction failed");
  assert auction.getCredit(user, ft).available == 0;

  rollback2();
  rollback1();

  assert auction.getCredit(user, ft).available == 100_000;
};

do {
  Prim.debugPrint("a failed withdrawal after another one emptied the account should return its credit...");
  let (auction, _, user) = init(0, 3, 5);
  let ft = createFt(auction);
  ignore auction.appendCredit(user, ft, 100_000);

  let #ok(_, rollback1, _) = auction.deductCredit(user, ft, 50_000, null) else Prim.trap("first deduction failed");
  let #ok(_, _, done2) = auction.deductCredit(user, ft, 50_000, null) else Prim.trap("second deduction failed");
  done2();

  rollback1();

  assert auction.getCredit(user, ft).available == 50_000;
};

do {
  Prim.debugPrint("a failed withdrawal after a new deposit should add to the new credit...");
  let (auction, _, user) = init(0, 3, 5);
  let ft = createFt(auction);
  ignore auction.appendCredit(user, ft, 100_000);

  let #ok(_, rollback1, _) = auction.deductCredit(user, ft, 50_000, null) else Prim.trap("first deduction failed");
  let #ok(_, _, done2) = auction.deductCredit(user, ft, 50_000, null) else Prim.trap("second deduction failed");
  done2();
  ignore auction.appendCredit(user, ft, 7);

  rollback1();

  assert auction.getCredit(user, ft).available == 50_007;
};
