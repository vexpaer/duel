# DUEL — Open-Source Multi-Archetype Browser FPS Duel Platform

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-blue.svg)](./LICENSE)

**DUEL** 是一个轻量级、开源、免客户端的网页端 1–10 人 FPS 竞技对战平台，专注于让你和朋友通过一个链接快速进行 **CS2、Valorant、Overwatch 2、Titanfall 2、The Finals** 等多流派手感单挑与小规模对抗，并支持 **Cloudflare Workers + Durable Objects 一键边缘部署**。

**DUEL** is an open-source, zero-install web FPS arena (1–10 players, optimized for 1v1 duels) built around a deterministic isomorphic TypeScript simulation kernel, modular rulesets (**Global / Movement / Weapons & Abilities / Map**), an **Overwatch-style replay theater**, and 1-command **Cloudflare edge deployment**.

[![Cargo Ship · Petrel 第一人称实战](docs/cargo-ship/match.webp)](docs/cargo-ship/README.md)

[运输船实战、人物姿态、甲板和持枪前后对照 · Cargo Ship before and after](docs/cargo-ship/README.md)

---

## 核心特性 / Key Features

- **同构确定性仿真核 (`@duel/core`)**
  - 浏览器客户端预测、本地回环单机（离线靶场 / 人机对战）、Cloudflare Durable Objects 权威房间服与回放引擎运行**完全同一份纯 TypeScript 代码**。
  - 规范化 12 胶囊体多部位受击盒 + `1000ms` 历史环形缓冲，同时支撑延迟补偿（Lag Compensation）、客户端回滚纠偏与状态回溯技能。
- **原子级 CS2 对战完整复刻 (MVP)**
  - **Source 2 `PMove` 运动学**：`sv_accelerate 5.5` / `sv_friction 5.2` / `sv_stopspeed 80u/s` / `sv_airaccelerate 12` / `sv_air_max_wishspeed 30u/s` / `sv_jump_impulse 301.993u/s` / 蹲跳缩腿 / 速蹲疲劳 / 连跳软上限 / 梯子斜爬加速 / 武器关联 Tagging 受击减速。
  - **10 把经典 CS2 武器与固定弹道表**：AK-47（完整 30 发弹道表）、M4A4、M4A1-S、AWP（两段开镜）、SSG 08（空中精准）、Desert Eagle（`3.9x` 爆头与高穿甲）、USP-S、Glock-18（三连发）、MP9、Knife（左右键与 `180` 背刺），带 `34%` 移速精准死区与材质厚度 Wallbang 穿墙。
  - **4 种 CS2 投掷物**：闪光弹（视线夹角与背闪衰减）、体积烟雾弹（支持高爆雷驱散与子弹短暂穿孔）、高爆手雷（含 L1 可破坏掩体爆破）、燃烧瓶（烟雾瞬灭），全部继承 `1.25x` 投掷者速度。
  - **完整赛制与经济**：MR8 1v1 对枪与 MR12 竞技赛制（`$800` 起始、胜负奖励、连败梯次奖金、击杀赏金、B 键买枪菜单）。
- **四大模块房间内可配置 + 5 流派参数预设**
  - 房间大厅支持三层配置器（一键预设卡 → 高频开关 → 专家参数抽屉与 Diff 高亮 + Ruleset 分享码导入导出），内置 CS2 正式预设及 Valorant / Titanfall 2 / The Finals / Overwatch 2 移动物理预览预设。
- **高上限可破坏世界 (`@duel/world`) & 热切视觉包 (`VisualPack`)**
  - 统一 `IWorldQuery` + `8m` 分块空间索引 + `WorldMutation` 有序破坏事件流，支持 L1 玻璃/木板击碎并预留 L2 破洞/L3 塌落接口。
  - Three.js 双通道渲染（主场景 + 独立深度 Viewmodel 防穿模），支持 `whitebox_pro` 竞技白膜与 `tactical_pbr` 视觉主题包热切换。
- **守望先锋同款回放系统 (`@duel/replay`)**
  - 二进制 `.duelreplay`（5 秒关键帧 + Delta + 破坏状态位图 + gzip 压缩），支持 **毫秒级双向 Seek（拖回过去时被炸毁的墙体瞬间还原）**、`0.1x–4x` 变速、单 Tick 步进、击杀/爆头/破墙时间轴书签、**1P / 3P 环绕 / 6-DOF 自由飞行（含 `Ctrl+1~9` 机位书签）/ 俯视上帝视角**、X-Ray 透视轮廓、弹道与 Hitbox 调试层、回放短码分享。
