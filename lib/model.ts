// Token radar v2 (radar-3): a value model FITTED to the snapshot's own live tokens,
// validated on held-out folds, plus a full accounting of every protocol.
//
// Training set: protocols recording a positive market cap, minus the ones whose
// market cap is not really theirs -- Bridge / Canonical Bridge / Liquid Staking /
// Liquid Restaking / Restaked BTC / CEX (the traded token belongs to a parent or an
// exchange), versioned pools (Aave V2's cap is Aave's), and wrapped/staked-word
// products. On this snapshot that leaves 92 of 128 positive-mcap protocols.
//
// Model (all coefficients fitted at runtime, nothing hardcoded but the shape):
//   log10(implied) = b0 + b1*(log10 TVL - 8) + b2*(log10(age+30) - 2.5)
//                  + b3*clamp(change_7d,-40,80)/100 + b4*(log10(chains+1) - 0.3)
//                  + category offset (median residual, shrunk n/(n+15))
// Fit: Huber IRLS (outliers downweighted, never deleted) + ridge lambda=1 on the
// slopes. Age unknown counts as 365 days. Validation: deterministic 5-fold split
// (slug order, fold = index mod 5); every fold refits coefficients AND category
// offsets on its training part only, then predicts the held-out part. Reported:
// median ratio error, mean |log10 error|, share within 3x, 80th percentile ratio,
// the same median ratio for the old 0.25 x TVL rule, and the 10-90% band of signed
// held-out log errors, which becomes each row's confidence band.
//
// Peer token prevalence (NOT a launch forecast): for each ranked protocol, the
// weighted share of similar protocols that already record a token. Peers are the
// non-represented universe (442 here) in the same age band (|delta log10(age+30)|
// < 0.25, unknown-age peers for unknown-age rows), same-category peers weighted x3,
// shrunk toward the universe rate with prior weight 10. Leave-one-out validated on
// the whole universe: AUC and Brier score computed in code below.
//
// Every one of the snapshot's protocols lands in exactly one lane:
//   ranked pre-token / records a token / excluded no-token product (reason counted).

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: SnapshotProtocol[]; watchlist: string[];
}
export const MODEL_VERSION = 'radar-3';

const REPRESENTED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const DAY_MS = 86_400_000;
const RIDGE = 1;
const CAT_SHRINK = 15;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}
export const recordsNoToken = (p: SnapshotProtocol): boolean =>
  p.mcap_usd === null && p.gecko_id === null && p.symbol === null;

/** Why a no-token protocol is kept off the board, or null when it may be ranked. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && REPRESENTED.has(p.category)) return `${p.category} product of a token that already trades`;
  if (WRAPPED_WORD.test(p.name)) return 'wrapped/staked product (name)';
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return 'exchange product (name)';
  if (VERSIONED.test(p.name)) return 'versioned pool of another protocol';
  return null;
}
export const isRankable = (p: SnapshotProtocol): boolean => recordsNoToken(p) && exclusionReason(p) === null;
/** In the peer universe / training pool shape: not a represented product. */
const isPlain = (p: SnapshotProtocol): boolean => exclusionReason(p) === null;
const isTraining = (p: SnapshotProtocol): boolean =>
  p.mcap_usd !== null && p.mcap_usd > 0 && isPlain(p);

// ------------------------------------------------------------ linear algebra
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r]![i]!) > Math.abs(M[piv]![i]!)) piv = r;
    [M[i], M[piv]] = [M[piv]!, M[i]!];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r]![i]! / M[i]![i]!;
      for (let c = i; c <= n; c++) M[r]![c]! -= f * M[i]![c]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const quantile = (xs: number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]!;
};
const round = (n: number, d: number): number => Math.round(n * 10 ** d) / 10 ** d;

