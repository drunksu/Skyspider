# 上海市中心城市模型 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 生成一个可双击打开的上海市中心 3D 城市模型查看器：13,388 栋建筑、黄浦江水面、自由飞行相机。

**Architecture:** Python 工具链（pyosmium 提取 → 高度估算 → 打包成 `dist/city.js`）+ Three.js 查看器（合并网格、顶点着色、雾）。数据和库都通过经典 `<script>` 加载，支持 file:// 直接打开。

**Tech Stack:** Python 3.11 + pyosmium 4.3.2（已装在 `/workspace/.pydeps`）；Node 22 + three 0.187 + esbuild；Python Playwright 做截图验收。

## Global Constraints

- 项目根目录：`/workspace/shanghai-swing/`
- 数据范围：经度 121.44–121.52，纬度 31.21–31.26；原点为范围中心（121.48, 31.235）
- 坐标：本地米制；three.js 中 x = 东，y = 上，z = −北
- `dist/city.js` 必须小于 5 MB
- 浏览器端不使用 `fetch` 和 ES module 导入（file:// 限制）
- 高度规则：`height` → `building:levels` × 3.5 m → 面积估算 9–30 m
- 数据许可：ODbL，README 注明来源
- Python 命令统一加 `PYTHONPATH=/workspace/.pydeps`

---

### Task 1: 项目骨架与数据提取

**Files:**
- Create: `tools/extract_osm.py`
- Create: `tests/test_extract.py`
- Create: `README.md`、`.gitignore`
- Move: `/workspace/.probe/shanghai.osm.pbf` → `data/shanghai.osm.pbf`
- Produces: `data/buildings.json`、`data/water.json`

**Interfaces:**
- Consumes: `data/shanghai.osm.pbf`
- Produces: `data/buildings.json` = `{"origin":[lon,lat],"bbox":[lon0,lat0,lon1,lat1],"buildings":[{"h":float|null,"lv":float|null,"n":str|null,"r":[x,y,...]}]}`；`data/water.json` = `{"origin":[...],"bbox":[...],"areas":[{"rings":[{"kind":"outer"|"inner","r":[x,y,...]}]}]}`

- [ ] **Step 1: 建目录、初始化 git、移入数据**

```bash
cd /workspace/shanghai-swing
mkdir -p tools tests src dist data screenshots
printf 'node_modules/\ndata/*.pbf\n.pydeps/\nscreenshots/\n' > .gitignore
git init -q
mv /workspace/.probe/shanghai.osm.pbf data/shanghai.osm.pbf
```

- [ ] **Step 2: 写失败的测试**

```python
# tests/test_extract.py
import json, os, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load(name):
    with open(os.path.join(ROOT, 'data', name), encoding='utf-8') as f:
        return json.load(f)

class ExtractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.b = load('buildings.json')
        cls.w = load('water.json')

    def test_building_count(self):
        # 数量与 2026-12-03 快照绑定；换数据包时同步更新
        self.assertEqual(len(self.b['buildings']), 13388)

    def test_tallest_is_shanghai_tower(self):
        tallest = max((x for x in self.b['buildings'] if x['h']), key=lambda x: x['h'])
        self.assertAlmostEqual(tallest['h'], 632.0)
        self.assertEqual(tallest['n'], '上海中心大厦')

    def test_extent_within_expected_meters(self):
        xs = [v for x in self.b['buildings'] for v in x['r'][0::2]]
        ys = [v for x in self.b['buildings'] for v in x['r'][1::2]]
        self.assertTrue(-4200 < min(xs) and max(xs) < 4200)
        self.assertTrue(-3200 < min(ys) and max(ys) < 3200)

    def test_water_has_river(self):
        self.assertGreater(len(self.w['areas']), 0)
        big = [a for a in self.w['areas']
               if any(r['kind'] == 'outer' and len(r['r']) >= 500 for r in a['rings'])]
        self.assertGreater(len(big), 0)

if __name__ == '__main__':
    unittest.main()
```

- [ ] **Step 3: 运行测试确认失败**

Run: `PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: FAIL，`FileNotFoundError: data/buildings.json`

- [ ] **Step 4: 写提取脚本**

```python
#!/usr/bin/env python3
"""从 OSM PBF 提取上海市中心的建筑轮廓与水域，投影到本地米制。"""
import json, math, os, re, time
import osmium

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PBF = os.path.join(ROOT, 'data', 'shanghai.osm.pbf')
OUT_B = os.path.join(ROOT, 'data', 'buildings.json')
OUT_W = os.path.join(ROOT, 'data', 'water.json')
LON0, LON1, LAT0, LAT1 = 121.44, 121.52, 31.21, 31.26
ORG_LON, ORG_LAT = (LON0 + LON1) / 2, (LAT0 + LAT1) / 2
KX = 111320.0 * math.cos(math.radians(ORG_LAT))
KY = 110574.0


