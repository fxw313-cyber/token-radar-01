#!/usr/bin/env python3
"""Render the token-radar dashboard's three screenshots with PIL.

No browser is installed in this environment, so the screenshots are drawn — not
photographed — from the same board.json the program writes, in the dashboard's own
layout, palette and type sizes (see dashboard/app.css). Each shot is 1440x900.

  1-board.png    the ranked board (top rows)
  2-detail.png   a protocol's detail view (rank 1, with model breakdown + farm plan)
  3-filtered.png the board with the Watchlist-only filter on

Usage: python3 tools/render-screenshots.py <board.json> <out-dir>
"""
import json
import os
import sys
import textwrap

from PIL import Image, ImageDraw, ImageFont

W, H = 1440, 900
PAPER = (251, 250, 246)
CARD = (255, 255, 255)
INK = (28, 35, 51)
MUTED = (93, 101, 117)
LINE = (228, 224, 214)
ACCENT = (14, 124, 107)
ACCENT_SOFT = (227, 242, 239)
GOLD = (138, 109, 27)
GOLD_SOFT = (247, 236, 210)
RED = (179, 38, 30)
GREEN = (30, 125, 50)
HEAD_BG = (243, 241, 234)
WATCH_BG = (255, 250, 240)

FD = '/usr/share/fonts/truetype/dejavu'


def font(name, size):
    return ImageFont.truetype(os.path.join(FD, name), size)


F_SERIF = lambda s: font('DejaVuSerif-Bold.ttf', s)
F_SANS = lambda s: font('DejaVuSans.ttf', s)
F_BOLD = lambda s: font('DejaVuSans-Bold.ttf', s)


def money(n):
    if n >= 1e9:
        return '$%.2fB' % (n / 1e9)
    if n >= 1e6:
        return '$%.1fM' % (n / 1e6)
    if n >= 1e3:
        return '$%.1fK' % (n / 1e3)
    return '$%d' % round(n)


def pct(v):
    if v is None:
        return '—', MUTED
    return ('+%0.2f%%' % v if v > 0 else '%0.2f%%' % v), (GREEN if v > 0 else RED if v < 0 else MUTED)


def age(v):
    if v is None:
        return '—'
    if v >= 365:
        return '%.1fy' % (v / 365)
    return '%dd' % v


def wrap(draw, text, fnt, width):
    out = []
    for line in text.split('\n'):
        out.extend(textwrap.wrap(line, width=width) or [''])
    # textwrap by chars is crude; re-wrap by pixel width
    res = []
    for line in out:
        while draw.textlength(line, font=fnt) > width and ' ' in line:
            cut = line.rfind(' ', 0, int(len(line) * width / max(draw.textlength(line, font=fnt), 1)))
            if cut <= 0:
                break
            res.append(line[:cut])
            line = line[cut + 1:]
        res.append(line)
    return res


def header(d, as_of, chips, compact=False):
    d.text((48, 26), 'DEFI LLAMA SNAPSHOT  ·  %s  ·  758 PROTOCOLS' % as_of, fill=MUTED, font=F_SANS(13))
    d.text((48, 48), 'Token Launch Radar', fill=INK, font=F_SERIF(44 if not compact else 34))
    if not compact:
        d.text((48, 104), 'Every protocol that records no token yet, ranked by what its launch would be', fill=(51, 58, 72), font=F_SANS(19))
        d.text((48, 128), 'worth — and the exact steps to farm each one before it launches.', fill=(51, 58, 72), font=F_SANS(19))
    x = 48
    y = 168 if not compact else 104
    for label, bold in chips:
        w = d.textlength(label, font=F_SANS(14)) + d.textlength(bold, font=F_BOLD(14)) + 30
        d.rounded_rectangle([x, y, x + w, y + 30], radius=15, outline=LINE, fill=CARD)
        d.text((x + 14, y + 7), label, fill=MUTED, font=F_SANS(14))
        d.text((x + 14 + d.textlength(label, font=F_SANS(14)) + 4, y + 7), bold, fill=INK, font=F_BOLD(14))
        x += w + 10
    return y + 44


def table_head(d, y, cols):
    d.rectangle([48, y, W - 48, y + 34], fill=HEAD_BG)
    for (x, label, right) in cols:
        d.text((x, y + 9), label, fill=MUTED, font=F_BOLD(12))
    return y + 34