// ------------------------------------------------------------ value model
function features(p: SnapshotProtocol, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at) ?? 365;
  const growth = Math.max(-40, Math.min(80, p.change_7d ?? 0)) / 100;
  return [
    1,
    Math.log10(Math.max(1, p.tvl_usd)) - 8,
    Math.log10(age + 30) - 2.5,
    growth,
    Math.log10(p.chains.length + 1) - 0.3,
  ];
}
interface Fit { beta: number[]; offsets: Map<string, number>; offsetN: Map<string, number> }
function fitModel(train: SnapshotProtocol[], asOf: string): Fit {
  const X = train.map((p) => features(p, asOf));
  const y = train.map((p) => Math.log10(p.mcap_usd!));
  let w = train.map(() => 1), beta = [0, 0, 0, 0, 0];
  for (let iter = 0; iter < 25; iter++) {
    const A = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]), b = [0, 0, 0, 0, 0];
    for (let k = 0; k < X.length; k++)
      for (let i = 0; i < 5; i++) {
        b[i]! += w[k]! * X[k]![i]! * y[k]!;
        for (let j = 0; j < 5; j++) A[i]![j]! += w[k]! * X[k]![i]! * X[k]![j]!;
      }
    for (let i = 1; i < 5; i++) A[i]![i]! += RIDGE;
    A[0]![0]! += 1e-8;
    beta = solve(A, b);
    const res = y.map((v, k) => v - beta.reduce((s, bj, j) => s + bj * X[k]![j]!, 0));
    const med = median(res);
    const sigma = 1.4826 * median(res.map((r) => Math.abs(r - med))) || 0.3;
    w = res.map((r) => (Math.abs(r - med) <= 1.345 * sigma ? 1 : (1.345 * sigma) / Math.abs(r - med)));
  }
  const byCat = new Map<string, number[]>();
  train.forEach((p, k) => {
    const pred = beta.reduce((s, bj, j) => s + bj * X[k]![j]!, 0);
    const key = p.category ?? '(none)';
    byCat.set(key, [...(byCat.get(key) ?? []), y[k]! - pred]);
  });
  const offsets = new Map<string, number>(), offsetN = new Map<string, number>();
  for (const [cat, res] of byCat) {
    offsets.set(cat, median(res) * (res.length / (res.length + CAT_SHRINK)));
    offsetN.set(cat, res.length);
  }
  return { beta, offsets, offsetN };
}
const predictLog = (fit: Fit, p: SnapshotProtocol, asOf: string): number =>
  fit.beta.reduce((s, bj, j) => s + bj * features(p, asOf)[j]!, 0) +
  (fit.offsets.get(p.category ?? '(none)') ?? 0);

export interface Validation {
  train_n: number; folds: number;
  median_ratio_error: number; mae_log10: number; within_3x_share: number;
  p80_ratio_error: number; baseline_median_ratio_error: number;
  band_low_mult: number; band_high_mult: number;
}
function validate(train: SnapshotProtocol[], asOf: string): Validation {
  const sorted = [...train].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const ratios: number[] = [], absErr: number[] = [], signed: number[] = [], baseRatios: number[] = [];
  for (let f = 0; f < 5; f++) {
    const tr = sorted.filter((_, i) => i % 5 !== f), te = sorted.filter((_, i) => i % 5 === f);
    const fit = fitModel(tr, asOf);
    for (const p of te) {
      const err = predictLog(fit, p, asOf) - Math.log10(p.mcap_usd!);
      signed.push(err); absErr.push(Math.abs(err)); ratios.push(10 ** Math.abs(err));
      const base = 0.25 * p.tvl_usd;
      baseRatios.push(Math.max(p.mcap_usd! / base, base / p.mcap_usd!));
    }
  }
  return {
    train_n: train.length, folds: 5,
    median_ratio_error: round(median(ratios), 2),
    mae_log10: round(absErr.reduce((s, v) => s + v, 0) / absErr.length, 3),
    within_3x_share: round(ratios.filter((r) => r <= 3).length / ratios.length, 3),
    p80_ratio_error: round(quantile(ratios, 0.8), 1),
    baseline_median_ratio_error: round(median(baseRatios), 2),
    // actual = implied x 10^(-signed error); 10-90% of held-out signed errors:
    band_low_mult: round(10 ** -quantile(signed, 0.9), 3),
    band_high_mult: round(10 ** -quantile(signed, 0.1), 2),
  };
}

