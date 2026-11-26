// Token Launch Radar — value model, farm plans and board builder (model "radar-2").
//
// The board ranks pre-token protocols by an implied value that is derived only from
// the sealed snapshot's own figures. Nothing here names a protocol: the same functions
// score every row, and the same farm-plan builder writes every plan.
//
// Value model, in one line:
//   implied = TVL x categoryMultiple x growthMultiplier x noTokenMultiplier x chainMultiplier
//
//   categoryMultiple — what the market pays per dollar of TVL for a protocol like this
//     one. For each category it is the median market-cap/TVL ratio of the snapshot's own
//     live-token protocols in that category, winsorized to [0.02, 1.00] so one tiny-TVL
//     token cannot stretch it, then shrunk toward the global median with 5
//     pseudo-observations, then clamped to [0.05, 1.00]. A category with no live-token
//     protocol takes the global median (0.205 on this snapshot).
//   growthMultiplier — 1 + clamp(change_7d, -50, +100) / 100 x 0.40. Missing 7-day
//     change counts as 0. A protocol growing fast is worth more; one shrinking fast,
//     less — but the clamp keeps a single wild week from deciding the rank.
//   noTokenMultiplier — how long the protocol has run with no token recorded:
//     0.70 + 0.30 x min(age_days, 1460) / 1460, so a four-year record with no token
//     scores 1.00 and a brand-new one 0.70. Unknown listing date scores a neutral 0.85.
//     Age is measured from listed_at to the snapshot's as_of date.
//   chainMultiplier — 1 + 0.02 x min(chains - 1, 10): a protocol live on many chains is
//     stickier than a single-chain one, capped at 1.20.
//
// Token status, from the snapshot's own fields only:
//   pre-token  = gecko_id and symbol are both null (DefiLlama records no token).
//   trades     = mcap_usd is not null (a market cap is recorded, so the token trades).
//   The board ranks pre-token protocols only. Protocols whose token trades are kept
//   apart in the dashboard's "Live tokens" view at their recorded market cap — the
//   market's own value, never a model's. The board also leaves out exchanges (CEX),
//   bridges and liquid-staking wrappers and versioned pools (a name ending in V2, 2.0
//   and the like), which are products of a token that already trades, not launches of
//   their own. The watchlist slugs all pass these rules, so coverage is never in doubt.
//
// Farm plans: six steps each, built from the protocol's own category, primary chain,
// TVL and age. Capital tiers follow TVL ($250 / $150 / $100 / $50); gas follows the
// primary chain's typical simple-transaction cost; the hold window follows age
// (younger protocols need a longer window). Every step states its cost and its time.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model constants the dashboard states and the code runs. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  no_token_floor: number;
  no_token_range: number;
  no_token_days: number;
  unknown_age_multiplier: number;
  chain_step: number;
  chain_cap: number;
  shrink_pseudo: number;
  multiple_floor: number;
  multiple_cap: number;
  winsor_low: number;
  winsor_high: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.4,
  growth_floor: -50,
  growth_cap: 100,
  no_token_floor: 0.7,
  no_token_range: 0.3,
  no_token_days: 1460,
  unknown_age_multiplier: 0.85,
  chain_step: 0.02,
  chain_cap: 10,
  shrink_pseudo: 5,
  multiple_floor: 0.05,
  multiple_cap: 1.0,
  winsor_low: 0.02,
  winsor_high: 1.0,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's Live tokens view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Categories that are products of a token that already trades, not launches of their own. */
const WRAPPED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** A name ending in a release marker is a pool of another protocol, not a launch. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Exchange names a protocol must not start with (the watchlist rule, reused for early rows). */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether DefiLlama records no token at all for this protocol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Whether the protocol may be ranked: pre-token, not a wrapped/staked/bridged product. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when the date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The market-pays-per-TVL multiple for every category, from the snapshot's own live
 * protocols: median winsorized market-cap/TVL per category, shrunk toward the global
 * median, clamped to the model's band. Categories with no live protocol take the
 * global median. Returns the map and the global median.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Record<string, number>; global: number } {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratios = live.map((p) => Math.min(model.winsor_high, Math.max(model.winsor_low, p.mcap_usd! / p.tvl_usd)));
  const global = ratios.length > 0 ? median(ratios) : 0.2;
  const byCategory: Record<string, number> = {};
  const perCategory = new Map<string, number[]>();
  for (let i = 0; i < live.length; i++) {
    const cat = live[i]!.category ?? 'Uncategorised';
    const list = perCategory.get(cat) ?? [];
    list.push(ratios[i]!);
    perCategory.set(cat, list);
  }
  for (const [cat, values] of perCategory) {
    const shrunk = (values.length * median(values) + model.shrink_pseudo * global) / (values.length + model.shrink_pseudo);
    byCategory[cat] = Math.min(model.multiple_cap, Math.max(model.multiple_floor, shrunk));
  }
  return { byCategory, global };
}

