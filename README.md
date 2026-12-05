# Skyspider · 上海市中心荡丝

OSM 建筑轮廓拉伸成的低多边形城市（13,388 栋建筑 + 黄浦江水面），加上荡丝玩法：跑跳、出丝、摆荡、收丝、落地。

## 使用

- 游戏：双击 `dist/index.html`。
- 自由飞行查看器：双击 `dist/viewer.html`（WASD 移动，Q/E 升降，Shift 加速，拖动鼠标转向）。

## 操控

| 输入 | 作用 |
|---|---|
| 鼠标 | 转视角（点击画面锁定鼠标，Esc 释放；方向键也能转） |
| W/A/S/D | 跑动；空中微调；摆荡时加力 |
| 空格 | 跳；挂着丝时蹬丝跳起（断丝并加向上的速度，断丝后松开左键之前不再出丝） |
| 鼠标左键（按住） | 出丝并摆荡，松开放手 |
| 鼠标右键或 Shift（按住） | 收丝 |
| R | 回到出生点 |

浏览器拒绝锁定鼠标时（双击打开本地文件的 `file://` 场景常见）：开始遮罩会隐藏，之后每次点击画面都会重试锁定，视角改用方向键转动。

## 目录

- `data/`：原始 OSM 提取包（未纳入 git）与提取结果
- `tools/extract_osm.py`：提取建筑轮廓与水域
- `tools/build_city.py`：高度估算与打包
- `tools/shoot.py`：查看器截图
- `tools/swing_bot.mjs`：荡丝机器人路线与指标
- `src/`：游戏与查看器源码（`src/swing/` 是荡丝逻辑与渲染）
- `dist/`：可直接打开的成品
- `tests/`：测试
- `screenshots/`：验收截图（未纳入 git）

## 重新生成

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

## 测试

```bash
npm install
PYTHONPATH=.pydeps python3 -m unittest discover -s tests -v
npm test
```

## 调手感

全部参数在 `src/swing/config.js`。改完执行 `npm run build`；`node tools/swing_bot.mjs` 会用纯物理模拟跑两条路线并打印指标，全部达标时退出码为 0。

## 已知问题

- **兜底挂点正下方会静止不动**：挂在空中兜底挂点正下方时，摆荡能量耗尽后角色会悬在挂点正下方不动——自动收丝只改位置、不注入速度。松开左键、按 W/A/S/D 加力或用空格蹬丝跳起可以脱离。
- **手感参数敏感**：当前的 `clearance 2.5`、`autoReelMax 50` 是机器人调出来的，邻近值会让机器人翻车（`autoReelMax 55` → 路线 A 卡住 1 次；`clearance 2.8` → 路线 B 最低脚高 0.12 m；`clearance 2.2` → 路线 A 卡住 71 次）。改任何参数后都要重跑 `node tools/swing_bot.mjs`。
- **江面和高空没有真实楼体可挂时会用空中兜底挂点**：路线 A 的 84 次出丝里 64 次是兜底，路线 B 的 23 次里 11 次是兜底。这是“真实楼体优先，空中兜底”的设计结果，会明显影响手感。
- **最低脚高和触地次数只统计出丝之后**：首次出丝之前的起跑段不计入最低脚高和触地次数。
- **机器人阈值钉在 `dist/city.js` 上**：重新生成城市数据后机器人可能不达标，需要重新调参。

## 机器人指标

```json
{"name":"A","time":164.77500000001447,"dist":3974.8441816134205,"avgSpeed":24.122859545520082,"maxSpeed":68.01042499419103,"minFeet":2.058845357152169,"touches":1,"stuck":0,"swings":84,"kinds":{"aim":6,"edge":14,"sky":64},"realFirst600":0,"swingsFirst600":16,"realRatioA":0,"finished":true}
{"name":"B","time":32.65833333333212,"dist":1118.767216641736,"avgSpeed":34.25671497754868,"maxSpeed":63.34447142422483,"minFeet":2.505719403505232,"touches":0,"stuck":0,"swings":23,"kinds":{"aim":2,"edge":10,"sky":11},"realFirst600":0,"swingsFirst600":0,"realRatioA":0,"finished":true}
```

## 高度规则

1. 有 `height` 标签 → 真实高度（200 栋）
2. 有 `building:levels` → 层数 × 3.5 m（1,602 栋）
3. 300 m 内有带标签的楼 → 取其平均高度的 50%，上限 120 m（9,980 栋）
4. 其余 → 按占地面积估算 9–30 m（1,606 栋）

## 数据来源

建筑与水域数据来自 OpenStreetMap（openstreetmap.fr 上海提取包，2026-12-03 快照），按 ODbL 许可使用。
提取包下载地址：<https://download.openstreetmap.fr/extracts/asia/china/shanghai-latest.osm.pbf>（目录页 <https://download.openstreetmap.fr/extracts/asia/china/>），下载后放到 `data/shanghai.osm.pbf`。
