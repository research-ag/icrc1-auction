import { type JestConfigWithTsJest, pathsToModuleNameMapper } from 'ts-jest';

const config: JestConfigWithTsJest = {
  watch: false,
  preset: 'ts-jest/presets/js-with-ts',
  testEnvironment: 'node',
  // PocketIC setups with several subnets take more than 10 s on CI runners
  testTimeout: 60000,
  globalSetup: './jest.setup.ts',
  globalTeardown: './jest.teardown.ts',
  transform: {
    // '^.+\\.[tj]sx?$' to process js/ts with ts-jest
    // '^.+\\.m?[tj]sx?$' to process js/ts/mjs/mts with ts-jest
    '^.+\\.m?[tj]sx?$': [
      'ts-jest',
      {
        tsconfig: './tsconfig.json',
      },
    ],
  },
  // these packages are published as ES modules only, compile them to CommonJS for jest
  transformIgnorePatterns: ['/node_modules/(?!(@icp-sdk|@noble|@dfinity)/)'],
  moduleNameMapper: {
    // published for `import` only, jest resolves with `require` conditions
    '^@icp-sdk/core/agent/canister-env$': '<rootDir>/../node_modules/@icp-sdk/core/lib/esm/agent/canister-env/index.js',
    '^@dfinity/vetkeys$': '<rootDir>/../node_modules/@dfinity/vetkeys/dist/lib/index.es.js',
    ...pathsToModuleNameMapper(
      {
        '@declarations': ['../frontend/src/bindings'],
        '@declarations/*': ['../frontend/src/bindings/*'],
        '@fe': ['../frontend'],
        '@fe/*': ['../frontend/*'],
      },
      {
        prefix: '<rootDir>',
      },
    ),
  },
};

export default config;
