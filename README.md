# 上海市中心城市模型

OSM 建筑轮廓拉伸成的低多边形城市模型：13,388 栋建筑 + 黄浦江水面，可自由飞行浏览。

## 使用

双击 `dist/index.html`。WASD 移动，Q/E 升降，Shift 加速，拖动鼠标转向。

## 目录

- `data/`：原始 OSM 提取包（未纳入 git）与提取结果
- `tools/extract_osm.py`：提取建筑轮廓与水域
- `tools/build_city.py`：高度估算与打包
- `src/`：查看器源码
- `dist/`：可直接打开的成品
- `tests/`：测试
- `screenshots/`：验收截图

## 重新生成

```bash
PYTHONPATH=/workspace/.pydeps python3 tools/extract_osm.py
PYTHONPATH=/workspace/.pydeps python3 tools/build_city.py
npm run build
```

## 测试

```bash
PYTHONPATH=/workspace/.pydeps python3 -m unittest discover -s tests -v
npm test
```

## 高度规则

1. 有 `height` 标签 → 真实高度（200 栋）
2. 有 `building:levels` → 层数 × 3.5 m（1,602 栋）
3. 300 m 内有带标签的楼 → 取其平均高度的 50%，上限 120 m（9,980 栋）
4. 其余 → 按占地面积估算 9–30 m（1,606 栋）

## 数据来源

建筑与水域数据来自 OpenStreetMap（openstreetmap.fr 上海提取包，2026-12-03 快照），按 ODbL 许可使用。