def table_row(d, y, r, cols, zebra=False):
    if r['watchlist']:
        d.rectangle([48, y, W - 48, y + 46], fill=WATCH_BG)
    elif zebra:
        d.rectangle([48, y, W - 48, y + 46], fill=(250, 249, 245))
    d.text((56, y + 14), str(r['rank']), fill=INK, font=F_SANS(16))
    d.text((96, y + 5), r['name'][:30], fill=INK, font=F_BOLD(16))
    if r['watchlist']:
        bx = 96 + d.textlength(r['name'][:30], font=F_BOLD(16)) + 8
        d.rounded_rectangle([bx, y + 7, bx + 82, y + 25], radius=9, fill=GOLD_SOFT)
        d.text((bx + 8, y + 9), 'WATCHLIST', fill=GOLD, font=F_BOLD(10))
    d.text((96, y + 26), r['slug'], fill=MUTED, font=F_SANS(12))
    cat = r['category'] or '—'
    if len(cat) > 19:
        cat = cat[:18] + '…'
    d.text((430, y + 14), cat, fill=INK, font=F_SANS(15))
    ch = r['chains'][0] + (' +%d' % (len(r['chains']) - 1) if len(r['chains']) > 1 else '') if r['chains'] else '—'
    d.text((600, y + 14), ch[:22], fill=INK, font=F_SANS(15))
    for (x, txt, color, fnt) in [
        (770, money(r['tvl_usd']), INK, F_SANS(15)),
        (990, pct(r['change_7d'])[0], pct(r['change_7d'])[1], F_BOLD(15)),
        (1090, age(r['age_days']), INK, F_SANS(15)),
        (1210, money(r['implied_value_usd']), INK, F_BOLD(16)),
    ]:
        d.text((x, y + 14), txt, fill=color, font=fnt)
    return y + 46


COLS = [(56, '#', False), (96, 'PROTOCOL', False), (430, 'CATEGORY', False),
        (600, 'CHAINS', False), (770, 'TVL', False), (990, '7D', False),
        (1090, 'AGE', False), (1210, 'IMPLIED VALUE', False)]


def shot_board(rows, as_of, out_path, watchlist_only=False):
    img = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(img)
    chips = [('198 ranked pre-token  ', ''), ('40  ', 'watchlist'), ('158  ', 'early finds'),
             ('24  ', 'live tokens set aside'), ('model  ', 'radar-2')]
    y = header(d, as_of, chips)
    d.rounded_rectangle([48, y, W - 48, y + 74], radius=10, outline=LINE, fill=CARD)
    d.rectangle([48, y, 52, y + 74], fill=ACCENT)
    lines = wrap(d, 'How the value is scored — Implied value = TVL × category multiple × growth × '
                 'no-token time × chains. The category multiple is what the market already pays per '
                 'dollar of TVL for live-token protocols in the same category.', F_SANS(14), W - 48 - 120)
    for i, ln in enumerate(lines[:2]):
        d.text((68, y + 12 + i * 20), ln, fill=(51, 58, 72), font=F_SANS(14))
    y += 88
    # tabs
    d.rounded_rectangle([48, y, 200, y + 36], radius=8, outline=LINE, fill=CARD)
    d.text((72, y + 9), 'Ranked board', fill=INK, font=F_BOLD(14))
    d.rounded_rectangle([208, y, 430, y + 36], radius=8, outline=LINE, fill=(241, 239, 232))
    d.text((228, y + 9), 'Live tokens · already trading', fill=MUTED, font=F_BOLD(14))
    y += 50
    # controls
    d.rounded_rectangle([48, y, W - 48, y + 44], radius=10, outline=LINE, fill=CARD)
    d.text((64, y + 13), 'Search  [  name, slug or category…  ]', fill=MUTED, font=F_SANS(14))
    status = 'Watchlist only (40)' if watchlist_only else 'All 198 ranked'
    d.text((480, y + 13), 'Rows  [  %s  ]' % status, fill=INK, font=F_SANS(14))
    d.text((820, y + 13), 'Sort  [  Implied value ↓  ]', fill=INK, font=F_SANS(14))
    y += 58
    shown = [r for r in rows if r['watchlist']] if watchlist_only else rows
    d.text((48, y), '%d of 198 ranked protocols shown%s' % (len(shown), ' · watchlist only' if watchlist_only else ''), fill=MUTED, font=F_SANS(13))
    y += 24
    y = table_head(d, y, COLS)
    for i, r in enumerate(shown[:8]):
        y = table_row(d, y, r, COLS, zebra=(i % 2 == 1))
        if y > H - 60:
            break
    d.line([48, H - 34, W - 48, H - 34], fill=LINE)
    d.text((48, H - 26), 'Source: DefiLlama protocol snapshot, fetched 2026-11-14. Implied values are estimates from the snapshot’s own figures.', fill=MUTED, font=F_SANS(12))
    img.save(out_path, optimize=True)


