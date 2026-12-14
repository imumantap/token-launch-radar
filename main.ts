// Token launch radar v2 (Node 22, standard library only, no network).
// Reads the sealed snapshot (/input/snapshot.json or --input <file|dir>), fits the
// value model in lib/model.ts to the snapshot's live tokens at runtime, validates
// it on held-out folds, and writes /output/board.json, /output/data.js, copies
// dashboard/ + screenshots/ to /output, and writes /output/dossier.json last.
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_VERSION, boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board the gate refuses: ${issue}\n`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const boardJson = `${JSON.stringify({ rows: board })}\n`;
if (Buffer.byteLength(boardJson, 'utf8') > 8_388_608) {
  process.stderr.write('token radar: board.json past 8 MiB cap\n');
  process.exit(1);
}
writeFileSync(join(out, 'board.json'), boardJson);
writeFileSync(join(out, 'data.js'), dataScript(radar));
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}
const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length}, need 3\n`);
  process.exit(1);
}
writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
}));
const v = radar.validation, L = radar.lanes;
process.stdout.write(
  `token radar ${MODEL_VERSION}: ${L.total} protocols = ${L.ranked} ranked (${L.watchlist} watchlist + ${L.early} early) + ${L.records_token} records-token + ${L.excluded} excluded\n` +
  `model fitted on ${v.train_n} live tokens; 5-fold held-out median ratio error ${v.median_ratio_error}x (0.25xTVL baseline ${v.baseline_median_ratio_error}x), within-3x ${(v.within_3x_share * 100).toFixed(0)}%\n` +
  `peer prevalence LOO AUC ${radar.prevalence.auc} Brier ${radar.prevalence.brier} (n=${radar.prevalence.n})\n` +
  `wrote ${join(out, 'board.json')} (${Buffer.byteLength(boardJson, 'utf8')} bytes), data.js, dashboard (${dash.length} files), screenshots (${shots.length}), dossier.json\n`);