def to_xy(lon, lat):
    return round((lon - ORG_LON) * KX, 1), round((lat - ORG_LAT) * KY, 1)


def parse_num(v):
    if not v:
        return None
    m = re.search(r'-?\d+(?:\.\d+)?', str(v))
    return float(m.group(0)) if m else None


def in_bbox(pts):
    lons = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    return not (max(lons) < LON0 or min(lons) > LON1 or max(lats) < LAT0 or min(lats) > LAT1)


def is_water(tags):
    return (tags.get('natural') == 'water' or tags.get('waterway') == 'riverbank'
            or tags.get('landuse') in ('reservoir', 'basin')
            or tags.get('water') in ('river', 'canal', 'lake', 'pond', 'stream'))


def ring_points(ring):
    pts = []
    for p in ring:
        loc = p.location if hasattr(p, 'location') else p
        if hasattr(loc, 'valid') and not loc.valid():
            return None
        pts.append((loc.lon, loc.lat))
    return pts


def flat(pts):
    out = []
    for lon, lat in pts:
        x, y = to_xy(lon, lat)
        out.append(x)
        out.append(y)
    return out


def extract_buildings():
    out = []

    class H(osmium.SimpleHandler):
        def way(self, w):
            if 'building' not in w.tags or len(w.nodes) < 4:
                return
            pts = []
            for n in w.nodes:
                loc = n.location
                if not loc.valid():
                    return
                pts.append((loc.lon, loc.lat))
            if not in_bbox(pts):
                return
            out.append({'h': parse_num(w.tags.get('height')),
                        'lv': parse_num(w.tags.get('building:levels')),
                        'n': w.tags.get('name'), 'r': flat(pts)})

    H().apply_file(PBF, locations=True)
    return out


def extract_water():
    areas = []
    bits = osmium.osm.osm_entity_bits
    Area = osmium.osm.Area
    fp = osmium.FileProcessor(PBF, bits.ALL).with_locations().with_areas()
    for a in fp:
        if not isinstance(a, Area) or not is_water(a.tags):
            continue
        rings = []
        try:
            for oring in a.outer_rings():
                pts = ring_points(oring)
                if not pts or len(pts) < 4:
                    continue
                if in_bbox(pts):
                    rings.append({'kind': 'outer', 'r': flat(pts)})
                for iring in a.inner_rings(oring):
                    ip = ring_points(iring)
                    if ip and len(ip) >= 4 and in_bbox(ip):
                        rings.append({'kind': 'inner', 'r': flat(ip)})
        except Exception:
            continue
        if any(r['kind'] == 'outer' for r in rings):
            areas.append({'rings': rings})
    return areas


def main():
    t0 = time.time()
    buildings = extract_buildings()
    with open(OUT_B, 'w', encoding='utf-8') as f:
        json.dump({'origin': [ORG_LON, ORG_LAT], 'bbox': [LON0, LAT0, LON1, LAT1],
                   'buildings': buildings}, f, ensure_ascii=False)
    water = extract_water()
    with open(OUT_W, 'w', encoding='utf-8') as f:
        json.dump({'origin': [ORG_LON, ORG_LAT], 'bbox': [LON0, LAT0, LON1, LAT1],
                   'areas': water}, f, ensure_ascii=False)
    print('buildings=%d water_areas=%d elapsed=%.1fs' % (len(buildings), len(water), time.time() - t0))


if __name__ == '__main__':
    main()
```

- [ ] **Step 5: 运行提取并重跑测试**

Run: `PYTHONPATH=/workspace/.pydeps python3 tools/extract_osm.py && PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: 打印 `buildings=13388 water_areas=69 ...`；4 个测试 PASS

- [ ] **Step 6: 提交**

```bash
git add -A && git commit -q -m "feat: extract Shanghai downtown buildings and water from OSM"
```

---

### Task 2: 高度估算与打包

**Files:**
- Create: `tools/build_city.py`
- Create: `tests/test_build_city.py`
- Produces: `dist/city.js`

