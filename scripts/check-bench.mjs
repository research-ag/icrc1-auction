// Runs every benchmark that has a baseline in .bench/ and fails when a cell needs more instructions than its
// baseline plus THRESHOLD. The results are written to bench-results/, CI uploads them as an artifact.
// Instruction counts differ between platforms, so baselines come from CI: after an intended change,
// commit the files of the CI artifact to .bench/.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const THRESHOLD = 0.05;
const tmp = mkdtempSync(join(tmpdir(), 'bench-'));
const failures = [];
mkdirSync('bench-results', { recursive: true });

for (const file of readdirSync('.bench').filter(f => f.endsWith('.json'))) {
  const path = join('.bench', file);
  const baseline = JSON.parse(readFileSync(path, 'utf-8'));
  copyFileSync(path, join(tmp, file));
  try {
    execFileSync('mops', ['bench', file.replace(/\.json$/, ''), '--save'], { stdio: 'inherit' });
  } finally {
    // keep the committed baseline in the working tree
    copyFileSync(path, join('bench-results', file));
    copyFileSync(join(tmp, file), path);
  }
  const current = JSON.parse(readFileSync(join('bench-results', file), 'utf-8'));
  if (current.moc !== baseline.moc || current.replicaVersion !== baseline.replicaVersion) {
    failures.push(
      `${file}: baseline is for moc ${baseline.moc} / pocket-ic ${baseline.replicaVersion}, ` +
        `now moc ${current.moc} / pocket-ic ${current.replicaVersion}. Commit a new baseline from the CI artifact.`,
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
