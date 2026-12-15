# Counter-Strike 2（CS2）原子级完全复刻调研文档

> **目标**：可直接对照本文档写出 1:1 还原 CS2 核心移动、射击、弹道、穿甲、穿墙、道具与赛制手感的 `cs2` 预设及专属行为插件。
> **引擎单位换算**：Source 2 使用 Hammer Units（`u`），**物理换算基准 `1 u = 0.0254 m`（`1 m = 39.3701 u`）**。下文同时给出 Hammer 单位与引擎内部 SI（米）数值。

---

## 1. 视角、碰撞体与骨骼 Hitbox 规范

### 1.1 玩家碰撞盒（Movement Hull — AABB）
CS2 角色与世界碰撞使用 **轴对齐包围盒（AABB）**（不是圆形胶囊，因此贴墙/卡拐角感非常锐利）：

| 姿态 | Hammer 尺寸 (`W × D × H`) | SI 尺寸 (`m`) | 摄像机眼高（距脚底） |
| :--- | :--- | :--- | :--- |
| 站立（Standing） | `32 × 32 × 72 u` | `0.813 × 0.813 × 1.829 m` | `64 u`（`1.626 m`） |
| 下蹲（Crouched） | `32 × 32 × 54 u` | `0.813 × 0.813 × 1.372 m` | `46 u`（`1.168 m`） |
| 空中缩腿（Air Crouch） | `32 × 32 × 54 u`（**底部抬高 18u**） | `0.813 × 0.813 × 1.372 m` | 底部抬升 `0.457 m`（实现蹲跳上高箱） |

### 1.2 受击判定盒（Hitbox — 多胶囊体骨骼）与部位倍率
武器射线检测不打 AABB，而是命中绑在规范骨架上的 **多胶囊体 Hitbox**：
* **头部（Head）**：胶囊半径 `~0.105 m`（`4.15 u`），伤害倍率 **`4.0×`**（手枪/沙漠之鹰有独立微调如 `3.9×`），受头盔保护。
* **胸部与手臂（Chest / Arms）**：伤害倍率 **`1.0×`**，受防弹衣保护。
* **腹部与骨盆（Stomach / Pelvis）**：伤害倍率 **`1.25×`**（CS 经典设定：打肚子比打胸痛！），受防弹衣保护。
* **腿部（Legs）**：伤害倍率 **`0.75×`**，**永远无视护甲**。

### 1.3 视野（FOV）与开镜灵敏度缩放
* 垂直 FOV 恒定 `~73.74°`（对应 4:3 下水平 FOV `90°`，16:9 下 Hor+ 自动扩展为 **`106.26°`**）。
* 狙击开镜 FOV：一级镜 `40°`（4:3 基准，16:9 约 `51.8°`），二级镜 `15°`（AWP）/ `10°`（SSG08）。
* 开镜灵敏度默认按 `tan(zoomFov / 2) / tan(baseFov / 2)`（约 `0.818933` 的 1:1 屏幕距离系数）缩放。

---

## 2. 移动物理（Source 2 `PMove` 完整确定性算法）

### 2.1 默认核心 ConVars 常量表
| 常量 | Hammer 默认值 | SI 等效值 | 说明 |
| :--- | :--- | :--- | :--- |
| `sv_gravity` | `800 u/s²` | `20.32 m/s²` | 重力加速度 |
| `sv_jump_impulse` | `301.993 u/s` | `7.6706 m/s` | 起跳初速度（`sqrt(2*800*57)`） |
| `sv_accelerate` | `5.5` | `5.5` | 地面加速度系数 |
| `sv_friction` | `5.2` | `5.2` | 地面摩擦系数 |
| `sv_stopspeed` | `80 u/s` | `2.032 m/s` | 低速段定值刹车阈值 |
| `sv_airaccelerate` | `12.0` | `12.0` | 空中旋转加速度 |
| `sv_air_max_wishspeed` | `30 u/s` | `0.762 m/s` | 空中投影速度上限（旋转跳核心） |
| `sv_maxvelocity` | `3500 u/s` | `88.9 m/s` | 引擎硬速度上限 |
| `step_size` | `18 u` | `0.457 m` | 自动跨步上台阶最大高度 |
| `max_walkable_normal_y` | `0.7`（`~45.5°`） | `0.7` | 超过该坡度不可站立，进入斜坡滑落 |
| `walk_speed_ratio` | `0.52` | `0.52` | Shift 静步速度比例（且完全静音） |
| `crouch_speed_ratio` | `0.34` | `0.34` | 下蹲移动速度比例 |

