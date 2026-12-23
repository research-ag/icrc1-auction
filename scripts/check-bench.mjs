// Runs every benchmark that has a baseline in .bench/ and fails when a cell needs more instructions than its
// baseline plus THRESHOLD. After an intended change, update the baseline with `mops bench <name> --save`.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const THRESHOLD = 0.05;
const tmp = mkdtempSync(join(tmpdir(), 'bench-'));
const failures = [];

for (const file of readdirSync('.bench').filter(f => f.endsWith('.json'))) {
  const path = join('.bench', file);
  const baseline = JSON.parse(readFileSync(path, 'utf-8'));
  copyFileSync(path, join(tmp, file));
  try {
    execFileSync('mops', ['bench', file.replace(/\.json$/, ''), '--save'], { stdio: 'inherit' });
  } finally {
    // keep the committed baseline in the working tree
    copyFileSync(path, join(tmp, `${file}.current`));
    copyFileSync(join(tmp, file), path);
  }
  const current = JSON.parse(readFileSync(join(tmp, `${file}.current`), 'utf-8'));
  if (current.moc !== baseline.moc || current.replicaVersion !== baseline.replicaVersion) {
    failures.push(
      `${file}: baseline is for moc ${baseline.moc} / pocket-ic ${baseline.replicaVersion}, ` +
        `now moc ${current.moc} / pocket-ic ${current.replicaVersion}. Save a new baseline.`,
    );
    continue;
  }
  const before = new Map(baseline.results);
  for (const [cell, result] of current.results) {
    const old = before.get(cell);
    if (!old) continue;
    const change = (result.instructions - old.instructions) / old.instructions;
    if (change > THRESHOLD) {
      failures.push(
        `${file} "${cell}": ${old.instructions} -> ${result.instructions} instructions (+${(change * 100).toFixed(1)}%)`,
      );
    }
  }
}

if (failures.length > 0) {
  console.error(`\nBenchmark regressions over ${THRESHOLD * 100}%:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log('\nNo benchmark regressions');
