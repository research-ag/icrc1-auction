import Array "mo:core/Array";
import Blob "mo:core/Blob";
import Error "mo:core/Error";
import Float "mo:core/Float";
import Int "mo:core/Int";
import Iter "mo:core/Iter";
import Nat "mo:core/Nat";
import Prim "mo:prim";
import Principal "mo:core/Principal";
import Text "mo:core/Text";
import VarArray "mo:core/VarArray";

import C "./constants";
import T "./types";

module {

  public type Crypto = actor {
    decrypt_vetkey : (identity : Blob) -> async Blob;
    decrypt_ciphertext : (ibe_decryption_key : Blob, data_blocks : [Blob]) -> async [?Blob];
  };

  public func decryptVetKey(cryptoCanisterId : Principal, identity : Blob) : async* Blob {
    let crypto : Crypto = actor (Principal.toText(cryptoCanisterId));
    await crypto.decrypt_vetkey(identity);
  };

  func parseOrder(order : Text) : ?T.DecryptedOrderData {
    let words = Text.split(order, #char ':');

    let kind = switch (words.next()) {
      case (?"ask") #ask;
      case (?"bid") #bid;
      case (_) return null;
    };

    let ?volumeText = words.next() else return null;
    if (volumeText.size() > C.MAX_DARK_ORDER_NUMBER_LENGTH) return null;
    let ?volume = Nat.fromText(volumeText) else return null;

    let ?priceText = words.next() else return null;
    if (priceText.size() > C.MAX_DARK_ORDER_NUMBER_LENGTH) return null;
    let priceFractionPartLength = switch (Text.split(priceText, #char '.') |> Iter.drop(_, 1) |> _.next()) {
      case (?w) w.size();
      case (null) 0;
    };
    let ?priceNat = Text.split(priceText, #char '.') |> Text.join(_, "") |> Nat.fromText(_) else return null;
    let price = Int.toFloat(priceNat) * (10 ** Int.toFloat(-priceFractionPartLength));

    ?{
      kind;
      volume;
      price;
    };
  };

  // parses a decrypted dark order book: "kind:volume:price" orders separated by ";"
  // returns null if the data is not a valid book or exceeds the limits
  public func parseOrderBook(dataOpt : ?Blob) : ?[T.DecryptedOrderData] {
    let ?data = dataOpt else return null;
    let ?text = Text.decodeUtf8(data) else return null;
    let orders = Text.split(text, #char ';') |> Iter.take(_, C.MAX_DARK_ORDERS_PER_BOOK + 1) |> Iter.toArray(_);
    if (orders.size() > C.MAX_DARK_ORDERS_PER_BOOK) return null;
    let ret = VarArray.repeat<T.DecryptedOrderData>({ kind = #ask; volume = 0; price = 0 }, orders.size());
    for (i in orders.keys()) {
      let ?decrypted = parseOrder(orders[i]) else return null;
      ret[i] := decrypted;
    };
    ?VarArray.toArray<T.DecryptedOrderData>(ret);
  };

  public func decryptOrderBooks(
    cryptoCanisterId : Principal,
    vetKey : Blob,
    encryptedOrderBooks : [T.EncryptedOrderBook],
  ) : async* [?[T.DecryptedOrderData]] {
    let crypto : Crypto = actor (Principal.toText(cryptoCanisterId));

    let chunkSize = 10;
    let total = encryptedOrderBooks.size();
    let results = VarArray.repeat<?[T.DecryptedOrderData]>(null, total);
    try {
      var offset = 0;
      while (offset < total) {
        let len = Nat.min(chunkSize, total - offset);
        let chunk = Array.tabulate<Blob>(len, func(j) = encryptedOrderBooks[offset + j].1);
        let part = await crypto.decrypt_ciphertext(vetKey, chunk);
        // parse each chunk right after its reply, so that parsing is spread over messages
        for (j in part.keys()) {
          if (j < len) results[offset + j] := parseOrderBook(part[j]);
        };
        offset += len;
      };
    } catch (err) {
      Prim.debugPrint("Error while calling crypto canister to decrypt data: " # Error.message(err));
      return Array.tabulate<?[T.DecryptedOrderData]>(total, func(_) = null);
    };
    VarArray.toArray<?[T.DecryptedOrderData]>(results);
  };

};
