import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';

// Regression test: with @tanstack/react-query v5, `onError` runs after the failed fetch while the query is still
// mounted. Removing the query there makes the observer create and fetch it again at once, so a failing call
// (unknown principal, wrong auction id, stopped canister) was repeated endlessly with a snackbar each time.

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'bindings' ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });

describe('frontend query error handlers', () => {
  test('never remove the failed query', () => {
    const offenders = sources(resolve(__dirname, '../frontend')).flatMap(path =>
      readFileSync(path, 'utf8')
        .split(/(?=onError)/)
        .slice(1)
        .filter(handler => /^onError[^]*?removeQueries/.test(handler.split(/\n\s{2,4}\}\);?\n/)[0]))
        .map(() => path),
    );
    expect(offenders).toEqual([]);
  });
});
