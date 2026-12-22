import { AnonymousIdentity } from '@icp-sdk/core/agent';

// A11 regression test: without a crypto canister the user's copy of a dark order book was stored in plaintext
// in the auction ("Using plaintext instead"). Encryption must fail instead.

// no canister must be called here
const createCryptoActor = jest.fn();
jest.mock('@declarations/crypto', () => ({ createActor: createCryptoActor }));

describe('frontend vetKD encryption', () => {
  beforeAll(() => {
    // a local page without the asset canister's env, so no crypto canister id is known
    (globalThis as any).window = {
      location: { hostname: 'localhost', protocol: 'http:', port: '3993', origin: 'http://localhost:3993' },
    };
  });

  afterAll(() => {
    delete (globalThis as any).window;
  });

  test('refuses to return plaintext when no crypto canister is configured', async () => {
    const { encryptWithVetKD } = await import('../frontend/crypto/vetkd');
    const plaintext = new TextEncoder().encode('bid:100:5');
    await expect(encryptWithVetKD(new AnonymousIdentity(), plaintext)).rejects.toThrow(/crypto canister/);
    expect(createCryptoActor).not.toHaveBeenCalled();
  });
});
