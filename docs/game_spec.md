# DUEL — 跨流派轻量化网页 FPS 平台全游戏技术架构规范（Game Spec）

> **文档状态**：架构审阅稿（v1.0）
> **项目愿景**：一个开源、免客户端、支持 Agent 一键部署至 Cloudflare 边缘节点的 1–10 人（核心聚焦 1v1 单挑与小规模对抗）网页端 FPS 竞技平台。通过高上限的底层引擎架构，原子级复刻 **CS2、Valorant、Titanfall 2、The Finals、Overwatch 2** 等多流派手感，并支持在房间内自由组合**全局、移动、武器/技能、地图**四大模块，内置**守望先锋同款全功能回放系统**与可热切换的**白膜 ↔ 高精度模型**视觉管线。

---

## 1. 核心架构原则（不可妥协的 6 条红线）

1. **逻辑与表现 100% 物理隔离**：仿真核（`core / world / weapons / abilities`）为纯 TypeScript、零 Three.js/DOM 依赖。浏览器预测、本地回环单机、Cloudflare 权威服、回放重放运行**完全同一份代码**。
2. **武器与技能绝不强行大一统**：摒弃僵化的扁平武器表，采用**开放的行为插件与状态机组合架构**，保证 CS 固定弹道图、Val 随机摆动、蓄力弓箭、宽弧近战、盾反、时间回溯、去物质化破墙等完全异构机制互不掣肘。
3. **世界几何与空间查询面向可破坏设计**：一切碰撞与射线走 `IWorldQuery` + `Chunked Dynamic BVH` + `WorldMutation` 事件流，前期轻量落地，后期无缝演进到 L2 破洞与 L3 建筑塌落而不重构主干。
4. **全链路确定性与状态历史缓冲**：统一固定步长 + 种子化 PRNG + `StateHistoryRingBuffer`，一套底座同时支撑 **延迟补偿（Lag Compensation）**、**客户端预测纠偏**、**时间回溯类技能** 和 **守望先锋同款回放系统**。
5. **竞技级帧率与输入延迟控制**：Raw Mouse Input（`unadjustedMovement: true`）、战斗循环零 GC 对象池、UI 层与 WebGL/WebGPU 渲染主循环严格隔离，确保白膜稳跑 240Hz、精细模型稳跑 144Hz。
6. **Cloudflare 零运维一键部署**：Workers 托管静态前端与 API + Durable Objects 独占房间仿真 + 内置 SQLite（零外部数据库依赖），开源后任何人或 Agent 执行 `pnpm deploy` 即可完整部署上线。

---

## 2. Monorepo 模块架构与依赖拓扑

采用 `pnpm workspace` + `TypeScript Strict` 组织代码，严格禁止反向依赖：

```mermaid
flowchart TD
    subgraph Shared["同构纯 TS 仿真与协议层（浏览器 & Cloudflare Worker 共享）"]
        Core["packages/core<br/>固定步长 / 确定性PRNG / ECS状态 / 移动管线 / 规范骨架Hitbox"]
        World["packages/world<br/>IWorldQuery / Chunked BVH / 材质穿墙 / WorldMutation破坏流 / MapSchema"]
        Weapons["packages/weapons<br/>开放武器插件架构（弹道/后坐力/散布/蓄力/近战/盾反）"]
        Abilities["packages/abilities<br/>开放技能插件架构（位移覆写/投掷物/部署物/状态Buff）"]
        Replay["packages/replay<br/>OW同款回放录制 / Keyframe+Delta编解码 / 双向Seek引擎"]
        Net["packages/net<br/>ITransport / 二进制协议 / 快照增量压缩 / 延迟补偿"]
        Presets["packages/presets<br/>CS2 / Val / TF2 / Finals / OW2 预设 + 独立制作地图包"]
    end

    subgraph Runtime["运行端实现"]
        Client["packages/client<br/>Vite + Three.js 渲染 / VisualPack / 音频 / 全套UI菜单 / 回放影院 / 本地回环服"]
        Server["packages/server<br/>Cloudflare Workers + Durable Objects（RoomDirectory / GameRoom / ReplayStore）"]
    end

    World --> Core
    Weapons --> Core
    Weapons --> World
    Abilities --> Core
    Abilities --> World
    Replay --> Core
    Replay --> World
    Net --> Core
    Net --> World
    Presets --> Core
    Presets --> Weapons
    Presets --> Abilities
    Presets --> World

    Client --> Shared
    Server --> Shared
```

