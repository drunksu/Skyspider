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
        pos = self.page.evaluate('window.__game.snapshot().pos')
        self.assertTrue(d['model'])
        self.assertTrue(d['rope'])
        self.assertTrue(d['shadow'])
        self.assertGreater(d['ropeDist'], 20)
        # 丝线系在手部（设计 §2）：丝线的起点必须就是模型举起那只手的尖端。
        gap = max(abs(a - b) for a, b in zip(d['hand'], d['ropeStart']))
        self.assertLess(gap, 1e-6, d)
        # 那只手确实举起来了：手尖在脚底之上（垂着手时只有 0.26 m）。
        self.assertGreater(d['hand'][1] - pos[1], 1.0, d)
        # 反向验证：debug().model 不是常量。把模型挪离角色，这个标志必须变成假。
        self.page.evaluate('window.__game.model.group.position.x += 5')
        self.assertFalse(self.page.evaluate('window.__game.debug().model'))
        self.page.evaluate('window.__game.model.group.position.x -= 5')
        self.assertTrue(self.page.evaluate('window.__game.debug().model'))

    def test_screenshots(self):
        from PIL import Image
        import numpy as np
        out = os.path.join(ROOT, 'screenshots')
        os.makedirs(out, exist_ok=True)
        sp = self.spawn()
        self.page.evaluate('window.__game.teleport(%f, %f, %f)' % tuple(sp))
        self.page.evaluate('window.__game.advance(0.1, {})')
        # 截图前关掉开始遮罩：它盖住整个画面（压暗 55%），提示文字正好压在角色头上。
        self.page.evaluate("document.getElementById('overlay').style.display='none'")
        self.page.screenshot(path=os.path.join(out, 'swing_start.png'))
        self.page.evaluate('window.__game.teleport(1200, 80, 200)')
        self.page.evaluate('window.__game.advance(1.2, { swing: true, dir: [-1, 0, 0] })')
        self.page.screenshot(path=os.path.join(out, 'swing_mid.png'))
        for name in ('swing_start.png', 'swing_mid.png'):
            path = os.path.join(out, name)
            img = Image.open(path).convert('L')
            lo, hi = img.getextrema()
            self.assertGreater(hi - lo, 40)
            # 角色真的画在画面上：躯干的青绿（0x1f8a8f）与围巾的橙色（0xff8a3d）
            # 各有足够多的像素。灯光会压暗这两个颜色，所以按比例放宽。
            rgb = np.asarray(Image.open(path).convert('RGB')).astype(int)
            r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
            teal = (r < 30) & (g > r + 30) & (b > r + 30) & (abs(b - g) < 15)
            orange = (r > b + 25) & (r > 80) & (g < r * 0.75) & (b < r * 0.55)
            self.assertGreater(int(teal.sum()), 200, name)
            self.assertGreater(int(orange.sum()), 50, name)
