import { readFileSync } from 'fs';
import { resolve } from 'node:path';

// Regression test: the reproducible Docker build must use the same Motoko compiler as development and CI
// (mops.toml toolchain), otherwise verifiers build a different module than the one that was tested.

const read = (file: string) => readFileSync(resolve(__dirname, '..', file), 'utf-8');

describe('build configuration', () => {
  test('docker build uses the moc version from mops.toml', () => {
    const mopsMoc = read('mops.toml').match(/^\[toolchain\][^[]*?^moc\s*=\s*"([^"]+)"/ms)?.[1];
    const compose = read('docker-compose.yml');
    const dockerMoc = compose.match(/^\s*moc:\s*&moc\s+(\S+)/m)?.[1];
    const baseImage = compose.match(/^\s*name:\s*&base_name\s+"([^"]+)"/m)?.[1];

    expect(mopsMoc).toBeDefined();
    expect(dockerMoc).toEqual(mopsMoc);
    expect(baseImage).toEqual(`ghcr.io/research-ag/motoko-build:moc-${mopsMoc}`);
  });
});
