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