// ------------------------------------------------------------ peer prevalence
function prevalenceOf(p: SnapshotProtocol, universe: SnapshotProtocol[], asOf: string): number {
  const age = ageDays(asOf, p.listed_at);
  const others = universe.filter((q) => q.slug !== p.slug);
  const global = others.filter((q) => !recordsNoToken(q)).length / others.length;
  let num = global * 10, den = 10;
  for (const q of others) {
    const qa = ageDays(asOf, q.listed_at);
    const sameAge = (age === null) === (qa === null) &&
      (age === null || Math.abs(Math.log10(qa! + 30) - Math.log10(age + 30)) < 0.25);
    if (!sameAge) continue;
    const weight = q.category === p.category ? 3 : 1;
    den += weight;
    if (!recordsNoToken(q)) num += weight;
  }
  return num / den;
}
function prevalenceValidation(universe: SnapshotProtocol[], asOf: string): { n: number; auc: number; brier: number } {
  const preds = universe.map((p) => ({ prob: prevalenceOf(p, universe, asOf), y: recordsNoToken(p) ? 0 : 1 }));
  const pos = preds.filter((d) => d.y === 1), neg = preds.filter((d) => d.y === 0);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.prob > b.prob ? 1 : a.prob === b.prob ? 0.5 : 0;
  return {
    n: universe.length,
    auc: round(wins / (pos.length * neg.length), 3),
    brier: round(preds.reduce((s, d) => s + (d.prob - d.y) ** 2, 0) / preds.length, 3),
  };
}

// ------------------------------------------------------------ farm plans
const chainOf = (p: SnapshotProtocol): string => p.chains[0] ?? 'its main chain';
function gasUsd(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 8;
  if (c.includes('bitcoin')) return 3;
  if (/solana|sui|aptos|tron|near|sei|ton|base|arbitrum|optimism|polygon|avalanche|binance|bsc/.test(c)) return 0.5;
  return 1;
}
const capitalFor = (p: SnapshotProtocol): number =>
  p.tvl_usd >= 5e9 ? 250 : p.tvl_usd >= 1e9 ? 150 : p.tvl_usd >= 1e8 ? 100 : 50;