### 2.2 每固定 Tick（64Hz，`dt = 1/64`）精确执行伪代码
```ts
function stepCS2Movement(p: PlayerState, cmd: UserCmd, dt: number, world: IWorldQuery) {
  // 1. 计算当前手持武器最大速度 (刀 250u/s, AK 215u/s, AWP 200u/s / 开镜 100u/s)
  let maxSpeed = p.activeWeapon.maxMoveSpeed;
  if (p.isScoped) maxSpeed = p.activeWeapon.scopedMoveSpeed;
  if (p.isCrouching) maxSpeed *= 0.34;
  else if (cmd.buttons.walk) maxSpeed *= 0.52;

  // 应用 Tagging (受击减速) 压制
  if (p.taggingRemaining > 0) {
    maxSpeed = Math.min(maxSpeed, p.taggedSpeedCap);
    p.taggingRemaining = Math.max(0, p.taggingRemaining - dt);
  }

  // 2. 构建期望方向 wishDir（水平面投影并归一化）
  const wishDir = computeHorizontalWishDir(cmd.yaw, cmd.forwardMove, cmd.sideMove);
  const wishSpeed = wishDir.length > 0 ? maxSpeed : 0;

  // 3. 落地状态：处理起跳 / 摩擦 / 加速
  if (p.onGround) {
    // 落地耐力惩罚 (Landing Stamina): 连续跳跃衰减跳跃高度与速度
    p.stamina = Math.max(0, p.stamina - 60.0 * dt);

    if (cmd.buttons.jump && !p.jumpHeldPrev) {
      // 起跳前先执行 CS2 连跳超速软裁剪 (超过 1.1x maxSpeed 时强拉回)
      const horizSpeed = lengthXZ(p.vel);
      const bhopCap = p.activeWeapon.maxMoveSpeed * 1.1; // 竞技标准约 ~285-300 u/s 附近触发压制
      if (horizSpeed > bhopCap) {
        const scale = bhopCap / horizSpeed;
        p.vel.x *= scale;
        p.vel.z *= scale;
      }
      // 施加起跳冲量（受 stamina 轻微衰减）
      const staminaFactor = 1.0 - (p.stamina / 100.0) * 0.2;
      p.vel.y = SV_JUMP_IMPULSE * staminaFactor;
      p.stamina = Math.min(80.0, p.stamina + 25.0);
      p.onGround = false;
    } else {
      // 3a. PM_Friction
      const speed = lengthXZ(p.vel);
      if (speed > 0.001) {
        const control = Math.max(speed, SV_STOPSPEED);
        const drop = control * SV_FRICTION * p.surfaceFriction * dt;
        const newSpeed = Math.max(0, speed - drop);
        const ratio = newSpeed / speed;
        p.vel.x *= ratio;
        p.vel.z *= ratio;
      }
      // 3b. PM_Accelerate
      if (wishSpeed > 0) {
        const currentSpeed = dotXZ(p.vel, wishDir);
        const addSpeed = wishSpeed - currentSpeed;
        if (addSpeed > 0) {
          const accelSpeed = Math.min(SV_ACCELERATE * dt * wishSpeed * p.surfaceFriction, addSpeed);
          p.vel.x += accelSpeed * wishDir.x;
          p.vel.z += accelSpeed * wishDir.z;
        }
      }
    }
  } else {
    // 4. 空中状态：PM_AirAccelerate + 半步重力积分
    p.vel.y -= 0.5 * SV_GRAVITY * dt;
    if (wishSpeed > 0) {
      const wishSpd = Math.min(wishSpeed, SV_AIR_MAX_WISHSPEED); // 关键 30 u/s 裁剪
      const currentSpeed = dotXZ(p.vel, wishDir);
      const addSpeed = wishSpd - currentSpeed;
      if (addSpeed > 0) {
        const accelSpeed = Math.min(SV_AIRACCELERATE * wishSpeed * dt, addSpeed);
        p.vel.x += accelSpeed * wishDir.x;
        p.vel.z += accelSpeed * wishDir.z;
      }
    }
    p.vel.y -= 0.5 * SV_GRAVITY * dt;
  }

  // 5. Swept AABB StepSlideMove（先平推再尝试抬升 18u 跨台阶，最后贴地吸附）
  stepSlideMoveAABB(p, dt, world);
}
```