**Interfaces:**
- Consumes: `data/buildings.json`、`data/water.json`
- Produces: `polygon_area(flat) -> float`、`estimate_height(b) -> (h, source)`；`dist/city.js` 内容为 `window.CITY={...};`，其中 `buildings: [[h, x0, y0, x1, y1, ...], ...]`、`water: [{"o": [[x,y,...]], "i": [[x,y,...]]}]`、`extent`、`origin`、`bbox`

- [ ] **Step 1: 写失败的测试**

```python
# tests/test_build_city.py
import json, os, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from build_city import polygon_area, estimate_height  # noqa: E402


class HeightRuleTest(unittest.TestCase):
    def test_polygon_area(self):
        self.assertAlmostEqual(polygon_area([0, 0, 10, 0, 10, 10, 0, 10]), 100.0)

    def test_real_height_wins(self):
        b = {'h': 632.0, 'lv': 100, 'r': [0, 0, 1, 0, 1, 1, 0, 1]}
        self.assertEqual(estimate_height(b), (632.0, 'height'))

    def test_levels_used_when_no_height(self):
        b = {'h': None, 'lv': 10, 'r': [0, 0, 1, 0, 1, 1, 0, 1]}
        self.assertEqual(estimate_height(b), (35.0, 'levels'))

    def test_area_estimate_small_footprint(self):
        b = {'h': None, 'lv': None, 'r': [0, 0, 10, 0, 10, 10, 0, 10]}
        h, src = estimate_height(b)
        self.assertEqual(src, 'area')
        self.assertAlmostEqual(h, 9.0 + 100.0 / 2000.0 * 21.0)

    def test_area_estimate_capped_at_30m(self):
        b = {'h': None, 'lv': None, 'r': [0, 0, 100, 0, 100, 100, 0, 100]}
        h, _ = estimate_height(b)
        self.assertAlmostEqual(h, 30.0)


class CityFileTest(unittest.TestCase):
    def test_city_js_is_valid_and_complete(self):
        path = os.path.join(ROOT, 'dist', 'city.js')
        with open(path, encoding='utf-8') as f:
            text = f.read()
        self.assertTrue(text.startswith('window.CITY='))
        city = json.loads(text[len('window.CITY='):].rstrip().rstrip(';'))
        self.assertEqual(len(city['buildings']), 13388)
        self.assertTrue(all(b[0] > 0 for b in city['buildings']))
        self.assertEqual(max(b[0] for b in city['buildings']), 632.0)
        self.assertGreater(len(city['water']), 0)
        self.assertLess(os.path.getsize(path), 5 * 1024 * 1024)


if __name__ == '__main__':
    unittest.main()
```

- [ ] **Step 2: 运行测试确认失败**

Run: `PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: FAIL，`ModuleNotFoundError: No module named 'build_city'`

- [ ] **Step 3: 写打包脚本**

```python
#!/usr/bin/env python3
"""把提取结果打包成浏览器可直接加载的 dist/city.js。"""
import json, os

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
```

- [ ] **Step 4: 运行打包并重跑测试**

Run: `PYTHONPATH=/workspace/.pydeps python3 tools/build_city.py && PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: 打印 `buildings=13388 water=69 sources={...}`；全部测试 PASS

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -q -m "feat: estimate heights and pack dist/city.js"
```

---

### Task 3: 几何构建模块

**Files:**
- Create: `package.json`
- Create: `src/city-geometry.js`
- Create: `tests/city-geometry.test.js`

**Interfaces:**
- Consumes: `window.CITY` 结构（Task 2）
- Produces: `buildCityGeometry(city) -> { positions: Float32Array, colors: Float32Array, indices: Uint32Array, stats: { buildings, vertices, triangles } }`；`buildWaterGeometry(city) -> { positions: Float32Array, indices: Uint32Array }`；`buildSpatialIndex(city, cell = 50) -> { cell, maxH, map }`；`queryIndex(index, x, north, radius = 0) -> Set<number>`（后续荡丝的锚点检测与碰撞用）

- [ ] **Step 1: 初始化 npm 并安装依赖**

```bash
cd /workspace/shanghai-swing
cat > package.json <<'EOF'
{
  "name": "shanghai-swing",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "esbuild src/viewer.js --bundle --format=iife --minify --outfile=dist/viewer.bundle.js && cp src/index.html dist/index.html",
    "test": "node --test tests/"
  },
  "devDependencies": {
    "esbuild": "^0.25.0",
    "three": "^0.187.0"
  }
}
EOF
npm install --no-audit --no-fund
```
Expected: `node_modules/` 出现，`npx esbuild --version` 输出版本号

- [ ] **Step 2: 写失败的测试**

```js
// tests/city-geometry.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCityGeometry, buildWaterGeometry, buildSpatialIndex, queryIndex } from '../src/city-geometry.js';

