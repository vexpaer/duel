# Titanfall 2（泰坦陨落 2 / TTF2）原子级完全复刻调研文档

> **目标**：可直接对照本文档 1:1 复刻 Titanfall 2 铁驭（Pilot）的高速立体机动体系（滑墙、蹬墙跳、Slide-Hop、Air-Strafe、Lurch / Tap-Strafe、钩爪甩荡）、零负担跑打枪械手感与标志性铁驭装备。
> **引擎单位换算**：Respawn 魔改 Source 引擎，`1 u = 0.0254 m`（游戏内测速 HUD 常用 `kph`：`1 kph = 0.2778 m/s ≈ 10.936 u/s`）。

---

## 1. 视角、碰撞体与生命回复规范

| 属性 | Titanfall 2 精确值 | SI 等效值 |
| :--- | :--- | :--- |
| **推荐默认水平 FOV** | `90° – 110°`（高速机动普遍用 `110°`，且滑墙/刺激药动态叠加 `+8°~12°` FOV 速度感） | `110°`（支持动态 FOV 加速反馈） |
| **碰撞胶囊 / 盒尺寸** | 站立 `32 × 32 × 72 u`，下蹲 / 滑铲 `32 × 32 × 36 u`（眼高骤降至 `~32 u`） | 站高 `1.83 m` / 滑铲高 `0.92 m` |
| **最大生命值** | **`100 HP`**（无护甲层） | `100 HP` |
| **脱战自动回血** | 受伤后延迟 **`~4.0 s`** 启动，速率极快（约 **`~30–40 HP/s`**，约 2.5s 回满；兴奋剂 Stim 直接瞬间强制满速回血） | 鼓励高速脱离后立刻重返对枪 |
| **坠落伤害** | **无（`0`）**（铁驭跳跃背包自动缓冲，任何高度落地无伤） | `fallDamageEnabled: false` |
| **受击减速 Tagging** | **无（`0%`）** | 速度绝不被子弹打断 |
| **受击部位倍率** | Head **`1.5× – 2.0×`**（因枪而异，CAR 约 `1.4×–1.5×`，Kraber 全身一击死）/ Body `1.0×` / Legs `1.0×` | 腿部不减伤，贴合高速空中目标打击感 |

---

## 2. 移动物理：全 FPS 天花板级立体动量系统（完整算法）

### 2.1 核心常量与速度阶梯表
| 常量 / 状态 | Hammer (`u/s`) | 测速 HUD (`kph`) | SI (`m/s`) | 核心说明 |
| :--- | :---: | :---: | :---: | :--- |
| `sv_gravity` | `750 u/s²` | - | `19.05 m/s²` | 略轻于 CS2，滞空飘逸 |
| 普通起跳 / 二段跳初速 | `~270–290 u/s` | - | `~7.1 m/s` | 二段跳重置垂直速度并重新刷新 Lurch 窗口 |
| 行走（Walk） | `175 u/s` | `16.0 kph` | `4.45 m/s` | 非冲刺基础地速 |
| 冲刺（Sprint） | `260 u/s` | `23.8 kph` | `6.60 m/s` | 建议默认允许自动冲刺 |
| **滑铲启动爆发（Slide Boost）** | `~400–430 u/s` | `~37–39 kph` | `~10.2–10.9 m/s` | 速度 `> 220 u/s` 按蹲触发爆发冲量 |
| **滑墙目标速度（Wallrun）** | `~395–405 u/s` | `~36–37 kph` | `~10.0–10.3 m/s` | 贴墙后迅速拉升至此速度 |
| **蹬墙跳（Wallkick）** | 瞬时叠至 `~480–520 u/s` | `~44–48 kph` | `~12.2–13.2 m/s` | 离墙瞬间施加切向 + 法向 + 垂直爆发 |
| **Slide-Hop + Air-Strafe 链** | `550–700+ u/s` | `50–65+ kph` | `14.0–18.0+ m/s` | 地面不掉速、空中旋转持续微增 |
| Stim / Grapple 极限弹射 | `800–1100+ u/s` | `75–100+ kph` | `20–28+ m/s` | 物理无低速硬锁 |

### 2.2 核心五联动状态机完整伪代码（Wallrun + Slide-Hop + Double Jump + Lurch）