---

## 3. 同构确定性仿真内核（`packages/core`）

### 3.1 固定步长、Sub-tick 与确定性随机
* **固定步长仿真**：默认 `64 Hz`（`dt = 15.625 ms`，可由房间配置为 `128 Hz`）。客户端渲染循环按显示器刷新率（144/240/360Hz）对相邻两帧仿真态进行线性/球面插值。
* **Sub-tick 输入时间戳**：每次 `UserCmd` 附带 `subtickFraction ∈ [0, 1]`（例如开火按下在当前 Tick 内的精确百分比），服务端在命中回溯时可精确插值目标在该 Sub-tick 时刻的骨架姿态。
* **确定性种子化 PRNG（`Xoshiro128**`）**：禁止在仿真核中调用 `Math.random()`；所有随机散布（CS 散布圆、Val 随机水平摆动）均由 `seed = hash(matchSeed, tick, playerId, shotSeq)` 派生，确保客户端预测、服务端权威与回放重放 100% 比特级一致。

### 3.2 规范化骨架多胶囊 Hitbox（独立于任何美术模型）
* 无论客户端渲染白膜胶囊还是高精度复刻角色模型，仿真层永远绑定统一的 **12 胶囊体标准骨架**（头、颈、上胸、下腹、左右上臂/前臂、左右大腿/小腿），根据角色体型模板（如标准人形或 Light/Medium/Heavy）整体缩放并随姿态（站立/下蹲/滑铲/滑墙倾角/奔跑动画相位）确定性计算世界变换。
* **历史环形缓冲区（`StateHistoryRingBuffer`）**：服务端与本地均保留最近 `1000 ms`（64–128 ticks）的全员骨架姿态与位置快照，**同时供三处复用**：
  1. 服务端 **Lag Compensation**（按玩家 RTT 回溯敌方骨架做射线判定）；
  2. 客户端 **Reconciliation**（收到服务端权威状态后回滚重放本地预测指令）；
  3. 时间回溯类技能（如 OW 猎空 `Recall` 直接读取 3 秒前状态栈）。

### 3.3 可组合移动管线（`MovementPipeline` + `IMovementOverride`）
移动引擎摒弃 `if (game === ...)`，采用**阶段管线 + 机制插槽 + 技能覆写栈**：

```mermaid
flowchart LR
    A["1. Input & Buffers<br/>JumpBuffer / CoyoteTime / 上升沿检测"] --> B{"2. Active Movement Override?<br/>钩爪 / 冲刺 / 剑突刺 / 滑索 / 翻越"}
    B -- 是 --> B1["执行插件 onMovementOverride()<br/>接管速度与重力"]
    B -- 否 --> C["3. Stance & State Machine<br/>Ground / Crouch / Slide / Wallrun / Air / Ladder"]
    C --> D["4. Acceleration & Friction<br/>Source PMove / Val双段刹车 / OW准瞬时"]
    D --> E["5. Air & Momentum Tech<br/>AirStrafe / DoubleJump / Slide-Hop / Lurch"]
    E --> F["6. Modifiers<br/>Tagging受击减速 / 武器重量 / 体型 / Buff"]
    B1 --> G["7. Swept Collision<br/>AABB或Capsule StepSlideMove"]
    F --> G
```

* 任何新身法（例如未来想加 Apex Superglide、Quake 火箭跳增强）只需新增一个 `IMovementModifier` 插件；任何位移技能（钩爪、Dash、滑索、攀爬）只需在激活期间推入一个 `IMovementOverride` 控制器，结束后交还控制权并无缝保留动量！

---

## 4. 无限制插件化武器与技能架构（`packages/weapons` & `packages/abilities`）

> 响应核心要求：**不同游戏的武器与技能差异极大，绝不强行塞进一套僵化基类。**

