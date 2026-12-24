import Iter "mo:core/Iter";
import Nat "mo:core/Nat";
import Principal "mo:core/Principal";

import CircularBuffer "./auction/src/models/circular_buffer";
import U "./utils/lib";

// The latest token handler events of all ledgers. Older events are dropped, so that the journal can't grow forever
module {
  public type Entry<E> = (ledger : Principal, p : Principal, logEvent : E);
  public type Journal<E> = CircularBuffer.CircularBuffer<Entry<E>>;

  // max events returned by one read
  public let MAX_QUERY_LIMIT = 1_000;

  public func new<E>(capacity : Nat) : Journal<E> = CircularBuffer.new<Entry<E>>(capacity);

  public func add<E>(self : Journal<E>, entry : Entry<E>) = CircularBuffer.push(self, entry);

  // events of the given ledger, oldest first
  public func read<E>(self : Journal<E>, ledger : Principal, limit : Nat, skip : Nat) : [(Principal, E)] {
    let (from, to) = CircularBuffer.available(self);
    CircularBuffer.slice(self, from, to)
    |> Iter.filter<Entry<E>>(_, func(l, _, _) = Principal.equal(l, ledger))
    |> Iter.map<Entry<E>, (Principal, E)>(_, func(_, p, e) = (p, e))
    |> U.sliceIter(_, Nat.min(limit, MAX_QUERY_LIMIT), skip);
  };
};
