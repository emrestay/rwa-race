// Runs N real races against the live site and saves every result, for a jitter (P50/P95/P99) study.
//   node scripts/jitter.mjs [rounds=100] [market=XAU] [url=https://rwa-race.vercel.app]
// Each round sends one real order per venue, priced so it cannot fill (the same as pressing the button).
// Rounds are spaced 13 s apart: the server keeps a 10 s gap and the CDN reuses a result for 12 s,
// so a shorter spacing would only return cached copies. Sides alternate long / short.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [n = '100', market = 'XAU', base = 'https://rwa-race.vercel.app'] = process.argv.slice(2);
const N = Number(n), GAP = 13000;
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'runs'); mkdirSync(dir, { recursive: true });
const file = join(dir, `jitter-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
console.log(`${N} rounds of ${market}, saving to ${file}`);

let done = 0, tries = 0;
while (done < N && tries < N * 2) {
  tries++;
  const side = done % 2 ? 'short' : 'long', t0 = Date.now();
  try {
    const r = await fetch(`${base}/api/race?market=${market}&side=${side}`, { cache: 'no-store' });
    const j = await r.json().catch(() => ({ error: 'non-JSON reply, HTTP ' + r.status }));
    if (!r.ok || j.error) console.log(`round ${done + 1}: ${j.error || 'HTTP ' + r.status}, retrying`);
    else if (j.cached) console.log(`round ${done + 1}: cached copy, skipping`);
    else {
      done++;
      appendFileSync(file, JSON.stringify({ at: j.at, market: j.stock, side: j.side, winner: j.winner, attempts: j.attempts, lag: j.loopLagMs,
        venues: Object.fromEntries(Object.entries(j.venues).map(([k, v]) => [k, { network: v.network, ack: v.ack, confirmed: v.confirmed, basis: v.basis, status: v.status, error: v.error }])) }) + '\n');
      const line = Object.entries(j.venues).map(([k, v]) => `${k} ${v.confirmed != null ? v.confirmed.toFixed(1) : '-'}`).join(' | ');
      console.log(`round ${done}/${N} ${side.padEnd(5)} winner ${j.winner}: ${line}`);
    }
  } catch (e) { console.log(`round ${done + 1}: ${e.message}, retrying`); }
  await sleep(Math.max(0, GAP - (Date.now() - t0)));
}
console.log(`done: ${done} rounds saved to ${file}`);
