# Overwatch 2（守望先锋 / OW2）原子级完全复刻调研文档

> **目标**：可直接对照本文档 1:1 复刻 Overwatch 2 的**零惯性高频 AD 晃身移动手感**、四层生命护甲体系、极度异构的英雄武器与技能原型，以及**守望先锋同款回放系统**的完整功能验收基准。
> **引擎单位**：暴雪自研引擎原生采用 **SI（米 `m` / 秒 `s`）**。

---

## 1. 视角、Hitbox 与移动物理（零惯性高频博弈核心）

### 1.1 精确移动常量与零惯性方程
OW2 的瞄准体验与 CS/Val 截然相反：因为地面加速度极高、毫无滑步惯性，玩家可以在毫秒级左右急停变向（**A-D Spam**），且**移动、跳跃与开火完全无精准惩罚、无 Tagging 减速**：

| 参数 | Overwatch 2 精确值 | 说明 |
| :--- | :---: | :--- |
| **标准基础移速** | **`5.50 m/s`** | 绝大多数英雄基准速度 |
| **高机动脆皮移速** | **`6.00 m/s`** | 源氏（Genji）、猎空（Tracer） |
| **正后退速度惩罚** | **`-10%`**（`4.95 m/s`） | 斜后退（`S+A`/`S+D`）为 **`-7%`**（`5.115 m/s`） |
| **下蹲速度** | **`3.00 m/s`**（约 `54.5%`） | 下蹲大幅缩小脚步声且快速压低头部高度（支持高频蹲起躲爆头，无 CS 强疲劳） |
| **地面加速度与刹车** | **`~85–120 m/s²`**（几乎 2–3 Tick 达满速/归零） | **核心手感来源**：零滑行惯性，按 `A` 切 `D` 瞬间折返！ |
| **重力与跳跃** | `gravity ≈ 18.0–19.6 m/s²`，`jumpVel ≈ 6.3 m/s` | 跳高约 `~1.05 m`，空中抛物线规律且易被跟枪 |
| **空中微调控制** | `airControlAccel ≈ 12 m/s²`（仅限微调，不超起跳水平速度） | 无 Source 旋转跳加速 |
| **水平 FOV** | 最大 **`103°`（16:9）** | 与 Valorant 相同 |
| **受击减速 / 移动散布** | **均为 `0`** | 跑打跳打 100% 精准 |
| **弹丸与射线判定宽度** | **有半径的球形扫掠（SphereCast / Fat Ray）** | OW2 标志性手感：即使是 Hitscan 子弹也带极小半径（如 `0.04m–0.07m`），抛射物半径更大（`0.10m–0.25m`），保证高速 AD 晃身下依然具备爽快的命中反馈！ |

```ts
const OW_GRAVITY = 19.0;
const OW_JUMP_VEL = 6.3;
const OW_INSTANT_ACCEL = 110.0; // m/s²：约 50ms 完成全速反向变向（准瞬时零惯性！）

function stepOW2Movement(p: PlayerState, cmd: UserCmd, dt: number, world: IWorldQuery) {
  let maxSpeed = p.heroProfile.baseSpeed; // 5.5 或 6.0 m/s
  if (p.isCrouching) maxSpeed = 3.0;
  else if (cmd.forwardMove < 0) {
    // 正后退 -10%，斜后退 -7%
    maxSpeed *= cmd.sideMove !== 0 ? 0.93 : 0.90;
  }
  maxSpeed *= p.activeSpeedMultiplier; // 技能加速 Buff（如 76 疾跑 1.5x，卢西奥加速）

  const wishDir = computeHorizontalWishDir(cmd.yaw, cmd.forwardMove, cmd.sideMove);

  if (p.onGround) {
    if (cmd.buttons.jump && !p.jumpHeldPrev) {
      p.vel.y = OW_JUMP_VEL;
      p.onGround = false;
    } else {
      // 准瞬时朝目标速度收敛（无拖尾滑行）
      const targetX = wishDir.x * maxSpeed;
      const targetZ = wishDir.z * maxSpeed;
      moveTowardsXZ(p.vel, targetX, targetZ, OW_INSTANT_ACCEL * dt);
    }
  } else {
    p.vel.y -= OW_GRAVITY * dt;
    if (wishDir.length > 0) {
      const airCap = Math.max(lengthXZ(p.vel), maxSpeed);
      p.vel.x += wishDir.x * 12.0 * dt;
      p.vel.z += wishDir.z * 12.0 * dt;
      clampHorizontalSpeed(p.vel, airCap);
    }
  }
  stepSlideMoveCapsule(p, dt, world);
}
```