function normal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
const tri = (g, i) => [0, 1, 2].map((k) => {
  const v = g.indices[i * 3 + k] * 3;
  return [g.positions[v], g.positions[v + 1], g.positions[v + 2]];
});

test('单栋方形楼：顶点数与三角形数正确', () => {
  const city = { buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10]], water: [] };
  const g = buildCityGeometry(city);
  assert.equal(g.stats.buildings, 1);
  assert.equal(g.stats.vertices, 20);
  assert.equal(g.stats.triangles, 10);
});

test('屋顶三角形朝上，墙面三角形朝外', () => {
  const city = { buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10]], water: [] };
  const g = buildCityGeometry(city);
  const cx = 5, cz = -5;
  let roof = 0, wall = 0;
  for (let i = 0; i < g.stats.triangles; i++) {
    const [a, b, c] = tri(g, i);
    const n = normal(a, b, c);
    if (Math.abs(n[1]) > 0) { roof++; assert.ok(n[1] > 0, '屋顶法线应朝上'); }
    else {
      wall++;
      const mx = (a[0] + b[0] + c[0]) / 3 - cx;
      const mz = (a[2] + b[2] + c[2]) / 3 - cz;
      assert.ok(n[0] * mx + n[2] * mz > 0, '墙面法线应朝外');
    }
  }
  assert.equal(roof, 2);
  assert.equal(wall, 8);
});

test('逆时针与顺时针轮廓都得到朝外的墙面', () => {
  const ccw = buildCityGeometry({ buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10]], water: [] });
  const cw = buildCityGeometry({ buildings: [[10, 0, 0, 0, 10, 10, 10, 10, 0]], water: [] });
  assert.equal(ccw.stats.triangles, cw.stats.triangles);
});

test('空间索引：按网格返回附近的楼', () => {
  const city = {
    buildings: [[10, 0, 0, 10, 0, 10, 10, 0, 10], [20, 500, 500, 510, 500, 510, 510, 500, 510]],
    water: []
  };
  const idx = buildSpatialIndex(city, 50);
  assert.equal(idx.maxH, 20);
  const near = queryIndex(idx, 5, 5, 0);
  assert.ok(near.has(0));
  assert.ok(!near.has(1));
  assert.equal(queryIndex(idx, 5, 5, 600).size, 2);
});

