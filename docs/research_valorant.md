# Valorant（无畏契约）原子级完全复刻调研文档

> **目标**：可直接对照本文档写出 1:1 还原 Valorant 移动刹车手感、随机摆动弹道、ADS 机制、护盾吸收、强 Tagging 与特工技能体系的 `valorant` 预设与插件。
> **引擎单位**：Unreal Engine 4 原生采用厘米（`cm`），本文全部规范为 **SI（米 `m` / 秒 `s`）**（`100 cm = 1 m`）。

---

## 1. 视角、碰撞体与骨骼 Hitbox 规范

| 属性 | Valorant 精确规范 | 工程复刻要点 |
| :--- | :--- | :--- |
| **水平 FOV** | **固定 `103°`（16:9）**（垂直约 `70.53°`），不可调高 | 房间预设开启 `fovPolicy: 'locked_uniform', fovDefault: 103` |
| **权威 Tick** | **`128 Hz`**（`dt = 7.8125 ms`） | 房间默认可配 `64Hz / 128Hz`（Cloudflare DO 支持 64Hz 稳定运行，本地/高配支持 128Hz） |
| **玩家胶囊碰撞体** | 半径 `~0.40 m`，站立高度 `1.80 m`（眼高 `1.62 m`），下蹲高度 `1.28 m`（眼高 `1.12 m`） | 相比 CS 的尖角 AABB，圆柱/胶囊体贴墙更顺滑 |
| **受击部位倍率** | **Head `4.0×`（部分枪为独立数值表）** / **Body `1.0×`**（胸腹统一，无 CS 的肚子 `1.25×`！） / **Legs `0.85×`** | 特别注意：Valorant 胸和腹同一伤害，且腿部倍率高达 `0.85×`（而非 CS 的 `0.75×`） |
| **敌方高亮描边** | **视野内高对比度轮廓高亮**（可选红 / 紫 / 黄） | 表现层通过 Outline Pass 强制保证极端清晰可读性 |

---

## 2. 移动物理：低速、极速刹停与重度 Tagging

### 2.1 速度矩阵（按武器与姿态）
| 状态 / 持有武器 | 跑步速度 (`m/s`) | 静步 (`55%`, 静音) | 下蹲 (`~45%`) | ADS 开镜速度 |
| :--- | :---: | :---: | :---: | :---: |
| **近战刀（Knife）** | **`6.75 m/s`** | `3.71 m/s` | `3.04 m/s` | - |
| **手枪（Classic / Ghost / Sheriff）** | **`5.73 m/s`** | `3.15 m/s` | `2.58 m/s` | - |
| **冲锋枪（Spectre）** | **`5.73 m/s`** | `3.15 m/s` | `2.58 m/s` | `~4.35 m/s` (`76%`) |
| **步枪（Vandal / Phantom）** | **`5.40 m/s`** | `2.97 m/s` | `2.43 m/s` | `~4.10 m/s` (`76%`) |
| **重狙（Operator）** | **`5.13 m/s`** | `2.82 m/s` | `2.31 m/s` | `~3.90 m/s` (`76%`) |

### 2.2 精确移动与「指数 + 线性双段快刹停」算法
Valorant 最核心的移动手感秘密：**松开移动键后，减速不是纯指数拖尾，而是「指数阻尼 + 强常量线性摩擦」叠加**，因此松键仅需 **`~75–90 ms`** 就掉进精准射击死区（远快于 CS2 的 `~140 ms`）；反向按急停键仍可再快约 `15–25 ms`！

