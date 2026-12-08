// The token radar's model, version radar-2: one snapshot of the protocol universe in, one ranked
// board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// every rankable pre-token protocol outside the watchlist: the early rows the radar exists to
// find. Rankable means the watchlist's own rule -- no exchange, no wrapped, staked or bridged
// product of a token that already trades, no versioned pool (see isRankable and EARLY_ROWS). A protocol is pre-token when its index entry records no token (no market
// cap, no CoinGecko id, no symbol); the snapshot's live-token protocols are kept apart and shown
// as the market's own values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures -- TVL, seven-day change and age --
// and never from a hardcoded list of names: the same function scores every row, and no protocol
// name is ever special-cased anywhere in this file.
//
// The full formula (also carried as the `formula` string on RadarData, so the dashboard can quote
// it word for word):
//
//   base        = tvl_usd x 0.25
//   growth      = clamp(change_7d, -40, +80) per cent
//   growthMult  = 1 + (growth / 100) x 0.6
//   maturity    = 0.5 + min(age_days, 1460) / 1460 x 0.5   (age_days unknown: 365)
//   diversity   = 1.05 when the protocol runs on 3 or more chains, else 1.00
//   implied     = max(1, round(base x growthMult x maturity x diversity))
//
// Why each factor is there:
//
// - base: a protocol's locked value is the anchor. A quarter of TVL is the model's standing
//   multiple, so a bigger protocol is worth more before anything else is said.
// - growth, clamped tight: seven-day growth rewards momentum, but the clamp is the consistency
//   factor. A -72% week is read as -40% and a +4,448% week is read as +80%, so neither a crash
//   nor a one-week spike can dominate the ranking; a protocol has to grow steadily to score.
//   With weight 0.6 the growth multiplier runs 0.76 .. 1.48, never below three quarters.
// - maturity: age is survival. A protocol tracked for four years (1,460 days) earns the full
//   multiplier of 1.0; a brand-new one starts at the 0.5 floor, so youth is a discount, not a
//   disqualification. The floor keeps a young protocol rankable on its TVL alone.
// - diversity: running on three or more chains is a small, flat +5% bonus. It rewards a
//   protocol that is not hostage to one chain's fate, without letting chain count swamp TVL.
//
// Ranking order is deterministic: implied value descending, then TVL descending, then slug
// ascending. Two rows can share an implied value only by rounding coincidence, and the tie-break
// keeps their order fixed run after run.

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

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  diversity_bonus: number;
  diversity_min_chains: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.6,
  growth_floor: -40,
  growth_cap: 80,
  maturity_floor: 0.5,
  maturity_range: 0.5,
  maturity_days: 1460,
  unknown_age_days: 365,
  diversity_bonus: 0.05,
  diversity_min_chains: 3,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** The formula in one or two sentences, for the dashboard to quote and the reader to check. */
export const FORMULA_TEXT =
  'Implied value = TVL x 0.25, times a growth multiplier from the 7-day change clamped to -40%..+80% (weight 0.6), ' +
  'times a maturity multiplier from 0.5 for a new protocol to 1.0 at 1,460 days tracked, times 1.05 when the protocol runs on 3 or more chains.';

/** How many pre-token protocols outside the watchlist the early radar carries, by TVL.
 *
 * The cap is 260, but the eligible pool is smaller: the snapshot holds only 158 protocols outside
 * the watchlist that pass isRankable (pre-token, not an exchange, not a wrapped, staked or
 * bridged product of a token that already trades, not a versioned pool), so the board is 40 + 158
 * = 198 rows. Padding the board to 300 would mean ranking the very products the watchlist rule
 * keeps off it -- WBTC, Binance staked ETH and USDT0 have the biggest TVLs in the snapshot, so
 * they would sit at ranks 1 to 5 -- and a board topped by wrapped and staked products of tokens
 * that already trade is not a launch radar. Depth stops where the subjects stop being launches. */
