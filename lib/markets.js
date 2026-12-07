// The RWA round: gold, oil and stocks that SomniaX lists on Somnia Tokyo mainnet and that every other venue
// here lists too, except Bybit for AMD (checked live on 2026-12-04, the seven newer markets on 2026-12-05: Tokyo markets indexer Market where perpRegistered; QFEX /refdata;
// Hyperliquid info perpDexs + meta for the "xyz" HIP-3 dex (trade.xyz); Aster /fapi/v3/exchangeInfo;
// Binance /fapi/v1/exchangeInfo (contractType TRADIFI_PERPETUAL); Bybit /v5/market/instruments-info?category=linear).
// dd: SomniaX perp pool on Somnia Tokyo mainnet (chain 50321), bd: its base token decimals.
// qfex: QFEX symbol. hl: Hyperliquid coin, "dex:COIN" for a HIP-3 dex. aster: Aster symbol.
// binance / bybit: USDT-margined perpetual symbol. null = not listed there.
export const MARKETS = {
  XAU: { label: 'Gold', dd: '0x8d45d7d288180847e775c99f5751d239955d67f0', bd: 18, qfex: 'GOLD-USD', hl: 'xyz:GOLD', aster: 'XAUUSDT', binance: 'XAUUSDT', bybit: 'XAUUSDT' },
  NVDA: { label: 'Nvidia', dd: '0x163286025fa172202959d2e1e5a35ba2e212ae9f', bd: 18, qfex: 'NVDA-USD', hl: 'xyz:NVDA', aster: 'NVDAUSDT', binance: 'NVDAUSDT', bybit: 'NVDAUSDT' },
  SPCX: { label: 'SpaceX', dd: '0xd20b1a1b44a4bb844e4e428323e519bea01a9138', bd: 18, qfex: 'SPCX-USD', hl: 'xyz:SPCX', aster: 'SPCXUSDT', binance: 'SPCXUSDT', bybit: 'SPCXUSDT' },
  WTI: { label: 'Crude oil (WTI)', dd: '0xf7590cf1f44d262ba492fbeec7ea0d9b2f52f2fd', bd: 18, qfex: 'CL-USD', hl: 'xyz:CL', aster: 'CLUSDT', binance: 'CLUSDT', bybit: 'CLUSDT' },
  ANT: { label: 'Anthropic', dd: '0xc8a6a44b310d7a081b0346b85d53edffb39bb38b', bd: 18, qfex: 'ANTHROPIC-USD', hl: 'xyz:ANT', aster: 'ANTUSDT', binance: 'ANTUSDT', bybit: 'ANTUSDT' },
  GOOGL: { label: 'Alphabet', dd: '0xd6f302e640d8b86e53317be4b8759d1595a2cb1f', bd: 18, qfex: 'GOOGL-USD', hl: 'xyz:GOOGL', aster: 'GOOGLUSDT', binance: 'GOOGLUSDT', bybit: 'GOOGLUSDT' },
  AMD: { label: 'AMD', dd: '0x17b8d64e9eb5022f35d33a9213d0baf40507eb94', bd: 18, qfex: 'AMD-USD', hl: 'xyz:AMD', aster: 'AMDUSDT', binance: 'AMDUSDT', bybit: null },
  MU: { label: 'Micron', dd: '0xe4c2ed44590ef7c5725264a16b8cb7dc1ebfbc18', bd: 18, qfex: 'MU-USD', hl: 'xyz:MU', aster: 'MUUSDT', binance: 'MUUSDT', bybit: 'MUUSDT' },
  SNDK: { label: 'SanDisk', dd: '0x65c2e6b8d47329991d3ddfc5c5c630ac9cbcb75a', bd: 18, qfex: 'SNDK-USD', hl: 'xyz:SNDK', aster: 'SNDKUSDT', binance: 'SNDKUSDT', bybit: 'SNDKUSDT' },
  SOXL: { label: 'SOXL (3x semiconductors ETF)', dd: '0x246fb95333f064f15a09e9b8eec6542433bb55ee', bd: 18, qfex: 'SOXL-USD', hl: 'xyz:SOXL', aster: 'SOXLUSDT', binance: 'SOXLUSDT', bybit: 'SOXLUSDT' },
};
// Every probe order is sized at (or just above) the venue minimum, mostly 6 to 16 USD here. A computed size
// worth more than this is refused, so a units mistake can never send a large order.
export const MAX_NOTIONAL_USD = 100;
