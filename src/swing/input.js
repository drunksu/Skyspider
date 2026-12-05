/** 键盘鼠标输入。read(dt, cfg) 每帧调用一次，返回移动、按键与视角增量。 */
export function createInput(dom) {
  const keys = new Set();
  const st = { swing: false, reel: false, jumpQueued: false, respawnQueued: false, dx: 0, dy: 0 };

  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space') st.jumpQueued = true;
    if (e.code === 'KeyR') st.respawnQueued = true;
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    st.swing = false;
    st.reel = false;
  });

  dom.addEventListener('mousedown', (e) => {
    if (e.button === 0) st.swing = true;
    if (e.button === 2) st.reel = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) st.swing = false;
    if (e.button === 2) st.reel = false;
  });
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === dom) {
      st.dx += e.movementX;
      st.dy += e.movementY;
    }
  });

  return {
    read(dt, cfg) {
      const k = (c) => (keys.has(c) ? 1 : 0);
      const out = {
        moveX: k('KeyD') - k('KeyA'),
        moveZ: k('KeyW') - k('KeyS'),
        swing: st.swing,
        reel: st.reel || !!k('ShiftLeft') || !!k('ShiftRight'),
        jump: st.jumpQueued,
        respawn: st.respawnQueued,
        dyaw: -st.dx * cfg.mouseSens + (k('ArrowRight') - k('ArrowLeft')) * cfg.keyTurnRate * dt,
        dpitch: -st.dy * cfg.mouseSens + (k('ArrowUp') - k('ArrowDown')) * cfg.keyTurnRate * dt
      };
      st.jumpQueued = false;
      st.respawnQueued = false;
      st.dx = 0;
      st.dy = 0;
      return out;
    }
  };
}
