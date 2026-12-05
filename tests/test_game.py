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

    def setUp(self):
        # 每个测试前把角色放回出生点。unittest 按方法名字母序跑，
        # 摆荡类测试会把角色传到黄浦江上空，不复位的话排在其后的
        # test_spawn_on_roof 读到的是荡到一半的位置而不是出生点。
        sp = self.spawn()
        self.page.evaluate('window.__game.teleport(%f, %f, %f)' % tuple(sp))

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

    def test_scripted_swing(self):
        self.page.evaluate('window.__game.teleport(1200, 80, 200)')  # 黄浦江上空，200 m 内没有楼
        a = self.page.evaluate('window.__game.advance(0.05, { swing: true, dir: [-1, 0, 0] })')
        self.assertTrue(a['rope'])
        self.assertEqual(a['ropeKind'], 'sky')
        b = self.page.evaluate('window.__game.advance(2.2, { swing: true, dir: [-1, 0, 0] })')
        self.assertTrue(b['rope'])
        self.assertLess(b['pos'][0], 1180)
        self.assertGreater(b['pos'][1], 60)
        c = self.page.evaluate('window.__game.advance(0.1, { swing: false })')
        self.assertFalse(c['rope'])

    def test_model_rope_shadow(self):
        # 起点高度 50 m：设计 §7.2 规定影子离地 60 m 处消失，
        # 80 m 起步荡 1.2 s 后离地约 73 m，影子必然不可见，这条断言无法成立。
        self.page.evaluate('window.__game.teleport(1200, 50, 200)')
        self.page.evaluate('window.__game.advance(1.2, { swing: true, dir: [-1, 0, 0] })')
        d = self.page.evaluate('window.__game.debug()')
        self.assertTrue(d['model'])
        self.assertTrue(d['rope'])
        self.assertTrue(d['shadow'])
        self.assertGreater(d['ropeDist'], 20)

    def test_screenshots(self):
        from PIL import Image
        out = os.path.join(ROOT, 'screenshots')
        os.makedirs(out, exist_ok=True)
        sp = self.spawn()
        self.page.evaluate('window.__game.teleport(%f, %f, %f)' % tuple(sp))
        self.page.evaluate('window.__game.advance(0.1, {})')
        self.page.screenshot(path=os.path.join(out, 'swing_start.png'))
        self.page.evaluate('window.__game.teleport(1200, 80, 200)')
        self.page.evaluate('window.__game.advance(1.2, { swing: true, dir: [-1, 0, 0] })')
        self.page.screenshot(path=os.path.join(out, 'swing_mid.png'))
        for name in ('swing_start.png', 'swing_mid.png'):
            img = Image.open(os.path.join(out, name)).convert('L')
            lo, hi = img.getextrema()
            self.assertGreater(hi - lo, 40)
