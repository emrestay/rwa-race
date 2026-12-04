// GET /api/health → which venues have real-order credentials. Never returns a secret.
import { burner } from '../lib/dreamdex.js';
import { binanceCred, binanceCheck } from '../lib/binance.js';
import { bybitCred, bybitCheck } from '../lib/bybit.js';
import { qfexCred, qfexCheck } from '../lib/qfex.js';
import { agentOf } from '../lib/hyperliquid.js';
import { asterSigner, asterBalance } from '../lib/aster.js';

// [credential reader, signed read-only check (or null)]
const EX = {
  qfex: [qfexCred, qfexCheck],
  hyperliquid: [env => ({ cred: agentOf(env), credError: env.HL_AGENT_KEY && !agentOf(env) ? 'HL_AGENT_KEY must be 64 hex characters' : null }), null],
  aster: [env => ({ cred: asterSigner(env), credError: env.ASTER_SIGNER_KEY && !asterSigner(env) ? 'ASTER_SIGNER_KEY must be 64 hex characters' : null }), asterBalance],
  binance: [binanceCred, binanceCheck],
  bybit: [bybitCred, bybitCheck],
};

export async function GET(request) {
  const env = process.env, b = burner(env);
  const body = { ok: true, region: env.VERCEL_REGION || 'local', venues: { dreamdex: { network: 'Somnia Tokyo mainnet', burner: b.acct ? b.acct.address : null, ephemeral: b.ephemeral } } };
  for (const [k, [cred]] of Object.entries(EX)) { const c = cred(env); body.venues[k] = { realOrders: !!c.cred, keyError: c.credError }; }
  if (body.venues.hyperliquid.realOrders) body.venues.hyperliquid.agent = agentOf(env).address; // the API wallet address is public
  // On the public production site this endpoint says only what the page needs: no account details, no signed checks.
  if (env.VERCEL_ENV === 'production') {
    const pub = { ok: true, region: body.region, venues: { dreamdex: { network: body.venues.dreamdex.network, burner: body.venues.dreamdex.burner } } };
    for (const k of Object.keys(EX)) pub.venues[k] = { realOrders: body.venues[k].realOrders };
    return new Response(JSON.stringify(pub), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }
  // ?deep=1 (never on production): a signed read-only call per exchange (balance and account settings), never an order.
  const deep = request && new URL(request.url).searchParams.get('deep') === '1';
  if (deep) await Promise.all(Object.entries(EX).map(async ([k, [, check]]) => { if (check && body.venues[k].realOrders) body.venues[k].check = await check(env); }));
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
