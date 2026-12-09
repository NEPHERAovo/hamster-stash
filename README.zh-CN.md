# 仓鼠囤囤

> [English](README.md) | **简体中文**

集日常收支、物品收纳与资产管理于一体的轻量化个人账本。面向个人与小商户的极简双模（手账拟物 / 液态玻璃）渐进式 Web 应用（PWA）。

---

## 核心特性

- **双模视觉设计系统（手帐拟物 / 液态玻璃）**：可在纸感文具模式（纸浆微噪点 `<feTurbulence>`、物理撕纸毛边 `.paper-deckle`、和纸胶带、实体双线印泥印章）与内置自研 WebGL 折射透镜底座的现代液态玻璃模式间自由切换。
- **按天成张小票**：每日流水以独立纸质小票容器聚合呈现，虚线分隔，彻底拆除贯穿全屏的表格线与轧账余额噪音，阅读动线自然流畅。
- **一体化手帐便签抽屉**：平滑滑出的手帐抽屉，内置 4×4 复古桌面计算器键盘、日历网格加双列机械滚轮时间选择器与邮票方连分类网格。
- **AA 分摊与真实收支抵扣**：支持垫付报销与 AA 聚餐收款关联抵扣原支出流水，剔除虚增收入，还原真实消费水平，支持跨周期对账。
- **纯本地离线与四层可插拔存储**：基于严格的 `UI/Store -> Domain Service (DI) -> Repository -> DataAdapter` 四层架构持久化于浏览器 IndexedDB，断网完全可用，支持完整 JSON/CSV 备份导入与 WebDAV 同步。
- **10 套浅深一一对应纸张主题**：浅色 5 套（竹青、米白、牛皮、雾霭、樱落）与深色 5 套（松烟、碳纸、浓缩、靛蓝、绛笺）一一对应映射；现代模式配备纯净浅色/深色极简主题。
- **微内核插件系统**：基于标准插件契约（`src/plugin-sdk/`）支持 UI 插槽自由注入、组件覆写、洋葱模型业务中间件拦截与通用隔离存储。默认搭载“持有物品（Owned Items）”标准插件，支持大件数码物品全生命周期追踪与日均持有成本核算。

---

## 技术栈

- **前端框架**：React 19 + TypeScript
- **构建工具**：Vite + `@vite-pwa/plugin`
- **样式方案**：Tailwind CSS v4 + 全局主题语义变量
- **图标体系**：`@phosphor-icons/react`（纯矢量线条与双色印章图标，界面零 Emoji）
- **状态管理**：Zustand
- **本地存储**：`idb`（轻量 IndexedDB Promise 包装）
- **测试框架**：Vitest + React Testing Library

---

## 快速开始

### 1. 安装依赖

本项目统一使用 `pnpm`：

```bash
pnpm install
```

### 2. 启动开发服务器

```bash
pnpm dev
```

启动后在浏览器中访问控制台输出的本地服务地址（默认 `http://localhost:5173`）。

### 3. 全量门禁校验

运行包含 ESLint、Vitest 自动化测试与 TypeScript 生产编译的三合一门禁：

```bash
pnpm check
```

---

## 工程规范与架构准则

1. **代码自解释与禁止冗余注释**：严禁叙事性分块横幅注释（如 `// ====`、`{/* 容器 */}`），代码必须通过清晰的命名与测试自表达意图。
2. **严格门禁与零警告标准**：CI 自动运行 `pnpm check`，要求 ESLint 零错误零警告、TypeScript 零 `any`、测试用例 100% 通过。

---

## 开源协议

- **源代码**：采用 [GNU Affero General Public License v3.0 或更高版本（AGPL-3.0-or-later）](LICENSE) 开源，Copyright (c) 2026 [NEPHERAovo](https://github.com/NEPHERAovo/hamster-stash)。任何修改或基于本项目提供网络服务的衍生版本均须遵循 AGPL-3.0 开源。
- **品牌与视觉素材**：项目名称（HamsterStash / 仓鼠囤囤）、Logo、应用图标及 Paper 手账视觉设计素材**不包含**在上述源代码许可范围内，保留所有权利。详见 [NOTICE](NOTICE)。