```ts
// 社区实测拟合的 Valorant 地面运动学参数
const VAL_GRAVITY = 21.5;              // m/s² (跳跃滞空偏干脆，跳高约 1.15m)
const VAL_JUMP_VELOCITY = 7.03;        // m/s
const VAL_GROUND_ACCEL = 38.0;         // m/s² (约 140ms 达到满速 5.4 m/s)
const VAL_EXP_FRICTION = 3.3;          // 指数阻尼系数 (1/s)
const VAL_FLAT_BRAKE = 28.6;           // 线性强刹停减速度 (m/s²)
const VAL_AIR_ACCEL = 6.5;             // 弱空中微调，无法像 Source 旋转跳无限加速
const VAL_BHOP_SPEED_CAP_RATIO = 1.02; // 落地强裁剪，禁止连续连跳超速

function stepValorantMovement(p: PlayerState, cmd: UserCmd, dt: number, world: IWorldQuery) {
  let maxSpeed = p.activeWeapon.valRunSpeed;
  if (p.isCrouching) maxSpeed *= 0.45;
  else if (p.isADS) maxSpeed *= 0.76;
  else if (cmd.buttons.walk) maxSpeed *= 0.55;

  // 1. 强 Tagging 压制：中弹瞬间速度被强制压至 ~25-30% 并锁定约 0.5s
  if (p.taggingTimer > 0) {
    const tagFactor = lerp(0.25, 1.0, 1.0 - p.taggingTimer / 0.5);
    maxSpeed *= tagFactor;
    p.taggingTimer = Math.max(0, p.taggingTimer - dt);
  }

  const wishDir = computeHorizontalWishDir(cmd.yaw, cmd.forwardMove, cmd.sideMove);

  if (p.onGround) {
    if (cmd.buttons.jump && !p.jumpHeldPrev) {
      // 落地后起跳严格限制水平速度不超上限
      clampHorizontalSpeed(p.vel, maxSpeed * VAL_BHOP_SPEED_CAP_RATIO);
      p.vel.y = VAL_JUMP_VELOCITY;
      p.onGround = false;
    } else if (wishDir.length === 0) {
      // 关键：Valorant 指数 + 线性双段刹车 (Ae^-3.3t - 28.6t 微分形式)
      const speed = lengthXZ(p.vel);
      if (speed > 0.001) {
        const drop = (speed * VAL_EXP_FRICTION + VAL_FLAT_BRAKE) * dt;
        const newSpeed = Math.max(0, speed - drop);
        scaleXZ(p.vel, newSpeed / speed);
      }
    } else {
      // 按方向键加速（反向输入时叠加刹车，形成极脆的急停/Deadzone 射击）
      const targetVelX = wishDir.x * maxSpeed;
      const targetVelZ = wishDir.z * maxSpeed;
      const dot = dotXZ(p.vel, wishDir);
      const accel = dot < 0 ? (VAL_GROUND_ACCEL + VAL_FLAT_BRAKE) : VAL_GROUND_ACCEL;
      moveTowardsXZ(p.vel, targetVelX, targetVelZ, accel * dt);
    }
  } else {
    // 空中：仅允许有限微调，禁止通过空转叠加超速
    p.vel.y -= VAL_GRAVITY * dt;
    if (wishDir.length > 0) {
      const airMax = Math.max(lengthXZ(p.vel), maxSpeed);
      p.vel.x += wishDir.x * VAL_AIR_ACCEL * dt;
      p.vel.z += wishDir.z * VAL_AIR_ACCEL * dt;
      clampHorizontalSpeed(p.vel, airMax);
    }
  }

  // 绳索/滑索 (Ascender) 钩子状态优先覆写：在绳索上移动仍有轻微精准惩罚
  stepSlideMoveCapsule(p, dt, world);
}
```

### 2.3 受击减速（Tagging）精确特征
* 只要被任意非穿墙子弹命中（不论部位）：
  * 瞬间水平速度立刻乘以 `~0.25`（降低 **75%**，穿透墙体命中约降低 `35%`）；
  * 持续约 **`0.50 s`** 线性恢复；
  * 附带**经典机制细节**：因为被 Tagging 降速到了 `27.5%` 精准死区以下，受击者若原地反打反而会短暂进入“低速精准窗口”。

---

## 3. 射击、精准死区、随机摆动后坐力与 ADS 算法

### 3.1 精准移速死区（27.5% – 30% Deadzone）
* **Deadzoning（死区点射）**：当水平速度 `≤ 27.5% × maxSpeed`（持步枪为 **`≤ 1.485 m/s`**）时，移动误差为 **`0.0°`**！
* 超过 `30%` 后，移动误差立刻跃升（步枪跑步误差高达 `~3.0°–5.0°`，跳跃误差高达 `~8.0°–10.0°`）。
* 因此 Valorant 高手标志性的 **「A → 松手/反按瞬间开 1–2 枪 → D」** 节奏完全由上述刹车公式与 `27.5%` 死区共同决定。

### 3.2 `SeededSwayPatternRecoil` 插件（前段可控 + 后段 RNG 摆动 + 枪口预警）
这是 Valorant 与 CS2 **最本质的枪械底层分水岭**，必须做成独立后坐力插件：