### 4.1 武器系统：组合式行为管线（Composable Weapon Archetypes）
每把武器是一个独立的 `WeaponDefinition`，由**自由组合的行为接口**装配而成（也可以直接挂载完全自定义的 `customController`）：

```ts
export interface WeaponDefinition {
  id: string;
  category: WeaponCategory;
  // 1. 触发器（决定何时、如何击发）
  trigger: IFireTrigger;        // FullAuto | SemiAuto | Burst | ChargeRelease(弓/蓄力狙) | SpinUp(加特林) | ComboMelee(多段近战)
  // 2. 弹道与命中机制（彼此完全独立，不互相限制）
  ballistics: IBallisticsModule;// HitscanPenetration(CS/Val) | FatRayHitscan(OW) | GravityProjectile(Kraber/弓) | ExplosiveProjectile(EPG/火箭) | HybridRangeBallistics(SR-84) | ContinuousBeam(Zarya) | SweptArcMelee(大锤/剑/背刺)
  // 3. 后坐力模块（可选，完全独立算法）
  recoil?: IRecoilModule;       // FixedPatternRecoil(CS) | SeededSwayRecoil(Val) | LinearVerticalRecoil(OW 76) | AlternatingHorizRecoil(TF2 Alternator) | None
  // 4. 散布模块（可选）
  spread?: ISpreadModule;       // CSInaccuracySum | ValDeadzoneSpread | FixedPelletPattern(Mastiff/霰弹) | ConeSpread | ZeroSpread
  // 5. 副开火 / 防御 / 特殊动作（任意扩展）
  altFire?: IAltFireModule;     // DualStageScope(AWP) | ADSCrosshairFollow(Val) | ChargeLunge(剑突刺) | DeflectShield(双刀/源氏闪/防爆盾) | FanTheHammer(卡西迪) | SecondaryProjectile(76螺旋弹)
  // 6. 弹药与装填模型
  reload: IReloadModule;        // MagazineReload | SingleShellReload(霰弹) | OverheatEnergy | InfiniteNoReload(弓/飞刀/近战)
  // 7. 环境破坏与穿墙能力
  impactPolicy: IImpactPolicy;  // WallbangPenetration | StructuralBreach(大锤/C4/RPG) | NoPenetration
}
```

**扩展性校验示例**：
* **CS2 AK-47** = `FullAuto` + `HitscanPenetration` + `FixedPatternRecoil(30点表)` + `CSInaccuracySum(34%死区)` + `MagazineReload`
* **Valorant Vandal** = `FullAuto` + `HitscanPenetration(Med)` + `SeededSwayRecoil(枪口预警)` + `ValDeadzoneSpread(27.5%)` + `ADSCrosshairFollow(90%射速)`
* **The Finals 反曲弓** = `ChargeRelease(0.65s)` + `GravityProjectile(动态弹速伤害)` + `ZeroSpread` + `InfiniteNoReload`
* **The Finals 轻型剑** = `ComboMelee` + `SweptArcMelee` + `ChargeLunge(注入MovementOverride)` + `InfiniteNoReload`
* **The Finals 大锤** = `HeavyMelee` + `SweptArcMelee` + `StructuralBreach(触发WorldMutation破墙)`
* **OW 查莉娅** = `FullAuto` + `ContinuousBeam(能量增伤)` + `SecondaryProjectile(抛物线炮)` + `MagazineReload`

### 4.2 技能与投掷物系统：开放生命周期插件（`IAbilityModule`）
所有投掷物（烟/闪/雷/火/引力星/黏胶）与技能（钩爪/冲刺/闪现/闪回/跳板/滑索/去物质化/护盾/治疗/透视）统一实现确定性插件接口 `IAbilityModule`：
* **生命周期钩子**：`canActivate(ctx)`、`onActivate(ctx)`、`onTick(ctx, dt)`、`onInterrupt(ctx)`、`onExpire(ctx)`；
* **四类原子世界权限**：
  1. **移动覆写**（推入 `IMovementOverride`，如 Grapple 绳摆、Jett Dash、Phase Shift 碰撞层切换）；
  2. **生成确定性实体**（`ProjectileEntity` 投掷物 / `DeployedEntity` 跳板、滑索、信标、护盾墙、治疗站）；
  3. **修改世界结构**（发射 `WorldMutation`，如 C4 炸墙、Dematerializer 去物质化隐匿墙体、Goo 黏胶动态造墙）；
  4. **施加状态效果**（`StatusEffect`：致盲致聋、隐身、移速 Buff、无敌、沉默禁技、透视标记）。

