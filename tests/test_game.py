import os
import subprocess
import unittest

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'index.html') + '?manual=1'
ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']


class GameTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        subprocess.run(['npm', 'run', 'build'], cwd=ROOT, check=True, capture_output=True, text=True)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(args=ARGS)
        cls.page = cls.browser.new_page(viewport={'width': 1600, 'height': 900})
        cls.errors = []
        cls.page.on('console', lambda m: cls.errors.append(m.text) if m.type == 'error' else None)
        cls.page.on('pageerror', lambda e: cls.errors.append(str(e)))
        cls.page.goto(PAGE)
        cls.page.wait_for_function('window.__ready === true', timeout=180000)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        # classmethod 里 cls.assertEqual(...) 会把第一个实参当成 self，
        # 必然抛 AttributeError；用真实的 TestCase 实例执行同一条断言。
        unittest.TestCase('runTest').assertEqual(cls.errors, [], 'console errors')

    def spawn(self):
        return self.page.evaluate('window.__game.spawn')

    def test_city_stats(self):
        stats = self.page.evaluate('window.__game.stats')
        self.assertEqual(stats['buildings'], 13388)
        self.assertGreater(stats['waterTriangles'], 0)

    def test_spawn_on_roof(self):
        s = self.page.evaluate('window.__game.snapshot()')
        self.assertTrue(120 <= s['pos'][1] <= 220, s['pos'])

    def test_hud_shows_speed(self):
        self.page.evaluate('window.__game.advance(0.5, { dir: [1, 0, 0] })')
        self.assertIn('速度', self.page.inner_text('#hud'))

    def test_run_moves_player(self):
        sp = self.spawn()
        self.page.evaluate('window.__game.teleport(%f, %f, %f)' % tuple(sp))
        before = self.page.evaluate('window.__game.snapshot().pos')
        after = self.page.evaluate('window.__game.advance(1.0, { dir: [1, 0, 0] }).pos')
        self.assertGreater(after[0] - before[0], 8)