```ts
const TF2_GRAVITY = 19.05;               // m/s²
const TF2_SPRINT_SPEED = 6.60;           // m/s
const TF2_SLIDE_MIN_SPEED = 5.20;        // m/s (触发滑铲最低速度)
const TF2_SLIDE_BOOST = 3.80;            // m/s (平地进滑铲爆发加成，有 ~1.5s 连滑冷却防原地永动)
const TF2_SLIDE_FRICTION = 1.15;         // 极低滑铲摩擦，保证 Slide-Hop 触地几乎零掉速
const TF2_WALLRUN_SPEED = 10.20;         // m/s
const TF2_WALLRUN_GRAVITY_SCALE = 0.08;  // 贴墙几乎不掉高
const TF2_WALLRUN_MAX_TIME = 3.2;        // s
const TF2_WALLKICK_UP = 7.20;            // m/s
const TF2_WALLKICK_AWAY = 6.80;          // m/s
const TF2_WALLKICK_FORWARD_BOOST = 2.60; // m/s (切向加速，连环蹬墙越跳越快)
const TF2_LURCH_DURATION = 0.45;         // s (Respawn 引擎独有 Lurch 窗口!)
const TF2_LURCH_STRENGTH = 0.38;         // 单次按键折弯权重

function stepTF2Movement(p: PlayerState, cmd: UserCmd, dt: number, world: IWorldQuery) {
  // 0. 检测是否在空中触发 Wallrun（滑墙吸附）
  if (!p.onGround && !p.isWallrunning && p.wallAttachCooldown <= 0) {
    const wallHit = probeSideWalls(p, world, /*maxDist=*/0.55); // 左右双侧射线/扫掠
    if (wallHit && isValidWallAngle(p.vel, wallHit.normal, /*maxDeg=*/70)) {
      const sameWall = p.lastWallNormal && dot(p.lastWallNormal, wallHit.normal) > 0.92;
      if (!sameWall && lengthXZ(p.vel) >= 4.0) {
        enterWallrun(p, wallHit);
      }
    }
  }

  // 1. 滑墙态（WALLRUN）
  if (p.isWallrunning) {
    p.wallrunTimer += dt;
    p.extraJumpsRemaining = 1; // 贴墙立即刷新二段跳！

    // 计算沿墙切线方向（朝向玩家前进一侧）
    const tangent = computeWallTangent(p.wallNormal, p.lookForward);
    const currentAlongWall = dotXZ(p.vel, tangent);
    // 加速到至少 TF2_WALLRUN_SPEED（如果原本速度更快，则保留更高速度！）
    const targetAlong = Math.max(currentAlongWall, TF2_WALLRUN_SPEED);
    const newAlong = moveTowards(currentAlongWall, targetAlong, 24.0 * dt);
    p.vel.x = tangent.x * newAlong;
    p.vel.z = tangent.z * newAlong;
    // 微弱向下重力，前期甚至允许极轻微上扬弧线
    p.vel.y = Math.max(p.vel.y - TF2_GRAVITY * TF2_WALLRUN_GRAVITY_SCALE * dt, -1.8);

    // 视角向远离墙面一侧平滑倾斜 ±14°
    p.cameraRollTarget = p.wallSide * 14.0;

    // 蹬墙跳（Wallkick）！
    if (cmd.buttons.jump && !p.jumpHeldPrev) {
      // 极短触墙内起跳（Wallkick Window < 0.25s）获得满额切向爆发加速！
      const kickBonus = p.wallrunTimer < 0.25 ? TF2_WALLKICK_FORWARD_BOOST : TF2_WALLKICK_FORWARD_BOOST * 0.55;
      p.vel.x += p.wallNormal.x * TF2_WALLKICK_AWAY + tangent.x * kickBonus;
      p.vel.z += p.wallNormal.z * TF2_WALLKICK_AWAY + tangent.z * kickBonus;
      p.vel.y = TF2_WALLKICK_UP;
      exitWallrun(p, /*saveLastWall=*/true);
      p.lurchTimer = TF2_LURCH_DURATION; // 刷新 Lurch 窗口
    } else if (p.wallrunTimer >= TF2_WALLRUN_MAX_TIME || !stillTouchingWall(p, world) || cmd.buttons.crouch) {
      exitWallrun(p, /*saveLastWall=*/true);
    }
  }
  // 2. 地面态（GROUND / SLIDE / SLIDE-HOP）
  else if (p.onGround) {
    p.lastWallNormal = null;
    p.extraJumpsRemaining = 1;
    p.cameraRollTarget = 0;

    const speed = lengthXZ(p.vel);
    // 空中提前按住下蹲落地，或冲刺按蹲 -> 自动切入滑铲（Slide-Hop 核心前提！）
    if (cmd.buttons.crouch && !p.isSliding && speed >= TF2_SLIDE_MIN_SPEED) {
      p.isSliding = true;
      if (p.slideBoostCooldown <= 0 && speed < 10.5) {
        const dir = normalizeXZ(p.vel);
        p.vel.x += dir.x * TF2_SLIDE_BOOST;
        p.vel.z += dir.z * TF2_SLIDE_BOOST;
        p.slideBoostCooldown = 1.6; // 防止平地无限原地起滑永动机
      }
    }

    // 滑铲中或落地起跳 -> Slide-Hop 完美无损保留水平速度！
    if (cmd.buttons.jump && !p.jumpHeldPrev) {
      p.vel.y = 7.10;
      p.onGround = false;
      p.isSliding = false;
      p.lurchTimer = TF2_LURCH_DURATION; // 开启 0.45s Lurch 窗口
    } else if (p.isSliding) {
      // 滑铲更新：极低摩擦 + 下坡重力投影加速 + 轻微转向操控
      applySlidePhysics(p, cmd, dt, TF2_SLIDE_FRICTION, /*downhillAccel=*/18.0);
      if (!cmd.buttons.crouch || lengthXZ(p.vel) < 3.5) p.isSliding = false;
    } else {
      // 常规奔跑 / 冲刺（Source 加速模型）
      applyGroundAccelAndFriction(p, cmd, dt, TF2_SPRINT_SPEED, /*accel=*/10.0, /*friction=*/5.5);
    }
  }
  // 3. 空中态（AIR-STRAFE + DOUBLE JUMP + LURCH / TAP-STRAFE）
  else {
    p.cameraRollTarget = 0;
    p.vel.y -= TF2_GRAVITY * dt;

    // 3a. 二段跳（Double Jump）
    if (cmd.buttons.jump && !p.jumpHeldPrev && p.extraJumpsRemaining > 0) {
      p.extraJumpsRemaining--;
      p.vel.y = 7.10;
      p.lurchTimer = TF2_LURCH_DURATION; // 二段跳同样开启全新 Lurch 窗口！
    }

    // 3b. Respawn 独有 Lurch 引擎（Tap-Strafing 原子公式！）
    if (p.lurchTimer > 0) {
      p.lurchTimer = Math.max(0, p.lurchTimer - dt);
      // 仅在玩家"新按下"任意方向键（WASD 上升沿，含滚轮绑定 +forward）时触发 Lurch！
      if (cmd.hasNewDirectionalPress) {
        const lurchDir = computeHorizontalWishDir(cmd.yaw, cmd.forwardMove, cmd.sideMove);
        const speed = lengthXZ(p.vel);
        const decay = p.lurchTimer / TF2_LURCH_DURATION; // 窗口越靠前折弯越强
        const blend = TF2_LURCH_STRENGTH * decay;
        // 向量混合并近似保持原速率大小（夹角 <= 90° 几乎无损，> 90° 适度减速）
        const cosAngle = clamp(dot(normalizeXZ(p.vel), lurchDir), -1, 1);
        const speedPreserve = cosAngle >= 0 ? 1.0 : lerp(0.75, 1.0, (cosAngle + 1));
        const blended = normalizeXZ({
          x: p.vel.x * (1 - blend) + lurchDir.x * speed * blend,
          z: p.vel.z * (1 - blend) + lurchDir.z * speed * blend,
        });
        p.vel.x = blended.x * speed * speedPreserve;
        p.vel.z = blended.z * speed * speedPreserve;
      }
    }

    // 3c. Source 经典 Air-Strafe 旋转加速（airAccel 较高，如 15~20，airWishCap 约 0.85 m/s）
    applySourceAirAccelerate(p, cmd, dt, /*airAccel=*/18.0, /*airWishCap=*/0.85);
  }

  stepSlideMoveCapsule(p, dt, world);
}
```