---

## 5. 高上限可破坏世界与独立地图体系（`packages/world`）

### 5.1 统一空间查询接口（`IWorldQuery`）
仿真层所有物理交互均只面向 `IWorldQuery`，屏蔽底层几何数据结构：
* `sweepAABB(box, delta, mask)` / `sweepCapsule(capsule, delta, mask)` —— 角色移动与滑墙探测；
* `raycast(origin, dir, maxDist, mask)` / `sphereCast(origin, dir, radius, maxDist, mask)` —— Hitscan、Fat-Ray 与抛射物步进；
* `raycastPenetration(origin, dir, power, maxHits)` —— 返回穿过的全部表面入口/出口厚度与材质，支撑 CS/Val 穿墙；
* `overlapSphere(center, radius, mask)` —— 爆炸伤害、建筑破坏、闪光/烟雾/引力星检测。

### 5.2 分块空间索引（Chunked Dynamic BVH）与独立地图格式（`MapDocument`）
* **独立地图制作**：每张地图是一份版本化结构描述文件（`MapDocument`，支持手写 JSON、独立地图编辑器导出或从 Blender/TrenchBroom 管线转换），包含：
  * `baseGeometry`：不可破坏基础地基、地形与精确斜坡/曲面；
  * `structuralElements`：按 `Chunk (8m × 8m × 8m)` 组织的建筑构件与可破坏墙体/楼板单元（带材质 ID、厚度、穿透系数、耐久 `hp`、可选预切割/体素细分与承重邻接关系）；
  * `semanticZones`：出生点（1v1 赛道 / 团队 / 死斗）、爆破/占点区、专用滑墙面标注、梯子体积、越界区；
  * `interactives`：原生跳板、滑索、补给刷新点、动态门；
  * `layerTags`：可选开关图层（如 `cover_minimal / cover_dense / parkour_ext`）；
  * `visualAnchors`：给高精度 `VisualPack` 挂接复杂装饰模型（glTF）、光照探针与环境音效区的锚点（**纯视觉装饰绝不进入碰撞查询**，防止精美建筑导致卡脚或异常穿墙）。

### 5.3 三层可破坏演进与 `WorldMutation` 同步流
所有地图结构变化统一编码为**有序、确定性、可重放的 `WorldMutation` 事件**：
```ts
type WorldMutation =
  | { seq: number; tick: number; kind: 'DESTROY_CELL'; elementId: number; cellIndices: number[]; impulseDir: Vec3 }
  | { seq: number; tick: number; kind: 'DEMATERIALIZE'; elementId: number; active: boolean }
  | { seq: number; tick: number; kind: 'SPAWN_DYNAMIC_BLOCK'; blockId: number; aabb: AABB; materialId: number; hp: number }
  | { seq: number; tick: number; kind: 'REMOVE_DYNAMIC_BLOCK'; blockId: number }
  | { seq: number; tick: number; kind: 'COLLAPSE_CLUSTER'; clusterId: number; targetTransform: Transform };
```
* **局部增量重建**：破坏仅标记受影响的 `1–2` 个 `8m` Chunk 为 dirty，单 Chunk BVH 重建 `< 0.5 ms`；
* **演进上限**：
  * **Phase A（L1 轻型可破坏）**：玻璃、木板、可部署护盾/跳板/黏胶块销毁与生成；
  * **Phase B（L2 墙面破洞与去物质化）**：建筑墙体/楼板细分为 `DestructibleCell` 网格，C4/RPG/大锤精准炸出可通行、可对枪破洞，支持 Dematerializer 开关；
  * **Phase C（L3 结构失稳塌落）**：承重连通图断连检测 + 整块结构坍塌重塑碰撞体。