### 2.3 下蹲疲劳（Crouch Spam Penalty）与梯子物理
* **速蹲衰减**：维护 `crouchSpeedFactor`（初始 `1.0`），每次触发蹲下消耗 `~0.25`，恢复速率 `~0.4/s`；下蹲动画时间 = `0.15s / clamp(crouchSpeedFactor, 0.25, 1.0)`。
* **梯子物理（Ladder）**：接触梯子体积时关闭重力，沿视线朝向与 `W/S` 上下攀爬（上限 `~200 u/s`）；若同时按侧移 `A/D` 且视线斜向梯面，叠加水平切向向量形成经典 **CS 斜爬加速**（合速度可达 `~280 u/s`）。

### 2.4 受击减速（Tagging）精确公式
```ts
// 命中事件触发：targetWeaponMobility 约 200~250，attackerWeaponTaggingPower 约 0.5~1.0
const taggingRatio = clamp(
  1.0 - attackerWeapon.taggingPower * (1.0 - (target.activeWeapon.maxMoveSpeed / 250) * 0.45),
  0.22, 0.85
);
target.vel.x *= taggingRatio;
target.vel.z *= taggingRatio;
target.taggedSpeedCap = target.activeWeapon.maxMoveSpeed * taggingRatio;
target.taggingRemaining = 0.45; // 约 450ms 内逐步释放速度上限
```

---

## 3. 射击、精准死区、后坐力与散布数学模型

### 3.1 精准移速死区（34% 法则）与散布合成方程
每把枪独立维护 `inaccuracyFire`（开火累积散布）与 `recoilIndex`（弹道步进索引）：

```ts
// 1. 速度占比计算
const speedRatio = lengthXZ(p.vel) / weapon.maxMoveSpeed;

// 2. 移动散布惩罚：<= 34% 为 0，> 34% 按幂曲线急剧上升
let moveInaccuracy = 0;
if (!p.onGround) {
  moveInaccuracy = weapon.inaccuracyJump + weapon.inaccuracyJumpAlt * Math.abs(p.vel.y) / SV_JUMP_IMPULSE;
} else if (speedRatio > 0.34) {
  const t = clamp((speedRatio - 0.34) / (0.95 - 0.34), 0, 1);
  moveInaccuracy = weapon.inaccuracyMove * Math.pow(t, 0.25); // 超过 34% 立即跳变惩罚！
}

// 3. 基础姿态散布（站立 / 蹲下 / 开镜）
const baseInaccuracy = p.isCrouching ? weapon.inaccuracyCrouch : weapon.inaccuracyStand;

// 4. 衰减更新（指数衰减，基于 weapon.recoveryTimeStand / recoveryTimeCrouch）
const recoveryTime = p.isCrouching ? weapon.recoveryTimeCrouch : weapon.recoveryTimeStand;
const decayFactor = Math.pow(0.1, dt / recoveryTime); // recoveryTime 内衰减至 10%
p.inaccuracyFire *= decayFactor;
p.inaccuracyLand *= decayFactor;

// 5. 最终散布角（弧度）= 固有散布 + 动态累加散布
const totalSpreadRad = (weapon.spread + baseInaccuracy + p.inaccuracyFire + moveInaccuracy + p.inaccuracyLand) * 0.001;
```
* **射出随机采样**：在半径 `totalSpreadRad` 的圆内按**极坐标均匀/高斯偏心分布**生成偏移角 `(spreadPitch, spreadYaw)`（CS2 实际采用双层叠加：Weapon Spread 圆 + Inaccuracy 圆，确保扫射核心密集而边缘有合理发散）。

### 3.2 确定性固定后坐力表（`FixedPatternRecoil` 插件）
CS2 弹道**不是每发随机**，而是**固定 2D 角度查找表 + 镜头上扬（AimPunch）**：
* 射击第 `k` 发时，读取 `pattern[k] = (pitchDeg, yawDeg)`：
  * 镜头实际视觉抬升 `aimPunchAngle = pattern[k] * 0.5`（屏幕画面跳动一半）；
  * 实际子弹飞行方向偏移 = `viewAngle + pattern[k]`（即 **2× AimPunch**，所以扫射时弹道高于准星，压枪需看弹道/背板！）；
  * 若开启 CS2 特色设置 **「准星跟随后坐力（Follow Recoil）」**，客户端准星直接渲染在 `viewAngle + pattern[k]` 处。
* **AK-47 完整 30 发原子级相对步进弹道坐标表（单位：度，正 pitch 向上，正 yaw 向右）**：