```ts
interface ValRecoilState {
  shotCount: number;           // 当前连射计数
  pitchDeg: number;            // 当前累计垂直上扬角
  yawDeg: number;              // 当前累计水平偏移角
  swayDir: 1 | -1;             // 当前水平摆动方向
  swaySwitchTimer: number;     // 距离下一次随机换向还剩多少发
  visualBarrelYawHint: number; // 枪模枪管提前 1-2 发向即将摆动方向倾斜（供高手肉眼反压！）
  recoveryTimer: number;       // 停火后的复位进度
}

function onValorantShot(state: ValRecoilState, weapon: ValWeaponSpec, rng: DeterministicPRNG) {
  state.shotCount++;

  // 阶段 1（第 1 ~ protectedShots 发，例如 Vandal 前 4-5 发，Phantom 前 6 发）：
  // 几乎纯垂直稳定上升，极小水平偏移
  if (state.shotCount <= weapon.verticalPhaseShots) {
    state.pitchDeg = Math.min(weapon.maxPitchDeg, state.pitchDeg + weapon.verticalStep[state.shotCount - 1]);
    state.yawDeg += weapon.earlyYawBias * (state.shotCount * 0.15);
  } else {
    // 阶段 2（进入随机水平摆动区 RNG Horizontal Sway）：
    state.pitchDeg = Math.min(weapon.maxPitchDeg, state.pitchDeg + weapon.lateVerticalStep);

    // 换向倒计时归零 -> 使用确定性种子 PRNG 决定是否换向及持续发数（3~6 发）
    if (state.swaySwitchTimer <= 0) {
      state.swayDir = rng.nextFloat() < 0.5 ? 1 : -1;
      state.swaySwitchTimer = rng.nextInt(3, 6);
    }
    state.swaySwitchTimer--;

    // 水平摆动加速推进，碰到左右极限边界强制反弹
    const yawStep = weapon.horizontalSwayStep * state.swayDir;
    state.yawDeg += yawStep;
    if (Math.abs(state.yawDeg) >= weapon.maxYawDeg) {
      state.yawDeg = Math.sign(state.yawDeg) * weapon.maxYawDeg;
      state.swayDir = (state.swayDir * -1) as 1 | -1;
      state.swaySwitchTimer = rng.nextInt(2, 5);
    }

    // 关键细节：下一发即将换向时，提前给第一人称枪模注入视觉偏转提示！
    state.visualBarrelYawHint = state.swaySwitchTimer === 0 ? -state.swayDir : state.swayDir;
  }

  // 重置较长的复位计时器（步枪约 0.375s ~ 0.45s 完全复位；短点 < 3 发略快）
  state.recoveryTimer = state.shotCount <= 3 ? weapon.shortBurstResetSec : weapon.fullSprayResetSec;
}
```

### 3.3 ADS（右键开镜）独立行为规则
* 步枪（Vandal / Phantom / Bulldog / Guardian）右键开镜时：
  1. **视野缩放**：`1.25×`（Guardian `1.5×`，Operator `2.5× / 5.0×`）；
  2. **射速降低**：Vandal/Phantom 降至 **`90%`**（Bulldog 切换为高射速三连发！）；
  3. **首发散布收紧**：约缩小 `35%–45%`；
  4. **准星跟随后坐力**：ADS 状态下**相机中心准星直接绑定到实际后坐力落点**（不再需要凭感觉把准星拉到脚底）。

---

## 4. 护盾吸收与穿墙机制

### 4.1 `ValorantShield` 精确计算公式（恒定 66% 吸收）
```ts
// 护盾类型：Light (25), Regen (25 + 50 备用池，脱战 3s 后恢复), Heavy (50)
function applyValorantDamage(target: PlayerState, rawDamage: number) {
  let hpDmg = rawDamage;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, Math.floor(rawDamage * 0.66));
    target.shield -= absorbed;
    hpDmg = rawDamage - absorbed;
  }
  target.hp -= hpDmg;
}
```
> 典型断点验证：满血满重甲（`100 HP + 50 Shield = 150 EHP`），Vandal 爆头 `160` 一枪死；Phantom 中远距离爆头 `140` 留下 `10 HP`（经典 140 滴血残血！）。

