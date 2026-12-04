# Reads a jitter run (runs/jitter-*.jsonl) and prints P50/P95/P99 per venue, then writes a box plot SVG.
#   python3 scripts/jitter-report.py runs/jitter-....jsonl
import json, sys, math

rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
order = ['dreamdex', 'qfex', 'hyperliquid', 'aster', 'binance', 'bybit']
name = {'dreamdex': 'SomniaX', 'qfex': 'QFEX', 'hyperliquid': 'Hyperliquid', 'aster': 'Aster', 'binance': 'Binance', 'bybit': 'Bybit'}

def pct(xs, p):  # nearest-rank percentile
    s = sorted(xs); k = max(1, math.ceil(p / 100 * len(s))); return s[k - 1]

stats, wins = {}, {}
for r in rows: wins[r['winner']] = wins.get(r['winner'], 0) + 1
for v in order:
    xs = [r['venues'][v]['confirmed'] for r in rows if r['venues'].get(v, {}).get('confirmed') is not None and r['venues'][v].get('basis') == 'real']
    if not xs: continue
    miss = len(rows) - len(xs)
    st = sorted(r['venues'][v].get('status') or 'none' for r in rows if v in r['venues'])
    stats[v] = dict(n=len(xs), miss=miss, min=min(xs), p25=pct(xs, 25), p50=pct(xs, 50), p75=pct(xs, 75), p95=pct(xs, 95), p99=pct(xs, 99), max=max(xs),
                    spread=pct(xs, 99) - pct(xs, 50), statuses={s: st.count(s) for s in set(st)})

print(f"{len(rows)} rounds, {rows[0]['market']}, sides: {sum(r['side']=='long' for r in rows)} long / {sum(r['side']=='short' for r in rows)} short, retried rounds (event-loop stall): {sum(1 for r in rows if (r.get('attempts') or 1) > 1)}")
print(f"{'venue':9} {'wins':>4} {'n':>4} {'min':>7} {'P50':>7} {'P95':>7} {'P99':>7} {'max':>7} {'P99-P50':>8}  statuses")
for v in [o for o in order if o in stats]:
    s = stats[v]
    print(f"{name[v]:9} {wins.get(v,0):>4} {s['n']:>4} {s['min']:7.1f} {s['p50']:7.1f} {s['p95']:7.1f} {s['p99']:7.1f} {s['max']:7.1f} {s['spread']:8.1f}  {s['statuses']}")

# Box plot, log x axis: box = P25..P75, bar = P50, whisker to P99, ticks at P95 and P99, faint dot at max.
W, H, L, R, T, RH = 1200, 520, 150, 330, 110, 70
lo, hi = 5, 1000
X = lambda v: L + (math.log10(max(lo, min(hi, v))) - math.log10(lo)) / (math.log10(hi) - math.log10(lo)) * (W - L - R)
INK, MUTE, GRID, ACC, BOX = '#1f1a17', '#6f6660', '#e7e1db', '#7c3aed', '#9a918a'
o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Inter, Helvetica, Arial, sans-serif">',
     f'<rect width="{W}" height="{H}" fill="#fbf8f4"/>',
     f'<text x="{L}" y="46" font-size="26" font-weight="700" fill="{INK}">Order confirmation time, {len(rows)} rounds ({rows[0]["market"]} perp)</text>',
     f'<text x="{L}" y="76" font-size="16" fill="{MUTE}">One real order per venue each round, sent from Tokyo at the same instant. Box: P25 to P75. Line: median. Whisker: up to P99.</text>']
for t in [5, 10, 20, 50, 100, 200, 500, 1000]:
    x = X(t); o.append(f'<line x1="{x:.1f}" y1="{T-10}" x2="{x:.1f}" y2="{T+RH*len(order)}" stroke="{GRID}" stroke-width="1"/>')
    o.append(f'<text x="{x:.1f}" y="{T+RH*len(order)+24}" font-size="14" fill="{MUTE}" text-anchor="middle">{t} ms</text>')
o.append(f'<text x="{W-R+24}" y="{T-18}" font-size="13" fill="{MUTE}">P50 / P95 / P99</text>')
for i, v in enumerate([o for o in order if o in stats]):
    s, cy = stats[v], T + RH * i + RH / 2
    c = ACC if v == 'dreamdex' else BOX
    o.append(f'<text x="{L-18}" y="{cy+6:.1f}" font-size="18" font-weight="{700 if v=="dreamdex" else 500}" fill="{INK}" text-anchor="end">{name[v]}</text>')
    o.append(f'<line x1="{X(s["min"]):.1f}" y1="{cy}" x2="{X(s["p99"]):.1f}" y2="{cy}" stroke="{c}" stroke-width="2"/>')
    for q in ('p95', 'p99'): o.append(f'<line x1="{X(s[q]):.1f}" y1="{cy-9}" x2="{X(s[q]):.1f}" y2="{cy+9}" stroke="{c}" stroke-width="2"/>')
    o.append(f'<rect x="{X(s["p25"]):.1f}" y="{cy-16}" width="{max(3, X(s["p75"])-X(s["p25"])):.1f}" height="32" rx="4" fill="{c}" fill-opacity="{0.9 if v=="dreamdex" else 0.55}"/>')
    o.append(f'<line x1="{X(s["p50"]):.1f}" y1="{cy-20}" x2="{X(s["p50"]):.1f}" y2="{cy+20}" stroke="{INK}" stroke-width="3"/>')
    if s['max'] > s['p99']: o.append(f'<circle cx="{X(s["max"]):.1f}" cy="{cy}" r="4" fill="none" stroke="{c}" stroke-width="2"/>')
    o.append(f'<text x="{W-R+24}" y="{cy+6:.1f}" font-size="17" fill="{INK}">{s["p50"]:.1f} / {s["p95"]:.1f} / {s["p99"]:.1f} ms</text>')
o.append(f'<text x="{L}" y="{H-18}" font-size="13" fill="{MUTE}">Circle: slowest round. Log scale. cex-race.vercel.app</text>')
o.append('</svg>')
out = sys.argv[1].replace('.jsonl', '.svg'); open(out, 'w').write('\n'.join(o)); print('chart:', out)
