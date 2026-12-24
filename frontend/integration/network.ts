// Network detection from the page location: `process.env` is not available in Vite builds.

type PageLocation = { hostname: string; protocol: string; port: string };

const MAINNET_IDENTITY_PROVIDER = 'https://identity.ic0.app/#authorize';
const MAINNET_API_HOST = 'https://icp-api.io';

export const MAINNET_AUCTION_CANISTER_ID = 'farwr-jqaaa-aaaao-qj4ya-cai';
export const MAINNET_CRYPTO_CANISTER_ID = '6jrls-gqaaa-aaaao-a4pgq-cai';

// Canister ids served by the asset canister in the `ic_env` cookie (`safeGetCanisterEnv()`).
type CanisterIds = { readonly [key: `PUBLIC_CANISTER_ID:${string}`]: string | undefined };

export const isLocalNetwork = (location: PageLocation): boolean =>
  location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.localhost');

export const identityProviderUrl = (location: PageLocation, localIiCanisterId?: string): string => {
  if (!isLocalNetwork(location) || !localIiCanisterId) {
    return MAINNET_IDENTITY_PROVIDER;
  }
  const port = location.port ? `:${location.port}` : '';
  return `${location.protocol}//${localIiCanisterId}.localhost${port}/#authorize`;
};

// Identity provider option for `new AuthClient(...)`: undefined means mainnet Internet Identity.
export const identityProviderConfig = (
  location: PageLocation,
  localIiCanisterId?: string,
): { authorizeUrl: string; canisterId: string } | undefined =>
  isLocalNetwork(location) && localIiCanisterId
    ? { authorizeUrl: identityProviderUrl(location, localIiCanisterId), canisterId: localIiCanisterId }
    : undefined;

// Agent options for the network the page is served from. Local pages (local asset canister, or the Vite dev server,
// which proxies /api) use the local network and its root key; everything else uses mainnet.
export const networkAgentOptions = (
  location: PageLocation & { origin: string },
  localRootKey?: Uint8Array,
): { host: string; rootKey?: Uint8Array; shouldFetchRootKey?: boolean } => {
  if (!isLocalNetwork(location)) {
    return { host: MAINNET_API_HOST };
  }
  return localRootKey
    ? { host: location.origin, rootKey: localRootKey }
    : { host: location.origin, shouldFetchRootKey: true };
};

// Local pages use the locally deployed auction, never prod.
export const defaultAuctionCanisterIdFor = (location: PageLocation, env?: CanisterIds): string | undefined =>
  isLocalNetwork(location) ? env?.['PUBLIC_CANISTER_ID:icrc1_auction_development'] : MAINNET_AUCTION_CANISTER_ID;

export const cryptoCanisterIdFor = (location: PageLocation, env?: CanisterIds): string | undefined =>
  env?.['PUBLIC_CANISTER_ID:crypto'] ?? (isLocalNetwork(location) ? undefined : MAINNET_CRYPTO_CANISTER_ID);

// A seed identity is a guessable brainwallet key: only for local testing (local pages cannot use mainnet II).
export const seedIdentityAllowed = (location: PageLocation): boolean => isLocalNetwork(location);