def shot_detail(rows, as_of, out_path):
    r = rows[0]
    m = r['model']
    img = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(img)
    chips = [('198 ranked pre-token  ', ''), ('40  ', 'watchlist'), ('model  ', 'radar-2')]
    y = header(d, as_of, chips, compact=True)
    d.rounded_rectangle([48, y, W - 48, H - 40], radius=10, outline=LINE, fill=CARD)
    d.rectangle([48, y, 52, H - 40], fill=ACCENT)
    x0, y0 = 76, y + 22
    d.text((x0, y0), r['name'], fill=INK, font=F_SERIF(30))
    bx = x0 + d.textlength(r['name'], font=F_SERIF(30)) + 14
    d.rounded_rectangle([bx, y0 + 6, bx + 96, y0 + 28], radius=11, fill=GOLD_SOFT)
    d.text((bx + 10, y0 + 9), 'WATCHLIST', fill=GOLD, font=F_BOLD(11))
    d.text((x0, y0 + 44), '%s · %s · %s · records no token — not proof it has none.' % (r['slug'], r['category'], ', '.join(r['chains'][:4])), fill=MUTED, font=F_SANS(14))
    stats = [('IMPLIED VALUE', money(r['implied_value_usd'])), ('TVL', money(r['tvl_usd'])),
             ('7-DAY CHANGE', pct(r['change_7d'])[0]), ('AGE WITH NO TOKEN', age(r['age_days']))]
    sx = x0
    for k, v in stats:
        d.rounded_rectangle([sx, y0 + 78, sx + 300, y0 + 148], radius=8, outline=LINE, fill=PAPER)
        d.text((sx + 14, y0 + 88), k, fill=MUTED, font=F_BOLD(11))
        d.text((sx + 14, y0 + 108), v, fill=INK, font=F_BOLD(22))
        sx += 314
    yy = y0 + 172
    d.text((x0, yy), 'Why this value — model radar-2', fill=INK, font=F_BOLD(16))
    yy += 28
    base = r['tvl_usd'] * m['category_multiple']
    breakdown = [
        ('Base — TVL × category multiple (%.3f×)' % m['category_multiple'], money(base)),
        ('Growth — 7-day change %.2f%% × %.3f' % (r['change_7d'] or 0, m['growth_multiplier']), '%.3f×' % m['growth_multiplier']),
        ('No-token time — %d days × %.3f' % (r['age_days'] or 0, m['no_token_multiplier']), '%.3f×' % m['no_token_multiplier']),
        ('Chains — %d chains × %.3f' % (len(r['chains']), m['chain_multiplier']), '%.3f×' % m['chain_multiplier']),
        ('Implied value', money(r['implied_value_usd'])),
    ]
    for label, val in breakdown:
        d.text((x0, yy), label, fill=INK, font=F_SANS(15))
        d.text((W - 48 - d.textlength(val, font=F_BOLD(15)), yy), val, fill=INK, font=F_BOLD(15))
        yy += 26
    yy += 8
    d.text((x0, yy), 'How to farm it — 6 steps', fill=INK, font=F_BOLD(16))
    yy += 28
    for i, step in enumerate(r['farm_steps'], 1):
        lines = wrap(d, '%d. %s' % (i, step), F_SANS(14), W - 48 - 76 - 40)
        for ln in lines:
            d.text((x0, yy), ln, fill=(51, 58, 72), font=F_SANS(14))
            yy += 20
        yy += 4
        if yy > H - 80:
            break
    img.save(out_path, optimize=True)


def main():
    board_path, out_dir = sys.argv[1], sys.argv[2]
    data = json.load(open(board_path))
    rows = data['rows']
    as_of = '2026-11-14'
    os.makedirs(out_dir, exist_ok=True)
    shot_board(rows, as_of, os.path.join(out_dir, '1-board.png'))
    shot_detail(rows, as_of, os.path.join(out_dir, '2-detail.png'))
    shot_board(rows, as_of, os.path.join(out_dir, '3-filtered.png'), watchlist_only=True)
    for f in sorted(os.listdir(out_dir)):
        print(f, os.path.getsize(os.path.join(out_dir, f)))


if __name__ == '__main__':
    main()