---

## 6. 解耦渲染管线与 `VisualPack` 视觉主题体系（`packages/client`）

### 6.1 `VisualPack` 热切换架构（白膜 ↔ 高精度复刻模型）
渲染层通过 `VisualPackRegistry` 解析逻辑实体，实现**全局可选、随时热切换、零逻辑耦合**：
* **`whitebox_pro`（内置默认白膜包）**：零外部资产下载，程序化 Grid/Triplanar Shader（自动按世界米数对齐刻度，完美辅助测距与架枪）、高辨识度纯色几何枪模与规范人形胶囊、极简清脆音效，帧率极限拉满。
* **`tactical_pbr` / `scifi_highspeed`（精细模型主题包）**：通过 `visual-pack.manifest.json` 映射每个 `weaponId`、`bodyClass`、`materialId`、`mapAnchorId` 到压缩后的 **glTF / GLB（Draco + KTX2/WebP 纹理）** 模型、第一人称持枪骨骼动画、第三人称人物骨骼动画、PBR/IBL 光照与写实特效音效。
* **社区外部主题包扩展**：允许房间或客户端通过 URL 加载第三方合规 `VisualPack Manifest`（沙箱白名单校验纹理/网格上限，不执行任意 JS）。

### 6.2 渲染管线核心技术设计
* **渲染器抽象（Three.js WebGL2 → WebGPU 就绪）**：所有自定义着色器与材质工厂封装在 `render/materials` 抽象层；默认使用成熟全兼容的 WebGL2，保留平滑迁移 Three.js `WebGPURenderer` 的清晰接口。
* **双通道 Viewmodel 渲染（防穿墙 & 独立 FOV）**：
  * Pass 1：主世界场景（使用玩家全局 FOV）+ 静态 Chunk 合批/Instancing；
  * Pass 2：清除深度缓冲后，用独立 Viewmodel 相机（固定舒适枪模 FOV 如 `68°`）绘制第一人称手臂与高精度枪模，彻底杜绝贴墙穿模与高 FOV 拉伸畸变。
* **敌我轮廓与透视描边 Pass**：基于独立 Layer 渲染高可读性敌我轮廓（常规对战仅视野可见描边；回放/观战模式支持穿墙 X-Ray 描边）。
* **零 GC 与低延迟保证**：弹道拖尾、弹壳、碎块、命中火花全部预分配环形对象池；鼠标采集强制 `requestPointerLock({ unadjustedMovement: true })`；Web Audio API 3D HRTF 空间音效 + 射线检测低通滤波墙体遮挡。

---

## 7. 守望先锋同款回放与观战系统（`packages/replay`）

> 将回放系统作为**一等公民**建在引擎最底层，而不是事后外挂录屏。

### 7.1 录制与混合存储格式（`.duelreplay`）
为了同时实现**极小文件体积**和**任意时间点毫秒级双向拖拽（Forward / Backward Seek）**，回放文件采用 **Keyframe + Delta + WorldMutation 混合二进制格式**：

```text
+-------------------------------------------------------------------+
| ReplayHeader                                                      |
|   magic, formatVersion, matchId, replayCode, createdAt            |
|   mapId, mapContentHash, rulesetJSON, playerRoster[], tickRate    |
+-------------------------------------------------------------------+
| TimelineBookmarkIndex  (击杀 / 爆头 / 多杀 / 回合起止 / 重大破墙)   |
|   [{ tick, type, actorId, targetId, weaponId, summary }...]       |
+-------------------------------------------------------------------+
| KeyframeIndexTable     (每 320 ticks ≈ 5.0 秒一个全量关键帧索引)    |
|   [{ tick, byteOffset, worldMutationSeq }...]                     |
+-------------------------------------------------------------------+
| StreamPayload (Zstd / Deflate 分块压缩)                            |
|   [Keyframe @ t=0s: 全员完整状态 + 投掷物/部署物 + 世界破坏状态位图]  |
|   [Delta Tick 1..319: 玩家姿态/视角/开火/技能增量 + 瞬态事件]       |
|   [WorldMutation Log: 按 seq 严格排序的破坏/去物质化/黏胶事件]      |
|   [Keyframe @ t=5s ...]                                           |
+-------------------------------------------------------------------+
```
* **体积预估**：一场 10 分钟、1v1（64Hz）的完整二进制压缩回放仅约 **`0.8 – 2.0 MB`**；10 人混战约 **`3 – 6 MB`**，极易在 Cloudflare 存储和秒级下载。