test('水面带孔：三角形朝上', () => {
  const city = { buildings: [], water: [{ o: [[0, 0, 100, 0, 100, 100, 0, 100]], i: [[[20, 20, 40, 20, 40, 40, 20, 40]]] }] };
  const g = buildWaterGeometry(city);
  assert.ok(g.indices.length > 0);
  for (let i = 0; i < g.indices.length / 3; i++) {
    const [a, b, c] = tri(g, i);
    assert.ok(normal(a, b, c)[1] > 0, '水面三角形应朝上');
  }
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `node --test tests/`
Expected: FAIL，`Cannot find module '../src/city-geometry.js'`

- [ ] **Step 4: 写几何模块**

```js
// src/city-geometry.js
import { ShapeUtils, Vector2, Color } from 'three';

const LOW = new Color(0x46525f);
const HIGH = new Color(0xece4d2);
const BASE_SHADE = 0.72;

function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function signedArea(flat) {
  let s = 0;
  const n = flat.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += flat[2 * i] * flat[2 * j + 1] - flat[2 * j] * flat[2 * i + 1];
  }
  return s / 2;
}

function openRing(flat) {
  const n = flat.length / 2;
  if (n > 1 && flat[0] === flat[2 * (n - 1)] && flat[1] === flat[2 * (n - 1) + 1]) {
    return flat.slice(0, -2);
  }
  return flat;
}

function orientCCW(flat) {
  return signedArea(flat) < 0 ? reverseRing(flat) : flat;
}

function reverseRing(flat) {
  const out = [];
  const n = flat.length / 2;
  for (let i = n - 1; i >= 0; i--) out.push(flat[2 * i], flat[2 * i + 1]);
  return out;
}

function put(arr, i, x, y, z) {
  arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
}

function putColor(arr, i, r, g, b, k) {
  arr[i * 3] = r * k; arr[i * 3 + 1] = g * k; arr[i * 3 + 2] = b * k;
}

/** 把所有楼合并成一个网格：墙面 + 屋顶，顶点色按高度渐变。 */
export function buildCityGeometry(city) {
  const blds = city.buildings;
  const rings = new Array(blds.length);
  let vCount = 0, iCount = 0;
  for (let k = 0; k < blds.length; k++) {
    const flat = orientCCW(openRing(blds[k].slice(1)));
    const n = flat.length / 2;
    rings[k] = flat;
    vCount += n * 4 + n;
    iCount += n * 6 + (n - 2) * 3;
  }
  const positions = new Float32Array(vCount * 3);
  const colors = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  let v = 0, ii = 0;
  for (let k = 0; k < blds.length; k++) {
    const h = blds[k][0];
    const flat = rings[k];
    const n = flat.length / 2;
    const t = Math.min(h / 300, 1);
    const jitter = 0.9 + 0.2 * hash01(k);
    const r = (LOW.r + (HIGH.r - LOW.r) * t) * jitter;
    const g = (LOW.g + (HIGH.g - LOW.g) * t) * jitter;
    const b = (LOW.b + (HIGH.b - LOW.b) * t) * jitter;
    for (let e = 0; e < n; e++) {
      const p = e, q = (e + 1) % n;
      const ax = flat[2 * p], ay = flat[2 * p + 1];
      const bx = flat[2 * q], by = flat[2 * q + 1];
      const base = v;
      put(positions, v, ax, 0, -ay); putColor(colors, v++, r, g, b, BASE_SHADE);
      put(positions, v, bx, 0, -by); putColor(colors, v++, r, g, b, BASE_SHADE);
      put(positions, v, bx, h, -by); putColor(colors, v++, r, g, b, 1);
      put(positions, v, ax, h, -ay); putColor(colors, v++, r, g, b, 1);
      indices[ii++] = base; indices[ii++] = base + 1; indices[ii++] = base + 2;
      indices[ii++] = base; indices[ii++] = base + 2; indices[ii++] = base + 3;
    }
    const contour = [];
    for (let i = 0; i < n; i++) contour.push(new Vector2(flat[2 * i], flat[2 * i + 1]));
    let faces = [];
    try {
      faces = ShapeUtils.triangulateShape(contour, []);
    } catch (err) {
      faces = []; // 个别自相交轮廓：只保留墙面
    }
    const rb = v;
    for (let i = 0; i < n; i++) {
      put(positions, v, flat[2 * i], h, -flat[2 * i + 1]);
      putColor(colors, v++, r, g, b, 1);
    }
    for (const f of faces) {
      let a = f[0], b2 = f[1], c = f[2];
      const ax = flat[2 * a], ay = flat[2 * a + 1];
      const bx = flat[2 * b2], by = flat[2 * b2 + 1];
      const cx = flat[2 * c], cy = flat[2 * c + 1];
      if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0) { const tmp = b2; b2 = c; c = tmp; }
      indices[ii++] = rb + a; indices[ii++] = rb + b2; indices[ii++] = rb + c;
    }
  }
  return { positions, colors, indices, stats: { buildings: blds.length, vertices: vCount, triangles: iCount / 3 } };
}

/** 水面：外环 + 孔，位于 y = 1.0。 */
export function buildWaterGeometry(city) {
  const WATER_Y = 1.0;
  let vCount = 0, iCount = 0;
  const prepared = [];
  for (const area of city.water) {
    for (const outer of area.o) {
      const o = openRing(outer);
      if (o.length < 6) continue;
      const holes = (area.i || []).map(openRing).filter((r) => r.length >= 6);
      const contour = [];
      for (let i = 0; i < o.length / 2; i++) contour.push(new Vector2(o[2 * i], o[2 * i + 1]));
      const holeVecs = holes.map((h) => {
        const arr = [];
        for (let i = 0; i < h.length / 2; i++) arr.push(new Vector2(h[2 * i], h[2 * i + 1]));
        return arr;
      });
      const faces = ShapeUtils.triangulateShape(contour, holeVecs);
      const all = [o, ...holes];
      const total = all.reduce((s, r) => s + r.length / 2, 0);
      prepared.push({ all, faces, total });
      vCount += total;
      iCount += faces.length * 3;
    }
  }
  const positions = new Float32Array(vCount * 3);
  const indices = new Uint32Array(iCount);
  let v = 0, ii = 0;
  for (const p of prepared) {
    const base = v;
    for (const ring of p.all) {
      for (let i = 0; i < ring.length / 2; i++) {
        put(positions, v++, ring[2 * i], WATER_Y, -ring[2 * i + 1]);
      }
    }
    for (const f of p.faces) {
      indices[ii++] = base + f[0]; indices[ii++] = base + f[1]; indices[ii++] = base + f[2];
    }
  }
  // 统一朝上
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vz = positions[c + 2] - positions[a + 2];
    const ny = uz * vx - ux * vz;
    if (ny < 0) { const tmp = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = tmp; }
  }
  return { positions, indices };
}

/** 网格空间索引：每格 cell 米，值是该格覆盖到的楼的下标数组。 */
export function buildSpatialIndex(city, cell = 50) {
  const map = new Map();
  let maxH = 0;
  city.buildings.forEach((b, idx) => {
    const h = b[0];
    if (h > maxH) maxH = h;
    const r = b.slice(1);
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < r.length; i += 2) {
      if (r[i] < xmin) xmin = r[i];
      if (r[i] > xmax) xmax = r[i];
      if (r[i + 1] < ymin) ymin = r[i + 1];
      if (r[i + 1] > ymax) ymax = r[i + 1];
    }
    for (let cx = Math.floor(xmin / cell); cx <= Math.floor(xmax / cell); cx++) {
      for (let cy = Math.floor(ymin / cell); cy <= Math.floor(ymax / cell); cy++) {
        const key = cx + ',' + cy;
        let list = map.get(key);
        if (!list) { list = []; map.set(key, list); }
        list.push(idx);
      }
    }
  });
  return { cell, maxH, map };
}

/** 返回 (x, north) 周围 radius 米内可能相交的楼下标集合。 */
export function queryIndex(index, x, north, radius = 0) {
  const out = new Set();
  const c = index.cell;
  for (let cx = Math.floor((x - radius) / c); cx <= Math.floor((x + radius) / c); cx++) {
    for (let cy = Math.floor((north - radius) / c); cy <= Math.floor((north + radius) / c); cy++) {
      const list = index.map.get(cx + ',' + cy);
      if (list) for (const i of list) out.add(i);
    }
  }
  return out;
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `node --test tests/`
Expected: 4 个测试 PASS

- [ ] **Step 6: 提交**

```bash
git add -A && git commit -q -m "feat: add merged city and water geometry builders"
```

---

### Task 4: 查看器与打包

**Files:**
- Create: `src/viewer.js`
- Create: `src/index.html`
- Produces: `dist/viewer.bundle.js`、`dist/index.html`

**Interfaces:**
- Consumes: `window.CITY`（Task 2）、`buildCityGeometry` / `buildWaterGeometry`（Task 3）
- Produces: `window.__stats = { buildings, vertices, triangles, waterTriangles }`；`window.__ready === true`（首帧渲染后）；URL 参数 `cam=x,y,z`、`look=x,y,z`、`fov=deg`（three.js 坐标）

- [ ] **Step 1: 写查看器**

```js
// src/viewer.js
import * as THREE from 'three';
import { buildCityGeometry, buildWaterGeometry } from './city-geometry.js';

const city = window.CITY;
const params = new URLSearchParams(location.search);
const num3 = (key, fallback) => {
  const v = (params.get(key) || '').split(',').map(Number);
  return v.length === 3 && v.every((n) => Number.isFinite(n)) ? v : fallback;
};

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.has('cam') });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const SKY = 0xa9c1dc;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 2500, 14000);

