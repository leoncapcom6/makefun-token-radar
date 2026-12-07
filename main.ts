// Token Launch Radar — entrypoint.
//
// Reads the sealed snapshot, builds the ranked board with lib/model.ts,
// writes board.json and the dashboard's data.js into the output directory,
// copies dashboard/ and screenshots/ beside them, and finishes with the
// dossier the judge reads, built by vendor/makefun-board.ts.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit-tokenradar/input/snapshot.json

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

function argValue(name: string, fallback: string): string {
  const flag = `--${name}`;
  const at = process.argv.indexOf(flag);
  if (at >= 0 && process.argv[at + 1] !== undefined) return process.argv[at + 1]!;
  const joined = process.argv.find((a) => a.startsWith(`${flag}=`));
  return joined === undefined ? fallback : joined.slice(flag.length + 1);
}

const inputArg = argValue('input', '/input');
const inputPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputPath)) {
  process.stderr.write(`radar: no snapshot at ${inputPath} — pass --input <file|dir>\n`);
  process.exit(2);
}
const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
const board = buildBoard(snapshot);
const issue = boardIssue(board.rows, snapshot);
if (issue !== null) {
  process.stderr.write(`radar: refusing to hand in a board the gate would refuse: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board.rows })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(board));

function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (statSync(src).isDirectory()) {
      copied.push(...copyTree(src, join(to, name)));
    } else {
      copyFileSync(src, join(to, name));
      copied.push(name);
    }
  }
  return copied;
}

copyTree(join(root, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyTree(join(root, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`radar: screenshots/ holds ${shots.length} images — the gate wants 3 or 4\n`);
  process.exit(1);
}

// The dossier goes last: the scorer rebuilds it from this same output and compares bytes.
const dossier = buildDossier(outDir, {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

const s = board.stats;
const top = board.rows[0]!;
process.stdout.write(
  `radar: ${s.protocol_count} protocols read, ${s.comp_count} tokenised comparables, ` +
    `${s.tokenised_set_aside} tokenised and ${s.product_set_aside} traded-token products set aside\n` +
    `radar: board of ${s.board_rows} rows, all ${s.watchlist_count} watchlist protocols covered, ` +
    `pooled MCAP/TVL multiple ${s.global_multiple} (band ${s.global_low}-${s.global_high})\n` +
    `radar: rank 1 is ${top.name} at $${top.implied_value_usd} implied (interval $${top.value_low_usd}-$${top.value_high_usd})\n`,
);
