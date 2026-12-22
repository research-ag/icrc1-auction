import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useQueryWithCallbacks } from '../queryClient';
import queryClientSingleton from '../queryClient';
import { useSnackbar } from 'notistack';

import { useIdentity } from './identity';
import { Principal } from '@icp-sdk/core/principal';
import { useMemo } from 'react';
import { createActor, type Icrc1_auction, OrderBookType } from '@declarations/icrc1_auction';
import { createActor as createLedgerActor } from '@declarations/icrc1_ledger_mock';
import { createActor as createCryptoActor } from '@declarations/crypto';
import { safeGetCanisterEnv } from '@icp-sdk/core/agent/canister-env';
import { cryptoCanisterIdFor, defaultAuctionCanisterIdFor, networkAgentOptions } from './network';

export type AuctionQueryResponse = Awaited<ReturnType<Icrc1_auction['auction_query']>>;
const canisterEnv = safeGetCanisterEnv();
const CRYPTO_CANISTER_ID = cryptoCanisterIdFor(window.location, canisterEnv);
const agentOptions = networkAgentOptions(window.location, canisterEnv?.IC_ROOT_KEY);
import { CKBTC_MINTER_MAINNET_XPUBKEY, Minter } from '@research-ag/ckbtc-address-js';
import { DerivedPublicKey, IbeCiphertext, IbeIdentity, IbeSeed } from '@dfinity/vetkeys';
import { encryptWithVetKD } from '@fe/crypto/vetkd';

// Custom replacer function for JSON.stringify
const bigIntReplacer = (key: string, value: any): any => {
  if (typeof value === 'bigint') {
    return `${value.toString()}n`; // Serialize BigInts as strings with 'n' suffix
  }
  return value;
};

const replaceBigInts = <T>(obj: T): T => {
  if (typeof obj === 'bigint') {
    return Number(obj) as any;
  } else if (Array.isArray(obj)) {
    return obj.map(replaceBigInts) as any;
  } else if (obj !== null && typeof obj === 'object' && !(obj instanceof Principal)) {
    return Object.fromEntries(Object.entries(obj).map(([key, value]) => [key, replaceBigInts(value)])) as any;
  }
  return obj;
};

// empty on a local page without the asset canister's env: the auction id must be typed in
export const defaultAuctionCanisterId = defaultAuctionCanisterIdFor(window.location, canisterEnv) ?? '';

let ckBtcMinter = new Minter(CKBTC_MINTER_MAINNET_XPUBKEY);

let userToSubaccount = (user: Principal): Uint8Array => {
  let arr = Array.from(user.toUint8Array());
  arr.unshift(arr.length);
  while (arr.length < 32) {
    arr.unshift(0);
  }
  return new Uint8Array(arr);
};

export const useAuctionCanisterId = () => {
  return localStorage.getItem('auctionCanisterId') || defaultAuctionCanisterId;
};

export const updateAuctionCanisterId = (ps: string) => {
  localStorage.setItem('auctionCanisterId', ps);
  const queryClient = queryClientSingleton;
  Promise.all([
    // Global/canister-scoped
    queryClient.invalidateQueries({ queryKey: ['admins'] }),
    queryClient.invalidateQueries({ queryKey: ['assets'] }),
    queryClient.invalidateQueries({ queryKey: ['assetInfos'] }),
    queryClient.invalidateQueries({ queryKey: ['auctionQuery'] }),
    // Identity-scoped views (refresh when backend changes)
    queryClient.invalidateQueries({ queryKey: ['myCredits'] }),
    queryClient.invalidateQueries({ queryKey: ['myBids'] }),
    queryClient.invalidateQueries({ queryKey: ['myAsks'] }),
    queryClient.invalidateQueries({ queryKey: ['dark-order-books'] }),
    queryClient.invalidateQueries({ queryKey: ['deposit-history'] }),
    queryClient.invalidateQueries({ queryKey: ['transaction-history'] }),
    queryClient.invalidateQueries({ queryKey: ['myPoints'] }),
  ]).then();
};