---

## 3. 钩爪（Grapple）物理绳摆与弹弓甩荡算法（`GrappleAbility`）

Titanfall 2 的钩爪**绝不是直线匀速拉过去**，而是一个**可变长牵引摆（Slingshot Pendulum）**：
1. 发射射程：`~30 m`（命中任意世界墙面/地面固定锚点 `anchorPos`）；
2. **持续张力（每 Tick 更新）**：
   * 计算从玩家指向锚点的单位向量 `toAnchor`；
   * 施加牵引加速度：`pullAccel = toAnchor * 28.0 m/s²`；
   * **核心甩荡秘诀（View-Bias Swing）**：同时向玩家当前**视线水平朝向（`lookDir`）**施加切向辅助加速度 `lookDir * 14.0 m/s²`！当玩家把准星偏离锚点 `45°–75°` 并配合 `Air-Strafe` 和二段跳时，玩家会绕锚点画出一个大弧线并在最高点自动/手动断开，获得高达 `20–28 m/s` 的弹弓飞跃速度！
3. **自动断绳条件**：距离锚点 `< 2.2 m`、视线与锚点夹角超过 **`95°`**（甩过头自动脱钩）、主动按蹲/再次按技能键取消、或超时 `3.5s`。
4. **冷却按消耗返还**：TF2 特色细节——钩爪有 2 层充能（或按挂绳时长动态扣减冷却，短点一下只扣少量 CD！）。