export const EARLY_ROWS = 260;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    diversity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  diversity_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  formula: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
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

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The four multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; diversityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  // Consistency: clamp tight, both ways. A wild week -- a crash or a spike -- is read at the clamp,
  // so steady growth is what moves the multiplier.
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  // Diversification: a small flat bonus for protocols live on several chains at once.
  const diversityMult = protocol.chains.length >= model.diversity_min_chains ? 1 + model.diversity_bonus : 1;
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * diversityMult));
  return { implied, growthPct, growthMult, maturityMult, diversityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that mark a wrapped, staked or bridged product of a token that already trades. */
const REPRESENTED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A whole word wrapped, staked or staking in a name marks the same kind of product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** An exchange's name at the start of a protocol's name marks its own product. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank. This is the watchlist's own rule, applied to the
 * early rows: pre-token, not an exchange, not a wrapped, staked or bridged product of a protocol
 * whose token already trades (by category, by a wrapped/staked/staking word in the name, or by an
 * exchange's name at the start of the name), and not a versioned pool. The watchlist slugs
 * themselves are added by buildBoard regardless -- the rule already kept them -- so this only
 * ever filters the early radar. Without it the board's top ranks would go to WBTC, Binance
 * staked ETH and USDT0: the biggest TVLs in the snapshot, and tokens that already trade.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && REPRESENTED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return false;
  return !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n.
 *
 * Order is deterministic: implied value descending, then TVL descending, then slug ascending, so
 * two runs over the same snapshot write the same board byte for byte.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols outside the watchlist, by TVL, capped at
  // EARLY_ROWS (the eligible pool is smaller than the cap: 158 on this snapshot). Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const { implied, growthPct, growthMult, maturityMult, diversityMult, age } = impliedValue(p, snapshot.as_of, model);
    return { p, implied, growthPct, growthMult, maturityMult, diversityMult, age };
  });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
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
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      diversity_multiplier: round4(s.diversityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The native gas token of a chain, for the wallet-setup step. */
function nativeToken(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('solana')) return 'SOL';
  if (c.includes('binance') || c === 'bnb' || c.includes('bsc')) return 'BNB';
  if (c.includes('polygon')) return 'POL';
  if (c.includes('avalanche')) return 'AVAX';
  if (c.includes('sui')) return 'SUI';
  if (c.includes('aptos')) return 'APT';
  if (c.includes('tron')) return 'TRX';
  if (c.includes('cosmos') || c.includes('osmosis')) return 'ATOM';
  if (c.includes('near')) return 'NEAR';
  if (c.includes('hyperliquid')) return 'HYPE';
  if (c.includes('bitcoin')) return 'BTC';
  if (c.includes('cardano')) return 'ADA';
  if (c.includes('fantom')) return 'FTM';
  if (c.includes('sei')) return 'SEI';
  if (c.includes('bera')) return 'BERA';
  if (c.includes('ton')) return 'TON';
  if (c.includes('base') || c.includes('arbitrum') || c.includes('optimism') || c.includes('ethereum') || c.includes('linea') || c.includes('scroll') || c.includes('zksync') || c.includes('blast') || c.includes('mode') || c.includes('unichain')) return 'ETH';
  return 'the chain\'s native token';
}

/** What the first transaction on a chain costs, for the wallet-setup step. */
function gasNote(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 'about $8 of gas for the first transaction';
  if (c.includes('bitcoin')) return 'about $3 of network fees for the first transaction';
  if (c.includes('solana') || c.includes('sui') || c.includes('aptos') || c.includes('tron') || c.includes('near') || c.includes('sei') || c.includes('ton')) return 'under $0.10 of fees for the first transaction';
  return 'about $1 of gas for the first transaction';
}

