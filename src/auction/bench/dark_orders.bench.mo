import Array "mo:core/Array";
import Bench "mo:bench-helper";
import Nat "mo:core/Nat";
import Nat8 "mo:core/Nat8";
import Prim "mo:prim";
import Principal "mo:core/Principal";
import Text "mo:core/Text";

import AssetsStorage "../src/assets_storage";
import Auction "../src/lib";
import AuctionRuntime "../src/runtime";
import E "../src/encryption";
import T "../src/types";

module {
  func principalFromNat(n : Nat) : Principal {
    let blobLength = 16;
    Principal.fromBlob(
      Array.tabulate<Nat8>(
        blobLength,
        func(i : Nat) : Nat8 {
          assert (i < blobLength);
          let shift : Nat = 8 * (blobLength - 1 - i);
          Nat8.fromIntWrap(n / 2 ** shift);
        },
      ).toBlob()
    );
  };

  public func init() : Bench.V1 {
    // a full dark order book: 100 bids with prices 50..99
    let book : Blob = Text.join(Array.tabulate<Text>(100, func(i) = "bid:100:" # Nat.toText(50 + i % 50)).values(), ";") |> Text.encodeUtf8(_);

    let schema : Bench.Schema = {
      name = "Dark order books";
      description = "Parse decrypted dark order books, and settle an asset with them. Each book has 100 bids, one regular ask fills a part of them";
      rows = [
        "Parse N books",
        "Settle asset with N books",
      ];
      cols = [
        "10",
        "100",
        "1000",
      ];
    };

    let nBooks = Array.tabulate<Nat>(
      schema.cols.size(),
      func(col) {
        let ?n = Nat.fromText(schema.cols[col]) else Prim.trap("Cannot parse nBooks");
        n;
      },
    );

    let books = Array.tabulate<[Blob]>(nBooks.size(), func(col) = Array.tabulate<Blob>(nBooks[col], func(_) = book));

    let settlements = Array.tabulate<(Auction.Auction, AuctionRuntime.AuctionRuntime)>(
      nBooks.size(),
      func(col) {
        let a = Auction.new(
          0,
          {
            volumeStepLog10 = 0;
            minVolumeSteps = 0;
            priceMaxDigits = 5;
          },
        );
        let runtime = AuctionRuntime.AuctionRuntime(
          a,
          {
            minAskVolume = func(_, _) = 0;
            performanceCounter = Prim.performanceCounter;
          },
        );
        a.registerAssets(2);
        let decrypted = Array.tabulate<(Principal, T.EncryptedOrderBook, [T.DecryptedOrderData])>(
          nBooks[col],
          func(i) {
            let user = principalFromNat(i + 1);
            let encrypted = (book, book);
            ignore a.appendCredit(user, 0, 3_000_000);
            let #ok _ = a.manageDarkOrderBooks(user, [(1, ?encrypted)], null, runtime) else Prim.trap("Cannot place dark order book");
            let ?orders = E.parseOrderBook(?book) else Prim.trap("Cannot parse dark order book");
            (user, encrypted, orders);
          },
        );
        AssetsStorage.getAsset(a.assets, 1).darkOrderBooks.decrypted := ?decrypted;
        let seller = principalFromNat(0);
        ignore a.appendCredit(seller, 1, 1_000 * nBooks[col]);
        ignore a.placeOrder(seller, #ask, 1, #delayed, 1_000 * nBooks[col], 75.0, null, runtime);
        (a, runtime);
      },
    );

    Bench.V1(
      schema,
      func(ri : Nat, ci : Nat) {
        switch (ri) {
          case (0) for (b in books[ci].values()) ignore E.parseOrderBook(?b);
          case (_) {
            let (auction, runtime) = settlements[ci];
            auction.processAsset(1, runtime);
          };
        };
      },
    );
  };
};