export const useAuction = () => {
  const { identity } = useIdentity();
  const canisterId = useAuctionCanisterId();
  try {
    const auction = createActor(canisterId, {
      agentOptions: {
        identity,
        ...agentOptions,
      },
    });
    return { auction };
  } catch (err) {
    const { enqueueSnackbar } = useSnackbar();
    enqueueSnackbar(`Auction ${canisterId} cannot be used. Falling back to ${defaultAuctionCanisterId}`, {
      variant: 'warning',
    });
    updateAuctionCanisterId(defaultAuctionCanisterId);
    const auction = createActor(defaultAuctionCanisterId, {
      agentOptions: {
        identity,
        ...agentOptions,
      },
    });
    return { auction };
  }
};

export const useQuoteLedger = () => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();
  return useQueryWithCallbacks({
    queryKey: ['quoteLedger'],
    queryFn: () => auction.getQuoteLedger(),
    onError: () => {
      queryClient.removeQueries({ queryKey: ['quoteLedger'] });
    },
  });
};

export const useSessionsCounter = () => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();
  return useQueryWithCallbacks({
    queryKey: ['sessionsCounter'],
    queryFn: () => auction.nextSession().then(({ counter }) => counter),
    onError: () => {
      queryClient.removeQueries({ queryKey: ['sessionsCounter'] });
    },
  });
};

export const useMinimumOrder = () => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();
  return useQueryWithCallbacks({
    queryKey: ['minimumOrder'],
    queryFn: () => auction.settings().then(({ orderQuoteVolumeMinimum }) => orderQuoteVolumeMinimum),
    onError: () => {
      queryClient.removeQueries({ queryKey: ['minimumOrder'] });
    },
  });
};

export const usePrincipalToSubaccount = (p: Principal) => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();
  return useQueryWithCallbacks({
    queryKey: ['subaccount_' + p.toText()],
    queryFn: async () => auction.principalToSubaccount(p),
    onError: () => {
      queryClient.removeQueries({ queryKey: ['subaccount_' + p.toText()] });
    },
  });
};

