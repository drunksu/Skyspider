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


def build_city():
    with open(SRC_B, encoding='utf-8') as f:
        src = json.load(f)
    with open(SRC_W, encoding='utf-8') as f:
        wsrc = json.load(f)
    buildings = []
    sources = {'height': 0, 'levels': 0, 'area': 0}
    xs, ys = [], []
    for b in src['buildings']:
        h, s = estimate_height(b)
        sources[s] += 1
        buildings.append([round(h, 1)] + b['r'])
        xs.extend(b['r'][0::2])
        ys.extend(b['r'][1::2])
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
