# 蛛丝（荡丝）设计（第二阶段）

日期：2026-12-04
状态：已确认（用户确认“通过，继续写设计文档”）。
范围：只做荡丝本体；收集物与打卡点留到下一阶段。

## 1. 目标与范围

- **目标**：在城市模型里做出可玩的荡丝：角色能在地面和楼顶跑跳，出丝挂住楼体，摆荡、收丝、松手、落地，第三人称相机跟随。
- **不做**：收集物、打卡点、音效、手柄、触屏、蹬墙跑、丝线缠绕楼角、收丝到楼顶的自动翻越。
- **入口**：`dist/index.html` 改为游戏页面（双击即玩）；自由飞行查看器移到 `dist/viewer.html`，`tools/shoot.py` 指向新页面。`dist/city.js` 不变。
- **出生点**：陆家嘴楼顶。取离 (x = 1700, north = 80) 最近、楼高在 120–220 m 的楼（数据里是 #2309，高 197.7 m）；站位取轮廓重心，重心不在轮廓内时取第一个顶点朝重心方向 1 m 处的点。找不到符合条件的楼时落在 (1500, north 0) 的地面。

## 2. 坐标与约定

- 沿用第一阶段：three.js 中 x = 东，y = 上，z = −北；`city.buildings[k] = [h, x0, n0, x1, n1, …]`。
- 游戏逻辑统一用 three.js 坐标；楼轮廓在加载时转成 (x, z) 存进碰撞世界。
- `player.pos` 是脚底位置；丝线系在手部，`hand = pos + (0, handHeight, 0)`。
- 物理固定步长 `dt = 1/120 s`，每帧最多 10 步；超过就丢弃累积时间，低帧率时游戏变慢而不是失控。

## 3. 操控

| 输入 | 作用 |
|---|---|
| 鼠标移动 | 转视角。点击画面锁定鼠标，Esc 释放；方向键也能转视角 |
| W/A/S/D | 地面和楼顶跑动；空中微调；摆荡时沿切线加力 |
| 空格 | 地面起跳；挂着丝时是“蹬丝跳起”：断丝并加向上的速度 |
| 鼠标左键（按住） | 出丝并摆荡；松开即放手 |
| 鼠标右键或 Shift（按住） | 收丝：缩短丝长，拉向挂点 |
| R | 回到出生点 |

移动方向以相机水平朝向为准：W 向前，A/D 左右，S 向后。

## 4. 物理

### 4.1 参数（`src/swing/config.js`）

| 参数 | 值 | 含义 |
|---|---|---|
| radius / height / handHeight | 0.5 / 1.8 / 1.5 m | 胶囊体半径、总高（只用于角色模型与相机）、手部高度 |
| stepUp | 0.7 m | 脚离楼顶不足此值时直接跨上楼顶 |
| gravity | 26 m/s² | 重力 |
| maxSpeed | 60 m/s | 速度上限 |
| airDrag | 0.02 /s | 空气阻力 |
| runSpeed / groundAccel / groundDecel | 11 m/s / 70 m/s² / 40 m/s² | 地面跑速、加速度、松开方向键后的减速度 |
| airAccel / airSpeedLimit | 12 m/s² / 14 m/s | 空中加力，以及靠加力能获得的速度上限 |
| jumpSpeed | 10 m/s | 起跳速度（约 1.9 m 高） |
| coyoteTime / jumpBuffer | 0.12 s / 0.12 s | 离地后仍可起跳的时间；提前按跳的缓冲 |
| ropeMinLen / ropeMaxLen | 6 m / 140 m | 丝长范围 |
| swingAccel | 5 m/s² | 摆荡时方向键的切线加速度 |
| clearance | 2.5 m | 摆到最低点时脚离地的余量（初值 2.0，机器人调参后为 2.5） |
| autoReelRate / autoReelMin / autoReelMax | 8 /s / 6 / 50 m/s | 自动收丝速率 = clamp((L − 目标) × rate, min, max)（autoReelMax 初值 28，机器人调参后为 50） |
| reelSpeed | 18 m/s | 手动收丝速度 |
| releaseBoost / releaseUp | 1.12 / 4 m/s | 松手时的速度倍率与额外向上速度 |
| jumpOffUp | 8 m/s | 蹬丝跳起的额外向上速度 |

