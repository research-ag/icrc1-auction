import { IDL } from '@dfinity/candid';
import { Principal } from '@dfinity/principal';

// Admin functions of the auction that are not in the public did file

type Account = { owner: Principal; subaccount: [] | [Uint8Array] };
type Transfer = {
  kind:
    | { withdrawal: { p: [] | [Principal]; to: Account; creditAmount: bigint } }
    | { consolidation: { p: Principal } }
    | { allowanceDeposit: { p: Principal; creditAmount: bigint } };
};
type RetryResult =
  | { Ok: { executedNow: bigint } | { executedBefore: bigint } }
  | { Err: { RetriesNotAllowed: null } | { NotFound: null } | { NotRepeatable: null } | { StillUnknown: string } };
type DirectWithdrawal = {
  user: Principal;
  destination: { btcDirect: string } | { cyclesDirect: Principal };
  amount: bigint;
  refund: bigint;
};

export interface AdminService {
  queryTokenHandlerUnresolvedTransfers: (ledger: Principal) => Promise<[bigint, Transfer][]>;
  resolveTokenHandlerTransfer: (ledger: Principal, id: bigint, executed: boolean) => Promise<boolean>;
  retryTokenHandlerTransfer: (ledger: Principal, id: bigint) => Promise<RetryResult>;
  allowTokenHandlerRetries: (ledger: Principal, allowed: boolean) => Promise<undefined>;
  isTokenHandlerTransfersPaused: (ledger: Principal) => Promise<boolean>;
  isTokenHandlerFrozen: (ledger: Principal) => Promise<boolean>;
  resumeTokenHandlerTransfers: (ledger: Principal) => Promise<undefined>;
  queryUnresolvedDirectWithdrawals: () => Promise<[bigint, DirectWithdrawal][]>;
  resolveDirectWithdrawal: (id: bigint, executed: boolean, btcBlockIndex: [] | [bigint]) => Promise<boolean>;
}

export const adminIdl: IDL.InterfaceFactory = ({ IDL }) => {
  const Account = IDL.Record({ owner: IDL.Principal, subaccount: IDL.Opt(IDL.Vec(IDL.Nat8)) });
  const Transfer = IDL.Record({
    kind: IDL.Variant({
      withdrawal: IDL.Record({ p: IDL.Opt(IDL.Principal), to: Account, creditAmount: IDL.Nat }),
      consolidation: IDL.Record({ p: IDL.Principal }),
      allowanceDeposit: IDL.Record({ p: IDL.Principal, creditAmount: IDL.Nat }),
    }),
  });
  const RetryResult = IDL.Variant({
    Ok: IDL.Variant({ executedNow: IDL.Nat, executedBefore: IDL.Nat }),
    Err: IDL.Variant({
      RetriesNotAllowed: IDL.Null,
      NotFound: IDL.Null,
      NotRepeatable: IDL.Null,
      StillUnknown: IDL.Text,
    }),
  });
  const DirectWithdrawal = IDL.Record({
    user: IDL.Principal,
    destination: IDL.Variant({
      icrc1Address: IDL.Tuple(IDL.Principal, IDL.Opt(IDL.Vec(IDL.Nat8))),
      btcDirect: IDL.Text,
      cyclesDirect: IDL.Principal,
    }),
    amount: IDL.Nat,
    refund: IDL.Nat,
  });
  return IDL.Service({
    queryTokenHandlerUnresolvedTransfers: IDL.Func([IDL.Principal], [IDL.Vec(IDL.Tuple(IDL.Nat, Transfer))], ['query']),
    resolveTokenHandlerTransfer: IDL.Func([IDL.Principal, IDL.Nat, IDL.Bool], [IDL.Bool], []),
    retryTokenHandlerTransfer: IDL.Func([IDL.Principal, IDL.Nat], [RetryResult], []),
    allowTokenHandlerRetries: IDL.Func([IDL.Principal, IDL.Bool], [], []),
    isTokenHandlerTransfersPaused: IDL.Func([IDL.Principal], [IDL.Bool], ['query']),
    isTokenHandlerFrozen: IDL.Func([IDL.Principal], [IDL.Bool], ['query']),
    resumeTokenHandlerTransfers: IDL.Func([IDL.Principal], [], []),
    queryUnresolvedDirectWithdrawals: IDL.Func([], [IDL.Vec(IDL.Tuple(IDL.Nat, DirectWithdrawal))], ['query']),
    resolveDirectWithdrawal: IDL.Func([IDL.Nat, IDL.Bool, IDL.Opt(IDL.Nat64)], [IDL.Bool], []),
  });
};
