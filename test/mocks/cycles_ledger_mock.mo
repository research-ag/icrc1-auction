import Array "mo:core/Array";
import Blob "mo:core/Blob";
import Error "mo:core/Error";
import Map "mo:core/Map";
import Nat8 "mo:core/Nat8";
import Option "mo:core/Option";
import Order "mo:core/Order";
import Principal "mo:core/Principal";

// Cycles ledger mock: the ICRC1 ledger mock with a fee of 100M and a `withdraw` that always fails to deliver the
// cycles. It charges like the cycles ledger (cycles-ledger/src/storage.rs, withdraw): it burns amount + fee, and when
// depositing the cycles to the target canister fails, it gives back amount - fee (nothing if amount <= fee).
persistent actor class CyclesLedger(symbol_ : ?Text, decimals_ : ?Nat8) = self {
  type Account = {
    var balance : Nat;
  };

  public type Subaccount = Blob;
  public type AccountRefOpt = { owner : Principal; subaccount : ?Subaccount };
  public type AccountRef = { owner : Principal; subaccount : Subaccount };
  public type TransferArgs = {
    from_subaccount : ?Subaccount;
    to : AccountRefOpt;
    amount : Nat;
    fee : ?Nat;
    memo : ?Blob;
    created_at_time : ?Nat64;
  };
  public type TransferError = {
    #BadFee : { expected_fee : Nat };
    #BadBurn : { min_burn_amount : Nat };
    #InsufficientFunds : { balance : Nat };
    #TooOld;
    #CreatedInFuture : { ledger_time : Nat64 };
    #Duplicate : { duplicate_of : Nat };
    #TemporarilyUnavailable;
    #GenericError : { error_code : Nat; message : Text };
  };

  transient let TOKEN_SYMBOL = Option.get<Text>(symbol_, "MOCK");
  transient let TOKEN_DECIMALS = Option.get<Nat8>(decimals_, 2);

  transient let zeroSubaccount = Array.tabulate<Nat8>(32, func(n) = 0).toBlob();
  func deoptRef(r : AccountRefOpt) : AccountRef = ({
    owner = r.owner;
    subaccount = Option.get(r.subaccount, zeroSubaccount);
  });

  func accRefOrder(a : AccountRef, b : AccountRef) : Order.Order = switch (Principal.compare(a.owner, b.owner)) {
    case (#equal) Blob.compare(a.subaccount, b.subaccount);
    case (x) x;
  };
  // Define a map to store accounts
  transient let accounts : Map.Map<AccountRef, Account> = Map.empty();
  transient var fee : Nat = 100_000_000;
  transient var txIndex : Nat = 29138;

  private func getBalance(account : AccountRefOpt) : Nat = switch (accounts.get(accRefOrder, deoptRef(account))) {
    case (null) 0;
    case (?acc) acc.balance;
  };

  // =============================================== ICRC1 API ===============================================
  // Define a function to transfer funds between accounts
  public shared ({ caller }) func icrc1_transfer(args : TransferArgs) : async ({
    #Ok : Nat;
    #Err : TransferError;
  }) {
    switch (accounts.get(accRefOrder, { owner = caller; subaccount = Option.get(args.from_subaccount, zeroSubaccount) })) {
      case (null) #Err(#InsufficientFunds({ balance = 0 }));
      case (?fromAcc) {
        if (Option.get(args.fee, fee) != fee) {
          return #Err(#BadFee { expected_fee = fee });
        };
        if (fromAcc.balance < args.amount + fee) {
          return #Err(#InsufficientFunds({ balance = fromAcc.balance }));
        };
        fromAcc.balance -= args.amount + fee;
        switch (accounts.get(accRefOrder, deoptRef(args.to))) {
          case (null) {
            accounts.add(accRefOrder, deoptRef(args.to), { var balance = args.amount });
          };
          case (?toAcc) {
            toAcc.balance += args.amount;
          };
        };
        txIndex += 1;
        #Ok(txIndex);
      };
    };
  };

  public shared query func icrc1_symbol() : async Text = TOKEN_SYMBOL;

  public shared query func icrc1_decimals() : async Nat8 = TOKEN_DECIMALS;

  public shared query func icrc1_fee() : async Nat = fee;

  public shared query func icrc1_minting_account() : async ?{ owner : Principal; subaccount : ?Blob } = null;

  public shared query func icrc1_metadata() : async [(Text, { #Int : Int; #Nat : Nat; #Blob : Blob; #Text : Text })] = [
    ("icrc1:decimals", #Nat(Nat8.toNat(TOKEN_DECIMALS))),
    ("icrc1:name", #Text("Mock")),
    ("icrc1:symbol", #Text(TOKEN_SYMBOL)),
    ("icrc1:fee", #Nat(fee)),
  ];

  // Define a function to get the balance of an account
  public shared func icrc1_balance_of(account : AccountRefOpt) : async Nat = getBalance(account);
  // =============================================== ICRC1 API ===============================================

  // test hook for the next withdrawal: #executed sends the cycles and then rejects, #notExecuted rejects without sending
  // them. Either way the caller can't tell whether the cycles were sent. Without it every withdrawal fails
  transient var nextWithdrawFails : ?{ #executed; #notExecuted } = null;

  public shared ({ caller }) func withdraw(args : { to : Principal; amount : Nat; from_subaccount : ?Blob; created_at_time : ?Nat64 }) : async {
    #Ok : Nat;
    #Err : {
      #FailedToWithdraw : {
        rejection_code : { #DestinationInvalid };
        fee_block : ?Nat;
        rejection_reason : Text;
      };
      #InsufficientFunds : { balance : Nat };
    };
  } {
    let ?fromAcc = accounts.get(accRefOrder, { owner = caller; subaccount = Option.get(args.from_subaccount, zeroSubaccount) }) else return #Err(#InsufficientFunds({ balance = 0 }));
    if (fromAcc.balance < args.amount + fee) return #Err(#InsufficientFunds({ balance = fromAcc.balance }));
    let failure = nextWithdrawFails;
    nextWithdrawFails := null;
    if (failure == ?#notExecuted) throw Error.reject("the withdrawal failed");
    fromAcc.balance -= args.amount + fee;
    txIndex += 1;
    if (failure == ?#executed) throw Error.reject("the answer was lost");
    let refund = if (args.amount > fee) { args.amount - fee : Nat } else 0;
    fromAcc.balance += refund;
    if (refund > 0) txIndex += 1;
    #Err(#FailedToWithdraw({ rejection_code = #DestinationInvalid; fee_block = if (refund > 0) ?txIndex else null; rejection_reason = "Canister not found" }));
  };

  // =============================================== CUSTOM API ==============================================
  // Define a function to add some tokens to account for testing
  public shared func issueTokens(account : AccountRefOpt, tokensAmount : Nat) : async () {
    let curBalance = getBalance(account);
    accounts.add(accRefOrder, deoptRef(account), { var balance = curBalance + tokensAmount });
  };
  public shared func updateFee(newFee : Nat) : async () {
    fee := newFee;
  };
  public shared func failNextWithdraw(failure : ?{ #executed; #notExecuted }) : async () {
    nextWithdrawFails := failure;
  };
  // =============================================== CUSTOM API ==============================================
};
