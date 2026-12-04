#!/usr/bin/env python3
"""把提取结果打包成浏览器可直接加载的 dist/city.js。"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_B = os.path.join(ROOT, 'data', 'buildings.json')
SRC_W = os.path.join(ROOT, 'data', 'water.json')
OUT = os.path.join(ROOT, 'dist', 'city.js')


def polygon_area(flat):
    xs = flat[0::2]
    ys = flat[1::2]
    n = len(xs)
    return 0.5 * abs(sum(xs[i] * ys[(i + 1) % n] - xs[(i + 1) % n] * ys[i] for i in range(n)))


def estimate_height(b):
    """返回 (高度, 来源)。规则：height → levels×3.5 → 面积估算 9–30 m。"""
    if b.get('h') is not None:
        return float(b['h']), 'height'
    if b.get('lv') is not None:
        return float(b['lv']) * 3.5, 'levels'
    area = polygon_area(b['r'])
    return 9.0 + min(area, 2000.0) / 2000.0 * 21.0, 'area'


def neighbour_boost(buildings, radius=300.0, factor=0.5, cap=120.0):
    """300 m 内有带高度标签的楼时，取其平均高度的 factor 倍作为下限（不超过 cap）。

    返回与输入等长的列表；被提升的楼会带上 'h' 字段。
    """
    grid = {}
    for b in buildings:
        if b.get('h') is None and b.get('lv') is None:
            continue
        h = b['h'] if b.get('h') is not None else b['lv'] * 3.5
        n = len(b['r']) // 2
        cx = sum(b['r'][0::2]) / n
        cy = sum(b['r'][1::2]) / n
        grid.setdefault((int(cx // radius), int(cy // radius)), []).append(h)
    out = []
    for b in buildings:
        if b.get('h') is not None or b.get('lv') is not None:
            out.append(b)
            continue
        n = len(b['r']) // 2
        gx = int(sum(b['r'][0::2]) / n // radius)
        gy = int(sum(b['r'][1::2]) / n // radius)
        near = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                near.extend(grid.get((gx + dx, gy + dy), []))
        base, _ = estimate_height(b)
        if len(near) >= 2:
            base = max(base, min(sum(near) / len(near) * factor, cap))
            out.append(dict(b, h=base))
        else:
            out.append(b)
    return out


def build_city():
    with open(SRC_B, encoding='utf-8') as f:
        src = json.load(f)
    with open(SRC_W, encoding='utf-8') as f:
        wsrc = json.load(f)
    buildings = []
    sources = {'height': 0, 'levels': 0, 'area': 0, 'boosted': 0}
    xs, ys = [], []
    originals = src['buildings']
    for orig, b in zip(originals, neighbour_boost(originals)):
        h, s = estimate_height(orig)
        if s == 'area' and b.get('h') is not None:
            h = b['h']
            s = 'boosted'
        sources[s] += 1
        buildings.append([round(h, 1)] + orig['r'])
        xs.extend(orig['r'][0::2])
        ys.extend(orig['r'][1::2])
    water = []
    for a in wsrc['areas']:
        outer = [r['r'] for r in a['rings'] if r['kind'] == 'outer']
        inner = [r['r'] for r in a['rings'] if r['kind'] == 'inner']
        if outer:
            water.append({'o': outer, 'i': inner})
    city = {'origin': src['origin'], 'bbox': src['bbox'],
            'extent': {'xmin': min(xs), 'xmax': max(xs), 'ymin': min(ys), 'ymax': max(ys)},
            'buildings': buildings, 'water': water}
    return city, sources


def main():
    city, sources = build_city()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('window.CITY=')
        json.dump(city, f, ensure_ascii=False, separators=(',', ':'))
        f.write(';\n')
    print('buildings=%d water=%d sources=%s bytes=%d' % (
        len(city['buildings']), len(city['water']), sources, os.path.getsize(OUT)))


if __name__ == '__main__':
    main()
