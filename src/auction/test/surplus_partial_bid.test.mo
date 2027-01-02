import Array "mo:core/Array";
import Nat "mo:core/Nat";
import Prim "mo:prim";

import Auction "../src/lib";
import {
  init;
  createFt;
  generateUsers;
} "./test.util";

// A bid that is filled partly at its own price could pay 1 unit less than the sellers received.
// Then `assert quoteSurplus >= 0` failed, and all later sessions failed in the same way.
func partialFill(
  bidVolume : Nat,
  askVolumes : [Nat],
  price : Float,
  lock : Nat,
) {
  let (auction, runtime, _) = init(0, 0, 0);
  let ft = createFt(auction);
  let users = generateUsers(askVolumes.size() + 1);

  // exactly the credit that the bid needs, so that nothing can hide a wrong charge
  ignore auction.appendCredit(users[0], 0, lock);
  let #ok(bidId, _) = auction.placeOrder(
    users[0],
    #bid,
    ft,
    #delayed,
    bidVolume,
    price,
    null,
    runtime,
  ) else Prim.trap("bid refused " # debug_show (bidVolume, price, lock));
  assert auction.getCredit(users[0], 0).available == 0;

  var sold = 0;
  for ((i, volume) in askVolumes.enumerate()) {
    sold += volume;
    ignore auction.appendCredit(users[i + 1], ft, volume);
    let #ok _ = auction.placeOrder(
      users[i + 1],
      #ask,
      ft,
      #delayed,
      volume,
      price,
      null,
      runtime,
    ) else Prim.trap("ask refused " # debug_show (volume, price));
  };
  assert sold < bidVolume;

  auction.processAsset(ft, runtime);

  // all quote tokens are still there, and cancelling the rest releases the whole lock
  assert auction.getCredit(users[0], ft).available == sold;
  let #ok _ = auction.cancelOrder(
    users[0],
    #bid,
    bidId,
    null,
    runtime,
  ) else Prim.trap("not cancelled");
  assert auction.getCredit(users[0], 0).locked == 0;
  var total = auction.getCredit(users[0], 0).total + auction.users.quoteSurplus;
  for (i in askVolumes.keys()) {
    total += auction.getCredit(users[i + 1], 0).total;
  };
  assert total == lock;
};

do {
  Prim.debugPrint("partial bid: examples that failed...");
  partialFill(
    4_000,
    [1_000],
    5.174,
    20_696,
  );
  partialFill(
    5_000,
    [2_000],
    0.137,
    685,
  );
  partialFill(
    570,
    [400],
    335.6,
    191_292,
  );
  partialFill(
    7_905_440,
    [6_398_820],
    11.05,
    87_355_112,
  );
};

do {
  Prim.debugPrint("partial bid: random volumes and prices...");
  let (_, runtime, _) = init(0, 0, 0);
  var seed = 1;
  func random(max : Nat) : Nat {
    seed := (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    seed / 8 % max;
  };
  for (_ in Nat.range(0, 300)) {
    // the price is digits / 10 ** scale
    let digits = 1 + random(99_999);
    let divisor = 10 ** random(8);
    let price = Prim.intToFloat(digits) / Prim.intToFloat(divisor);
    let step = runtime.getBaseVolumeStep(price) * 10 ** random(4);
    let parts = 1 + random(3);
    let asks = Array.tabulate<Nat>(parts, func _ = (20 + random(500)) * step);
    let sold = asks.foldLeft<Nat, Nat>(0, func(a, b) = a + b);
    let bid = sold + (1 + random(500)) * step;
    partialFill(
      bid,
      asks,
      price,
      (bid * digits + divisor - 1) / divisor,
    );
  };
};
