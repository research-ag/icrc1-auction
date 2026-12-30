// @testmode replica
// (runs in a canister: the test is one message, with the canister's memory and instruction limits)
import Array "mo:core/Array";
import Float "mo:core/Float";
import Nat "mo:core/Nat";
import Prim "mo:prim";

import Auction "../src/lib";
import AssetsStorage "../src/assets_storage";

import { init; createFt } "./test.util";

// Regression test: order placement compared every new order with every order of the user and allocated memory for
// each comparison. Batches of a user with tens of thousands of orders ran out of memory.

persistent actor {
  public func runTests() : async () {
    Prim.debugPrint("one user should be able to place 30,000 orders in batches of 1,000...");
    let (auction, runtime, user) = init(0, 3, 5);
    let ft = createFt(auction);
    ignore auction.appendCredit(user, 0, 1_000_000_000_000_000);
    var placed = 0;
    while (placed < 30_000) {
      let batch = Array.tabulate<Auction.PlaceOrderAction>(
        1_000,
        func(i) = #bid(ft, #delayed, 5_000, Float.fromInt(10_000 + placed + i + 1) / 10_000),
      );
      switch (auction.manageOrders(user, null, batch, null, runtime)) {
        case (#ok _) {};
        case (#err _) Prim.trap("placement failed at " # debug_show placed);
      };
      placed += 1_000;
    };
    assert AssetsStorage.getAsset(auction.assets, ft).bids.delayed.size == 30_000;

    Prim.debugPrint("then 1,000 more orders, one call each (as placeBids does)...");
    for (i in Nat.range(0, 1_000)) {
      let price = Float.fromInt(10_000 + placed + i + 1) / 10_000;
      switch (auction.manageOrders(user, null, [#bid(ft, #delayed, 5_000, price)], null, runtime)) {
        case (#ok _) {};
        case (#err _) Prim.trap("single placement failed at " # debug_show i);
      };
    };
    assert AssetsStorage.getAsset(auction.assets, ft).bids.delayed.size == 31_000;

    Prim.debugPrint("an order cancelled in the same call should not conflict...");
    let oldest = auction.getOrders(user, #bid, ?ft)[0];
    switch (auction.manageOrders(user, ?#orders([#bid(oldest.0)]), [#bid(ft, #delayed, 5_000, oldest.1.price)], null, runtime)) {
      case (#ok _) {};
      case (#err _) Prim.trap("replacing at the same price failed");
    };

    Prim.debugPrint("conflicts should still be detected...");
    switch (auction.manageOrders(user, null, [#bid(ft, #delayed, 5_000, 1.0001)], null, runtime)) {
      case (#err(#placement({ error = #ConflictingOrder(#bid, ?_) }))) {};
      case (_) Prim.trap("same price was not detected");
    };
    ignore auction.appendCredit(user, ft, 1_000_000);
    switch (auction.manageOrders(user, null, [#ask(ft, #delayed, 5_000, 2.0)], null, runtime)) {
      case (#err(#placement({ error = #ConflictingOrder(#bid, ?_) }))) {};
      case (_) Prim.trap("ask below the user's bids was not detected");
    };
  };
};