const camera = new THREE.PerspectiveCamera(Number(params.get('fov')) || 60, window.innerWidth / window.innerHeight, 2, 40000);

scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3f45, 1.1));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
sun.position.set(-0.5, 1, 0.35);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(80000, 80000),
  new THREE.MeshLambertMaterial({ color: 0x2b3136 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const cg = buildCityGeometry(city);
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(cg.positions, 3));
geo.setAttribute('color', new THREE.BufferAttribute(cg.colors, 3));
geo.setIndex(new THREE.BufferAttribute(cg.indices, 1));
scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

const wg = buildWaterGeometry(city);
if (wg.indices.length) {
  const wgeo = new THREE.BufferGeometry();
  wgeo.setAttribute('position', new THREE.BufferAttribute(wg.positions, 3));
  wgeo.setIndex(new THREE.BufferAttribute(wg.indices, 1));
  scene.add(new THREE.Mesh(wgeo, new THREE.MeshLambertMaterial({
    color: 0x2f5f86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  })));
}

// —— 飞行相机 ——
const state = { yaw: 0, pitch: 0, keys: new Set(), speed: 300 };
function setPose(cam, look) {
  camera.position.set(cam[0], cam[1], cam[2]);
  camera.lookAt(look[0], look[1], look[2]);
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  state.yaw = Math.atan2(-f.x, -f.z);
  state.pitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
}
setPose(num3('cam', [-600, 400, 900]), num3('look', [800, 150, -100]));

const hud = document.getElementById('hud');
hud.textContent = '建筑 ' + cg.stats.buildings + ' 栋 · 三角形 ' + cg.stats.triangles
  + ' · WASD 移动 / Q E 升降 / Shift 加速 / 拖动鼠标转向';

let dragging = false, lastX = 0, lastY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
window.addEventListener('pointerup', () => { dragging = false; });
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  state.yaw -= (e.clientX - lastX) * 0.0025;
  state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch - (e.clientY - lastY) * 0.0025));
  lastX = e.clientX; lastY = e.clientY;
});
window.addEventListener('keydown', (e) => state.keys.add(e.code));
window.addEventListener('keyup', (e) => state.keys.delete(e.code));
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  camera.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
  camera.getWorldDirection(fwd);
  right.crossVectors(fwd, camera.up).normalize();
  const k = state.keys;
  const v = state.speed * (k.has('ShiftLeft') || k.has('ShiftRight') ? 3 : 1) * dt;
  if (k.has('KeyW')) camera.position.addScaledVector(fwd, v);
  if (k.has('KeyS')) camera.position.addScaledVector(fwd, -v);
  if (k.has('KeyD')) camera.position.addScaledVector(right, v);
  if (k.has('KeyA')) camera.position.addScaledVector(right, -v);
  if (k.has('KeyE')) camera.position.y += v;
  if (k.has('KeyQ')) camera.position.y -= v;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.__stats = { ...cg.stats, waterTriangles: wg.indices.length / 3 };