### 4.2 单步推进（`stepPlayer(state, input, world, cfg, dt)`）

1. 水平输入方向 `dir`（相机水平朝向下的单位向量，无输入时为零向量）。
2. 地面：水平速度朝 `dir × runSpeed` 加速；无输入时按 groundDecel 减到 0。缓冲内有跳跃键且（在地面或土狼时间内）时 `vy = jumpSpeed`。
3. 空中：水平速度在 `dir` 方向的分量小于 airSpeedLimit 时，`v += dir × airAccel × dt`。
4. `vy −= gravity × dt`；`v ×= (1 − airDrag × dt)`；`|v|` 限制在 maxSpeed 内。
5. 丝线（见 4.3）。
6. `pos += v × dt`。
7. 丝线约束（见 4.3）。
8. 碰撞（见第 6 节），得到 `grounded`。
9. 本步从空中变为 `grounded`（落地或上顶）且挂着丝：断丝。
10. 脚底不高于水面且落在水域内：断丝，回到 `lastSafe`，速度清零。

### 4.3 丝线

丝线只能拉不能推。

- **出丝**：按住左键且当前没有丝时，每帧用当前挂点尝试出丝；没有挂点就保持无丝。丝长 `L = |hand − anchor|`，夹在 [ropeMinLen, ropeMaxLen] 内。
- **自动收丝**（保证不砸地）：目标 `Ltarget = max(ropeMinLen, anchor.y − (clearance + handHeight))`。`L > Ltarget` 时按自动收丝速率缩短。自动收丝只改位置，不注入速度。
- **手动收丝**：`L = max(ropeMinLen, L − reelSpeed × dt)`；期间不做自动收丝。
- **摆荡加力**：丝线绷紧（`dist ≥ L − 0.01`）且有方向输入时，`v += tangent(dir) × swingAccel × dt`，`tangent(dir)` 是 `dir` 去掉径向分量后的单位向量。
- **约束**（位置积分之后）：
  - 记积分前手部的径向方向 `n0`，积分后手部到挂点的方向 `n1` 与距离 `dist`。`dist < L − 1e-6` 视为松弛，不做约束。
  - 在 `n0` 上分解速度：`vr0 = v · n0`，切向部分 `vt = v − vr0 × n0`。径向速度改成 `vrNew`：手动收丝时 `min(vr0, −reelSpeed)`，否则 `min(vr0, 0)`（只去外向，不去内向）。
  - 位置：`rad = L + min(vrNew, 0) × dt`（手动收丝时 `rad = L`），`hand = anchor + n1 × rad`。
  - 速度：把 `vt` 投到 `n1` 的切平面并保持模长，再加 `vrNew × n1`。
  - 说明：直接“投影回球面并去掉径向速度”每步会损失能量，单摆 5 个来回漂移超过 10%；上面的做法保持切向速度大小，等价于角度坐标下的辛欧拉，能量波动约 1%。
- **松手**（左键松开）：断丝，`v ×= releaseBoost`，`vy += releaseUp`。
- **蹬丝跳起**（挂着丝时按空格）：断丝，`vy += jumpOffUp`，不乘 releaseBoost。

## 5. 挂点

每帧调用一次 `findAnchor(world, hand, aim, vel)`，`aim` 是相机视线方向（单位向量）。返回 `{ point, kind, id }`，`kind` 取 `aim`、`edge`、`sky`；前两步都没有时返回 `sky`，所以总能挂上。HUD 在挂点的屏幕投影处画一个标记，已挂着丝时不显示。

参数（也在 `config.js` 里）：