const holdFor = (age: number | null): number => (age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30);

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase(), n = p.name;
  if (/lend|cdp|collateral/.test(c)) return `Supply $${capital} of USDC to ${n} on ${chain} as a lender; optionally borrow a small amount against it and repay within the week.`;
  if (/dex|leveraged farm|liquidity/.test(c)) return `Provide $${capital} of liquidity to ${n}'s main pool on ${chain} and keep the position in range; do one small swap through it.`;
  if (/restak/.test(c)) return `Restake $${capital} of liquid staking tokens through ${n} on ${chain} and keep the restaking receipt in the same wallet.`;
  if (/staking/.test(c)) return `Stake $${capital} of the staking asset through ${n} on ${chain} and keep the receipt token; do not unstake early.`;
  if (/derivative|options|synthetic|basis/.test(c)) return `Deposit $${capital} of USDC as margin/vault capital on ${n} (${chain}), open one small hedged position, and close it the same week.`;
  if (/prediction/.test(c)) return `Fund $${capital} into ${n} on ${chain} and place one position on a market resolving within the month.`;
  if (/curator|allocator|risk|yield|indexes|farm/.test(c)) return `Deposit $${capital} of USDC into a ${n} vault on ${chain} and keep the vault shares; let yield auto-compound.`;
  if (/stable|reserve|wrapper/.test(c)) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold it inside the protocol.`;
  if (/rwa/.test(c)) return `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it for the full term.`;
  if (/insurance/.test(c)) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy active for the full term.`;
  if (/launchpad|nft/.test(c)) return `Deposit $${capital} of USDC into ${n} on ${chain} and join one launch or mint while the position is open.`;
  if (/payment|card/.test(c)) return `Fund $${capital} through ${n} on ${chain} and make several real payments with it instead of one test transfer.`;
  if (/privacy/.test(c)) return `Deposit $${capital} into ${n} on ${chain} and make one shielded transfer, keeping the note/receipt safe.`;
  if (/chain|ce defi|cedefi/.test(c)) return `Bridge $${capital} onto ${chain} and use ${n}'s own app (swap, stake or lend) so the wallet is active on-chain, not just funded.`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`;
}
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (/lend|cdp|collateral/.test(c)) return 'top up the supply or repay part of the borrow';
  if (/dex|liquidity/.test(c)) return 'swap a small amount or rebalance the liquidity range';
  if (/stak/.test(c)) return 'restake rewards or add a small top-up';
  if (/derivative|options|basis/.test(c)) return 'open and close one small trade';
  if (/prediction/.test(c)) return 'place one small position on a new market';
  if (/curator|allocator|yield|risk/.test(c)) return 'check the vault allocation and top up a little';
  if (/stable|rwa/.test(c)) return 'mint, redeem or top up a small amount';
  return 'make one real transaction inside the protocol';
}

export interface FarmPlan {
  steps: string[]; capital_usd: number; cost_usd: number; hold_days: number;
  verdict: 'farm' | 'wait' | 'skip'; implied_per_cost_dollar: number;
}
function farmPlan(p: SnapshotProtocol, age: number | null, implied: number, prevalence: number): FarmPlan {
  const chain = chainOf(p), capital = capitalFor(p), hold = holdFor(age);
  const setupGas = gasUsd(chain), weeklyGas = Math.max(0.2, setupGas / 4);
  const weeks = Math.ceil(hold / 7);
  const secondGas = p.chains.length >= 2 ? gasUsd(p.chains[1]!) : 0;
  const opportunity = capital * 0.05 * (hold / 365);
  const cost = round(setupGas * 2 + weeklyGas * weeks + secondGas + opportunity, 2);
  // Prevalence-weighted value per farm-cost dollar: a cheap chain alone must not
  // make the last-ranked protocol a "farm". Thresholds are a stated heuristic.
  const ratio = Math.round((implied * prevalence) / cost);
  const verdict = ratio >= 1_000_000 ? 'farm' : ratio >= 250_000 ? 'wait' : 'skip';
  const money = (n: number): string => `$${n.toFixed(2)}`;
  const steps = [
    `Verdict: ${verdict.toUpperCase()} -- prevalence-weighted implied value is about ${ratio.toLocaleString('en-US')}x the ${money(cost)} all-in farm cost (gas + weekly activity + 5%/yr opportunity cost on $${capital} for ${hold} days; principal at risk, not spent). Cost: ${money(cost)}. Time: ${hold} days.`,
    `Use a fresh wallet holding only farm funds; keep the seed phrase offline, never in a screenshot or chat. Cost: ${money(setupGas)} first-transaction gas on ${chain}. Time: 5 minutes.`,
    `Add ${chain} to the wallet and keep a gas reserve aside so a fee spike never strands the position. Cost: ${money(setupGas)} reserve. Time: 10 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} capital at risk plus about ${money(setupGas)} gas. Time: 15 minutes to set up.`,
    `Once a week for ${weeks} weeks, ${weeklyFor(p)}, so the wallet shows steady activity instead of one deposit. Cost: about ${money(weeklyGas)} gas a week, ${money(weeklyGas * weeks)} in all. Time: 10 minutes a week.`,
    p.chains.length >= 2
      ? `Repeat a half-size position on ${p.chains[1]} through ${p.name} so the farm is not tied to one chain. Cost: $${Math.round(capital / 2)} capital at risk plus about ${money(secondGas)} gas. Time: 15 minutes.`
      : `Open ${p.name}'s own points/rewards page weekly and confirm the wallet's activity is counted. Cost: $0.00 to check, never pay to claim. Time: 5 minutes a week.`,
    `Hold at least ${hold} days so activity spans more than one snapshot, then claim only from links ${p.name} itself publishes and log wallet, dates and transactions. Cost: $0.00 to check. Time: ${hold} days plus 10 minutes.`,
  ].map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
  return { steps, capital_usd: capital, cost_usd: cost, hold_days: hold, verdict, implied_per_cost_dollar: ratio };
}

// ------------------------------------------------------------ board + radar data
export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; listed_at: string | null; age_days: number | null;
  watchlist: boolean; token_status: 'pre-token';
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  peer_token_prevalence: number; category_offset_log10: number;
  verdict: string; farm_cost_usd: number; farm_capital_usd: number; farm_hold_days: number;
  farm_steps: string[];
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string; formula: string;
  beta: number[]; validation: Validation;
  prevalence: { n: number; auc: number; brier: number };
  lanes: { total: number; ranked: number; watchlist: number; early: number;
    records_token: number; records_token_positive_mcap: number; records_token_no_mcap: number;
    excluded: number; excluded_reasons: { reason: string; count: number }[];
    training_used: number; training_excluded_live: number; peer_universe: number };
  rows: BoardRow[];
  live: { slug: string; name: string; category: string | null; chains: string[];
    tvl_usd: number; mcap_usd: number; change_7d: number | null }[];
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const ps = snapshot.protocols, asOf = snapshot.as_of;
  const watch = new Set(snapshot.watchlist);
  const rankedPool = ps.filter(isRankable);
  // Watchlist is the floor: include every watchlist slug even if a rule edge excluded it.
  const chosen = new Map(rankedPool.map((p) => [p.slug, p]));
  for (const slug of snapshot.watchlist) {
    const p = ps.find((q) => q.slug === slug);
    if (p) chosen.set(slug, p);
  }
  const train = ps.filter(isTraining);
  const fit = fitModel(train, asOf);
  const validation = validate(train, asOf);
  const universe = ps.filter(isPlain);
  const prevalence = prevalenceValidation(universe, asOf);

  const scored = [...chosen.values()].map((p) => {
    const implied = Math.max(1, Math.round(10 ** predictLog(fit, p, asOf)));
    return { p, implied };
  }).sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd ||
    (a.p.slug < b.p.slug ? -1 : 1));

  const board: BoardRow[] = scored.map(({ p, implied }, i) => {
    const age = ageDays(asOf, p.listed_at);
    const prevalence = prevalenceOf(p, universe, asOf);
    const plan = farmPlan(p, age, implied, prevalence);
    return {
      rank: i + 1, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, age_days: age,
      watchlist: watch.has(p.slug), token_status: 'pre-token',
      implied_value_usd: implied,
      implied_low_usd: Math.max(1, Math.round(implied * validation.band_low_mult)),
      implied_high_usd: Math.round(implied * validation.band_high_mult),
      peer_token_prevalence: round(prevalence, 3),
      category_offset_log10: round(fit.offsets.get(p.category ?? '(none)') ?? 0, 3),
      verdict: plan.verdict, farm_cost_usd: plan.cost_usd,
      farm_capital_usd: plan.capital_usd, farm_hold_days: plan.hold_days,
      farm_steps: plan.steps,
    };
  });

  const excluded = ps.filter((p) => recordsNoToken(p) && !chosen.has(p.slug));
  const reasonCounts = new Map<string, number>();
  for (const p of excluded) {
    const r = exclusionReason(p) ?? 'other';
    reasonCounts.set(r, (reasonCounts.get(r) ?? 0) + 1);
  }
  const recordsToken = ps.filter((p) => !recordsNoToken(p));
  const positiveMcap = ps.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const b = fit.beta.map((v) => round(v, 3));
  const radar: RadarData = {
    as_of: asOf, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    formula: `log10(implied $) = ${b[0]} ${b[1]! >= 0 ? '+' : '-'} ${Math.abs(b[1]!)}*(log10 TVL - 8) ` +
      `${b[2]! >= 0 ? '+' : '-'} ${Math.abs(b[2]!)}*(log10(age days+30) - 2.5) ` +
      `${b[3]! >= 0 ? '+' : '-'} ${Math.abs(b[3]!)}*clamp(7d %, -40, +80)/100 ` +
      `${b[4]! >= 0 ? '+' : '-'} ${Math.abs(b[4]!)}*(log10(chains+1) - 0.3) + category offset`,
    beta: b, validation, prevalence,
    lanes: {
      total: ps.length, ranked: board.length, watchlist: snapshot.watchlist.length,
      early: board.filter((r) => !r.watchlist).length,
      records_token: recordsToken.length,
      records_token_positive_mcap: positiveMcap.length,
      records_token_no_mcap: recordsToken.length - positiveMcap.length,
      excluded: excluded.length,
      excluded_reasons: [...reasonCounts.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((x, y) => y.count - x.count || (x.reason < y.reason ? -1 : 1)),
      training_used: train.length,
      training_excluded_live: positiveMcap.length - train.length,
      peer_universe: universe.length,
    },
    rows: board,
    live: positiveMcap
      .sort((a, c) => c.mcap_usd! - a.mcap_usd! || (a.slug < c.slug ? -1 : 1))
      .slice(0, 30)
      .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains,
        tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, change_7d: p.change_7d })),
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  const o = JSON.parse(text) as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist))
    throw new Error('snapshot.json: missing as_of, protocols or watchlist');
  const protocols = (o.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug), name: String(p.name),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: Number(p.tvl_usd),
    change_7d: typeof p.change_7d === 'number' ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return { as_of: o.as_of, source: String(o.source ?? ''), floor_usd: Number(o.floor_usd),
    protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `misses watchlist: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `${board.length} rows`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `implied rises at rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} implied`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} farm_steps count`;
    for (const s of r.farm_steps)
      if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} farm step ${s.trim().length} chars`;
  }
  return null;
}
export const dataScript = (radar: RadarData): string => `window.RADAR=${JSON.stringify(radar)};\n`;
