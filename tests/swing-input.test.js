import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/swing/config.js';
import { createInput } from '../src/swing/input.js';
import { createChaseCamera } from '../src/swing/camera.js';

// 假的 window / document / canvas：用 addEventListener 收集回调，测试里手动派发。
function fakeTarget() {
  const handlers = new Map();
  return {
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(fn);
    },
    fire(type, event) {
      for (const fn of handlers.get(type) || []) fn(event);
    }
  };
}

/** 把假的 window / document 装到全局上，跑完再还原。 */
function withFakeDom(fn) {
  const win = fakeTarget();
  const doc = fakeTarget();
  const dom = fakeTarget();
  doc.pointerLockElement = null;
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = win;
  globalThis.document = doc;
  try {
    return fn({ win, doc, dom, input: createInput(dom) });
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
}

const DT = 1 / 60;
const keyEvent = (code) => ({ code, repeat: false, preventDefault() {} });

test('相机：yaw 增大向左（aim.x 变负），yaw 减小向右（aim.x 变正）', () => {
  // 不调用 update()，所以 camera 与 world 都可以是 null
  const cam = createChaseCamera(null, null, CONFIG);
  cam.setAim(0, 0);
  cam.look(0.1, 0);
  assert.ok(cam.aim[0] < 0, 'yaw 增大应向左，aim.x=' + cam.aim[0]);
  cam.setAim(0, 0);
  cam.look(-0.1, 0);
  assert.ok(cam.aim[0] > 0, 'yaw 减小应向右，aim.x=' + cam.aim[0]);
});

test('方向键：ArrowRight 向右转（dyaw < 0），ArrowLeft 向左转（dyaw > 0）', () => {
  withFakeDom(({ win, input }) => {
    win.fire('keydown', keyEvent('ArrowRight'));
    const right = input.read(DT, CONFIG);
    assert.ok(right.dyaw < 0, 'ArrowRight 应让 yaw 减小（向右），dyaw=' + right.dyaw);
    win.fire('keyup', keyEvent('ArrowRight'));

    win.fire('keydown', keyEvent('ArrowLeft'));
    const left = input.read(DT, CONFIG);
    assert.ok(left.dyaw > 0, 'ArrowLeft 应让 yaw 增大（向左），dyaw=' + left.dyaw);
    win.fire('keyup', keyEvent('ArrowLeft'));
  });
});

test('方向键与鼠标方向一致：鼠标右移也是 dyaw < 0', () => {
  withFakeDom(({ win, doc, dom, input }) => {
    doc.pointerLockElement = dom;
    win.fire('mousemove', { movementX: 10, movementY: 0 });
    const m = input.read(DT, CONFIG);
    assert.ok(m.dyaw < 0, '鼠标右移应让 yaw 减小（向右），dyaw=' + m.dyaw);
  });
});

test('俯仰：ArrowUp 抬头（dpitch > 0），ArrowDown 低头（dpitch < 0）', () => {
  withFakeDom(({ win, input }) => {
    win.fire('keydown', keyEvent('ArrowUp'));
    assert.ok(input.read(DT, CONFIG).dpitch > 0, 'ArrowUp 应抬头');
    win.fire('keyup', keyEvent('ArrowUp'));

    win.fire('keydown', keyEvent('ArrowDown'));
    assert.ok(input.read(DT, CONFIG).dpitch < 0, 'ArrowDown 应低头');
    win.fire('keyup', keyEvent('ArrowDown'));
  });
});

test('跳跃键：read() 读后即清，主循环靠这个锁存按下状态', () => {
  withFakeDom(({ win, input }) => {
    win.fire('keydown', keyEvent('Space'));
    assert.equal(input.read(DT, CONFIG).jump, true, '按下后第一次 read 应读到 jump');
    assert.equal(input.read(DT, CONFIG).jump, false, '读过一次就清掉');
  });
});