| 参数 | 初值 | 含义 |
|---|---|---|
| aimRange | 140 m | 准星直射的最大距离 |
| searchRadius | 120 m | 楼顶边缘辅助的搜索半径 |
| minRise | 4 m | 挂点至少高出手部多少 |
| minAnchorY | 9 m | 楼顶边缘候选的最低楼高 |
| minDist / maxDist | 10 m / 130 m | 楼顶边缘候选的距离范围 |
| coneHalfAngle | 50° | 候选与视线水平方向的最大夹角 |
| prefDistMin / prefDistMax | 25 m / 80 m | 距离惩罚为零的区间 |
| prefRiseMin / prefRiseMax | 12 m / 60 m | 高度惩罚为零的区间 |
| skyAhead / skyUp | 28 m / 42 m | 空中挂点相对手部的前方距离与高度 |
| skyMinClear | 20 m | 空中挂点抬高后，`point.y − (clearance + handHeight)` 的下限 |
| skyMaxRaise | 60 m | 空中挂点最多再抬高多少 |

1. **准星直射（aim）**：从 `hand` 沿 `aim` 以 2 m 步进到 140 m，命中的第一栋楼取二分细化后的表面点。要求 `point.y − hand.y ≥ 4 m` 且距离 ≥ 10 m。
2. **楼顶边缘辅助（edge）**：取半径 120 m 内的楼，对每栋 `h ≥ 9 m` 的楼的每个轮廓顶点 `(x, h, z)` 算候选。
   - 条件：高出手 ≥ 4 m；距离在 10–130 m；与 `aim` 的水平夹角 ≤ 50°。水平距离不足 2 m（几乎正上方）的候选只在 `aim.y > 0.3` 时保留。
   - 打分（越小越好）：`夹角 / 50° + 0.5 × 距离惩罚 + 0.5 × 高度惩罚`。
     - 距离惩罚：25–80 m 为 0；不足 25 m 时 `(25 − d) / 25`；超过 80 m 时 `(d − 80) / (130 − 80)`。
     - 高度惩罚：高出 12–60 m 为 0；不足 12 m 时 `(12 − r) / 12`；超过 60 m 时 `(r − 60) / (100 − 60)`，封顶 1。
     - 水平速度 > 8 m/s 且候选在运动方向后方：加 0.5。
   - 按分数排序，对前 8 个用 `segmentClear` 检查中间没有楼挡住，取第一个通的。步长用 1 m（比 `segmentClear` 的默认 2 m 细），否则擦过楼角不到 2 m 的丝线会被漏判为“通”。
3. **空中兜底（sky）**：前两步都没有时使用。
   - `f`：视线水平方向；水平速度 > 5 m/s 时取视线水平方向与速度水平方向的平均并归一化，两者相反时取视线方向。
   - `point = hand + f × 28 m + up × 42 m`。
   - 若 `point.y − (clearance + handHeight) < 20 m`，抬高 `point.y` 直到满足，最多再抬 60 m。

## 6. 碰撞

### 6.1 碰撞世界（`buildWorld(city)`）

- 每栋楼：高度 `h`、轮廓 `(x, z)` 开放环、外接矩形。
- 均匀网格：格宽 40 m，覆盖数据范围外扩 200 m；每格存外接矩形与该格相交的楼编号。
- 水域：外环与孔转成 (x, z)，带外接矩形；水面高度 1.0 m。

### 6.2 角色与楼体（`resolve(world, pos, vel, cfg)`）

对角色圆覆盖到的格子里每栋楼依次处理：

- 脚底高于楼顶，或外接矩形（外扩 radius）不含圆心：跳过。
- 算出圆心到轮廓边界的最近点，以及圆心是否在轮廓内。
- **上顶**：脚底在 `[h − stepUp, h]` 内，且圆心在轮廓内或离边界 ≤ radius。
  - 圆心在轮廓内：`pos.y = h`，`vy = max(vy, 0)`，`grounded = true`。
  - 圆心在轮廓外，且速度指向楼内（`vel · (圆心 − 最近点) < 0`）：把圆心从最近点朝该楼轮廓重心方向推入 0.15 m，`pos.y = h`，`vy = 0`，`grounded = true`（跨上楼顶）。向外走时不跨，避免从楼顶边缘走下来又被拉回去。
- **撞墙**：脚底低于 `h − stepUp`，且圆心在轮廓内或离边界 < radius。推出方向 `n`：圆心在轮廓外时取“最近点 → 圆心”，圆心在轮廓内时取“圆心 → 最近点”；把圆心移到最近点沿 `n` 外 radius 处。去掉速度在 `n` 上的负分量（`v −= min(0, v · n) × n`），保留贴墙滑动。
- **地面**：`pos.y ≤ 0` 时 `pos.y = 0`，`vy = max(vy, 0)`，`grounded = true`。

