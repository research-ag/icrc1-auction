// ckBTC minter mock: refuses every withdrawal as if the address were malformed
persistent actor {
  public func retrieve_btc_with_approval(args : { address : Text; amount : Nat64; from_subaccount : ?Blob }) : async {
    #Ok : { block_index : Nat64 };
    #Err : { #MalformedAddress : Text };
  } {
    #Err(#MalformedAddress(args.address));
  };
};