### 4.2 墙体穿透分级（Low / Medium / High）
* Valorant 简化并强化了穿墙反馈：每把枪标记穿透等级 `Low`（手枪/冲锋枪）/ `Medium`（Vandal/Phantom）/ `High`（Sheriff/Guardian/Odin/Operator）；
* 地图每面墙体也标注可穿透等级；**穿墙后产生明显更深的弹孔视觉标记**（白色火花 = 穿透失败，黑色深弹孔 = 穿透成功，便于玩家实时判断能不能穿！）。

---

## 5. 核心代表武器精确数值表

| 武器 | 价格 | 射速 (`r/s` / `RPM`) | 弹匣 | 距离断点伤害（头 / 身 / 腿） | 首发散布（腰 / ADS） | ADS 倍率与变化 | 穿透 | 复位 (s) |
| :--- | :---: | :---: | :---: | :--- | :---: | :---: | :---: | :---: |
| **Vandal** | `2900` | `9.75` (`585`) | `25` | 全距离：**`160 / 40 / 34`**（无衰减） | `0.25° / 0.157°` | `1.25×`, 射速 `90%` | 中 | `0.375` |
| **Phantom** | `2900` | `11.0` (`660`) | `30` | `0–20m`: `156/39/33`<br>`20m+`: `140/35/29`（消音无烟内弹道） | `0.20° / 0.11°` | `1.25×`, 射速 `90%` | 中 | `0.35` |
| **Guardian** | `2250` | `5.25` (`315`) 半自动 | `12` | 全距离：**`195 / 65 / 49`** | `0.10° / 0.0°` | `1.5×` | **高** | `0.35` |
| **Operator** | `4700` | `0.60` (`36`) | `5` | 全距离：**`255 / 150 / 120`** | 镜 `0.0°` / 腰 `5.0°` | `2.5× / 5.0×` | **高** | - |
| **Marshall** | `950` | `1.50` (`90`) | `5` | 全距离：**`202 / 101 / 85`** | 镜 `0.0°` / 腰 `1.0°`（极准） | `3.5×` | 中 | - |
| **Sheriff** | `800` | `4.00` (`240`) | `6` | `0–30m`: `159/55/46`<br>`30m+`: `145/50/42` | `0.25°` | 无 | **高** | `0.40` |
| **Ghost** | `500` | `6.75` (`405`) | `15` | `0–30m`: `105/30/25`<br>`30m+`: `87/25/21` | `0.30°` | 无 | 低 | `0.32` |
| **Spectre** | `1600` | `13.33` (`800`) | `30` | `0–15m`: `78/26/22`<br>`15–30m`: `66/22/18` | `0.40°`（低跑打惩罚） | `1.15×`, 射速 `90%` | 低 | `0.30` |

---

## 6. 标志性特工技能插件蓝图（`IAbilityModule` 复刻规范）

为验证开放技能架构，列出 5 个最具代表性的 Valorant 1v1 / 战术技能原子实现规范：
1. **逐风冲刺（Tailwind Dash — Jett 原型）**：
   * 两段式激活：首次按 `E` 开启 `7.5s` 预备窗口 -> 再次按 `E` 沿当前 `WASD` 水平方向以 **`~26 m/s` 恒定速度冲刺 `0.30s`（位移 `~7.8m`）**，期间屏蔽重力并锁定开火，结束后 `~0.6s` 拔枪硬直。
2. **凌空跃起（Updraft — Jett 原型）**：
   * 瞬间将 `vel.y` 重置为 `~10.5 m/s`（垂直抬升约 `~5.0m`），空中可触发。
3. **闪光曲球（Curveball Flash — Phoenix 原型）**：
   * 左键向左弯曲、右键向右弯曲的短距高速抛射物，飞行 `~0.5s` 后引爆，视线内敌人全白 `1.5s`（背闪极短）。
4. **精准烟球（Dark Cover / Sky Smoke）**：
   * 生成半径 **`4.0 m`** 的**空心视觉球体**（球壳不透明、内部可见视野，区别于 CS 实心体积烟！），持续 `15s–19s`，落点精准可穿越墙体部署。
5. **空间锚点瞬移（Rendezvous — Chamber 原型）**：
   * 部署地面信标，玩家处于信标半径 `18m` 内按 `E` 经 `0.1s` 瞬间传送回信标坐标并进入短拔枪硬直，冷却 `30s`（可回收减 CD）。