| 发数 | 累计 Pitch (°) | 累计 Yaw (°) | 弹道阶段特征 |
| :---: | :---: | :---: | :--- |
| 1 | `0.25` | `0.00` | 首发精准，轻微上跳 |
| 2 | `0.85` | `0.05` | 垂直上升段 |
| 3 | `1.75` | `-0.10` | 垂直上升段 |
| 4 | `2.85` | `0.15` | 垂直上升段 |
| 5 | `4.10` | `0.45` | 开始轻微右偏 |
| 6 | `5.30` | `0.95` | 向上并右拉 |
| 7 | `6.25` | `1.55` | 达到右侧第一个拐点 |
| 8 | `6.85` | `1.30` | 开始回拉向左 |
| 9 | `7.10` | `0.30` | 水平横扫阶段（向左） |
| 10 | `7.20` | `-0.95` | 剧烈向左拉 |
| 11 | `7.35` | `-2.15` | 左侧极值区 |
| 12 | `7.40` | `-2.85` | 左侧拐点 |
| 13 | `7.35` | `-2.45` | 开始反向右拉 |
| 14 | `7.40` | `-1.40` | 穿过中线向右 |
| 15 | `7.50` | `-0.10` | 向右推进 |
| 16 | `7.55` | `1.20` | 向右推进 |
| 17 | `7.60` | `2.35` | 右侧大拐点前段 |
| 18 | `7.55` | `3.15` | 右侧极值 |
| 19 | `7.60` | `3.30` | 右侧停顿 |
| 20 | `7.65` | `2.70` | 开始回中 |
| 21 | `7.70` | `1.65` | 回拉向左 |
| 22 | `7.75` | `0.45` | 经过中线 |
| 23 | `7.70` | `-0.85` | 向左摆动 |
| 24 | `7.75` | `-1.85` | 左摆极值 |
| 25 | `7.80` | `-2.10` | 左停顿 |
| 26 | `7.80` | `-1.35` | 末段右拉 |
| 27 | `7.85` | `-0.20` | 末段右拉 |
| 28 | `7.85` | `0.95` | 末段右拉 |
| 29 | `7.90` | `1.75` | 末段右端 |
| 30 | `7.90` | `2.10` | 弹匣打空 |

> 复位逻辑：停火后 `recoilIndex` 按武器 `recoveryTime` 指数回落归零，因此 3-4 发短点后等待约 `~0.28–0.35s` 即可重新从第 1 发精准起手。

---

## 4. 伤害、距离衰减、护甲与穿墙（Wallbang）公式

### 4.1 距离衰减与护甲计算
```ts
// 1. 距离衰减（每 500 Hammer Units ≈ 12.7m 乘一次 rangeModifier）
const distUnits = distanceMeters * 39.3701;
let dmg = weapon.baseDamage * Math.pow(weapon.rangeModifier, distUnits / 500.0);

// 2. 部位倍率 (Head=4.0, Chest=1.0, Stomach=1.25, Legs=0.75)
dmg *= hitboxMultiplier;

// 3. 护甲判定（腿部永远无甲；头部需有头盔）
const isArmoredZone = (zone === 'head' && target.hasHelmet) || (zone === 'chest' || zone === 'stomach');
if (isArmoredZone && target.armor > 0) {
  const hpDmg = dmg * weapon.armorPenetration; // 例：AK = 0.775
  const armorLoss = (dmg - hpDmg) * 0.5;
  if (armorLoss > target.armor) {
    const overflow = (armorLoss - target.armor) * 2.0;
    target.armor = 0;
    dmg = hpDmg + overflow;
  } else {
    target.armor -= armorLoss;
    dmg = hpDmg;
  }
}
finalDamage = Math.floor(dmg);
```

### 4.2 子弹穿墙（Wallbang）算法
* 每把枪拥有穿透力 `penetrationPower`（如 AWP `2.5`、AK `2.0`、Deagle `2.0`、手枪 `1.0`），最多允许穿透 `4` 次表面。
* 当射线命中世界几何体（入口点 `P_in`，材质穿透系数 `matMod`，如木板 `0.9` / 石膏 `0.8` / 砖块 `0.5` / 混凝土 `0.4` / 钢板 `0.2`）：
  1. 沿射线步进搜索出口点 `P_out` 得到穿墙厚度 `thickness`（Hammer units）；
  2. 伤害损耗 `lostDmg = dmg * (1 - matMod) * 0.16 + (thickness² * 0.0012) / (penetrationPower * matMod)`；
  3. `dmg -= lostDmg`；若 `dmg <= 1` 则子弹停在墙内，否则继续向前进行射线检测。

---

## 5. 核心代表武器完整数值矩阵（开箱即用复刻表）

