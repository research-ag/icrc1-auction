import {
  cryptoCanisterIdFor,
  defaultAuctionCanisterIdFor,
  identityProviderConfig,
  identityProviderUrl,
  isLocalNetwork,
  MAINNET_AUCTION_CANISTER_ID,
  MAINNET_CRYPTO_CANISTER_ID,
  networkAgentOptions,
  seedIdentityAllowed,
} from '../frontend/integration/network';

// Regression tests: the frontend must detect mainnet vs local from the page it is served on.
// `process.env.DFX_NETWORK` is not set in Vite builds (like here in jest), which made production builds
// use a local Internet Identity URL and fetch the root key on mainnet.

const mainnet = {
  hostname: 'scenk-2qaaa-aaaao-a3o7q-cai.icp0.io',
  protocol: 'https:',
  port: '',
  origin: 'https://scenk-2qaaa-aaaao-a3o7q-cai.icp0.io',
};
const customDomain = {
  hostname: 'alpha.daily-bid.com',
  protocol: 'https:',
  port: '',
  origin: 'https://alpha.daily-bid.com',
};
const local = {
  hostname: 'scenk-2qaaa-aaaao-a3o7q-cai.localhost',
  protocol: 'http:',
  port: '8000',
  origin: 'http://scenk-2qaaa-aaaao-a3o7q-cai.localhost:8000',
};
const localhost = { hostname: 'localhost', protocol: 'http:', port: '3993', origin: 'http://localhost:3993' };

const localEnv = {
  'PUBLIC_CANISTER_ID:icrc1_auction_development': '4xhad-gd777-77775-aaacq-cai',
  'PUBLIC_CANISTER_ID:crypto': '4qggx-l3777-77775-aaaca-cai',
};

describe('frontend network detection', () => {
  test('mainnet pages use the mainnet Internet Identity and do not fetch the root key', () => {
    for (const location of [mainnet, customDomain]) {
      expect(isLocalNetwork(location)).toBe(false);
      expect(identityProviderUrl(location, 'rdmx6-jaaaa-aaaaa-aaadq-cai')).toBe('https://identity.ic0.app/#authorize');
    }
  });

  test('local pages use the local Internet Identity canister', () => {
    expect(isLocalNetwork(local)).toBe(true);
    expect(isLocalNetwork(localhost)).toBe(true);
    expect(identityProviderUrl(local, 'rdmx6-jaaaa-aaaaa-aaadq-cai')).toBe(
      'http://rdmx6-jaaaa-aaaaa-aaadq-cai.localhost:8000/#authorize',
    );
  });

  test('auth client uses mainnet defaults on mainnet and the local II canister locally', () => {
    expect(identityProviderConfig(mainnet, 'rdmx6-jaaaa-aaaaa-aaadq-cai')).toBeUndefined();
    expect(identityProviderConfig(local, undefined)).toBeUndefined();
    expect(identityProviderConfig(local, 'rdmx6-jaaaa-aaaaa-aaadq-cai')).toEqual({
      authorizeUrl: 'http://rdmx6-jaaaa-aaaaa-aaadq-cai.localhost:8000/#authorize',
      canisterId: 'rdmx6-jaaaa-aaaaa-aaadq-cai',
    });
  });

  // The local frontend talked to mainnet (icp-api.io, prod auction, mainnet crypto canister), so it could not be
  // used against local canisters and a local test could reach prod.
  test('agents talk to the network the page is served from', () => {
    for (const location of [mainnet, customDomain]) {
      expect(networkAgentOptions(location)).toEqual({ host: 'https://icp-api.io' });
    }
    expect(networkAgentOptions(local)).toEqual({ host: local.origin, shouldFetchRootKey: true });
    // the Vite dev server proxies /api to the local network
    expect(networkAgentOptions(localhost)).toEqual({ host: localhost.origin, shouldFetchRootKey: true });
    const rootKey = new Uint8Array([1, 2, 3]);
    expect(networkAgentOptions(local, rootKey)).toEqual({ host: local.origin, rootKey });
  });

  test('local pages never default to mainnet canisters', () => {
    expect(defaultAuctionCanisterIdFor(mainnet, localEnv)).toBe(MAINNET_AUCTION_CANISTER_ID);
    expect(defaultAuctionCanisterIdFor(local, localEnv)).toBe('4xhad-gd777-77775-aaacq-cai');
    expect(defaultAuctionCanisterIdFor(local, undefined)).toBeUndefined();

    expect(cryptoCanisterIdFor(mainnet, undefined)).toBe(MAINNET_CRYPTO_CANISTER_ID);
    expect(cryptoCanisterIdFor(mainnet, localEnv)).toBe('4qggx-l3777-77775-aaaca-cai');
    expect(cryptoCanisterIdFor(local, localEnv)).toBe('4qggx-l3777-77775-aaaca-cai');
    expect(cryptoCanisterIdFor(local, undefined)).toBeUndefined();
  });

  // A11: a "principal seed" of up to 32 typed characters is a guessable brainwallet key. Local testing only.
  test('seed identities are only offered on the local network', () => {
    expect(seedIdentityAllowed(mainnet)).toBe(false);
    expect(seedIdentityAllowed(customDomain)).toBe(false);
    expect(seedIdentityAllowed(local)).toBe(true);
    expect(seedIdentityAllowed(localhost)).toBe(true);
  });
});