- **Cloudflare 零运维一键部署 (`@duel/server`)**
  - `Cloudflare Workers` + `Durable Objects (SQLite)`（`RoomDirectoryDO` + 每房一实例 `GameRoomDO`），无外部数据库依赖。

---

## 架构概览 / Architecture

```text
duel/
├── docs/                   # 架构 Spec、四大模块规范与 5 款 FPS 原子级调研蓝图
├── packages/
│   ├── core/               # 固定步长、Xoshiro128 PRNG、Ruleset Zod Schema、12 胶囊 Hitbox、可组合移动管线
│   ├── world/              # IWorldQuery、ChunkedWorld、Wallbang 穿透、L1+ 可破坏与 WorldMutation 恢复
│   ├── weapons/            # 无限制插件化武器接口 + CS2 全套武器库、弹道图、散布与穿甲计算
│   ├── abilities/          # 开放技能/投掷物插件 + CS2 闪/烟/雷/火物理与交互
│   ├── replay/             # OW 同款录制器、.duelreplay 二进制编解码、双向 Seek 与四大相机控制器
│   ├── net/                # ITransport、二进制帧协议、预测/纠偏/插值、MatchSimulation 与 PracticeBotAI
│   ├── presets/            # CS2 1v1/MR12 预设、Val/TF2/Finals/OW2 移动预设、aim_redline_duel & duel_warehouse 地图
│   ├── server/             # Cloudflare Workers + RoomDirectoryDO & GameRoomDO (SQLite)
│   └── client/             # Vite + React 19 + Tailwind v4 + Three.js 双通道渲染 + WebAudio 空间音效 + 全套菜单/HUD/影院
```

---

## 快速开始 / Quick Start

### 环境要求 / Prerequisites
- Node.js `>= 22`
- pnpm `>= 10`

### 本地开发 / Local Development

```bash
# 1. 安装依赖
pnpm install

# 2. 启动前端开发服务器（支持离线单机靶场、CS2 1v1 人机单挑与 OW 回放影院）
pnpm dev

# 3. （可选）本地启动 Cloudflare Workers + Durable Objects 联机房间服
pnpm dev:server

# 4. 运行完整测试、类型检查与构建
pnpm test
pnpm typecheck
pnpm build
```

### 一键部署到 Cloudflare / One-Click Cloudflare Deploy

```bash
# 登录 Cloudflare（或配置 CLOUDFLARE_API_TOKEN 环境变量）
npx wrangler login

# 构建前端并部署 Worker + Durable Objects + 静态资源
pnpm deploy
```

> 核心大厅、房间列表、64Hz 权威联机对战与短期回放均直接运行于 Workers + Durable Objects 内置 SQLite，无需购买或配置任何外部数据库。如需长期大容量存储公开回放或外挂高精度 glTF 资源包，可在 `packages/server/wrangler.jsonc` 中解注绑定 R2 Bucket。

---

## 操作按键 / Default Controls

| 按键 | 功能 | 按键 | 功能 |
| :--- | :--- | :--- | :--- |
| `W A S D` | 移动 / 反向急停 | `Mouse1 / Mouse2` | 开火 / 开镜・副开火・轻抛 |
| `Space` / `滚轮下` | 跳跃 / 连跳 | `1 / 2 / 3 / 4` | 主武器 / 副武器 / 刀 / 投掷物循环 |
| `Ctrl` / `Shift` | 下蹲（支持蹲跳） / 静步 | `Q` / `R` / `F` | 切回上把武器 / 换弹 / 检视 |
| `B` | 打开 CS2 购买 / 配装菜单 | `Tab` | 实时计分板 |
| `Esc` | 暂停菜单（含热调参、设置与回放） | `回放内 Ctrl+1~9` | 保存机位书签（`1~9` 瞬切） |

---

## 设计与调研文档 / Documentation

- [全游戏底层技术架构 Spec](./docs/game_spec.md)
- [房间内四大模块完整选项 Spec](./docs/room_modules_spec.md)
- [五款经典 FPS 原子级调研总览](./docs/fps_atomic_research.md)
  - [Counter-Strike 2 (CS2)](./docs/research_cs2.md)
  - [Valorant](./docs/research_valorant.md)
  - [Titanfall 2 (TTF2)](./docs/research_titanfall2.md)
  - [The Finals](./docs/research_the_finals.md)
  - [Overwatch 2 (OW2) & Replay 标杆](./docs/research_overwatch2.md)
