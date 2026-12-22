import { identityProviderConfig, identityProviderUrl, isLocalNetwork } from '../frontend/integration/network';

// Regression tests: the frontend must detect mainnet vs local from the page it is served on.
// `process.env.DFX_NETWORK` is not set in Vite builds (like here in jest), which made production builds
// use a local Internet Identity URL and fetch the root key on mainnet.

const mainnet = { hostname: 'scenk-2qaaa-aaaao-a3o7q-cai.icp0.io', protocol: 'https:', port: '' };
const customDomain = { hostname: 'alpha.daily-bid.com', protocol: 'https:', port: '' };
const local = { hostname: 'scenk-2qaaa-aaaao-a3o7q-cai.localhost', protocol: 'http:', port: '8000' };
const localhost = { hostname: 'localhost', protocol: 'http:', port: '3993' };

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
});