---

## 2. 四层生命值与黄甲精确减伤公式

OW2 角色血条由外到内依次扣减：**绿血（Overhealth）→ 蓝盾（Shields）→ 黄甲（Armor）→ 白血（Health）**。

```ts
// 黄甲减伤（OW2 经典抗多段高频伤害公式）：
// 每次单发伤害实例减少固定值（如 7 或 10 点），但单次减伤最高不超过该发伤害的 50%！
// 持续光束类武器（Beam）固定减免 30%；DoT 伤害无视黄甲减伤。
function computeArmorMitigatedDamage(rawInstanceDmg: number, damageType: 'bullet' | 'beam' | 'dot'): number {
  if (damageType === 'dot') return rawInstanceDmg;
  if (damageType === 'beam') return rawInstanceDmg * 0.70;
  const flatReduction = 7.0; // 可在 Ruleset 中参数化（如经典 5 / 7 / 10）
  return Math.max(rawInstanceDmg * 0.5, rawInstanceDmg - flatReduction);
}

// 脱战回复规则：
// 1. 蓝盾（Shields）：脱战 3.0s 后以 30 HP/s 极速回复；
// 2. 全员被动回血：脱战 5.0s（支援位 2.5s）后缓慢恢复白血（约 20 HP/s）。
```

---

## 3. 八大异构英雄武器与技能原型（检验无限制武器/技能引擎）

OW2 几乎每个英雄都有一套独立的武器和技能逻辑，以下选取 8 个最经典、最能代表不同底层插件的 1v1 英雄原型：

| 英雄原型 | 血量与移速 | 主/副武器底层插件 | 核心技能插件（原子参数） |
| :--- | :---: | :--- | :--- |
| **士兵 76（Soldier: 76）** | `250 HP` / `5.5 m/s` | `LinearVerticalRecoilHitscan`：`19–20` 伤（衰减 `30–50m`），`9 r/s`，`30` 发，纯垂直稳定上扬零随机散布 + 副武器**螺旋飞弹**（`40 m/s` 抛射物，直击 `120`，CD `6s`） | **疾跑**（无 CD `+50%` 移速，开火打断）；**生物力场**（半径 `4.5m`，`35–40 HP/s` 持续 `5s`，CD `15s`） |
| **卡西迪（Cassidy）** | `275 HP` / `5.5 m/s` | `PrecisionFatRayHitscan`：`70` 伤（衰减 `25–35m`），爆头 `2×` (`140`)，`2 r/s`，子弹判定半径 `0.07m`，零散布 + 右键**六连发**（`8.33 r/s`，`6°` 散布，不可爆头） | **战术翻滚**（位移 `6m` + **瞬时装填弹匣** + 期间减伤 `50%`，CD `6s`）；**闪光阻碍雷**（`30 m/s`，限制移动技能 `1.2s` + 减速 `50%`） |
| **猎空（Tracer）** | `175 HP` / **`6.0 m/s`** | `TwinRapidHitscan`：双枪 `40` 发 `1秒` 倾泻完（`40 r/s`，单发 `5.5–6`，衰减 `12–20m`，锥形散布 `~3.2°`），换弹 `1.15s` | **闪现 Blink**（`3` 层充能，单层 CD `3s`，沿 `WASD` 水平瞬间穿移 `7.5m`）；**闪回 Recall**（**读取 `PlayerHistoryRingBuffer` 3.0 秒前的位置与较高血量**，耗时 `0.9s` 无敌回溯并补满弹匣，CD `12s`！） |
| **源氏（Genji）** | `250 HP` / **`6.0 m/s`** | `BurstAndFanProjectile`：左键 `3` 连发直线飞镖（`60 m/s`，单镖 `27`，爆头 `2×`）；右键扇形 `3` 镖齐发 + **被动二段跳 & 垂直爬墙** | **影 Swift Strike**（沿准星方向 `50 m/s` 极速突刺 `15m` 造成 `50` 穿透伤，**击杀/助攻立即重置 CD！**）；**闪 Deflect**（`2s` 内反弹前方锥体所有子弹与抛射物回准星方向） |
| **半藏（Hanzo）** | `250 HP` / `5.5 m/s` | `ChargeArcBowProjectile`：蓄力 `0.72s`（伤害 `27 → 120`，爆头 `2×` = `240`，弹速 `26 → 110 m/s`，重力下坠）+ **被动爬墙** | **跃 Lunge**（空中二段水平急跃，CD `4s`）；**音 Sonic Arrow**（箭矢落点半径 `9m` 透视敌方 `6s`）；**岚 Storm Arrows**（5 支高速反弹箭） |
| **黑百合（Widowmaker）** | `200 HP` / `5.5 m/s` | `ScopedChargeHitscan`：腰射全自动步枪；开镜（`~2.2×`）需 **`0.9s` 蓄能 `0%→100%`**（伤害 `12 → 120`，**爆头 `2.5×` = `300`**！） | **抓钩 Grappling Hook**（高速直线牵引，末端按跳保留惯性飞跃，CD `12s`） |
| **查莉娅（Zarya）** | 血+蓝盾 / `5.5 m/s` | `ContinuousBeamWeapon`：粗光束持续射线（射程 `15m`，每秒多次 Tick 伤害，受能量增幅）+ 右键抛物线能量炮 | **粒子屏障**（吸收伤害转化为武器能量倍率） |
| **莱因哈特（Reinhardt）** | 血+黄甲 / `5.5 m/s` | `WideArcSweptMelee`：大锤挥砍（持续 `0.4s` 激活帧，多根射线随视角旋转扫掠，`5m` 射程，甩鼠标扩大有效攻击扇面！） | **能量盾屏障**（宽体护盾）、**冲锋 Charge**、**烈焰打击** |

