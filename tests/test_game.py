import math
import os
import subprocess
import unittest

from playwright.sync_api import sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = 'file://' + os.path.join(ROOT, 'dist', 'index.html') + '?manual=1'
# 真实循环页面：不带 ?manual=1，走 input.read → cam.look → refreshCandidate → 子步循环那条路径
REAL_PAGE = 'file://' + os.path.join(ROOT, 'dist', 'index.html')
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

class RealLoopTest(unittest.TestCase):
    """真实循环路径的浏览器测试。

    GameTest 加载的是 ?manual=1 的页面：每次调用 window.__game.advance() 推进一次，
    每帧只有一个锚点、没有 DOM 输入、没有 pendingJump 锁存——跟玩家真正跑的
    src/game.js 里 if (!manual) 那一整条路径不是一回事，之前的测试一条都没覆盖它。
    这里加载不带 ?manual=1 的页面，用真实的 DOM 事件驱动。
    """

    @classmethod
    def setUpClass(cls):
        subprocess.run(['npm', 'run', 'build'], cwd=ROOT, check=True, capture_output=True, text=True)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(args=ARGS)
        cls.page = cls.browser.new_page(viewport={'width': 1600, 'height': 900})
        cls.errors = []
        cls.page.on('console', lambda m: cls.errors.append(m.text) if m.type == 'error' else None)
        cls.page.on('pageerror', lambda e: cls.errors.append(str(e)))
        cls.page.goto(REAL_PAGE)
        cls.page.wait_for_function('window.__ready === true', timeout=180000)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        unittest.TestCase('runTest').assertEqual(cls.errors, [], 'console errors')

    def snapshot(self):
        return self.page.evaluate('window.__game.snapshot()')

    def start_sampler(self):
        """在页面里逐帧记录角色状态。

        page.wait_for_function 的轮询会滞后好几帧（本沙盒里一帧约 0.6 s），
        瞬时状态（比如蹬丝跳起把角色顶起来的那一下）会被整个错过。
        这里自己在页面里每帧采样一次，断言对着采样序列做，滞后就不影响结果。
        """
        self.page.evaluate(
            """() => {
                window.__samples = [];
                let f = 0;
                const tick = () => {
                    f++;
                    const s = window.__game.snapshot();
                    window.__samples.push([f, s.pos[1], s.vel[1], s.grounded, s.rope]);
                    if (window.__samples.length > 600) window.__samples.shift();
                    requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            }""")

    def last_frame_no(self):
        return self.page.evaluate(
            'window.__samples.length ? window.__samples[window.__samples.length - 1][0] : 0'
        )

    def samples_since(self, frame_no):
        """帧号大于 frame_no 的采样（按帧号过滤，数组被截断也不受影响）。"""
        return [s for s in self.page.evaluate('window.__samples') if s[0] > frame_no]

    def wait_frames(self, n=2):
        """等 n 个真实循环帧。

        游戏的 rAF 回调在每帧末尾重新注册，本回调排在它后面，
        所以 resolve 时至少已经跑过 n 个游戏帧（不用固定 sleep 等帧）。
        """
        self.page.evaluate(
            """(n) => new Promise((resolve) => {
                let i = 0;
                const tick = () => { if (++i >= n) resolve(i); else requestAnimationFrame(tick); };
                requestAnimationFrame(tick);
            })""",
            n)

    def test_real_loop_dom_input(self):
        page = self.page
        # 遮罩盖住画面时 canvas 收不到 mousedown；挂点标记会挡住画布上的点击
        page.evaluate("document.getElementById('overlay').style.display = 'none'")
        page.evaluate("document.getElementById('anchor').style.pointerEvents = 'none'")
        self.start_sampler()

        # (a) W：真实循环里角色按相机朝向跑起来
        before = self.snapshot()['pos']
        page.keyboard.down('KeyW')
        try:
            page.wait_for_function(
                """(p) => {
                    const q = window.__game.snapshot().pos;
                    return Math.hypot(q[0] - p[0], q[2] - p[2]) > 1.0;
                }""",
                arg=before,
                timeout=60000,
            )
        finally:
            page.keyboard.up('KeyW')
        moved = self.snapshot()['pos']
        self.assertGreater(math.hypot(moved[0] - before[0], moved[2] - before[2]), 1.0)

        # 回到出生楼顶：让后面的出丝与蹬丝跳起在楼顶发生，起点状态是确定的
        spawn = self.page.evaluate('window.__game.spawn')
        page.evaluate('window.__game.teleport(%f, %f, %f)' % tuple(spawn))
        self.wait_frames(1)

        # (b) 按住鼠标左键：出丝
        page.mouse.move(800, 450)
        page.mouse.down()
        page.wait_for_function('window.__game.snapshot().rope === true', timeout=60000)
        self.assertTrue(self.snapshot()['rope'], 'rope must attach while the left button is held')

        # (c) 空格：蹬丝跳起，丝断了之后按住左键也不该再接回来
        self.assertTrue(self.snapshot()['rope'], 'rope must still be attached before the kick')
        y0 = self.snapshot()['pos'][1]
        n0 = self.last_frame_no()
        page.keyboard.press('Space')
        try:
            page.wait_for_function('window.__game.snapshot().rope === false', timeout=30000)
        except PlaywrightTimeoutError:
            self.fail('Space did not cut the rope: it is still attached (rope re-attach bug)')
        # 蹬丝跳起的 +8 m/s 要留下来：角色被顶上去（逐帧采样看，轮询会错过瞬时状态）
        page.wait_for_function(
            """([y0, n0]) => {
                for (const s of window.__samples) {
                    if (s[0] > n0 && s[1] > y0 + 0.5) return true;
                }
                return false;
            }""",
            arg=[y0, n0],
            timeout=30000,
        )
        # 断丝之后按住左键也不该再接上：断丝那一帧之后每一帧都没有丝
        samples = self.samples_since(n0)
        cut = [i for i, s in enumerate(samples) if not s[4]]
        self.assertTrue(cut, 'the rope must be cut by Space')
        after = samples[cut[0]:]
        self.assertTrue(
            all(not s[4] for s in after),
            'the rope must stay cut while the left button is held',
        )
        self.assertGreater(
            max(s[1] for s in after), y0 + 0.5, 'the kick must add upward speed'
        )

        # (d) 松开左键再按住：丝重新接上
        page.mouse.up()
        self.wait_frames(3)
        page.mouse.down()
        page.wait_for_function('window.__game.snapshot().rope === true', timeout=60000)
        self.assertTrue(self.snapshot()['rope'], 'rope must attach again after a new press')
        page.mouse.up()