### 7.2 毫秒级双向 Seek 与「破坏世界完美回溯」算法
当用户在回放进度条上把时间从 `04:30` 拖回到 `01:12`（或单帧倒退）：
1. 在 `KeyframeIndexTable` 中二分查找满足 `K.tick <= targetTick` 的最近关键帧 `K`；
2. 瞬间从 `K` 恢复全员/全实体基线状态；
3. **世界状态瞬时同步**：比对当前回放世界的 `appliedMutationSeq` 与 `K.worldMutationSeq`：
   * 若需要**向前回溯**（曾经炸毁的墙在 `K` 时刻还完好）：直接从 `K` 中的**紧凑世界状态位图（Destruction State Bitmap）**重置受影响的 Chunk，并重建脏 Chunk BVH 与渲染网格（毫秒级完成，炸毁的墙瞬间完好如初！）；
4. 高速步进应用 `K.tick → targetTick` 间的 Delta 与 `WorldMutation`（最多 320 ticks，纯数据回放耗时 **`< 3 ms`**），完成精确帧定位并保持 1P/3P 视角无缝插值。

### 7.3 播放控制、四大相机与复盘叠层
* **播放控制**：暂停/继续、`0.1× / 0.25× / 0.5× / 1× / 1.5× / 2× / 4×` 无级变速、`±5s / ±20s` 跳转、单 Tick 前进/后退、点击时间轴事件书签直达击杀/回合瞬间。
* **四大独立相机控制器（暂停时依然以 60/144fps 独立驱动运镜！）**：
  1. **1P POV**：读取目标玩家精确 `yaw/pitch/roll/fov/ads/recoil` 与第一人称枪模动画；
  2. **3P Orbit**：围绕选中玩家球面轨道环绕与滚轮缩放（自动防穿墙拉近）；
  3. **Free Cam**：`WASD + Q/E` 六自由度穿墙飞行、可调飞行速度与惯性平滑阻尼、支持 **`Ctrl+1~9` 保存机位书签，`1~9` 瞬切**；
  4. **Overhead Tactical Cam**：高空俯视全局走位与道具分布。
* **专业复盘叠层**：穿墙 X-Ray 阵营轮廓描边、顶部全员血甲/武器/技能 CD 状态栏、弹道轨迹线绘制、**Hitbox & 延迟补偿调试可视化**（显示开火帧的回溯受击盒）、一键隐藏全 HUD 电影模式。
* **回放码分享与存储**：对局结束后，`GameRoom DO` 将压缩后的 `.duelreplay` 上传至 **Cloudflare R2**（若未配置 R2 则降级存 DO SQLite 临时保留或直接供客户端本地下载），生成 6–8 位短码（如 `DUEL-8X4M2`），好友在回放影院输入短码即可秒开观看。

---

## 8. 联机网络、全套房间机制与 Cloudflare 一键部署（`packages/net` & `packages/server`）

### 8.1 传输层抽象与竞技级 Netcode
* **传输接口抽象 `ITransport`**：定义 `sendReliable(buf)` 与 `sendUnreliable(buf)` 语义。默认实现为 **Cloudflare Durable Objects 二进制 WebSocket**（紧凑 `ArrayBuffer` 编码，零 JSON 序列化），未来可零改动接入 WebTransport (HTTP/3 UDP) 或自托管 WebRTC 节点。
* **权威同步闭环**：
  1. 客户端以固定步长采集 `UserCmd`（`seq`, `tick`, `subtick`, `yaw`, `pitch`, `buttonsBitmask`, `weaponSlot`, `abilityTrigger`）立即本地预测移动与开火视觉，并批量冗余发送最近 3 帧防丢包抖动；
  2. 服务端权威执行仿真，遇开火指令依据该玩家 `rtt + interpBuffer` 回溯 `StateHistoryRingBuffer` 进行 **Hitbox 延迟补偿判定**；
  3. 服务端按 `tickRate` 广播 **增量压缩快照（Snapshot Delta Compression）**（位置采用 16-bit 相对量化，视角采用 16-bit 角度量化，10 人单客户端下行仅约 `25–45 KB/s`）；
  4. 客户端收到快照后对本地玩家执行 **Server Reconciliation**（丢弃已确认输入，重放未确认输入；微小误差平滑插值消除抖动），对远端玩家执行 `~2–3 tick` 缓冲的 **Entity Interpolation**。

