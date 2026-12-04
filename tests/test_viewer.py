import json
import os
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOT = os.path.join(ROOT, 'screenshots', 'lujiazui.png')
META = os.path.join(ROOT, 'screenshots', 'shots.json')


class ViewerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = dict(os.environ, PYTHONPATH='/workspace/.pydeps')
        cls.result = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'shoot.py')],
                                    capture_output=True, text=True, env=env)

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
