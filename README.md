![Skyspider：在上海楼群之间荡丝](docs/images/hero.jpg)

# Skyspider · 上海市中心荡丝

一个在浏览器里玩的低多边形荡丝游戏。城市是 OpenStreetMap 的真实建筑轮廓拉伸出来的 13,388 栋楼，角色是一条青绿色身体、橙色围巾的小人。玩法只有一件事：出丝、摆荡、收丝、松手，在陆家嘴和外滩之间荡来荡去。

> 城市模型和荡丝玩法都已完成。收集物、打卡点、音效留到下一阶段。

## 怎么玩

双击 `dist/index.html`，点击画面开始。不需要服务器，也不需要联网。

| 输入 | 作用 |
|---|---|
| 鼠标 | 转视角（点击画面锁定鼠标，Esc 释放；方向键也能转） |
| W/A/S/D | 跑动；空中微调；摆荡时沿切线加力 |
| 空格 | 跳；挂着丝时蹬丝跳起（断丝并加 8 m/s 向上，之后要松开左键再按才重新出丝） |
| 鼠标左键（按住） | 出丝并摆荡，松开放手 |
| 鼠标右键或 Shift（按住） | 收丝：把丝缩短，拉向挂点 |
| R | 回到出生点 |

### 荡丝入门

![实战：挂在楼顶边缘的一次摆荡](docs/images/gameplay.png)

1. **看标记。** 准星附近有一个空心圆，标出此刻按下左键会挂到哪里。有标记就一定能挂上。
2. **挂点有三种。** 准星直接指着一栋楼的墙面，就挂在那一点上，最准；附近有合适的楼顶边缘，会自动挑一个；都没有（比如在江面上空），就在前方 28 m、上方 42 m 的空中挂一个兜底点。
3. **挂点要高、要远。** 至少高出自己 4 m；距离 25–80 m、高出 12–60 m 的候选不扣分。贴着楼顶或正下方出丝荡不起来。
4. **过了最低点再松手。** 松手时速度乘 1.12 并加 4 m/s 向上；在最低点之前松手，向上速度就浪费了。
5. **荡的时候按方向键加力。** W/A/S/D 会沿切线给你 5 m/s² 的加速度。
6. **想抬高就收丝。** 按住右键或 Shift，丝以 18 m/s 缩短，人被拉向挂点。不收丝时游戏会自动收丝，保证脚离地至少 2.5 m，不会砸在地上。
7. **挂住不动了怎么办。** 挂在空中兜底点正下方时，摆荡能量耗尽后会悬停不动。松开左键、按 W/A/S/D 加力，或者按空格蹬丝跳起，都能脱离。
8. **别掉进黄浦江。** 落水会断丝，回到最近一次站稳的位置，速度清零。

左上角显示速度（km/h）和脚底高度（m）。速度上限 60 m/s，荡到高点时会被丝线约束短暂带过这个数。

### 浏览器不让锁定鼠标时

双击打开本地文件（`file://`）时，浏览器经常拒绝锁定鼠标。这时开始遮罩会自动隐藏，之后每次点击画面都会重试锁定；视角改用方向键转，左键出丝、右键收丝照常可用。

## 城市

![从空中看陆家嘴](docs/images/city.png)

- 范围：东经 121.44–121.52、北纬 31.21–31.26，东西约 7.8 km、南北约 5.7 km。
- 13,388 栋建筑加黄浦江水面，最高的是上海中心大厦（632 m）。
- 画风：纯色低多边形，楼体按高度做颜色渐变。
- 楼高按四步估算：

| 顺序 | 规则 | 栋数 |
|---|---|---|
| 1 | 有 `height` 标签 → 真实高度 | 200 |
| 2 | 有 `building:levels` → 层数 × 3.5 m | 1,602 |
| 3 | 300 m 内有带标签的楼 → 取其平均高度的 50%，上限 120 m | 9,980 |
| 4 | 其余 → 按占地面积估算 9–30 m | 1,606 |

### 自由飞行查看器

双击 `dist/viewer.html`：WASD 移动，Q/E 升降，Shift 加速，拖动鼠标转向。适合看城市模型本身。

## 目录