### 8.2 全套房间生命周期与竞技赛制状态机
```mermaid
stateDiagram-v2
    [*] --> Lobby: 创建房间 / 房间码加入
    Lobby --> Warmup: 房主开始（可选跳过热身）
    Warmup --> Live: 全员准备或热身倒计时结束
    Live --> RoundFreeze: 回合制每局开始（选配装/买枪）
    RoundFreeze --> RoundActive: 冻结结束
    RoundActive --> RoundPost: 歼灭/超时/达成目标
    RoundPost --> RoundFreeze: 下一回合（含半场换边/地图破坏复原）
    RoundPost --> PostMatch: 达成胜场条件
    Live --> PostMatch: 死斗达成击杀上限或超时
    PostMatch --> Lobby: 返回大厅调参/换预设
    PostMatch --> Warmup: 一键再来一局 / 投票换图
```
* **特色 1v1 赛制支持**：除了经典单场 1v1，架构原生支持 **Multi-Arena 1v1 升降级排位制**（例如 8 个朋友同房，自动拆分为 Arena 1–4 四个并行隔离场地同时 1v1，胜者升场、负者降场，人人零等待！）。
* **健壮性机制**：支持密码房/公开房列表、邀请链接直达、房主掉线自动移交、60s 断线重连保留战绩与位置、热身/靶场期间房主修改四大模块参数实时热广播生效。

### 8.3 本地回环服务端（`LocalLoopbackServer`）
因为 `packages/core` 与 `GameRoom` 逻辑纯 TS 同构，客户端内置 `LocalLoopbackServer`（通过内存 `LoopbackTransport` 直连）：
* **离线/靶场零延迟**：无需联网即可单人开房测试五款游戏手感、调物理参数、练滑墙连跳、打移动靶 Bot，甚至在本地录制与播放 OW 同款回放！

### 8.4 Cloudflare 边缘零运维一键部署拓扑
```mermaid
flowchart LR
    User["全球玩家浏览器<br/>(1-10 人)"] -->|HTTPS 静态前端 + API| Worker["Cloudflare Worker<br/>(Static Assets + 路由网关)"]
    Worker -->|公开房列表 / 短码查房| DirDO["Durable Object<br/>RoomDirectoryDO<br/>(内置 SQLite)"]
    User -->|WSS 二进制低延迟直连<br/>就近边缘节点路由| RoomDO["Durable Object<br/>GameRoomDO (一房一实例)<br/>64Hz 权威仿真 + 回放录制"]
    RoomDO -->|对局结束归档压缩回放| R2["Cloudflare R2 (可选)<br/>Replay 存储 & VisualPack CDN"]
    RoomDO -.->|无 R2 时降级临时存储| RoomSQLite["DO 内置 SQLite"]
```
* **Agent / 开发者一键部署体验**：
  * 仓库根目录提供标准 `wrangler.jsonc` + GitHub Actions + 一键命令 `pnpm install && pnpm deploy`；
  * 核心联机与大厅功能 **0 外部数据库、0 第三方 SaaS 密钥**，开箱即跑；R2 仅作为海量回放云端分享与高精度模型包 CDN 的可选增强项，未配置时自动降级为本地下载回放 + 内置白膜包。

---

## 9. 全套菜单与 UI 隔离架构