renderer.render(scene, camera);
window.__ready = true;
requestAnimationFrame(frame);
```

- [ ] **Step 2: 写页面**

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>上海市中心城市模型</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
  #hud { position: fixed; left: 12px; top: 10px; color: #fff; font: 13px/1.5 system-ui, sans-serif; text-shadow: 0 1px 2px #000; pointer-events: none; }
</style>
</head>
<body>
<div id="hud"></div>
<script src="city.js"></script>
<script src="viewer.bundle.js"></script>
</body>
</html>
```

- [ ] **Step 3: 打包**

Run: `npm run build`
Expected: `dist/viewer.bundle.js` 与 `dist/index.html` 生成，无报错

- [ ] **Step 4: 提交**

```bash
git add -A && git commit -q -m "feat: add three.js city viewer and bundle"
```

---

### Task 5: 截图验收

**Files:**
- Create: `tools/shoot.py`
- Create: `tests/test_viewer.py`
- Produces: `screenshots/lujiazui.png`、`screenshots/aerial.png`、`screenshots/street.png`

**Interfaces:**
- Consumes: `dist/index.html`、`dist/city.js`、`dist/viewer.bundle.js`、`window.__stats`、`window.__ready`（Task 4）
- Produces: 截图文件与 `shots.json`（机位、统计、控制台错误）

- [ ] **Step 1: 写失败的测试**

```python
# tests/test_viewer.py
import json, os, subprocess, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT = os.path.join(ROOT, 'screenshots', 'lujiazui.png')
META = os.path.join(ROOT, 'screenshots', 'shots.json')


class ViewerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = dict(os.environ, PYTHONPATH='/workspace/.pydeps')
        r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'shoot.py')],
                           capture_output=True, text=True, env=env)
        cls.result = r

    def test_shoot_succeeded(self):
        self.assertEqual(self.result.returncode, 0, self.result.stdout + self.result.stderr)

    def test_stats(self):
        with open(META, encoding='utf-8') as f:
            meta = json.load(f)
        self.assertEqual(meta['stats']['buildings'], 13388)
        self.assertGreater(meta['stats']['triangles'], 100000)
        self.assertGreater(meta['stats']['waterTriangles'], 0)
        self.assertEqual(meta['errors'], [])

    def test_screenshot_not_blank(self):
        from PIL import Image
        img = Image.open(SHOT).convert('L')
        lo, hi = img.getextrema()
        self.assertGreater(hi - lo, 40)


if __name__ == '__main__':
    unittest.main()
```

