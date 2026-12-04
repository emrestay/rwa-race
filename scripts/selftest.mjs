// Checks of the signing code and the order formatting. Nothing is ever sent as an order.
// Offline: signing vectors and helpers. Online (node scripts/selftest.mjs --online): the Hyperliquid HIP-3 asset ids
// are recomputed from the live perpDexs/meta replies, and QFEX market hours are read from /refdata.
import { privateKeyToAccount } from 'viem/accounts';
import { hmacHex, toStep, probePrice, decOf, clientId } from '../lib/cex.js';
import { binanceQuery, binanceCred } from '../lib/binance.js';
import { bybitSign, bybitWsAuth, bybitCred } from '../lib/bybit.js';
import { qfexSign, qfexAuthFrame, qfexCred, inSession } from '../lib/qfex.js';
import { signL1, hlPrice, hlSize } from '../lib/hyperliquid.js';
import { msgpack, looksClosed, closedError } from '../lib/util.js';
import { MARKETS, MAX_NOTIONAL_USD } from '../lib/markets.js';

let fails = 0; const ok = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const hex = u => Buffer.from(u).toString('hex');

// Binance: developers.binance.com/docs/derivatives/usds-margined-futures/general-info, "SIGNED Endpoint Examples
// for POST /fapi/v1/order - HMAC Keys", Example 1.
{
  const secret = '2b5eb11e18796d12d88f13dc27dbbd02c2cc51ff7059765ed9821957d82bb4d9';
  const q = binanceQuery(secret, { symbol: 'BTCUSDT', side: 'BUY', type: 'LIMIT', quantity: '1', price: '9000', timeInForce: 'GTC', recvWindow: '5000', timestamp: '1591702613943' });
  ok('binance HMAC signature matches the documented example', q.endsWith('&signature=3c661234138461fcc7a7d8746c6558c9842d4e10870d2ecbedf7777cad694af9'), q.slice(-40));
  ok('binance credential check', !!binanceCred({ BINANCE_API_KEY: 'k' }).credError && binanceCred({}).cred === null && !!binanceCred({ BINANCE_API_KEY: 'k', BINANCE_API_SECRET: 's' }).cred);
}
// Bybit: bybit-exchange.github.io/docs/v5/guide, "An example for how to generate plain text to encrypt".
{
  const s = 'test-secret';
  ok('bybit GET pre-sign text', bybitSign(s, '1658384314791', 'XXXXXXXXXX', '5000', 'category=option&symbol=BTC-29JUL22-25000-C') === hmacHex(s, '1658384314791XXXXXXXXXX5000category=option&symbol=BTC-29JUL22-25000-C'));
  const a = bybitWsAuth({ key: 'api_key', secret: s }, 1662350400000);
  ok('bybit websocket auth frame', a.op === 'auth' && a.args[0] === 'api_key' && a.args[2] === hmacHex(s, 'GET/realtime1662350400000'));
  ok('bybit credential check', !!bybitCred({ BYBIT_API_SECRET: 's' }).credError && bybitCred({}).cred === null);
}
// QFEX: docs.qfex.com/websocket/channels/trade/authenticate.md. The docs give the method (hex HMAC-SHA256 of
// `${nonce}:${unix_ts}` with the secret key) but no complete vector, so the check rebuilds that text by hand.
{
  const cred = { key: 'qfex_pub_xxxxx', secret: 'qfex_secret_yyyyyy', account: null }, nonce = 'c0ffee', ts = 1760545414;
  const f = qfexAuthFrame(cred, nonce, ts), h = f.params.hmac;
  ok('qfex auth frame', f.type === 'auth' && h.public_key === cred.key && h.nonce === nonce && h.unix_ts === ts && h.signature === hmacHex(cred.secret, 'c0ffee:1760545414') && /^[0-9a-f]{64}$/.test(h.signature));
  ok('qfex signature text', qfexSign('k', 'n', 1) === hmacHex('k', 'n:1'));
  ok('qfex subaccount in auth', qfexAuthFrame({ ...cred, account: 'acc' }, nonce, ts).params.account_id === 'acc');
  ok('qfex credential check', !!qfexCred({ QFEX_API_KEY: 'k' }).credError && qfexCred({}).cred === null && !!qfexCred({ QFEX_API_KEY: 'k', QFEX_API_SECRET: 's' }).cred);
  // market_hours as published for NVDA-USD (America/New_York): no session Mon 20:00 to Tue 04:00.
  const ref = { market_hours: { tz: 'America/New_York', tuesday: [{ session: 'pre_market', open: '04:00:00', close: '09:30:00' }, { session: 'open', open: '09:30:00', close: '16:00:00' }], monday: [{ session: 'post_market', open: '16:00:00', close: '19:59:59' }] } };
  ok('qfex market hours: inside a session', inSession(ref, new Date('2026-12-01T15:00:00Z')) === true); // Tue 10:00 New York
  ok('qfex market hours: between sessions', inSession(ref, new Date('2026-12-01T06:00:00Z')) === false); // Tue 01:00 New York
}
// msgpack and the Hyperliquid L1 signature (vector from the official Python SDK tests, test_l1_action_signing_order_matches)
ok('msgpack uint32', hex(msgpack(110001)) === 'ce0001adb1');
{
  const acct = privateKeyToAccount('0x0123456789012345678901234567890123456789012345678901234567890123');
  const action = { type: 'order', orders: [{ a: 1, b: true, p: '100', s: '100', r: false, t: { limit: { tif: 'Gtc' } } }], grouping: 'na' };
  const sm = await signL1(acct, action, 0, true);
  ok('hyperliquid L1 signature, mainnet vector', sm.r === '0xd65369825a9df5d80099e513cce430311d7d26ddf477f5b3a33d2806b100d78e' && sm.s === '0x2b54116ff64054968aa237c20ca9ff68000f977c93289157748a3162b6ea940e' && sm.v === 28);
  ok('hyperliquid price/size formatting', hlPrice(3735.45 * 1.03, 4) === '3847.5' && hlPrice(150.595 * 0.97, 3) === '146.08' && hlSize(0.0029, 4) === '0.0029');
}
// Aster: the V3 request is signed as EIP-712 typed data by the API wallet (throwaway key, nothing sent)
{
  const { asterSign } = await import('../lib/aster.js'); const { privateKeyToAccount, generatePrivateKey } = await import('viem/accounts');
  const a = privateKeyToAccount(generatePrivateKey()), { msg, sig } = await asterSign(a, { symbol: MARKETS.XAU.aster });
  ok('aster signs the url-encoded request', /^0x[0-9a-f]{130}$/.test(sig) && msg.includes('symbol=XAUUSDT') && msg.includes('signer=' + a.address));
}
// Order formatting and the closed-market wording
ok('step decimals', decOf('0.0010') === 3 && decOf('0.10') === 1);
ok('round to step', toStep(0.000844, '0.001', 'up') === '0.001' && toStep(1.23456, '0.01', 'down') === '1.23');
ok('probe price sits away from the market', +probePrice(3740, true, 0.02, '0.1') <= 3740 * 0.98 && +probePrice(150.6, false, 0.02, '0.01') >= 150.6 * 1.02);
ok('client id form', /^pr[0-9a-z]{18,}$/.test(clientId('pr')) && clientId('pr').length <= 32);
ok('closed-market wording', looksClosed('REJECTED_MARKET_CLOSED') && looksClosed('Trading is halted') && !looksClosed('Insufficient margin') && closedError('x').closed === true);
// Binance XAU with the live filters of 2026-12-04 (minQty 0.001, MIN_NOTIONAL 5, band 2%)
{ const px = probePrice(3740, true, Math.min(0.02, 0.02 * 0.66), '0.01'), q = toStep(Math.max(0.001, 5 * 1.02 / +px), '0.001', 'up');
  ok('binance XAU probe size', +q * +px > 5 && +q * +px < MAX_NOTIONAL_USD, `${q} XAU at ${px} = ${(+q * +px).toFixed(2)} USD`); }

if (process.argv.includes('--online')) {
  const info = async b => (await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
  const dexs = await info({ type: 'perpDexs' }), meta = await info({ type: 'meta', dex: 'xyz' });
  const di = dexs.findIndex(d => d && d.name === 'xyz');
  for (const [k, m] of Object.entries(MARKETS)) {
    const ai = meta.universe.findIndex(u => u.name === m.hl), id = 100000 + di * 10000 + ai;
    ok(`hyperliquid HIP-3 asset id for ${m.hl}`, di >= 1 && ai >= 0 && id >= 110000 && id < 120000, `dex index ${di}, universe index ${ai}, asset ${id}`);
  }
  const ref = (await (await fetch('https://api.qfex.com/refdata?ticker=' + MARKETS.NVDA.qfex)).json()).data[0];
  ok('qfex refdata publishes market hours', !!(ref && ref.market_hours && ref.market_hours.tz), ref && `NVDA-USD ${ref.status}, in session now: ${inSession(ref)}`);
}
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed'); process.exit(fails ? 1 : 0);
