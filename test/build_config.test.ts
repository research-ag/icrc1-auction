import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'node:path';
import { tmpdir } from 'os';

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

  // Regression test: the base image used alpine:latest and installed the build tools without checking their hashes
  test('base image and build tools are pinned by hash', () => {
    const dockerfile = read('Dockerfile.base');
    const compose = read('docker-compose.yml');

    const alpine = dockerfile.match(/^ARG ALPINE=(\S+)$/m)?.[1];
    expect(alpine).toMatch(/^alpine:[\d.]+@sha256:[0-9a-f]{64}$/);
    const froms = [...dockerfile.matchAll(/^FROM\s.*$/gm)].map(m => m[0]);
    expect(froms.length).toBeGreaterThan(0);
    froms.forEach(from => expect(from).toMatch(/\$\{ALPINE\}/));

    const runs = dockerfile.split(/^RUN /m).filter(r => r.startsWith('curl '));
    expect(runs).toHaveLength(3);
    runs.forEach(run => expect(run).toMatch(/sha256sum -c -/));

    const hashArgs = [...dockerfile.matchAll(/^ARG (\w+_SHA256)$/gm)].map(m => m[1]);
    expect(hashArgs.sort()).toEqual(['IC_WASM_SHA256', 'MOC_SHA256', 'MOPS_CLI_SHA256']);
    for (const arg of hashArgs) {
      const anchorName = compose.match(new RegExp(`^\\s*${arg}:\\s*\\*(\\S+)$`, 'm'))?.[1];
      expect(anchorName).toBeDefined();
      expect(compose).toMatch(new RegExp(`&${anchorName} [0-9a-f]{64}$`, 'm'));
    }
  });

  // runs build.sh in an empty directory with stubbed build tools
  const runBuildScript = (mopsCli: string) => {
    const dir = mkdtempSync(resolve(tmpdir(), 'build-sh-'));
    copyFileSync(resolve(__dirname, '../build.sh'), resolve(dir, 'build.sh'));
    mkdirSync(resolve(dir, 'target/out'), { recursive: true });
    mkdirSync(resolve(dir, 'out'));
    writeFileSync(resolve(dir, 'target/out/out.wasm'), 'wasm of an earlier build');
    const bin = resolve(dir, 'bin');
    mkdirSync(bin);
    const stub = (name: string, script: string) => {
      writeFileSync(resolve(bin, name), `#!/bin/sh\n${script}\n`);
      chmodSync(resolve(bin, name), 0o755);
    };
    stub('mops-cli', mopsCli);
    stub('ic-wasm', 'exit 0');
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
    delete env.compress;
    return spawnSync('bash', ['build.sh'], { cwd: dir, encoding: 'utf-8', env });
  };
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

  // Regression test: build.sh kept going after a failed compilation, copied the wasm of an earlier build and printed
  // its hash with exit code 0
  test('build script fails when compilation fails', () => {
    const res = runBuildScript('echo "type error" >&2; exit 1');
    expect(res.status).not.toEqual(0);
    expect(res.stdout).not.toContain(sha256('wasm of an earlier build'));
  });

  test('build script prints the hash of the new wasm', () => {
    const res = runBuildScript('printf "new wasm" > target/out/out.wasm');
    expect(res.stderr).toEqual('');
    expect(res.status).toEqual(0);
    expect(res.stdout).toContain(sha256('new wasm'));
  });
});
