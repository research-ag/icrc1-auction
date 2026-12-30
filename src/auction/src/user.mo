import Float "mo:core/Float";
import Iter "mo:core/Iter";
import List "mo:core/List";
import Map "mo:core/Map";
import Nat "mo:core/Nat";
import Order "mo:core/Order";
import Prim "mo:prim";
import Principal "mo:core/Principal";
import PureList "mo:core/pure/List";
import Queue "mo:core/Queue";

import Account "./account";
import T "./types";

module {

  public type User = T.User;

  public func new() : User = {
    asks = { var map = Map.empty(); var byPrice = Map.empty() };
    bids = { var map = Map.empty(); var byPrice = Map.empty() };
    var darkOrderBooks = Map.empty();
    var credits = Map.empty();
    var accountRevision = 0;
    var loyaltyPoints = 0;
    var depositHistory = List.empty<T.DepositHistoryItem>();
    var transactionHistory = List.empty<T.TransactionHistoryItem>();
    userSettings = {
      var pushNotificationsEnabled = false;
    };
  };

  public func getOrderBook(self : T.User, kind : { #ask; #bid }) : T.UserOrderBook = switch (kind) {
    case (#ask) self.asks;
    case (#bid) self.bids;
  };

  public func findOrder(self : T.User, kind : { #ask; #bid }, orderId : T.OrderId) : ?T.Order {
    getOrderBook(self, kind).map.get(orderId);
  };

  func compareAssetPrice(a : (T.AssetId, Float), b : (T.AssetId, Float)) : Order.Order = switch (Nat.compare(a.0, b.0)) {
    case (#equal) Float.compare(a.1, b.1);
    case (o) o;
  };

  public func putOrder(self : T.User, kind : { #ask; #bid }, orderId : T.OrderId, order : T.Order) {
    let book = getOrderBook(self, kind);
    book.map.add(orderId, order);
    book.byPrice.add(compareAssetPrice, (order.assetId, order.price), orderId);
  };

  public func deleteOrder(self : T.User, kind : { #ask; #bid }, orderId : T.OrderId) : ?T.Order {
    let book = getOrderBook(self, kind);
    let ?order = book.map.take(orderId) else return null;
    let key = (order.assetId, order.price);
    // a new order at the same price may already have taken the entry
    if (book.byPrice.get(compareAssetPrice, key) == ?orderId) book.byPrice.remove(compareAssetPrice, key);
    ?order;
  };

  // the user's order of the asset at this price
  public func findOrderAt(self : T.User, kind : { #ask; #bid }, assetId : T.AssetId, price : Float) : ?T.OrderId {
    getOrderBook(self, kind).byPrice.get(compareAssetPrice, (assetId, price));
  };

  // the user's orders of the asset by price, lowest or highest price first
  public func ordersByPrice(self : T.User, kind : { #ask; #bid }, assetId : T.AssetId, direction : { #asc; #desc }) : Iter.Iter<(Float, T.OrderId)> {
    let book = getOrderBook(self, kind);
    let iter = switch (direction) {
      case (#asc) book.byPrice.entriesFrom(compareAssetPrice, (assetId, -1.0 / 0.0));
      case (#desc) book.byPrice.reverseEntriesFrom(compareAssetPrice, (assetId, 1.0 / 0.0));
    };
    object {
      public func next() : ?(Float, T.OrderId) {
        let ?((a, price), orderId) = iter.next() else return null;
        if (a != assetId) return null;
        ?(price, orderId);
      };
    };
  };

  public func findDarkOrderBook(self : T.User, asset : T.AssetId) : ?T.EncryptedOrderBook {
    self.darkOrderBooks.get(asset);
  };

  public func putDarkOrderBook(self : T.User, asset : T.AssetId, data : ?T.EncryptedOrderBook) : ?T.EncryptedOrderBook {
    switch (data) {
      case (?d) self.darkOrderBooks.swap(asset, d);
      case (null) self.darkOrderBooks.take(asset);
    };
  };

  public func getAccount(self : T.User, assetId : T.AssetId) : ?T.Account = self.credits.get(assetId);

  public func accountBalance(self : T.User, assetId : T.AssetId) : Nat = switch (getAccount(self, assetId)) {
    case (?acc) acc.balance();
    case (null) 0;
  };

  public func getOrCreateAccount(self : T.User, assetId : T.AssetId) : T.Account {
    switch (getAccount(self, assetId)) {
      case (?acc) acc;
      case (null) {
        let acc = { var credit = 0; var lockedCredit = 0 };
        self.credits.add(assetId, acc);
        acc;
      };
    };
  };

  public func deleteAccountIfEmpty(self : T.User, assetId : T.AssetId) : Bool {
    let ?acc = self.credits.get(assetId) else return false;
    if (acc.isEmpty()) {
      self.credits.remove(assetId);
      return true;
    };
    false;
  };

  public func creditInfo(self : T.User, assetId : T.AssetId) : T.CreditInfo = switch (getAccount(self, assetId)) {
    case (?acc) acc.creditInfo();
    case (null) ({ total = 0; locked = 0; available = 0 });
  };

  public func creditInfoAll(self : T.User) : [(T.AssetId, T.CreditInfo)] {
    self.credits.entries().map(func(aid, acc) = (aid, acc.creditInfo())).toArray();
  };

};
