// ckBTC minter mock, the minting account of the ckBTC ledger in the tests.
// update_balance mints 500_000 to the account and reports it, together with a UTXO that was too small to mint.
// retrieve_btc_with_approval refuses every withdrawal as if the address were malformed.
import Prim "mo:prim";

persistent actor {
  type Utxo = { outpoint : { txid : [Nat8]; vout : Nat32 }; value : Nat64; height : Nat32 };

  transient let ckbtcLedger = actor ("mxzaz-hqaaa-aaaar-qaada-cai") : actor {
    icrc1_transfer : ({
      from_subaccount : ?Blob;
      to : { owner : Principal; subaccount : ?Blob };
      amount : Nat;
      fee : ?Nat;
      memo : ?Blob;
      created_at_time : ?Nat64;
    }) -> async { #Ok : Nat; #Err : Any };
  };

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

  public func retrieve_btc_with_approval(args : { address : Text; amount : Nat64; from_subaccount : ?Blob }) : async {
    #Ok : { block_index : Nat64 };
    #Err : { #MalformedAddress : Text };
  } {
    #Err(#MalformedAddress(args.address));
  };
};
