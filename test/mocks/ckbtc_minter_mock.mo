import Error "mo:core/Error";
import Map "mo:core/Map";
import Nat64 "mo:core/Nat64";
import Prim "mo:prim";
import Principal "mo:core/Principal";
import Text "mo:core/Text";

// ckBTC minter mock, the minting account of the ckBTC ledger in the tests.
// update_balance mints 500_000 to the account and reports it, together with a UTXO that was too small to mint.
// retrieve_btc_with_approval refuses addresses that don't start with "bc1". Otherwise it burns the amount from the
// approval; for "bc1-tainted" it cancels the withdrawal and mints the amount back to the source account, like the minter
// does for a tainted destination. retrieve_btc_status_v2 reports Reimbursed for those, Confirmed for the others.
// The caller can't tell whether the withdrawal was executed: "bc1-answer-lost" burns and then rejects, "bc1-rejected"
// rejects without burning.
persistent actor Minter {
  type Utxo = { outpoint : { txid : [Nat8]; vout : Nat32 }; value : Nat64; height : Nat32 };
  type Account = { owner : Principal; subaccount : ?Blob };

  transient let ckbtcLedger = actor ("mxzaz-hqaaa-aaaar-qaada-cai") : actor {
    icrc1_transfer : ({
      from_subaccount : ?Blob;
      to : Account;
      amount : Nat;
      fee : ?Nat;
      memo : ?Blob;
      created_at_time : ?Nat64;
    }) -> async { #Ok : Nat; #Err : Any };
    icrc2_transfer_from : ({
      spender_subaccount : ?Blob;
      from : Account;
      to : Account;
      amount : Nat;
      fee : ?Nat;
      memo : ?Blob;
      created_at_time : ?Nat64;
    }) -> async { #Ok : Nat; #Err : Any };
  };

  let reimbursed = Map.empty<Nat64, (Account, Nat64, Nat64)>();

  public func update_balance(args : { owner : ?Principal; subaccount : ?Blob }) : async {
    #Ok : [{
      #ValueTooSmall : Utxo;
      #Minted : { block_index : Nat64; minted_amount : Nat64; utxo : Utxo };
    }];
    #Err : { #TemporarilyUnavailable : Text };
  } {
    let ?owner = args.owner else return #Err(#TemporarilyUnavailable("owner required"));
    let #Ok block = await ckbtcLedger.icrc1_transfer({
      from_subaccount = null;
      to = { owner; subaccount = args.subaccount };
      amount = 500_000;
      fee = null;
      memo = null;
      created_at_time = null;
    }) else return #Err(#TemporarilyUnavailable("mint failed"));
    let utxo = func(vout : Nat32, value : Nat64) : Utxo = { outpoint = { txid = []; vout }; value; height = 1 };
    #Ok([
      #Minted({ block_index = Prim.natToNat64(block); minted_amount = 500_000; utxo = utxo(0, 500_000) }),
      #ValueTooSmall(utxo(1, 100)),
    ]);
  };

  public shared ({ caller }) func retrieve_btc_with_approval(args : { address : Text; amount : Nat64; from_subaccount : ?Blob }) : async {
    #Ok : { block_index : Nat64 };
    #Err : { #MalformedAddress : Text; #TemporarilyUnavailable : Text };
  } {
    if (not Text.startsWith(args.address, #text "bc1")) return #Err(#MalformedAddress(args.address));
    if (args.address == "bc1-rejected") throw Error.reject("the minter failed");
    let source = { owner = caller; subaccount = args.from_subaccount };
    let #Ok burnBlock = await ckbtcLedger.icrc2_transfer_from({
      spender_subaccount = null;
      from = source;
      to = { owner = Principal.fromActor(Minter); subaccount = null };
      amount = Nat64.toNat(args.amount);
      fee = null;
      memo = null;
      created_at_time = null;
    }) else return #Err(#TemporarilyUnavailable("burn failed"));
    let blockIndex = Prim.natToNat64(burnBlock);
    if (args.address == "bc1-answer-lost") throw Error.reject("the answer was lost");
    if (args.address == "bc1-tainted") {
      let #Ok mintBlock = await ckbtcLedger.icrc1_transfer({
        from_subaccount = null;
        to = source;
        amount = Nat64.toNat(args.amount);
        fee = null;
        memo = null;
        created_at_time = null;
      }) else Prim.trap("mint failed");
      Map.add(reimbursed, Nat64.compare, blockIndex, (source, Prim.natToNat64(mintBlock), args.amount));
    };
    #Ok({ block_index = blockIndex });
  };

  public query func retrieve_btc_status_v2(arg : { block_index : Nat64 }) : async {
    #Confirmed : { txid : Blob };
    #Reimbursed : {
      account : Account;
      mint_block_index : Nat64;
      amount : Nat64;
      reason : { #CallFailed };
    };
  } {
    switch (Map.get(reimbursed, Nat64.compare, arg.block_index)) {
      case (?(account, mint_block_index, amount)) #Reimbursed({
        account;
        mint_block_index;
        amount;
        reason = #CallFailed;
      });
      case (null) #Confirmed({ txid = "" });
    };
  };
};