- `dist/`：可直接打开的成品（`index.html` 游戏、`viewer.html` 查看器、`city.js` 城市数据）
- `src/`：游戏与查看器源码（`src/swing/` 是荡丝逻辑与渲染）
- `tools/extract_osm.py`：从 OSM 提取包提取建筑轮廓与水域
- `tools/build_city.py`：高度估算与打包
- `tools/swing_bot.mjs`：荡丝机器人路线与指标
- `tools/shoot.py`：查看器截图
- `tests/`：测试
- `docs/`：设计文档、计划、开发问题记录、配图
- `data/`：原始 OSM 提取包（未纳入 git）与提取结果

## 开发

### 重新生成城市数据

`data/shanghai.osm.pbf`（原始 OSM 提取包，未纳入 git）需要自己下载：
<https://download.openstreetmap.fr/extracts/asia/china/shanghai-latest.osm.pbf>
（目录页 <https://download.openstreetmap.fr/extracts/asia/china/>），下载后放到 `data/shanghai.osm.pbf`。
仓库里用的是 2026-12-03 快照，md5 `ba05f8991afd141eaaea4cb3e9105269`。

```bash
python3 -m pip install --target .pydeps osmium playwright numpy pillow  # 默认索引不通时加 -i https://mirrors.aliyun.com/pypi/simple/
PYTHONPATH=.pydeps python3 -m playwright install chromium
PYTHONPATH=.pydeps python3 tools/extract_osm.py
python3 tools/build_city.py
npm install
npm run build
```

### 测试

```bash
npm install
PYTHONPATH=.pydeps python3 -m unittest discover -s tests -v
npm test
```

### 调手感

全部参数在 `src/swing/config.js`。改完执行 `npm run build`；`node tools/swing_bot.mjs` 会用纯物理模拟跑两条路线并打印指标，全部达标时退出码为 0。

### 机器人指标

```json
{"name":"A","time":164.77500000001447,"dist":3974.8441816134205,"avgSpeed":24.122859545520082,"maxSpeed":68.01042499419103,"minFeet":2.058845357152169,"touches":1,"stuck":0,"swings":84,"kinds":{"aim":6,"edge":14,"sky":64},"realFirst600":0,"swingsFirst600":16,"realRatioA":0,"finished":true}
{"name":"B","time":32.65833333333212,"dist":1118.767216641736,"avgSpeed":34.25671497754868,"maxSpeed":63.34447142422483,"minFeet":2.505719403505232,"touches":0,"stuck":0,"swings":23,"kinds":{"aim":2,"edge":10,"sky":11},"realFirst600":0,"swingsFirst600":0,"realRatioA":0,"finished":true}
```

## 已知问题

- **兜底挂点正下方会静止不动**：挂在空中兜底挂点正下方时，摆荡能量耗尽后角色会悬在挂点正下方不动——自动收丝只改位置、不注入速度。松开左键、按 W/A/S/D 加力或用空格蹬丝跳起可以脱离。
- **手感参数敏感**：当前的 `clearance 2.5`、`autoReelMax 50` 是机器人调出来的，邻近值会让机器人翻车（`autoReelMax 55` → 路线 A 卡住 1 次；`clearance 2.8` → 路线 B 最低脚高 0.12 m；`clearance 2.2` → 路线 A 卡住 71 次）。改任何参数后都要重跑 `node tools/swing_bot.mjs`。
- **江面和高空没有真实楼体可挂时会用空中兜底挂点**：路线 A 的 84 次出丝里 64 次是兜底，路线 B 的 23 次里 11 次是兜底。这是"真实楼体优先，空中兜底"的设计结果，会明显影响手感。
- **最低脚高和触地次数只统计出丝之后**：首次出丝之前的起跑段不计入最低脚高和触地次数。
- **机器人阈值钉在 `dist/city.js` 上**：重新生成城市数据后机器人可能不达标，需要重新调参。

完整清单（碰撞、输入、测试、工程）和开发中踩过的坑见 [docs/development-issues.md](docs/development-issues.md)。

## 文档

- 荡丝设计：`docs/superpowers/specs/2026-12-04-swing-design.md`
- 荡丝计划：`docs/superpowers/plans/2026-12-04-swing.md`
- 城市模型设计与计划：`docs/superpowers/` 下同日期的另外两份
- 开发问题记录：`docs/development-issues.md`

## 数据来源

建筑与水域数据来自 OpenStreetMap（openstreetmap.fr 上海提取包，2026-12-03 快照），按 ODbL 许可使用。
提取包下载地址：<https://download.openstreetmap.fr/extracts/asia/china/shanghai-latest.osm.pbf>（目录页 <https://download.openstreetmap.fr/extracts/asia/china/>），下载后放到 `data/shanghai.osm.pbf`。