---

## 4. 守望先锋同款回放系统（OW Replay）完整规格验收基准

用户明确要求底层内置**守望先锋同款回放系统**，以下定义完整的用户体验与功能验收标准（具体底层存储、关键帧与破坏回溯算法见 `game_spec.md` 第 7 节）：

1. **自动录制与一键回放码（Replay Code）**：
   * 每场完整对局自动归档（保留元数据：地图、Preset、参与者、比分、时长、关键帧索引）。
   * 支持生成 **6–8 位短回放码**（例如 `DUEL-7K9P2`）直接分享给好友在任意浏览器打开观看，并支持本地导出/拖拽导入 `.duelreplay` 二进制文件。
2. **完整时间轴与播放控制**：
   * 播放 / 暂停（`Space`）；
   * 变速档位：`0.1×` / `0.25×` / `0.5×` / `1.0×` / `1.5×` / `2.0×` / `4.0×`；
   * 精准跳转：`±5s`、`±20s`、**单 Tick 前进/后退**、拖动进度条任意秒级 **实时双向 Seek**；
   * **事件时间轴打点（Timeline Bookmarks）**：自动在进度条标注回合起止、击杀、爆头、多杀、拆墙爆破事件，点击书签直达案发现场。
3. **四大专业观战相机模式（暂停时仍可自由运镜！）**：
   * **第一人称（1P POV）**：精确还原所选玩家的视角、FOV、开镜、后坐力抖动与第一人称枪模动作（按 `1–0` 键或面板秒切任意玩家）；
   * **第三人称环绕（3P Orbit）**：锁定角色为中心，鼠标自由旋转角度 + 滚轮缩放距离；
   * **自由飞行相机（Free Cam）**：`WASD` 平面飞行 + `Q/E` 升降 + `Shift/Ctrl` 无级调速 + 穿墙无碰撞 + 平滑阻尼运镜 + **机位书签（`Ctrl+1~9` 保存镜头坐标与朝向，按 `1~9` 瞬切！）**；
   * **战术俯视上帝视角（Overhead Tactical Cam）**：高空广角俯瞰全图，查看双方拉枪路线、烟闪覆盖与包夹。
4. **专业复盘叠层与纯净集锦模式**：
   * **穿墙轮廓透视（X-Ray Outlines）**：红/蓝阵营描边，随时开关；
   * **弹道与命中可视化（Trajectories & Hitbox Debug）**：可选绘制子弹射线、抛射物轨迹线、受击点、甚至服务端延迟补偿回溯 Hitbox（反作弊复盘神器）；
   * **战局信息条**：顶部双方全员血量/护甲/技能 CD/当前武器实时状态；
   * **一键隐藏全 HUD（`Alt+Z`）**：进入电影级纯净录制视角。
5. **可破坏世界完美双向同步**：
   * 无论拖回 1 分钟前还是跳到 3 分钟后，地图所有被炸开的墙洞、倒塌结构和去物质化状态必须**逐帧精确还原**，零残留错位。
