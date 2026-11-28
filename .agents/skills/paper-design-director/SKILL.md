---
name: paper-design-director
description: >-
  仓鼠囤囤 Paper 文具拟物模式 (`uiStyle === 'paper'`) 专属设计规范。
  指导手帐纸感界面、和纸胶带、撕纸毛边、黄铜附件、印泥印章与双轴排版开发。
---

# Paper 文具手帐设计规范

仅适用于 **Paper 模式 (`uiStyle === 'paper'`)**；现代液态玻璃模式由 `src/index.css` 下的 `[data-ui-style="modern"]` 纯 CSS 令牌驱动。

## 1. 核心视觉法则

1. **按天成张小票与纯净动线**：同一天的流水聚合在独立小票容器内（`bg-(--paper-sheet)`、`rounded-[2px]`），日内以 `1px dashed` 分隔。左侧 `26×26px` 方块微标 + 单行副标题（`10:57 · 餐饮 · 微信零钱`） + 右侧等宽金额，移除每笔流水的轧账余额。
2. **手帐便签抽屉**：顶部居中贴和纸胶带（`.washi-tape`），顶沿小票锯齿（`.paper-sawtooth-top`，外层保持 `overflow: visible`）；4 列无滚动邮票方连分类（`1px dotted border-(--rule-hairline)` 十字分割）；底部 4×4 计算器键盘（第四行继续记账文案为`再记一笔`）。
3. **物理解构与功能绑定**：核心存根底边裁切 `.paper-deckle-bottom`；仅在挂载凭证时右上角显示黄铜回形针（`.brass-clip`）；状态戳印（待报销、已报销、AA抵扣、物品状态）使用 `.real-stamp` / `.paper-stamp`。操作浮钮保持水平正直。
4. **排版双轴与主题令牌**：
   - 数字与对账：`Geist Mono`（`font-mono tabular-nums`）；
   - 一级页面刊头：英文 `Instrument Serif`（`November 2026`、`Statistics`、`Owned Items`、`Assets`、`Settings`）；
   - 严禁硬编码 `#ffffff`、`#1E1D1A`、`bg-white`，统一使用 `bg-(--paper-sheet)`、`bg-(--paper-sunken)` 与 `var(--rule-hairline)` 适配 10 套深浅纸张主题。
5. **双端浮层与返回手势**：禁止强行使用原生 `<dialog>`；通过 `useCloseWatcher` 接管 Android 返回与 `Escape` 降级，`SubPageShell` 保留 iOS `edgeThreshold: 36px` 侧滑。

## 2. 反模板化红线

1. ❌ **严禁圆底大彩圈图标与表格垂直线**。
2. ❌ **严禁说明式文案、冗余副标题与轻操作 Toast**（常规记账/删改/切开关/换主题静音，仅网络任务、全量导入导出及校验报错弹 Toast）。
3. ❌ **严禁多层圆角白卡片套娃**与**超过 `6px` 的大圆角**（限定 `2px ~ 4px`，最高 `6px`）。
4. ❌ **严禁表单内部矩形实线边框套娃**（金额无框大字，备注单条 `1px dashed` 下划线）。

## 3. 样式类速查

| 维度 | 规约 | 样式类 / 实现 |
|---|---|---|
| **圆角** | 严禁 > 6px | `rounded-xs` (2px), `rounded-sm` (4px) |
| **纸张微噪点** | 全局棉纸质感 | `.paper-pulp-grain` |
| **撕纸毛边 / 锯齿** | 物理微锯齿边缘 | `.paper-deckle-bottom` / `.paper-sawtooth-top` |
| **和纸胶带 / 翘角** | 贴带与非对称阴影 | `.washi-tape` / `.corner-lift-shadow` |
| **数字 / 刊头字体** | 等宽数字 / 衬线刊头 | `font-mono tabular-nums` / `font-serif-display` |
| **印章 / 附件** | 实体印泥 / 回形针 | `.real-stamp` / `.brass-clip` |
| **交互微回弹** | 轻量按压反馈 | `active:scale-[0.985] transition-transform` |
