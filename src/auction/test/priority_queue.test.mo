// @testmode replica
// (the interpreter's stack is too large to show the overflow)
import Nat "mo:core/Nat";
import Order "mo:core/Order";
import Prim "mo:prim";
import PureList "mo:core/pure/List";

import PriorityQueue "../src/models/priority_queue";

// Regression tests: inserting at the end of a long queue and deleting its last item recursed once per item and
// overflowed the stack

persistent actor {
  public func runTests() : async () {
    // higher number = higher priority
    let compare = func(a : Nat, b : Nat) : Order.Order = Nat.compare(a, b);

    // a queue n, n-1, ..., 1 built without recursion
    func longQueue(n : Nat) : PriorityQueue.PriorityQueue<Nat> {
      var q : PureList.List<Nat> = null;
      for (i in Nat.range(1, n + 1)) q := ?(i, q);
      q;
    };

    do {
      Prim.debugPrint("insert should keep the order and place an item after items with equal priority...");
      var q : PriorityQueue.PriorityQueue<Nat> = null;
      for (x in [5, 1, 3, 5, 3].values()) {
        let (upd, _) = PriorityQueue.insert(q, x, compare);
        q := upd;
      };
      assert PureList.toArray(q) == [5, 5, 3, 3, 1];
      let (upd, index) = PriorityQueue.insert(q, 3, compare);
      assert index == 4;
      assert PureList.toArray(upd) == [5, 5, 3, 3, 3, 1];
    };

    do {
      Prim.debugPrint("findOneAndDelete should remove only the first match...");
      let q : PriorityQueue.PriorityQueue<Nat> = ?(5, ?(3, ?(3, ?(1, null))));
      let (upd, found) = PriorityQueue.findOneAndDelete(q, func(x) = x == 3);
      assert found == ?3;
      assert PureList.toArray(upd) == [5, 3, 1];
      let (same, none) = PriorityQueue.findOneAndDelete(q, func(x) = x == 7);
      assert none == null;
      assert PureList.toArray(same) == [5, 3, 3, 1];
    };

    do {
      Prim.debugPrint("inserting at the end of a long queue should not overflow the stack...");
      let n = 200_000;
      let (upd, index) = PriorityQueue.insert(longQueue(n), 0, compare);
      assert index == n;
      assert PureList.size(upd) == n + 1;
    };

    do {
      Prim.debugPrint("deleting the last item of a long queue should not overflow the stack...");
      let n = 200_000;
      let (upd, found) = PriorityQueue.findOneAndDelete(longQueue(n), func(x) = x == 1);
      assert found == ?1;
      assert PureList.size(upd) == n - 1;
    };
  };
};