`grounded` 每步重新计算：有支撑为真，否则为假。

### 6.3 水面与复位

- `inWater(x, z)`：先过水域外接矩形，再判断点在外环内且不在孔内。
- 落水：回到 `lastSafe`（最近一次在地面或楼顶站稳的位置，每 0.5 s 记录一次，落水时不记录），断丝，速度清零。
- R：回到出生点，断丝，速度清零。

### 6.4 其他查询

- `castRay(world, o, d, maxDist)`：2 m 步进加 8 次二分，返回命中点与楼编号。
- `segmentClear(world, a, b, step = 2)`：按 `step` 步进（默认 2 m），任一采样点在楼内即不通；离终点 1.5 m 内的采样点不计。
- `surfaceBelow(world, x, z, y)`：正下方最高的表面（楼顶或地面），用于脚下影子。

## 7. 相机与画面

### 7.1 相机（`src/swing/camera.js`）

- 第三人称追尾。鼠标改 `yaw` 与 `pitch`（灵敏度 0.0022 rad/px，pitch 限制在 −1.2 到 1.3 rad）；方向键每秒转 1.8 rad。
- 目标点 `target = pos + (0, 1.6, 0)`，指数平滑，速率 20/s。
- 相机在 target 后方 `dist = 7 + 4 × clamp(speed / 40, 0, 1)` 米，视线方向即 `aim`。
- 遮挡：从 target 朝相机位置每 0.5 m 采样，遇到楼体或地面（y < 0.4）就把相机放在前一个采样点，至少 1.0 m。
- 视野 `fov = 62° + 14° × clamp(speed / 50, 0, 1)`，平滑速率 6/s。

### 7.2 角色、丝线、影子

- 角色：长方体拼成的低多边形小人（躯干、头、双臂、双腿），青绿色身体、橙色围巾，不使用蜘蛛侠元素。
- 姿态：跑动（四肢按行进距离摆动）、腾空（双臂上扬）、摆荡（朝挂点的手臂上举，身体朝速度方向倾斜）。
- 朝向：水平速度 > 1 m/s 时朝水平速度方向，平滑转向。
- 丝线：`Line2` 白线 3 px，加一条 6 px 深色描边线，16 个采样点。绷紧时为直线；松弛时中段下垂，下垂量 = clamp(slack × 0.6, 0, 0.3 × L)。起点是模型举起那只手的尖端（模型手尖约 1.48 m；物理手部在 `handHeight = 1.5 m`，两者不要求重合）。
- 挂点处一个小亮球，半径 0.25 m。
- 脚下影子：半径 0.6 m 的深色圆片，贴在 `surfaceBelow` 的表面上，离地越高越淡，60 m 处消失。

### 7.3 界面

- 左上：速度（km/h）、脚底高度（m）。
- 底部：操作提示。
- 屏幕中央：准星；挂点标记为空心圆。
- 开始遮罩：“点击画面开始”，点击后锁定鼠标并隐藏。

## 8. 代码结构

```
src/
  city-geometry.js          现有：城市与水面网格
  scene.js                  渲染器、灯光、雾、地面、城市、水面（查看器与游戏共用）
  viewer.js / viewer.html   自由飞行查看器
  index.html                游戏页面
  game.js                   主循环与装配
  swing/
    config.js               全部可调参数
    math.js                 数组向量小工具
    collision.js            buildWorld / resolve / castRay / segmentClear / surfaceBelow / inWater
    anchor.js               findAnchor
    physics.js              createPlayer / stepPlayer / attach / release / jumpOff / respawn
    input.js                键鼠与指针锁定
    camera.js               追尾相机
    player-model.js         角色网格与姿态
    rope.js                 丝线与挂点标记
    hud.js                  界面
tests/
  helpers/load-city.js      在 Node 里加载 dist/city.js
  swing-*.test.js           纯逻辑单元测试
  test_game.py              无头浏览器验收
tools/
  shoot.py                  查看器截图（改指向 viewer.html）
  swing_bot.mjs             机器人路线与指标
```

