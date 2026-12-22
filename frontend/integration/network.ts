// Network detection from the page location: `process.env` is not available in Vite builds.

type PageLocation = { hostname: string; protocol: string; port: string };

const MAINNET_IDENTITY_PROVIDER = 'https://identity.ic0.app/#authorize';

export const isLocalNetwork = (location: PageLocation): boolean =>
  location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.localhost');

export const identityProviderUrl = (location: PageLocation, localIiCanisterId?: string): string => {
  if (!isLocalNetwork(location) || !localIiCanisterId) {
    return MAINNET_IDENTITY_PROVIDER;
  }
  const port = location.port ? `:${location.port}` : '';
  return `${location.protocol}//${localIiCanisterId}.localhost${port}/#authorize`;
};
