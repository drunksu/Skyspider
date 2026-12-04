import json
import os
import sys
import unittest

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