为防止复杂菜单拖慢 3D 帧率，前端 UI 严格双层隔离：
1. **菜单与配置层（React + Tailwind + Zustand，锁定鼠标进战斗时自动休眠卸载）**：
   * **主菜单**：快速进入靶场 / 加入房间码 / 公开大厅列表 / 创建房间 / 回放影院 / 设置中心。
   * **房间大厅（全套体验）**：阵营与观战拖拽换位、地图/预设总览、准备状态、聊天室、**四大模块三层配置器**（一键预设卡 → 高频快捷开关 → 专家参数抽屉 + 相对预设 Diff 高亮 + Ruleset 分享码导入导出）。
   * **完整个人设置中心**：控制键位绑定、**多游戏鼠标灵敏度双向换算器（CS2 / Val / OW / TF2 / Finals / `cm/360`）**、实时可视化准星编辑器、音频分轨、画质与渲染分辨率缩放、本地视觉主题包切换。
   * **回放影院**：近期对局自动列表、输入回放码加载、拖拽 `.duelreplay` 本地导入、全套 OW 式播放控制栏与机位书签面板。
2. **战斗 HUD 高频层（订阅轻量 Store / Canvas 绘制，与 3D 渲染同帧更新零重渲染开销）**：
   * 动态准星（支持跟随散布与 CS2 Follow Recoil）、命中与爆头反馈、血量/多层护甲护盾条、武器与技能冷却槽、击杀播报、Tab 计分板、雷达、可选身法遥测仪（速度计 `m/s` & `u/s` & `kph` + 急停/连跳同步指示器）、靶场热调参悬浮窗。

---

## 10. 高层工程实施路线图（供审阅参考）

待全套文档审阅定稿后，建议按以下清晰阶段稳步落地，每阶段均可独立运行验收：

| 阶段 | 核心交付物 | 验收标准 |
| :--- | :--- | :--- |
| **Phase 1：底层内核与单机回环地基** | Monorepo 脚手架、`core` 固定步长与确定性 PRNG、`world` (`IWorldQuery` + Chunked BVH + 独立地图加载)、`client` Three.js 双通道渲染 + `whitebox_pro` + `LocalLoopbackServer` | 单机稳 144+ fps 跑图，Raw Input 无延迟，规范骨架与碰撞零穿模 |
| **Phase 2：原子级移动与五预设手感** | 完整 `MovementPipeline`（CS2 Source / Val 快刹停 / TF2 滑墙+Slide-Hop+Lurch / Finals 滑铲+翻越+三体型 / OW2 零惯性 AD）+ 身法遥测 HUD + 靶场实时热调参 | 五款游戏移动手感对照调研文档 1:1 复现且可实时切换对比 |
| **Phase 3：无限制武器/技能插件与 L1 破坏** | `packages/weapons` 与 `packages/abilities` 开放架构；落地五流派核心代表武器（含固定弹道、RNG 摆动、蓄力弓、大锤/剑近战、抛射物、光束）与代表技能（闪烟雷火、钩爪、Dash、闪回、跳板、C4）+ L1 轻型破坏与穿墙 | 跨流派武器与技能可自由混搭、零冲突、确定性运行 |
| **Phase 4：权威联机、全套房间与 Cloudflare 部署** | `packages/net` 二进制协议 + Prediction/Reconciliation + Hitbox 延迟补偿；Cloudflare Worker + `RoomDirectoryDO` + `GameRoomDO`；全套主菜单/大厅/四大模块配置器/个人设置中心 | 1–10 人一键部署 Cloudflare 稳定低延迟联机，支持房间码直达与热改规则 |
| **Phase 5：守望先锋同款回放系统** | `packages/replay` 录制器（Keyframe + Delta + `WorldMutation`）、双向瞬时 Seek、四大相机与机位书签、X-Ray 与 Hitbox 调试层、回放影院 UI 与回放码分享 | 完整复现 OW Replay 核心体验，拖拽进度条可双向还原世界破坏状态 |
| **Phase 6：高精度 `VisualPack` 与 L2/L3 破坏进阶** | glTF/GLB 高精度模型与动画主题包管线（支持白膜↔精细热切）、L2 墙体破洞与去物质化器、Multi-Arena 1v1 升降级赛制、地图编辑器/社区包生态 | 视觉上限与建筑破坏上限全面释放 |
