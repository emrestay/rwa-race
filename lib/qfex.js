// QFEX perps on gold, stocks and other real-world assets. Docs: https://docs.qfex.com/llms.txt
// Orders go over the trading WebSocket (https://docs.qfex.com/websocket/main.md, wss://trade.qfex.com?api_key=PUBLIC_KEY).
// Auth (https://docs.qfex.com/websocket/channels/trade/authenticate.md): within one minute of connecting send
// { type: "auth", params: { hmac: { public_key, nonce, unix_ts, signature } } } where signature is the hex
// HMAC-SHA256 of `${nonce}:${unix_ts}` with the secret key; the nonce is random hex, unique for 15 minutes.
// REST user endpoints use the same signature in headers x-qfex-public-key, x-qfex-hmac-signature,
// x-qfex-nonce and x-qfex-timestamp (https://api.qfex.com/openapi.yaml, securitySchemes).
// The probe (https://docs.qfex.com/websocket/channels/trade/add_order.md): a LIMIT IOC order priced away from
// mark so it cannot fill. QFEX holds new LIMIT and MARKET orders in a published 500 ms speed bump before the
// matching engine (only ALO orders skip it), so this lane carries that delay by design. The clock stops at the
// order's final state on the order_responses channel (https://docs.qfex.com/websocket/channels/trade/order.md;
// an unfilled IOC ends as IOC_CANCELLED or CANCELLED), never at the ACK.
// Market hours come from /refdata market_hours (https://docs.qfex.com/api-reference/rest/market-data/refdata.md):
// outside every listed session the lane shows "market closed".
// Without a key the lane reports network time only, measured on the public market-data socket (wss://mds.qfex.com).
import { randomBytes } from 'node:crypto';
import { Sock, now, closedError, looksClosed } from './util.js';
import { MARKETS as STOCKS, MAX_NOTIONAL_USD } from './markets.js';
import { hmacHex, toStep, probePrice, clientId, pick, getJson, cached, unlistedStub } from './cex.js';

const HOST = 'https://api.qfex.com', MDS = 'wss://mds.qfex.com', TRADE = 'wss://trade.qfex.com';
// OrderResponse status enum in https://docs.qfex.com/websocket/trade.yaml. ACK and MODIFIED are not final;
// FILLED can describe a partial fill, so it is final only when nothing remains.
const NOT_FINAL = new Set(['ACK', 'MODIFIED', 'IOC_PARTIALLY_FILLED']);

export function qfexCred(env) {
  const key = String(env.QFEX_API_KEY || '').trim(), secret = String(env.QFEX_API_SECRET || '').trim();
  if (!key && !secret) return { cred: null, credError: null };
  if (!key || !secret) return { cred: null, credError: 'QFEX_API_KEY (public key) and QFEX_API_SECRET (secret key) are both required' };
  return { cred: { key, secret, account: String(env.QFEX_ACCOUNT_ID || '').trim() || null }, credError: null };
}
export const qfexSign = (secret, nonce, ts) => hmacHex(secret, `${nonce}:${ts}`);
export function qfexAuthFrame(cred, nonce = randomBytes(16).toString('hex'), ts = Math.floor(Date.now() / 1000)) {
  const params = { hmac: { public_key: cred.key, nonce, unix_ts: ts, signature: qfexSign(cred.secret, nonce, ts) } };
  if (cred.account) params.account_id = cred.account;
  return { type: 'auth', params };
}
function restHeaders(cred) {
  const nonce = randomBytes(16).toString('hex'), ts = Math.floor(Date.now() / 1000);
  const h = { 'x-qfex-public-key': cred.key, 'x-qfex-hmac-signature': qfexSign(cred.secret, nonce, ts), 'x-qfex-nonce': nonce, 'x-qfex-timestamp': String(ts) };
  if (cred.account) h['x-qfex-requested-account-id'] = cred.account;
  return h;
}
// Is the symbol inside one of its listed sessions right now? market_hours lists sessions per weekday in its own timezone.
export function inSession(ref, date = new Date()) {
  const mh = ref && ref.market_hours; if (!mh || !mh.tz) return true; // no schedule published: trust status alone
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: mh.tz, weekday: 'long', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(p => [p.type, p.value]));
  const day = parts.weekday.toLowerCase(), t = `${parts.hour}:${parts.minute}:${parts.second}`;
  return (mh[day] || []).some(s => s.open <= t && t <= s.close);
}
const refOf = symbol => cached('qfex:ref:' + symbol, 60000, async () => { const j = await getJson(`${HOST}/refdata?ticker=${symbol}`); return ((j && j.data) || []).find(x => x.symbol === symbol) || null; });

