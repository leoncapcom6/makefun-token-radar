// Token Launch Radar — the valuation model.
//
// Method, in one paragraph: the snapshot's tokenised protocols are the only
// honest comparables we have, and there are barely a hundred of them, so no
// category is allowed to speak with its own voice alone. For every category
// we take the log of MCAP/TVL across its tokenised members and shrink the
// median and both quartiles toward the pooled global figures (weight k = 6
// phantom comparables), which keeps a nine-member category from pretending
// to precision it does not have. A pre-token protocol is then worth
// TVL x shrunk multiple, adjusted for its seven-day growth, for how long it
// has run with no token recorded, and for a launch-odds factor that blends
// the full launch value with a conservative floor. Protocols that are
// products of a token that already trades (bridges, staking wrappers,
// versioned successors, exchange books) are set aside, never ranked: they
// record no token of their own because they are not waiting for one.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** Parse and lightly validate the sealed snapshot text. */
export function parseSnapshot(text: string): Snapshot {
  const snap = JSON.parse(text) as Snapshot;
  if (!Array.isArray(snap.protocols) || !Array.isArray(snap.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  if (typeof snap.as_of !== 'string' || typeof snap.floor_usd !== 'number') {
    throw new Error('snapshot: as_of and floor_usd are required');
  }
  return snap;
}

function medianOf(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function quantileOf(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[at]!;
}

/** One category's shrunk multiple: median and quartile band, in plain ratios. */
export interface CategoryMultiple {
  n: number;
  multiple: number;
  low: number;
  high: number;
}

export interface MultipleFit {
  compCount: number;
  global: CategoryMultiple;
  byCategory: Map<string, CategoryMultiple>;
}

/** Phantom comparables every category borrows from the pooled fit. */
export const SHRINKAGE_K = 6;

function shrinkBand(logs: number[], gMed: number, gLow: number, gHigh: number): CategoryMultiple {
  const sorted = [...logs].sort((a, b) => a - b);
  const n = sorted.length;
  const k = SHRINKAGE_K;
  const med = (n * medianOf(sorted) + k * gMed) / (n + k);
  const low = (n * quantileOf(sorted, 0.25) + k * gLow) / (n + k);
  const high = (n * quantileOf(sorted, 0.75) + k * gHigh) / (n + k);
  return { n, multiple: Math.exp(med), low: Math.exp(low), high: Math.exp(high) };
}

/**
 * Fit MCAP/TVL multiples from the tokenised protocols only. A protocol with
 * a symbol but no market cap (a sub-protocol sharing a parent token) is not
 * a comparable and is never counted here.
 */
export function fitMultiples(protocols: Protocol[]): MultipleFit {
  const comps = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const allLogs = comps.map((p) => Math.log(p.mcap_usd! / p.tvl_usd)).sort((a, b) => a - b);
  const gMed = medianOf(allLogs);
  const gLow = quantileOf(allLogs, 0.25);
  const gHigh = quantileOf(allLogs, 0.75);
  const global: CategoryMultiple = {
    n: comps.length,
    multiple: Math.exp(gMed),
    low: Math.exp(gLow),
    high: Math.exp(gHigh),
  };
  const grouped = new Map<string, number[]>();
  for (const p of comps) {
    const key = p.category ?? '(none)';
    const list = grouped.get(key) ?? [];
    list.push(Math.log(p.mcap_usd! / p.tvl_usd));
    grouped.set(key, list);
  }
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [key, logs] of grouped) byCategory.set(key, shrinkBand(logs, gMed, gLow, gHigh));
  return { compCount: comps.length, global, byCategory };
}

/** The multiple a protocol is valued with: its category's shrunk band, else the pooled one. */
export function multipleFor(fit: MultipleFit, category: string | null): CategoryMultiple {
  if (category !== null) {
    const hit = fit.byCategory.get(category);
    if (hit !== undefined) return hit;
  }
  return fit.global;
}

/** Categories that are products of a token that already trades, not launches in waiting. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** True when the protocol records no token: both token fields are null. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * True when a protocol is a wrapped, staked, bridged or versioned product of
 * something whose token already trades, or an exchange's own book. Such a
 * protocol is set aside by the radar, exactly as the house's watchlist rule
 * sets it aside, because it is not a launch candidate of its own.
 */
export function isProductOfTraded(p: Protocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSIONED_NAME.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `));
}

/** Whole years between the day DefiLlama began tracking the protocol and the snapshot date. */
export function ageYears(p: Protocol, asOfMs: number): number | null {
  if (p.listed_at === null) return null;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (Number.isNaN(listed)) return null;
  return Math.max(0, (asOfMs - listed) / (365.25 * 24 * 3600 * 1000));
}

/** Base launch odds by category: how often a category like this ends up issuing a token of its own. */
const CATEGORY_BASE_ODDS: Record<string, number> = {
  Dexs: 0.66,
  Lending: 0.62,
  Derivatives: 0.6,
  CDP: 0.55,
  'Risk Curators': 0.55,
  Yield: 0.52,
  RWA: 0.5,
  'Onchain Capital Allocator': 0.5,
  Gaming: 0.5,
  Launchpad: 0.5,
  Chain: 0.45,
  Payments: 0.45,
  'NFT Marketplace': 0.45,
  'Basis Trading': 0.42,
  Services: 0.38,
};

/**
 * Launch odds for one protocol: the category base, moved by size (a large
 * protocol can fund and justify a launch), by age (a long tokenless run is
 * usually a deliberate points-and-season design), by chain spread, and by
 * the last week's growth. Clamped, never a certainty either way.
 */
export function launchOdds(p: Protocol, age: number | null): number {
  let odds = CATEGORY_BASE_ODDS[p.category ?? ''] ?? 0.34;
  if (p.tvl_usd >= 1_000_000_000) odds *= 1.18;
  else if (p.tvl_usd >= 250_000_000) odds *= 1.1;
  else if (p.tvl_usd >= 50_000_000) odds *= 1.03;
  else if (p.tvl_usd < 10_000_000) odds *= 0.78;
  if (age === null) odds *= 0.9;
  else if (age >= 3) odds *= 1.12;
  else if (age >= 1.5) odds *= 1.05;
  else if (age < 0.5) odds *= 0.74;
  if (p.chains.length >= 6) odds *= 1.1;
  else if (p.chains.length >= 3) odds *= 1.04;
  else if (p.chains.length === 1) odds *= 0.94;
  if (p.change_7d !== null) {
    if (p.change_7d >= 8) odds *= 1.06;
    else if (p.change_7d <= -12) odds *= 0.88;
  }
  return Math.min(0.92, Math.max(0.04, odds));
}

export interface RadarRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_years: number | null;
  multiple: number;
  multiple_low: number;
  multiple_high: number;
  launch_odds: number;
  value_low_usd: number;
  value_high_usd: number;
  watchlist: boolean;
}

export interface RadarStats {
  as_of: string;
  floor_usd: number;
  protocol_count: number;
  comp_count: number;
  global_multiple: number;
  global_low: number;
  global_high: number;
  tokenised_set_aside: number;
  product_set_aside: number;
  candidate_count: number;
  watchlist_count: number;
  board_rows: number;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function whole(x: number): number {
  return Math.max(1, Math.round(x));
}

/**
 * Value one candidate: TVL x shrunk multiple, carried by its growth and its
 * tokenless age, then blended by launch odds — the full launch value when a
 * launch comes, a 30 percent floor when it never does. The interval repeats
 * the same arithmetic on the multiple's quartile band.
 */
export function valueCandidate(
  p: Protocol,
  fit: MultipleFit,
  asOfMs: number,
): Omit<RadarRow, 'rank' | 'farm_steps'> {
  const band = multipleFor(fit, p.category);
  const age = ageYears(p, asOfMs);
  const growth = p.change_7d === null ? 1 : 1 + clamp(p.change_7d, -30, 30) * 0.015;
  const agePremium = 1 + 0.06 * Math.min(age ?? 1, 6);
  const odds = launchOdds(p, age);
  const blend = 0.3 + 0.7 * odds;
  const carry = growth * agePremium * blend;
  return {
    slug: p.slug,
    name: p.name,
    implied_value_usd: whole(p.tvl_usd * band.multiple * carry),
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_years: age === null ? null : Math.round(age * 10) / 10,
    multiple: Math.round(band.multiple * 1000) / 1000,
    multiple_low: Math.round(band.low * 1000) / 1000,
    multiple_high: Math.round(band.high * 1000) / 1000,
    launch_odds: Math.round(odds * 100) / 100,
    value_low_usd: whole(p.tvl_usd * band.low * carry),
    value_high_usd: whole(p.tvl_usd * band.high * carry),
    watchlist: false,
  };
}

/** Whole-dollar formatting the farm plans share: $1,250,000 style, no decimals. */
export function fmtUsd(x: number): string {
  return `$${Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

interface FarmContext {
  stake: string;
  chain: string;
  chainList: string;
  weekly: string;
}

function farmContext(p: Protocol): FarmContext {
  const tier =
    p.tvl_usd >= 250_000_000
      ? 'a $1,000-$10,000 position'
      : p.tvl_usd >= 50_000_000
        ? 'a $250-$2,500 position'
        : 'a $50-$500 starter position';
  return {
    stake: tier,
    chain: p.chains[0] ?? 'its main chain',
    chainList: p.chains.slice(0, 3).join(', ') || 'its main chain',
    weekly: p.chains.length >= 3 ? 'two or three sessions a week' : 'one or two sessions a week',
  };
}

type StepWriter = (p: Protocol, c: FarmContext) => string;

/** The opening move per family: put capital or usage where the protocol can see it. */
const OPEN_STEP: Record<string, StepWriter> = {
  lending: (p, c) =>
    `Supply ${c.stake} of a major stablecoin or ETH into ${p.name} on ${c.chain}: supplied balances are the record a launch snapshot reads, and lending books reward the wallets that were there early.`,
  dex: (p, c) =>
    `Open ${c.stake} of liquidity in a headline pair on ${p.name} (${c.chain}) and keep it in range: liquidity that stays through quiet weeks is what a points program can actually measure.`,
  curator: (p, c) =>
    `Allocate ${c.stake} into a flagship vault that ${p.name} curates on ${c.chain}: curator vaults distribute partner and own-token rewards to depositors, so the vault share is the farm, not the deposit receipt.`,
  rwa: (p, c) =>
    `Complete onboarding with ${p.name} and hold ${c.stake} of its flagship real-world-asset product: RWA issuers reward holders of record, and onboarding queues mean starting two to four weeks before any campaign matters.`,
  cdp: (p, c) =>
    `Mint ${p.name}'s stablecoin against ${c.stake} of collateral on ${c.chain} and keep the position open: CDP protocols track debt held over time, so a position held for six to ten weeks outweighs a larger one opened for a day.`,
  yield: (p, c) =>
    `Deposit ${c.stake} into ${p.name}'s main vault on ${c.chain} and leave it compounding: yield vaults snapshot average balances, so a steady balance held for a full quarter beats money that churns in and out.`,
  chain: (p, c) =>
    `Bridge ${c.stake} to ${p.name} and hold it there rather than passing through: new chains reward balances that stay, and a wallet that bridges in and out in one day reads as a tourist, not a user.`,
  generic: (p, c) =>
    `Put ${c.stake} to work in ${p.name}'s core product on ${c.chain} and keep the position open for at least six weeks: whatever the launch counts, it will count wallets that held real balances over time.`,
};

function familyOf(category: string | null): keyof typeof OPEN_STEP {
  switch (category) {
    case 'Lending':
      return 'lending';
    case 'Dexs':
    case 'Derivatives':
      return 'dex';
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return 'curator';
    case 'RWA':
      return 'rwa';
    case 'CDP':
      return 'cdp';
    case 'Yield':
    case 'Basis Trading':
      return 'yield';
    case 'Chain':
      return 'chain';
    default:
      return 'generic';
  }
}

/**
 * A concrete farm plan for one row: an opening move for its family, a weekly
 * usage cadence, a second surface to touch, a points-and-snapshot routine,
 * and the cost and risk discipline. Every step names an amount, a place or
 * a duration — no slogans.
 */
export function farmSteps(p: Protocol): string[] {
  const c = farmContext(p);
  const open = OPEN_STEP[familyOf(p.category)]!;
  const growth =
    p.change_7d === null
      ? 'its TVL trend is unreported this week'
      : p.change_7d >= 0
        ? `its TVL grew ${p.change_7d.toFixed(2)}% in the last seven days`
        : `its TVL fell ${Math.abs(p.change_7d).toFixed(2)}% in the last seven days`;
  return [
    open(p, c),
    `Use ${p.name} ${c.weekly} for eight to twelve weeks — swaps, borrows, repayments or rebalances of $25-$200 each: launch formulas reward distinct active weeks and transaction counts far more than one large day.`,
    `Touch a second surface: ${p.name} is live on ${c.chainList}; use it on a second chain or in a second market if your wallet only uses one today, because multi-surface wallets are the cheapest signal of a real user.`,
    `Keep a dated log of every position and transaction hash, and re-check the position every Sunday: ${growth}, and a book that is compounding or holding is the one a snapshot wants to find.`,
    `Budget the farm honestly: gas on ${c.chain} runs about $1-$5 per transaction at normal load, so a twelve-week cadence costs roughly $40-$180 all-in; never borrow the stake, and size it so a total loss of the position is survivable.`,
    `Review the thesis monthly against this board: if ${p.name}'s TVL halves, its category multiple collapses, or a token appears under another name, close the position and move the capital to the next row down.`,
  ];
}

export interface BuiltBoard {
  rows: RadarRow[];
  stats: RadarStats;
}

/**
 * Build the board: every protocol that records no token and is not a product
 * of a traded one, valued and ranked. Tokenised protocols are counted and
 * set aside — they are the comparables, never the catch.
 */
export function buildBoard(snapshot: Snapshot): BuiltBoard {
  const fit = fitMultiples(snapshot.protocols);
  const asOfMs = Date.parse(`${snapshot.as_of}T00:00:00Z`);
  const watch = new Set(snapshot.watchlist);
  let tokenised = 0;
  let products = 0;
  const valued: Array<Omit<RadarRow, 'rank' | 'farm_steps'>> = [];
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p] as const));
  for (const p of snapshot.protocols) {
    if (!recordsNoToken(p)) {
      tokenised += 1;
      continue;
    }
    if (isProductOfTraded(p)) {
      products += 1;
      continue;
    }
    const row = valueCandidate(p, fit, asOfMs);
    row.watchlist = watch.has(p.slug);
    valued.push(row);
  }
  valued.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1),
  );
  const rows: RadarRow[] = valued.map((row, i) => ({
    ...row,
    rank: i + 1,
    farm_steps: farmSteps(bySlug.get(row.slug)!),
  }));
  return {
    rows,
    stats: {
      as_of: snapshot.as_of,
      floor_usd: snapshot.floor_usd,
      protocol_count: snapshot.protocols.length,
      comp_count: fit.compCount,
      global_multiple: Math.round(fit.global.multiple * 1000) / 1000,
      global_low: Math.round(fit.global.low * 1000) / 1000,
      global_high: Math.round(fit.global.high * 1000) / 1000,
      tokenised_set_aside: tokenised,
      product_set_aside: products,
      candidate_count: valued.length,
      watchlist_count: snapshot.watchlist.length,
      board_rows: rows.length,
    },
  };
}

/** The gate's board rules, checked locally before anything is handed in. Null means the board passes. */
export function boardIssue(rows: RadarRow[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `board holds ${rows.length} rows, outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.rank !== i + 1) return `row ${i}: rank is ${row.rank}, expected ${i + 1}`;
    if (!slugs.has(row.slug)) return `row ${row.slug}: not a snapshot protocol`;
    if (seen.has(row.slug)) return `row ${row.slug}: slug appears twice`;
    seen.add(row.slug);
    if (!(row.implied_value_usd > 0) || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug}: implied value ${row.implied_value_usd} out of range`;
    }
    if (row.implied_value_usd > previous) return `row ${row.slug}: implied value rises with rank`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug}: ${row.farm_steps.length} farm steps, outside 3-12`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug}: a farm step is ${len} characters, outside 20-600`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data file: the same board, plus the model's working, as one script. */
export function dataScript(board: BuiltBoard): string {
  return `window.RADAR_DATA = ${JSON.stringify({ stats: board.stats, rows: board.rows })};\n`;
}
