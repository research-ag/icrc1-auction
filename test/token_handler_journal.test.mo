import Iter "mo:core/Iter";
import Nat "mo:core/Nat";
import Principal "mo:core/Principal";
import Prim "mo:prim";

import Journal "../src/token_handler_journal";

// Regression tests: the token handler journal keeps only the latest events and limits what one query returns

let ledgerA = Principal.fromText("mxzaz-hqaaa-aaaar-qaada-cai");
let ledgerB = Principal.fromText("um5iw-rqaaa-aaaaq-qaaba-cai");
let user = Principal.fromText("aaaaa-aa");

do {
  Prim.debugPrint("the journal should keep only the latest events...");
  let journal = Journal.new<Nat>(3);
  for (i in Nat.range(0, 5)) Journal.add(journal, (ledgerA, user, i));
  assert Journal.read(journal, ledgerA, 10, 0) |> Iter.fromArray(_) |> Iter.map(_, func(_, e) = e) |> Iter.toArray(_) == [2, 3, 4];
};

do {
  Prim.debugPrint("the journal should filter by ledger and page, oldest first...");
  let journal = Journal.new<Nat>(10);
  for (i in Nat.range(0, 6)) Journal.add(journal, (if (i % 2 == 0) ledgerA else ledgerB, user, i));
  assert Journal.read(journal, ledgerB, 10, 0) |> Iter.fromArray(_) |> Iter.map(_, func(_, e) = e) |> Iter.toArray(_) == [1, 3, 5];
  assert Journal.read(journal, ledgerA, 1, 1) |> Iter.fromArray(_) |> Iter.map(_, func(_, e) = e) |> Iter.toArray(_) == [2];
};

do {
  Prim.debugPrint("one query should return at most MAX_QUERY_LIMIT events...");
  let journal = Journal.new<Nat>(Journal.MAX_QUERY_LIMIT + 10);
  for (i in Nat.range(0, Journal.MAX_QUERY_LIMIT + 10)) Journal.add(journal, (ledgerA, user, i));
  assert Journal.read(journal, ledgerA, Journal.MAX_QUERY_LIMIT + 10, 0).size() == Journal.MAX_QUERY_LIMIT;
};
