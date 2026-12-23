import List "mo:core/List";
import PureList "mo:core/pure/List";
import Order "mo:core/Order";

module {

  public type PriorityQueue<T> = PureList.List<T>;

  // puts the items of prefix in front of tail, keeping their order
  func prepend<T>(prefix : List.List<T>, tail : PureList.List<T>) : PureList.List<T> {
    var result = tail;
    var i = prefix.size();
    while (i > 0) {
      i -= 1;
      result := ?(prefix.at(i), result);
    };
    result;
  };

  // inserts item to the queue, places it after all items with higher or equal priority
  // returns updated queue and distance of placed item from the queue head
  // (loops instead of recursing: long queues overflowed the stack)
  public func insert<T>(self : PriorityQueue<T>, item : T, comparePriority : (T, T) -> Order.Order) : (PriorityQueue<T>, Nat) {
    let prefix = List.empty<T>();
    var rest = self;
    label l loop {
      switch rest {
        case null break l;
        case (?(h, tail)) {
          if (comparePriority(h, item) == #less) break l;
          prefix.add(h);
          rest := tail;
        };
      };
    };
    (prepend(prefix, ?(item, rest)), prefix.size());
  };

  // goes through list, finds one needed element and removes it if found. Returns updated list and flag is item was found and deleted
  public func findOneAndDelete<T>(self : PriorityQueue<T>, f : T -> Bool) : (PriorityQueue<T>, ?T) {
    let prefix = List.empty<T>();
    var rest = self;
    loop {
      switch rest {
        case null return (self, null);
        case (?(h, tail)) {
          if (f(h)) return (prepend(prefix, tail), ?h);
          prefix.add(h);
          rest := tail;
        };
      };
    };
  };

};