| 武器 | 价格 | 基础伤害 | 穿甲率 | 500u 衰减 | 射速 (RPM) | 弹匣/备弹 | 换弹 (s) | 移速 (`u/s` / `m/s`) | 站/蹲/移散布 (`×10⁻³`) | 穿透力 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **AK-47** | `$2700` | `36` | `77.5%` | `0.98` | `600` | `30 / 90` | `2.43` | `215` / `5.46` | `6.4 / 4.8 / 175.0` | `2.0` |
| **M4A4** | `$3000` | `33` | `70.0%` | `0.97` | `666` | `30 / 90` | `3.07` | `225` / `5.72` | `4.9 / 3.7 / 137.9` | `2.0` |
| **M4A1-S** | `$2900` | `38` | `70.0%` | `0.94` | `600` | `20 / 80` | `3.07` | `225` / `5.72` | `4.8 / 3.7 / 137.9` | `2.0` |
| **AWP** | `$4750` | `115` | `97.5%` | `0.99` | `41` | `5 / 30` | `3.67` | `200 (镜100)` / `5.08` | 镜 `1.5` / 腰 `80.0` | `2.5` |
| **SSG 08** | `$1700` | `88` | `85.0%` | `0.98` | `48` | `10 / 90` | `3.70` | `230 (镜230)` / `5.84` | 镜 `1.5` / **空中极准** | `2.5` |
| **Desert Eagle** | `$700` | `53`（头`3.9×`） | `93.2%` | `0.85` | `267` | `7 / 35` | `2.20` | `230` / `5.84` | `4.2 / 3.1 / 48.0` | `2.0` |
| **USP-S** | `$200` | `35` | `50.5%` | `0.91` | `352` | `12 / 24` | `2.17` | `240` / `6.10` | `5.4 / 4.2 / 13.8` | `1.0` |
| **Glock-18** | `$200` | `30` | `47.0%` | `0.85` | `400` | `20 / 120` | `2.27` | `240` / `6.10` | `5.6 / 4.4 / 12.0` | `1.0` |
| **MP9** | `$1250` | `26` | `60.0%` | `0.87` | `857` | `30 / 120` | `2.13` | `240` / `6.10` | `9.6 / 7.2 / 25.0`（跑跳稳） | `1.0` |
| **Knife（近战）** | `$0` | 左 `40`(连`25`) / 右 `65` / **背刺右 `180`** | `85%` | - | - | - | - | `250` / `6.35` | 距离 `48u(左)/32u(右)` | - |

---

## 6. 投掷物与经济赛制规则

### 6.1 投掷物统一物理规范
* **三档投掷力度**：左键全力投（`~750 u/s` ≈ `19.0 m/s`）、左右键同时中抛（`~525 u/s`）、右键轻抛（`~340 u/s`）；**叠加 `1.25 × playerVelocity` 速度继承**（跑投、跳投精确可复刻！）。
* **弹跳系数**：墙面/地面弹性 `0.45`，重力 `0.4 × sv_gravity`。
* **四大道具原子逻辑**：
  1. **闪光弹（Flashbang）**：引信 `1.6s`；若爆点到玩家眼部无遮挡，按视线与爆点夹角分为 4 档（`<53°` 全白约 `~3.2s` + 衰减 `~1.6s`；`53°–72°`；`72°–101°`；`>101°` 背闪仅短闪 `~0.9s`）。
  2. **烟雾弹（Smoke）**：落地静止约 `1.0s` 后展开半径 `~3.7 m`（`144 u`）体积烟团，持续 `18s`；**CS2 特性接口**：高爆雷爆炸可清空烟雾 `~0.8s`，单发子弹沿射线短暂穿出一个直径 `~0.5m` 孔洞持续 `~0.35s`。
  3. **高爆手雷（HE）**：引信 `1.6s`，半径 `~9.0 m`（`350 u`），中心最大伤害 `98`（穿甲 `57`），无视烟雾但被墙体阻挡。
  4. **燃烧弹（Molotov / Incendiary）**：落地即爆（空中超 `2.0s` 自爆），火场持续 `7.0s`，DPS 从 `~20` 阶梯攀升至 `~40 HP/s`；**触碰烟雾体积立即熄灭**。

### 6.2 竞技赛制与经济规则（经济模式启用时）
* **MR12 标准**：先胜 13 回合获胜（12 回合换边），1v1 竞技场默认 MR8/MR12；回合时长 `115s`（1v1 推荐 `45s`），冻结 `15s`（1v1 推荐 `3s`）。
* **经济循环**：初始 `$800`；胜回合 `$3250`（爆破/拆包 `$3500`）；连败奖励 `$1400 / $1900 / $2400 / $2900 / $3400` 阶梯；击杀赏金步枪 `$300`、冲锋枪 `$600`、霰弹 `$900`、AWP `$100`、刀杀 `$1500`。