export const useAddAsset = () => {
  const { auction } = useAuction();

  const queryClient = useQueryClient();

  const { enqueueSnackbar } = useSnackbar();

  return useMutation({
    mutationFn: (formObj: { principal: Principal; minAskVolume: number }) =>
      auction.registerAsset(formObj.principal, BigInt(formObj.minAskVolume)),
    onSuccess: (res, { principal, minAskVolume }) => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to add ledger: ${JSON.stringify(res.Err, bigIntReplacer)}`, { variant: 'error' });
      } else {
        queryClient.invalidateQueries({ queryKey: ['assets'] });
        queryClient.invalidateQueries({ queryKey: ['assetInfos'] });
        enqueueSnackbar(`Ledger ${principal.toText()} added. Asset index: ${minAskVolume}`, { variant: 'success' });
      }
    },
    onError: () => {
      enqueueSnackbar('Failed to add ledger', { variant: 'error' });
    },
  });
};

export const useListAssets = () => {
  const { auction } = useAuction();
  const { enqueueSnackbar } = useSnackbar();
  const queryClient = useQueryClient();

  return useQueryWithCallbacks({
    queryKey: ['assets'],
    queryFn: async () => auction.icrc84_supported_tokens(),
    onSettled: _ => queryClient.invalidateQueries({ queryKey: ['assetInfos'] }),
    onError: err => {
      enqueueSnackbar(`Failed to fetch credits: ${err}`, { variant: 'error' });
      queryClient.removeQueries({ queryKey: ['assets'] });
      queryClient.removeQueries({ queryKey: ['assetInfos'] });
    },
  });
};

export const useTokenInfoMap = () => {
  useListAssets();
  const { enqueueSnackbar } = useSnackbar();
  const queryClient = useQueryClient();
  return useQueryWithCallbacks({
    queryKey: ['assetInfos'],
    queryFn: async () => {
      const assets = queryClient.getQueryData(['assets']) as Principal[] | undefined;
      const info = await Promise.all(
        (assets || []).map(async p => createLedgerActor(p.toText(), { agentOptions }).icrc1_metadata()),
      );
      const mapInfo = (
        info: [
          string,
          (
            | { __kind__: 'Int'; Int: bigint }
            | { __kind__: 'Nat'; Nat: bigint }
            | { __kind__: 'Blob'; Blob: Uint8Array }
            | { __kind__: 'Text'; Text: string }
          ),
        ][],
      ): {
        symbol: string;
        decimals: number;
      } => {
        const ret = {
          symbol: '-',
          decimals: 0,
        };
        for (const [k, v] of info) {
          if (k === 'icrc1:decimals' && v.__kind__ === 'Nat') {
            ret.decimals = Number(v.Nat);
          } else if (k === 'icrc1:symbol' && v.__kind__ === 'Text') {
            ret.symbol = v.Text;
          }
        }
        return ret;
      };
      return (assets || []).map((p, i) => [p, mapInfo(info[i] as any)]) as [
        Principal,
        {
          symbol: string;
          decimals: number;
        },
      ][];
    },
    onError: err => {
      enqueueSnackbar(`Failed to fetch asset info: ${err}`, { variant: 'error' });
      queryClient.removeQueries({ queryKey: ['assetInfos'] });
    },
  });
};

export const useAuctionQuery = () => {
  const { auction } = useAuction();
  const { enqueueSnackbar } = useSnackbar();
  const { identity } = useIdentity();
  const canisterId = useAuctionCanisterId();
  const principalText = identity?.getPrincipal?.().toText?.();
  const queryClient = useQueryClient();
  return useQueryWithCallbacks({
    queryKey: ['auctionQuery', canisterId, principalText],
    queryFn: async () => {
      return replaceBigInts(
        await auction.auction_query([], {
          asks: true,
          bids: true,
          credits: true,
          dark_order_books: true,
          deposit_history: [BigInt(10000), BigInt(0)],
          transaction_history: [BigInt(10000), BigInt(0)],
          reversed_history: true,
        }),
      );
    },
    onError: err => {
      enqueueSnackbar(`Failed to query auction: ${err}`, { variant: 'error' });
      queryClient.removeQueries({ queryKey: ['auctionQuery'] });
    },
  });
};

export const useListOrders = (auctionQueryData: AuctionQueryResponse | undefined, kind: 'ask' | 'bid') => {
  return useQuery({
    queryKey: [kind === 'bid' ? 'myBids' : 'myAsks', auctionQueryData],
    queryFn: async () => (kind === 'ask' ? auctionQueryData?.asks : auctionQueryData?.bids) || [],
    enabled: !!auctionQueryData,
  });
};

export const useListCredits = (auctionQueryData: AuctionQueryResponse | undefined) => {
  return useQuery({
    queryKey: ['myCredits', auctionQueryData],
    queryFn: async () => auctionQueryData?.credits || [],
    enabled: !!auctionQueryData,
  });
};

export const usePoints = (auctionQueryData: AuctionQueryResponse | undefined) => {
  return useQuery({
    queryKey: ['myPoints', auctionQueryData],
    queryFn: async () => auctionQueryData?.points || 0,
    enabled: !!auctionQueryData,
  });
};

export const useNotify = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (icrc1Ledger: Principal) => auction.icrc84_notify({ token: icrc1Ledger }),
    onSuccess: res => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to deposit: ${JSON.stringify(res.Err, bigIntReplacer)}`, { variant: 'error' });
      } else {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        queryClient.invalidateQueries({ queryKey: ['deposit-history'] });
        enqueueSnackbar(`Deposited ${Number(res.Ok.credit_inc)} tokens successfully`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to deposit: ${err}`, { variant: 'error' });
    },
  });
};

export const useBtcAddress = (p: Principal) => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();
  const canisterId = useAuctionCanisterId();
  const { enqueueSnackbar } = useSnackbar();
  return useQueryWithCallbacks({
    queryKey: ['btc_addrr_' + p.toText()],
    queryFn: async () => {
      return ckBtcMinter.depositAddr({
        owner: canisterId,
        subaccount: userToSubaccount(p),
      });
    },
    onError: err => {
      queryClient.removeQueries({ queryKey: ['btc_addrr_' + p.toText()] });
      enqueueSnackbar(`${err}`, { variant: 'error' });
    },
  });
};

export const useBtcNotify = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: () => auction.btc_notify(),
    onSuccess: res => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to deposit: ${JSON.stringify(res.Err, bigIntReplacer)}`, { variant: 'error' });
      } else {
        queryClient.invalidateQueries({ queryKey: ['myCredits'] });
        queryClient.invalidateQueries({ queryKey: ['deposit-history'] });
        enqueueSnackbar(`Deposited ${Number(res.Ok.credit_inc)} tokens successfully`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to deposit: ${err}`, { variant: 'error' });
    },
  });
};

export const useDeposit = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (arg: { token: Principal; amount: number; owner: Principal; subaccount: Uint8Array | null }) =>
      auction.icrc84_deposit({
        token: arg.token,
        amount: BigInt(arg.amount),
        from: {
          owner: arg.owner,
          subaccount: arg.subaccount ?? undefined,
        },
        expected_fee: undefined,
      }),
    onSuccess: res => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to deposit: ${JSON.stringify(res.Err, bigIntReplacer)}`, { variant: 'error' });
      } else {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        enqueueSnackbar(`Deposited ${Number(res.Ok.credit_inc)} tokens successfully`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to deposit: ${err}`, { variant: 'error' });
    },
  });
};

export const usePlaceOrder = (kind: 'ask' | 'bid') => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (formObj: { ledger: string; volume: number; price: number; orderBookType: 'delayed' | 'immediate' }) =>
      (kind === 'bid' ? auction.placeBids : auction.placeAsks).bind(auction)(
        [
          [
            Principal.fromText(formObj.ledger),
            formObj.orderBookType === 'delayed' ? OrderBookType.delayed : OrderBookType.immediate,
            BigInt(formObj.volume),
            Number(formObj.price),
          ],
        ],
        null,
      ),
    onSuccess: ([res]) => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to place a ${kind}: ${JSON.stringify(res.Err, bigIntReplacer)}`, {
          variant: 'error',
        });
      } else if (res.__kind__ === 'Ok') {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        const [orderId, placeOrderResult] = res.Ok;
        if (placeOrderResult.__kind__ === 'placed') {
          enqueueSnackbar(`${kind} placed, order ID: ${orderId}`, { variant: 'success' });
        } else if (placeOrderResult.__kind__ === 'executed') {
          let [price, volumeExecuted] = placeOrderResult.executed[0];
          enqueueSnackbar(`${kind} executed with price ${price}, volume executed: ${Number(volumeExecuted)}`, {
            variant: 'success',
          });
        }
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to place a ${kind}: ${err}`, { variant: 'error' });
    },
  });
};

export const useCancelOrder = (kind: 'ask' | 'bid') => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (orderId: bigint) =>
      kind === 'bid' ? auction.cancelBids([orderId], null) : auction.cancelAsks([orderId], null),
    onSuccess: ([res]) => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to cancel the ${kind}: ${JSON.stringify(res.Err, bigIntReplacer)}`, {
          variant: 'error',
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        enqueueSnackbar(`${kind} cancelled`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to cancel the ${kind}: ${err}`, { variant: 'error' });
    },
  });
};

export const useDepositHistory = (auctionQueryData: AuctionQueryResponse | undefined) => {
  return useQuery({
    queryKey: ['deposit-history', auctionQueryData],
    queryFn: async () => auctionQueryData?.deposit_history || [],
    enabled: !!auctionQueryData,
  });
};

export const useTransactionHistory = (auctionQueryData: AuctionQueryResponse | undefined) => {
  return useQuery({
    queryKey: ['transaction-history', auctionQueryData],
    queryFn: async () => auctionQueryData?.transaction_history || [],
    enabled: !!auctionQueryData,
  });
};

export const usePriceHistory = (limit: number, offset: number) => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();
  const { enqueueSnackbar } = useSnackbar();

  return useQueryWithCallbacks({
    queryKey: ['price-history', offset],
    queryFn: async () => {
      const res = await auction.auction_query([], {
        reversed_history: true,
        price_history: [BigInt(limit), BigInt(offset), false],
      });
      return res.price_history;
    },
    placeholderData: keepPreviousData,
    onError: err => {
      enqueueSnackbar(`Failed to fetch price history: ${err}`, { variant: 'error' });
      queryClient.removeQueries({ queryKey: ['price-history'] });
    },
  });
};

export const useWithdrawBtc = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (formObj: { address: string; amount: number }) =>
      auction.btc_withdraw({
        to: formObj.address,
        amount: BigInt(formObj.amount),
      }),
    onSuccess: res => {
      if ('Err' in res) {
        enqueueSnackbar(`Failed to withdraw BTC: ${JSON.stringify(res.Err, bigIntReplacer)}`, {
          variant: 'error',
        });
      } else if ('Ok' in res) {
        queryClient.invalidateQueries({ queryKey: ['myCredits'] });
        queryClient.invalidateQueries({ queryKey: ['deposit-history'] });
        enqueueSnackbar(`BTC withdraw request sent. Block index: ${res['Ok'].block_index}`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to withdraw credit: ${err}`, { variant: 'error' });
    },
  });
};