---

## 4. 武器体系与核心代表枪械数值表

Titanfall 2 射击手感两大特征：
1. **极高的高速腰射精准度**：SMG（CAR / Alternator / R-97）在奔跑、滑铲、滑墙和二段跳中**几乎没有移动散布惩罚**，鼓励全程不减速高速对枪。
2. **两极分化的异构枪池**：超稳 Hitscan 自动步枪/冲锋枪 + 高风险超高收益抛射物武器（Kraber / EPG / Mastiff / Softball）。

| 武器 | 弹道插件类型 | 伤害（近 → 远 / 爆头倍率） | 射速 (RPM) | 弹匣 | 换弹 (s) | 专属手感与物理特征 |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| **CAR SMG** | `Hitscan`（极低腰射散布） | `25 → 13`（`19m–57m` 衰减），头 `1.4×` | **`846`** | `30` | `2.1` | 移动/滑墙腰射近乎激光，轻微可控上跳 |
| **Alternator** | `Hitscan`（双管交替水平跳） | `35 → 18`，头 `1.5×` | `600` | `20` | `1.9` | **独特机制**：纯水平微幅左右交替后坐力，点射（Tap-fire）100% 零散布激光！ |
| **R-201 / R-101** | `Hitscan`（全能步枪） | `25 → 15`，头 `1.5×` | `810` | `24` | `2.2` | ADS 极稳，腰射略逊于 CAR |
| **R-97** | `Hitscan`（超高射速冲锋） | `20 → 12`，头 `1.5×` | **`1080`** | `40` | `2.1` | 泼水近战怪兽 |
| **Kraber-AP** | **`GravityProjectile`**（弹速 `~160 m/s`，带重力下坠） | **全身 `150`（任何部位一击必杀！）** | `~38`（拉栓） | `4` | `3.2` | 高速空中甩狙传奇武器；必须预判提前量与下坠 |
| **EPG-1** | **`ExplosiveProjectile`**（恒速 `~35 m/s`，**零重力直线**） | **直击 `200`（一击必杀）** / 溅射 `90→15`（半径 `3.5m`） | `67` | `5` | `2.4` | **支持脚下自爆火箭跳加速**（轻度自伤 + 强击退） |
| **Mastiff** | **`MultiProjectile`**（水平一字排开 `8` 枚发光弹丸） | 单丸 `19`（满中 `152`），近距一枪毙命 | `96` | `4` | 单发装填 | 弹丸水平横排分布，ADS 收窄水平扇面 |
| **Wingman Elite** | **`FastProjectile`**（高速精准左轮弹丸） | 身体 `55` / 爆头 **`110`（一枪头！）** | `156` | `6` | `2.0` | 腰射与空中 **100% 绝对精准无散布** |

---

## 5. 铁驭战术与投掷物插件清单
* **Stim（兴奋剂）**：持续 `~2.5s` 移速上限 `+45%` + 瞬间全速回血，CD `~18s`。
* **Phase Shift（相位穿梭）**：`~0.3s` 过渡后进入异次元 `2.0s`（碰撞掩码切换为仅碰世界、免疫全部伤害、全图隐身、不可开火；脱离瞬间若与敌方重叠则触发相位瞬杀/推开）。
* **Gravity Star（引力星）**：抛射物粘附表面，激活 `~1.8s` 半径 `~5m` 强向心引力场：拉住敌人 + **每 Tick 对途经半径内的所有抛射物施加向心加速度弯曲弹道** + 结束瞬间向外爆炸（可用于经典的 **Grav-Star Boost 弹射起步**！）。
* **Frag Grenade（可捏手雷）**：引信 `4.0s` 支持长按捏雷（Cooking）实现空中瞬爆，也可用于极速 **Frag Boost 炸飞起步**。