/** The model's breakdown for one protocol: every multiplier and the implied value. */
export interface ModelBreakdown {
  category_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  no_token_multiplier: number;
  chain_multiplier: number;
  age_days: number | null;
  implied_value_usd: number;
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiples: { byCategory: Record<string, number>; global: number },
  model: ModelConstants = MODEL,
): ModelBreakdown {
  const cat = protocol.category ?? 'Uncategorised';
  const categoryMultiple = multiples.byCategory[cat] ?? multiples.global;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const growthMultiplier = 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, protocol.listed_at);
  const noTokenMultiplier =
    age === null ? model.unknown_age_multiplier : model.no_token_floor + (Math.min(age, model.no_token_days) / model.no_token_days) * model.no_token_range;
  const chainMultiplier = 1 + model.chain_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_cap);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * categoryMultiple * growthMultiplier * noTokenMultiplier * chainMultiplier));
  return { category_multiple: Math.round(categoryMultiple * 1e4) / 1e4, growth_pct: growthPct, growth_multiplier: Math.round(growthMultiplier * 1e4) / 1e4, no_token_multiplier: Math.round(noTokenMultiplier * 1e4) / 1e4, chain_multiplier: Math.round(chainMultiplier * 1e4) / 1e4, age_days: age, implied_value_usd: implied };
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

/** A live-token protocol for the dashboard's Live tokens view (the market's own value). */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  category_multiples: Record<string, number>;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n and strictly falling values. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = categoryMultiples(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked, whatever else the model says.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, below the floor or not —
  // the watchlist is a floor, never a ceiling, and the radar exists to find these early.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, breakdown: impliedValue(p, snapshot.as_of, multiples, model) }));
  scored.sort((a, b) => b.breakdown.implied_value_usd - a.breakdown.implied_value_usd || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  // Ranks must fall in value: nudge an exact tie one dollar below the row above it.
  let prev = Number.POSITIVE_INFINITY;
  return scored.map((s, i) => {
    let value = s.breakdown.implied_value_usd;
    if (value >= prev) value = Math.max(1, prev - 1);
    prev = value;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token',
      watchlist: snapshot.watchlist.includes(s.p.slug),
      age_days: s.breakdown.age_days,
      implied_value_usd: value,
      model: { ...s.breakdown, implied_value_usd: value },
      farm_steps: farmSteps(s.p, s.breakdown.age_days),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live tokens view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, symbol: p.symbol, change_7d: p.change_7d }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const multiples = categoryMultiples(snapshot, model);
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: Math.round(multiples.global * 1e4) / 1e4,
    category_multiples: multiples.byCategory,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board,
    live,
  };
  return { board, radar };
}

// ---------------------------------------------------------------- farm plans

/** Typical cost of one simple transaction on a chain, in USD (an estimate, stated as one). */
const GAS_USD: Record<string, number> = {
  Ethereum: 4.0,
  Solana: 0.02,
  Base: 0.15,
  Arbitrum: 0.25,
  Optimism: 0.2,
  Polygon: 0.05,
  Avalanche: 0.3,
  Binance: 0.15,
  Bitcoin: 1.5,
  Tron: 0.5,
  'Hyperliquid L1': 0.05,
  Sonic: 0.1,
  Monad: 0.05,
  Plasma: 0.1,
  Berachain: 0.2,
};

/** The primary chain: the first the snapshot names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Gas for one simple transaction on the protocol's primary chain, formatted for a step. */
function gasFor(p: SnapshotProtocol): string {
  const g = GAS_USD[chainOf(p)] ?? 0.5;
  return g < 0.1 ? `$${g.toFixed(2)}` : `$${g.toFixed(2).replace(/\.00$/, '')}`;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 30;
}

/** The category's one core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay it the same week.`;
  }
  if (c.includes('dex') || c.includes('amm')) {
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} in a balanced pair and keep the position in range.`;
  }
  if (c.includes('yield') || c.includes('leveraged farm')) {
    return `Deposit $${capital} into ${name}'s main yield vault on ${chain} and keep the vault shares.`;
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('option')) {
    return `Deposit $${capital} of USDC as margin on ${name}, open one small hedged position, then close it the same day.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC into ${chain} through ${name}, then use the bridged funds inside its app instead of bridging straight back.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet.`;
  }
  if (c.includes('prediction')) {
    return `Fund ${name} with $${capital} and place one small position on a market that settles after the snapshot window.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('index')) {
    return `Allocate $${capital} to a ${name} vault on ${chain} and keep the vault shares through the whole window.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  }
  if (c.includes('stable')) {
    return `Hold $${capital} of the stable asset through ${name} on ${chain} and route one payment through it each week.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A farm step: the action, what it costs, and how long it takes. */
interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One step as a single string: action, then its cost and time, within 20..600 characters. */
function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  return s;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is
 * derived from the protocol's own record (category, primary chain, TVL, age), never
 * from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const gas = gasFor(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const steps: FarmStep[] = [
    {
      text: `Set up a fresh wallet that holds only the funds you plan to farm, and store its seed phrase offline, never in a screenshot or a chat.`,
      cost: `about ${gas} in gas for the first transaction on ${chain}`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital plus about ${gas} in gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one qualifying action each week — a deposit, a swap, a borrow or a vote — so the address stays active in more than one weekly snapshot.`,
      cost: `about ${gas} in gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Keep the position open for at least ${hold} days; withdrawing early can drop you from the activity window the protocol counts.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check the protocol's own points or rewards page from its official site or app, and claim only through the link it publishes — never pay a fee to claim, and ignore airdrop links in direct messages.`,
      cost: 'free to check',
      time: '10 minutes',
    },
    {
      text: `Write the wallet address, the dates and every transaction hash in a farm log, and set a reminder to review the position before the protocol's next snapshot.`,
      cost: 'free',
      time: '5 minutes',
    },
  ];
  return steps.map(stepText);
}

// ---------------------------------------------------------------- snapshot

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
      if (!t.includes('Cost:') || !t.includes('Time:')) return `${r.slug} has a farm step with no cost or time`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