- 纯逻辑模块（`config`、`math`、`collision`、`anchor`、`physics`）不依赖 Three.js 和 DOM，只用数组与普通对象，可在 Node 里直接测试。
- `game.js` 暴露 `window.__game = { player, world, cfg, advance(seconds, input), setAim(yaw, pitch), teleport(x, y, z) }` 和 `window.__ready`，供无头测试脚本化。

## 9. 测试与验收

### 9.1 单元测试（Node，`npm test`）

- 碰撞：点在楼内判断；60 m/s 正撞 10 m 厚的楼不穿模；楼顶站立与从边缘走下；跨上楼顶；`castRay` 命中墙面与屋顶；`segmentClear` 被楼挡住。
- 挂点：三种来源各自命中；高出不足 4 m 的候选被拒；被楼挡住的候选被跳过；孤立位置得到 `sky`。
- 物理：无输入单摆 5 个来回能量波动 < 2%（关掉空气阻力）；地面起荡自动收丝后最低脚高 ≥ 1.5 m；松手加速；地面跑速与跳跃高度；落地断丝；落水复位。

### 9.2 机器人路线（`tools/swing_bot.mjs`）

纯 Node 跑物理，无渲染。

- 路线 A（高楼区与跨江）：陆家嘴出生点 → 外滩 (1150, north −250) → 人民广场 (0, 0) → 陆家嘴出生点。
- 路线 B（低矮街区）：地面起点 (−2600, north −1200)，250 m 内没有 ≥ 40 m 的楼 → 向东到 (−1600, north −1200)。
- 策略：视线朝下一个路点，仰角 15°；按住 W；无丝时按左键；挂着丝、已过最低点且速度向上时松手；3 秒内位移不足 2 m 记一次“卡住”并起跳。
- 输出：平均速度、最低脚高、触地次数、卡住次数、三类挂点占比。
- 目标：两条路线平均速度 ≥ 18 m/s，最低脚高 ≥ 1.5 m，卡住 0 次。三类挂点占比照常输出作参考，不设硬指标：路线 A 第一段第 263 m 就进入黄浦江，前 600 m 有 337 m 在江面上，且出生点（197.7 m）高于周边楼顶，实测真实挂点占比恒为 0（约 150 组参数）；“真实楼体优先”由 `tests/swing-anchor.test.js` 的单元测试保证。

### 9.3 无头浏览器（`tests/test_game.py`）

- `dist/index.html` 加载无控制台报错，`window.__ready` 为真，HUD 存在。
- 用 `window.__game` 脚本化：出丝 → 摆荡约 2 s → 松手；断言位置变化超过 20 m，且状态从有丝变为无丝；截图存到 `screenshots/swing_*.png`。

### 9.4 验收标准

1. 双击 `dist/index.html` 即可玩：跑、跳、出丝、摆荡、收丝、落地。
2. 机器人指标达到 9.2 的目标。
3. 不穿楼、不卡死。
4. 无头浏览器无报错，截图里能看到角色、丝线和城市。
5. `dist/city.js` 不变，仍小于 5 MB。

## 10. 风险与对策

- **没法亲手试手感**（沙箱无显卡）：以机器人指标和截图为准；交付后由用户试玩，按反馈调 `config.js`。
- **手感参数互相耦合**：参数集中在 `config.js`，机器人脚本可重复跑，改参数后回归。
- **已知手感问题**：玩家可能挂在空中兜底挂点正下方静止不动（摆荡能量耗尽后，自动收丝只改位置、不注入速度）；机器人指标对 `clearance` / `autoReelMax` 很敏感，`clearance 2.5`、`autoReelMax 50` 之外的邻近值会翻车。暂不改物理；交付后按试玩反馈调 `config.js` 并重跑 `node tools/swing_bot.mjs` 回归。
- **丝线穿楼角**：只影响观感，不做缠绕。
- **指针锁定在 file:// 下不可用**：方向键转视角作为后备；锁定被拒绝（promise reject、同步抛错或 `pointerlockerror` 事件）时隐藏开始遮罩，并在每次点击画面时重试锁定，保证鼠标左键出丝、右键收丝仍然可用。
- **低帧率**：固定步长加步数上限，慢而不乱。