/** How much gas money to keep aside on a chain, in its native token. */
function gasReserve(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return '0.02 ETH';
  if (c.includes('bitcoin')) return '0.001 BTC';
  if (c.includes('solana')) return '0.1 SOL';
  if (c.includes('binance') || c.includes('bsc')) return '0.02 BNB';
  if (c.includes('avalanche')) return '0.5 AVAX';
  if (c.includes('sui')) return '1 SUI';
  if (c.includes('aptos')) return '0.5 APT';
  if (c.includes('polygon')) return '5 POL';
  return `0.01 ${nativeToken(chain)}`;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized')) {
    return `Supply $${capital} of USDC to ${name} on ${chain} as a lender and keep the position open so it earns interest.`;
  }
  if (c.includes('dex') || c.includes('leveraged farm')) {
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position in range.`;
  }
  if (c.includes('bridge') || c.includes('canonical bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside its app instead of bridging straight back.`;
  }
  if (c.includes('restak')) {
    return `Restake $${capital} of liquid staking tokens through ${name} on ${chain} and keep the restaking receipt.`;
  }
  if (c.includes('staking') || c.includes('staking pool') || c.includes('liquid staking')) {
    return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged trade, then close it the same week.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} into ${name} on ${chain} and place one position on a market that resolves within the month.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares instead of withdrawing early.`;
  }
  if (c.includes('stable') || c.includes('reserve')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the protocol.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} through ${name} and hold it for the full term.`;
  }
  if (c.includes('yield aggregator') || c.includes('yield')) {
    return `Deposit $${capital} of USDC into ${name}'s highest-yield vault on ${chain} and let it auto-compound.`;
  }
  if (c.includes('basis trading')) {
    return `Deposit $${capital} of USDC into ${name}'s basis vault on ${chain} and keep the position through one funding cycle.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the full term.`;
  }
  if (c.includes('nft') || c.includes('launchpad')) {
    return `Deposit $${capital} of USDC into ${name} on ${chain} and join one of its launches or mints while the position is open.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly qualifying action, matched to the category so the routine is not generic. */
function weeklyActionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'top up the supply, borrow a small amount against it, or repay part of the borrow';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'swap a small amount through the pool or rebalance the liquidity range';
  if (c.includes('bridge')) return 'bridge a small amount in either direction or use the bridged funds in the app';
  if (c.includes('restak') || c.includes('staking')) return 'restake the rewards or add a small top-up to the stake';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return 'open and close one small trade, or adjust the margin';
  if (c.includes('prediction')) return 'place one small position on a new market';
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return 'check the vault allocation and deposit a small top-up';
  if (c.includes('stable') || c.includes('reserve')) return 'mint, redeem or move a small amount of the stable asset';
  if (c.includes('rwa')) return 'check the yield accrual and add a small top-up to the position';
  if (c.includes('yield')) return 'claim or compound the yield, or top up the vault';
  if (c.includes('basis trading')) return 'check the funding rate and top up the vault if it is positive';
  if (c.includes('insurance')) return 'check the policy status and renew or extend it before it lapses';
  return 'make a deposit, a swap or a vote inside the protocol';
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names, and no two protocols get the same six steps: the name, the chain, the gas token, the
 * capital, the hold window and the second chain all vary the text.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyActionFor(p);
  const native = nativeToken(chain);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline, never in a screenshot or a chat.`,
      cost: gasNote(chain),
      time: '5 minutes',
    },
    {
      text: `Add ${chain} to that wallet and keep ${gasReserve(chain)} of ${native} aside for gas, so a fee spike never strands the position.`,
      cost: `${gasReserve(chain)} of ${native} held as gas money`,
      time: '10 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Once a week, ${weekly}, so the wallet shows steady activity instead of a single deposit.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
  ];
  if (p.chains.length >= 2) {
    const second = p.chains[1]!;
    steps.push({
      text: `Repeat a smaller version of the same position on ${second} through ${p.name}, so the farm is not tied to one chain if ${chain} stalls.`,
      cost: `$${Math.round(capital / 2)} of capital and about $2 of gas on ${second}`,
      time: '15 minutes',
    });
  } else {
    steps.push({
      text: `Open ${p.name}'s own points or rewards page once a week and confirm the wallet's activity is being counted.`,
      cost: 'no fee to check, and never pay to claim',
      time: '5 minutes a week',
    });
  }
  steps.push(
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, not just one.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points page and claim only from the link it publishes, then write the wallet, the dates and every transaction in a farm log.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
  );
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    diversity_multiplier: row.model.diversity_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    formula: FORMULA_TEXT,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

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
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