- [ ] **Step 2: 运行测试确认失败**

Run: `PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: FAIL，`tools/shoot.py` 不存在

- [ ] **Step 3: 写截图脚本**

```python
#!/usr/bin/env python3
"""用无头 Chromium 打开 dist/index.html，按机位截图并记录统计与控制台错误。"""
import json, os, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'index.html')
OUT = os.path.join(ROOT, 'screenshots')
SHOTS = [
    ('lujiazui', (-250, 140, 250), (1700, 320, -150)),
    ('aerial', (2500, 2200, 3500), (300, 0, 0)),
    ('street', (-900, 60, 500), (-300, 80, 100)),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    errors = []
    stats = None
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader',
                                           '--ignore-gpu-blocklist'])
        page = browser.new_page(viewport={'width': 1600, 'height': 900})
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        for name, cam, look in SHOTS:
            url = '%s?cam=%s&look=%s' % (PAGE, ','.join(map(str, cam)), ','.join(map(str, look)))
            page.goto(url)
            page.wait_for_function('window.__ready === true', timeout=180000)
            page.wait_for_timeout(800)
            page.screenshot(path=os.path.join(OUT, name + '.png'))
        stats = page.evaluate('window.__stats')
        browser.close()
    with open(os.path.join(OUT, 'shots.json'), 'w', encoding='utf-8') as f:
        json.dump({'stats': stats, 'errors': errors,
                   'shots': [{'name': n, 'cam': c, 'look': l} for n, c, l in SHOTS]}, f, ensure_ascii=False)
    print('stats', stats)
    print('errors', errors)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
```

- [ ] **Step 4: 运行截图并重跑测试**

Run: `PYTHONPATH=/workspace/.pydeps python3 tools/shoot.py && PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: 三张截图生成；全部测试 PASS

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -q -m "test: add headless screenshot acceptance"
```

---

### Task 6: 目视检查与调参

**Files:**
- Modify: `src/viewer.js`、`src/city-geometry.js`、`tools/shoot.py`（按需）
- Create: `README.md`（数据来源与使用方法）

**Interfaces:**
- Consumes: Task 5 的三张截图
- Produces: 调整后的渲染参数与最终截图；README

- [ ] **Step 1: 逐张查看截图**

Run: 打开 `screenshots/lujiazui.png`、`aerial.png`、`street.png`
Expected: 能认出陆家嘴三件套（上海中心、环球金融中心、金茂大厦）、外滩和黄浦江；无破面、无闪烁、无缺失的墙面

- [ ] **Step 2: 按观察结果调整**

按看到的问题选择对应改动（只改必要项）：

```js
// 天际线过平：把 src/city-geometry.js 里的颜色渐变上限从 300 调低，例如
const t = Math.min(h / 200, 1);
```

```python
# 机位不理想：改 tools/shoot.py 里的 SHOTS，例如把陆家嘴机位抬高
('lujiazui', (-400, 260, 350), (1750, 300, -150)),
```

```python
# 天际线过平：在 tools/build_city.py 里给无标签的楼加邻域混合后再估算
def neighbour_boost(buildings, radius=300.0, factor=0.5, cap=120.0):
    """300 m 内有带高度标签的楼时，取其平均高度的 factor 倍作为下限（不超过 cap）。"""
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
    return out
# build_city() 里把 for b in src['buildings'] 换成 for b in neighbour_boost(src['buildings'])
```

- [ ] **Step 3: 重新打包、截图、跑测试**

Run: `npm run build && PYTHONPATH=/workspace/.pydeps python3 tools/shoot.py && PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v`
Expected: 全部测试 PASS，截图符合 Step 1 的标准

- [ ] **Step 4: 写 README**

```markdown
# 上海市中心城市模型

OSM 建筑轮廓拉伸成的低多边形城市模型，13,388 栋建筑 + 黄浦江水面，可自由飞行浏览。

## 使用
双击 `dist/index.html`。WASD 移动，Q/E 升降，Shift 加速，拖动鼠标转向。

## 重新生成
```bash
PYTHONPATH=/workspace/.pydeps python3 tools/extract_osm.py
PYTHONPATH=/workspace/.pydeps python3 tools/build_city.py
npm run build
```

## 数据来源
建筑与水域数据来自 OpenStreetMap（openstreetmap.fr 上海提取包，2026-12-03 快照），按 ODbL 许可使用。
```

- [ ] **Step 5: 提交**

```bash
git add -A && git commit -q -m "docs: add README and tune rendering"
```
