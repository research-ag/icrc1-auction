/// <reference types="vitest" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { icpBindgen } from '@icp-sdk/bindgen/plugins/vite';
import tsconfigPaths from 'vite-tsconfig-paths';
import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';

dotenv.config();

// Dev server: serve the local network's canister ids and root key in the `ic_env` cookie, like the asset canister does.
const localCanisterEnvCookie = (): string | undefined => {
  const idsFile = '.icp/cache/mappings/local.ids.json';
  const networkFile = '.icp/cache/networks/local/descriptor.json';
  if (!existsSync(idsFile) || !existsSync(networkFile)) return undefined;
  const ids: Record<string, string> = JSON.parse(readFileSync(idsFile, 'utf8'));
  const rootKey: string = JSON.parse(readFileSync(networkFile, 'utf8'))['root-key'];
  const vars = [
    `ic_root_key=${rootKey}`,
    ...Object.entries(ids).map(([name, id]) => `PUBLIC_CANISTER_ID:${name}=${id}`),
  ];
  return `ic_env=${encodeURIComponent(vars.join('&'))}; SameSite=Lax`;
};
const envCookie = localCanisterEnvCookie();

export default defineConfig({
  root: 'frontend',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  optimizeDeps: {
    esbuildOptions: {
      define: {
        global: 'globalThis',
      },
    },
  },
  server: {
    headers: envCookie ? { 'Set-Cookie': envCookie } : {},
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  plugins: [
    react(),
    tsconfigPaths(),
    icpBindgen({
      didFile: 'did/icrc1_auction.did',
      outDir: 'frontend/src/bindings',
    }),
    icpBindgen({
      didFile: '.mops/.build/icrc1_ledger_mock.did',
      outDir: 'frontend/src/bindings',
    }),
    icpBindgen({
      didFile: 'crypto_canister/crypto.did',
      outDir: 'frontend/src/bindings',
    }),
  ],
});
