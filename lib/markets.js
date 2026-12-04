// The RWA round: gold and two stocks that SomniaX lists on Somnia Tokyo mainnet and that every other venue
// here lists too (checked live on 2026-12-04: Tokyo markets indexer Market where perpRegistered; QFEX /refdata;
// Hyperliquid info perpDexs + meta for the "xyz" HIP-3 dex (trade.xyz); Aster /fapi/v3/exchangeInfo;
// Binance /fapi/v1/exchangeInfo (contractType TRADIFI_PERPETUAL); Bybit /v5/market/instruments-info?category=linear).
// dd: SomniaX perp pool on Somnia Tokyo mainnet (chain 50321), bd: its base token decimals.
// qfex: QFEX symbol. hl: Hyperliquid coin, "dex:COIN" for a HIP-3 dex. aster: Aster symbol.
// binance / bybit: USDT-margined perpetual symbol. null = not listed there.
export const MARKETS = {
  XAU: { label: 'Gold', dd: '0x8d45d7d288180847e775c99f5751d239955d67f0', bd: 18, qfex: 'GOLD-USD', hl: 'xyz:GOLD', aster: 'XAUUSDT', binance: 'XAUUSDT', bybit: 'XAUUSDT' },
  NVDA: { label: 'Nvidia', dd: '0x163286025fa172202959d2e1e5a35ba2e212ae9f', bd: 18, qfex: 'NVDA-USD', hl: 'xyz:NVDA', aster: 'NVDAUSDT', binance: 'NVDAUSDT', bybit: 'NVDAUSDT' },
  SPCX: { label: 'SpaceX', dd: '0xd20b1a1b44a4bb844e4e428323e519bea01a9138', bd: 18, qfex: 'SPCX-USD', hl: 'xyz:SPCX', aster: 'SPCXUSDT', binance: 'SPCXUSDT', bybit: 'SPCXUSDT' },
};
// Every probe order is sized at (or just above) the venue minimum, mostly 6 to 16 USD here. A computed size
// worth more than this is refused, so a units mistake can never send a large order.
export const MAX_NOTIONAL_USD = 100;