// A signed read (never an order): balance and positions.
export async function qfexCheck(env) {
  const { cred, credError } = qfexCred(env); if (!cred) return { ok: false, error: credError || 'no key' };
  try {
    const get = async p => { const r = await fetch(HOST + p, { headers: restHeaders(cred) }); return { http: r.status, j: await r.json().catch(() => null) }; };
    const [b, p] = await Promise.all([get('/user/subaccounts/balance'), get('/user/positions')]);
    if (b.http !== 200) return { ok: false, http: b.http, message: b.j && (b.j.detail || b.j.title || b.j.message) };
    return { ok: true, balance: b.j && (b.j.data ?? b.j), positionsHttp: p.http, positions: p.j && (p.j.data ?? p.j) };
  } catch (e) { return { ok: false, error: e.message }; }
}

export function create(env, stock, side = 'short') {
  const buy = side === 'long', symbol = STOCKS[stock].qfex, { cred, credError } = qfexCred(env);
  if (!symbol) return unlistedStub('qfex', 'QFEX', stock);
  let md = null, tw = null, ref = null, mark = null, baseline = null, authErr = null;
  const markFrom = m => { if (m.type === 'mark_price' && m.symbol === symbol && +m.price > 0) mark = +m.price; };
  // Public socket ping: subscribing again is answered with { type: "subscribed" }.
  const mdPing = async () => { const t = now(), p = md.waitFor(m => m.type === 'subscribed', 8000, 'qfex subscribed'); md.send({ type: 'subscribe', channels: ['mark_price'], symbols: [symbol] }); return (await p).t - t; };
  // Trading socket ping: a read of the account's active orders on the same connection the order uses.
  const twPing = async () => { const t = now(), p = tw.waitFor(m => m.all_orders_response || m.err, 8000, 'qfex orders'); tw.send({ type: 'get_user_orders', params: { limit: 1, symbol } }); return (await p).t - t; };
  const ping = () => (tw ? twPing() : mdPing());
  return {
    id: 'qfex', real: false,
    async connect() {
      md = new Sock(MDS); await md.open(); md.on(markFrom);
      const s0 = md.waitFor(m => m.type === 'subscribed', 8000, 'qfex subscribed'); md.send({ type: 'subscribe', channels: ['mark_price'], symbols: [symbol] }); await s0;
      if (!cred) return;
      // An unknown public key is refused at the handshake (HTTP 403 "invalid credentials", checked 2026-12-04).
      tw = new Sock(`${TRADE}?api_key=${encodeURIComponent(cred.key)}`);
      try { await tw.open(); } catch (e) { throw new Error('qfex trading socket refused the connection (is QFEX_API_KEY the public key?): ' + e.message); }
      const a = tw.waitFor(m => m.authenticated !== undefined || m.err, 8000, 'qfex auth'); tw.send(qfexAuthFrame(cred));
      const { msg } = await a; if (!msg.authenticated) { authErr = 'qfex auth refused: ' + JSON.stringify(msg.err || msg).slice(0, 160); throw new Error(authErr); }
      const s = tw.waitFor(m => m.subscribed === 'order_responses' || m.err, 8000, 'qfex subscribe'); tw.send({ type: 'subscribe', params: { channels: ['order_responses'] } });
      const r = await s; if (r.msg.err) throw new Error('qfex subscribe refused: ' + JSON.stringify(r.msg.err).slice(0, 160));
    },
    async prepare() {
      ref = await refOf(symbol); if (!ref) throw new Error(symbol + ' not listed');
      if (ref.status !== 'ACTIVE') throw closedError('QFEX reports ' + symbol + ' as ' + ref.status);
      if (!inSession(ref)) throw closedError(symbol + ' is outside its QFEX market hours (' + ref.market_hours.tz + ')');
      const a = await mdPing(), b = await mdPing(); baseline = Math.min(a, b);
      if (!cred) return;
      const end = now() + 3000; while (mark == null && now() < end) await new Promise(r => setTimeout(r, 20));
      if (mark == null) { const c = await getJson(`${HOST}/md/contracts`); const x = ((c && c.data) || []).find(e => e.ticker_id === symbol); mark = x ? +x.index_price : null; }
      if (!(mark > 0)) throw new Error('mark price unavailable');
      await twPing();
      this.real = true;
    },
    ping,
    async fire(t0) {
      const out = { basis: 'none' }; if (credError) out.keyError = credError;
      let finP = null, ackP = null, cid = null;
      if (this.real) {
        // 2% from mark, kept inside the symbol's published min/max price band; sized at the minimum, at least 11 USD.
        let px = +probePrice(mark, buy, 0.02, ref.tick_size);
        if (buy && px < +ref.min_price) px = +toStep(+ref.min_price, ref.tick_size, 'up');
        if (!buy && px > +ref.max_price) px = +toStep(+ref.max_price, ref.tick_size, 'down');
        const qty = +toStep(Math.max(+ref.min_quantity, 11 / px), ref.lot_size, 'up');
        if (qty * px > MAX_NOTIONAL_USD) throw new Error('order size check failed: ' + qty + ' ' + symbol);
        out.kind = 'IOC order'; cid = clientId('pr');
        const mine = m => m.order_response && m.order_response.client_order_id === cid;
        ackP = tw.waitFor(m => mine(m) && m.order_response.status === 'ACK', 10000, 'qfex ack'); ackP.catch(() => {});
        finP = tw.waitFor(m => (mine(m) && (!NOT_FINAL.has(m.order_response.status) && !(m.order_response.status === 'FILLED' && +m.order_response.quantity_remaining > 0))) || (m.err && JSON.stringify(m.err).includes(cid)), 10000, 'qfex final state');
        finP.catch(() => {});
        tw.send({ type: 'add_order', params: { symbol, side: buy ? 'BUY' : 'SELL', order_type: 'LIMIT', order_time_in_force: 'IOC', quantity: qty, price: px, reduce_only: false, take_profit: 0, stop_loss: 0, client_order_id: cid } });
      }
      const netP = this.real ? twPing() : mdPing(), tn = now(); out.network = (await netP) + (tn - t0);
      if (finP) {
        try {
          const { msg, t } = await finP;
          if (msg.err) out.error = 'order rejected: ' + JSON.stringify(msg.err).slice(0, 160);
          else {
            const o = msg.order_response;
            if (o.status === 'REJECTED_MARKET_CLOSED' || looksClosed(o.status)) { out.closed = true; out.note = 'QFEX: ' + o.status; }
            else if (/^(IOC_CANCELLED|CANCELLED|EXPIRED|FILLED)$/.test(o.status)) {
              out.confirmed = t - t0; out.basis = 'real'; out.status = o.status;
              out.proof = { kind: 'order', id: String(o.order_id), where: 'QFEX order id. There is no public record of a single order' };
              out.reply = pick(o, ['order_id', 'client_order_id', 'symbol', 'side', 'type', 'time_in_force', 'status', 'price', 'quantity', 'quantity_remaining', 'reduce_only', 'update_time']);
              const a = await Promise.race([ackP, new Promise(r => setTimeout(() => r(null), 50))]); if (a) out.ack = a.t - t0;
            } else out.error = 'order rejected: ' + o.status;
          }
          if (out.confirmed != null && out.network >= out.confirmed && baseline != null) { out.network = baseline; out.networkFrom = 'warm-up'; }
        } catch (e) { out.error = e.message; }
      }
      return out;
    },
    close() { md && md.close(); tw && tw.close(); },
  };
}
