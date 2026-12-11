// Jump test combinations, from the saved 28-pair history (no downloads; owner, Dec 11):
//   1. skip the 3 weakest crosses (CAD/CHF, GBP/JPY, EUR/CHF)
//   2. best hours + currency strength together (still going, 3-8 AM / 12-7 PM New York, not market-wide)
// The 3 pairs were picked by looking at the whole year, which flatters any result that skips them, so
// this also does the fair version: pick the 3 worst pairs on one half of the year, then see whether
// skipping them helped on the OTHER half.
//
// Needs data/review/po-jump-seed.json from: node --env-file=.env scripts/fx-jump-research2.mjs 365 --seed
// Run: node scripts/fx-jump-combos.mjs > data/review/po-jump-combos-365.txt

import { readFileSync } from 'node:fs';
import { unpackSeed } from '../server/fxcalls.mjs';
import { jumpGroups } from '../server/fxjump.mjs';

const sd = JSON.parse(readFileSync('data/review/po-jump-seed.json', 'utf8'));
const EXP = sd.exp;
const all = unpackSeed(sd).filter((x) => x.book === 'jumpFade' && x.res);
const SKIP = ['CAD_CHF', 'GBP_JPY', 'EUR_CHF'];
const mid = sd.from + (sd.days * 86400e3) / 2;
const weekdays = (sd.days * 5) / 7;
const PAYOUT = 0.92;
const be = 1 / (1 + PAYOUT);

for (const x of all) x.g = jumpGroups(x);
const still = (x) => x.g.includes('still');
const best = (x) => x.g.includes('best');
const one = (x) => x.features.driver != null && x.features.driver !== 'both';

const rate = (list, e) => {
  let w = 0;
  let l = 0;
  for (const x of list) {
    const r = x.res[e] && x.res[e].r;
    if (r === 1) w++;
    else if (r === -1) l++;
  }
  return { w, l, n: w + l, p: w + l ? w / (w + l) : null };
};
const pc = (r) => (r.p == null ? '   -  ' : `${(r.p * 100).toFixed(1).padStart(5)}%`);
// Money per $100 bet at a 92% payout, 15-minute expiry (ties refunded)
const perBet = (r) => (r.n ? ((r.w * PAYOUT - r.l) / r.n) * 100 : 0);
const line = (label, list) => {
  const r15 = rate(list, 15);
  const h1 = rate(list.filter((x) => x.t < mid), 15);
  const h2 = rate(list.filter((x) => x.t >= mid), 15);
  const ok = h1.p > be && h2.p > be ? '' : '  (below break-even in a half)';
  return `  ${label.padEnd(58)} ${String(list.length).padStart(5)} (${(list.length / weekdays).toFixed(1).padStart(4)}/day)  ${EXP.map((e) => `${e}m ${pc(rate(list, e))}`).join('  ')}   15m halves ${pc(h1)} / ${pc(h2)}   $${perBet(r15).toFixed(2)} per $100 bet${ok}`;
};

console.log(`Jump test combinations: ${all.length} jumps on 28 pairs, last ${sd.days} days (saved history, OANDA practice prices).`);
console.log(`Break-even ${(be * 100).toFixed(1)}% at a 92% payout. "Per $100 bet" is the average profit per 15-minute bet at 92%.\n`);

const keep = (x) => !SKIP.includes(x.pair);
const versions = [
  ['still going', (x) => still(x)],
  ['still going + one currency (not market-wide)', (x) => still(x) && one(x)],
  ['still going + best hours', (x) => best(x)],
  ['still going + best hours + one currency (NEW)', (x) => best(x) && one(x)],
];
console.log('1. ALL 28 PAIRS vs SKIPPING CAD/CHF, GBP/JPY, EUR/CHF');
for (const [name, f] of versions) {
  console.log(line(name + ', 28 pairs', all.filter(f)));
  console.log(line(name + ', skip 3', all.filter((x) => f(x) && keep(x))));
}

console.log('\n2. BEST HOURS, SPLIT BY WHO MOVED (still going, 3-8 AM / 12-7 PM New York, skip 3)');
for (const d of ['alone', 'mostly', 'first', 'second', 'both']) console.log(line(d, all.filter((x) => best(x) && keep(x) && x.features.driver === d)));

console.log('\n3. FAIR CHECK OF SKIPPING PAIRS: worst 3 picked on one half, tested on the other (still going, 15m)');
for (const [pickName, pick, test] of [
  ['first half', (x) => x.t < mid, (x) => x.t >= mid],
  ['second half', (x) => x.t >= mid, (x) => x.t < mid],
]) {
  const pairs = [...new Set(all.map((x) => x.pair))];
  const ranked = pairs
    .map((p) => ({ p, r: rate(all.filter((x) => x.pair === p && still(x) && pick(x)), 15) }))
    .filter((x) => x.r.n >= 50)
    .sort((a, b) => a.r.p - b.r.p);
  const worst = ranked.slice(0, 3).map((x) => x.p);
  const T = all.filter((x) => still(x) && test(x));
  const with3 = rate(T, 15);
  const without = rate(T.filter((x) => !worst.includes(x.pair)), 15);
  const them = rate(T.filter((x) => worst.includes(x.pair)), 15);
  console.log(`  worst 3 on the ${pickName}: ${worst.map((p) => p.replace("_", "/")).join(', ')} (${ranked.slice(0, 3).map((x) => pc(x.r).trim()).join(', ')})`);
  console.log(`    on the other half: all pairs ${pc(with3)} (${with3.n}), without them ${pc(without)} (${without.n}), those 3 alone ${pc(them)} (${them.n})`);
}
const stab = [...new Set(all.map((x) => x.pair))].filter((p) => SKIP.includes(p)).map((p) => {
  const a = rate(all.filter((x) => x.pair === p && still(x) && x.t < mid), 15);
  const b = rate(all.filter((x) => x.pair === p && still(x) && x.t >= mid), 15);
  return `${p.replace('_', '/')} ${pc(a).trim()} / ${pc(b).trim()}`;
});
console.log(`  the 3 you chose, still going, first / second half: ${stab.join(';  ')}`);