export const useWithdrawCycles = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: (formObj: { to: string; amount: number }) =>
      auction.cycles_withdraw({
        to: Principal.fromText(formObj.to),
        amount: BigInt(formObj.amount),
      }),
    onSuccess: res => {
      if ('Err' in res) {
        enqueueSnackbar(`Failed to withdraw cycles: ${JSON.stringify(res.Err, bigIntReplacer)}`, {
          variant: 'error',
        });
      } else if ('Ok' in res) {
        queryClient.invalidateQueries({ queryKey: ['myCredits'] });
        queryClient.invalidateQueries({ queryKey: ['deposit-history'] });
        enqueueSnackbar(`Cycles withdrawn successfully`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to withdraw credit: ${err}`, { variant: 'error' });
    },
  });
};

export const useWithdrawCredit = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  const { identity } = useIdentity();
  return useMutation({
    mutationFn: (formObj: { ledger: string; amount: number; owner?: string; subaccount: Uint8Array | null }) =>
      auction.icrc84_withdraw({
        token: Principal.fromText(formObj.ledger),
        to: {
          owner: formObj.owner ? Principal.fromText(formObj.owner) : identity.getPrincipal(),
          subaccount: formObj.subaccount ?? undefined,
        },
        amount: BigInt(formObj.amount),
        expected_fee: undefined,
      }),
    onSuccess: res => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to withdraw credit: ${JSON.stringify(res.Err, bigIntReplacer)}`, {
          variant: 'error',
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        queryClient.invalidateQueries({ queryKey: ['deposit-history'] });
        enqueueSnackbar(`Credit withdrawn successfully`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to withdraw credit: ${err}`, { variant: 'error' });
    },
  });
};

export const useGetAdmins = () => {
  const queryClient = useQueryClient();
  const { auction } = useAuction();

  const { enqueueSnackbar } = useSnackbar();

  return useQueryWithCallbacks({
    queryKey: ['admins'],
    queryFn: () => auction.listAdmins(),
    onError: () => {
      enqueueSnackbar('Failed to fetch owners', { variant: 'error' });
      queryClient.removeQueries({ queryKey: ['admins'] });
    },
  });
};

export const useAddAdmin = () => {
  const { auction } = useAuction();

  const queryClient = useQueryClient();

  const { enqueueSnackbar } = useSnackbar();

  return useMutation({
    mutationFn: (p: Principal) => auction.addAdmin(p),
    onSuccess: (_, principal) => {
      queryClient.invalidateQueries({ queryKey: ['admins'] });
      enqueueSnackbar(`Principal ${principal} added`, { variant: 'success' });
    },
    onError: () => {
      enqueueSnackbar('Failed to add admin', { variant: 'error' });
    },
  });
};

export const useRemoveAdmin = () => {
  const { auction } = useAuction();

  const queryClient = useQueryClient();

  const { enqueueSnackbar } = useSnackbar();

  return useMutation({
    mutationFn: (p: Principal) => auction.removeAdmin(p),
    onSuccess: (_, principal) => {
      queryClient.invalidateQueries({ queryKey: ['admins'] });
      enqueueSnackbar(`Principal ${principal} removed`, { variant: 'success' });
    },
    onError: err => {
      enqueueSnackbar(`${err}`, { variant: 'error' });
    },
  });
};

export const useIsAdmin = () => {
  const { data } = useGetAdmins();
  const { identity } = useIdentity();
  return useMemo(
    () => (data ?? []).some(principal => principal.toText() === identity.getPrincipal().toText()),
    [data, identity],
  );
};

export const useListDarkOrderBooks = (auctionQueryData: AuctionQueryResponse | undefined) => {
  return useQuery({
    queryKey: ['dark-order-books', auctionQueryData],
    queryFn: async () => auctionQueryData?.dark_order_books || [],
    enabled: !!auctionQueryData,
  });
};

export const useManageDarkOrderBook = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  const { identity } = useIdentity();

  const encryptIbe = async (data: Uint8Array, nextSessionTimestamp: number) => {
    if (!CRYPTO_CANISTER_ID) throw new Error('No crypto canister configured');
    const cryptoActor = createCryptoActor(CRYPTO_CANISTER_ID, { agentOptions });
    const publicKey = DerivedPublicKey.deserialize(new Uint8Array(await cryptoActor.get_ibe_public_key()));
    const ciphertext = IbeCiphertext.encrypt(
      publicKey,
      IbeIdentity.fromBytes(new TextEncoder().encode(nextSessionTimestamp.toString())),
      data,
      IbeSeed.random(),
    );
    return ciphertext.serialize();
  };

  return useMutation({
    mutationFn: async (arg: {
      ledger: Principal;
      orders: { kind: 'ask' | 'bid'; volume: number; price: number }[];
    }) => {
      const text = arg.orders.map(v => `${v.kind}:${v.volume}:${v.price}`).join(';');
      const raw = new TextEncoder().encode(text);

      const nextSessionTimestamp = Number((await auction.nextSession()).timestamp);
      const data = await Promise.all([encryptWithVetKD(identity, raw), encryptIbe(raw, nextSessionTimestamp)]);
      const encBook: [Uint8Array, Uint8Array] = data as any;
      return auction.manageDarkOrderBooks([[arg.ledger, encBook]], null);
    },
    onSuccess: res => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to set dark order book: ${JSON.stringify(res.Err, bigIntReplacer)}` as any, {
          variant: 'error',
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        enqueueSnackbar(`Dark order book set successfully`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to set dark order book: ${err}`, { variant: 'error' });
    },
  });
};

export const useDeleteDarkOrderBook = () => {
  const { auction } = useAuction();
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();

  return useMutation({
    mutationFn: (ledger: Principal) => auction.manageDarkOrderBooks([[ledger, null]], null),
    onSuccess: res => {
      if (res.__kind__ === 'Err') {
        enqueueSnackbar(`Failed to remove dark order book: ${JSON.stringify(res.Err, bigIntReplacer)}` as any, {
          variant: 'error',
        });
      } else {
        queryClient.invalidateQueries({ queryKey: ['auctionQuery'] });
        enqueueSnackbar(`Dark order book removed`, { variant: 'success' });
      }
    },
    onError: err => {
      enqueueSnackbar(`Failed to remove dark order book: ${err}`, { variant: 'error' });
    },
  });
};
