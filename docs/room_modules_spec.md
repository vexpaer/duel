# 房间内四大模块完整选项设计（MatchRuleset Specification）

> 本文档定义**开房 / 房间大厅内可配置**的全部规则选项。所有选项在底层统一映射为可序列化、可继承（`BasePreset + Overrides`）、可一键分享码导入导出的 `MatchRuleset` Schema。
>
> **边界说明**：键位绑定、鼠标灵敏度（含 `cm/360` 与各游戏换算）、准星绘制样式、画质档位、音量混音等属于**客户端个人设置（Client Preferences）**，不强制同步给其他玩家；但房间级全局规则可以提供「默认值」或「竞技公平范围限制」。

---

## 一、全局设置（`global`）

决定房间赛制、视觉风格策略、视角规范、生命护甲模型与底层仿真公平参数。

### 1.1 房间与赛制（`global.match`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 基础预设模板 | `presetBase` | `cs2` \| `valorant` \| `overwatch` \| `titanfall2` \| `the_finals` \| `custom` | 作为规则基线，修改任意项自动记录为差异覆写 |
| 对战模式 | `mode` | `duel_1v1` \| `arena_1v1_ladder` \| `round_elimination` \| `tdm` \| `ffa` \| `defuse` \| `control` \| `sandbox` | 1v1 单挑、多人并行 1v1 升降级排位赛（Arena Ladder）、团队歼灭、团死、混战、爆破/占点（预留）、自由调参靶场 |
| 人数上限 | `maxPlayers` | `1 – 10` | 支持单人靶场到 5v5 |
| 分队结构 | `teamFormat` | `1v1` ~ `5v5` \| `ffa` | 阵营对抗或个人混战 |
| 观战位开关与上限 | `allowSpectators` / `maxSpectators` | `boolean` / `0 – 6` | 支持裁判、好友观战或轮换排队 |
| 获胜目标 | `winScore` | `1 – 100` | 回合制为先胜回合数（如 9/13/16），死斗为击杀数（如 30/50） |
| 半场换边 | `halftimeSwap` | `boolean` | 达到半场回合自动交换阵营与出生边 |
| 加时赛规则 | `overtimeMode` | `none` \| `win_by_two` \| `sudden_death` | 平局处理 |
| 单回合时长 | `roundTimeSec` | `15 – 300s` | 回合倒计时 |
| 冻结准备时间 | `freezeTimeSec` | `0 – 20s` | 回合前锁移动、用于选配装/买枪 |
| 回合结束缓冲 | `postRoundTimeSec` | `1 – 10s` | 击杀后延时结算 |
| 赛前热身 | `warmupEnabled` / `warmupTimeSec` | `boolean` / `0 – 300s` | 自由进出试枪，全员就绪可提前开赛 |
| 复活延迟 | `respawnDelaySec` | `0 – 15s` | 死斗 / 混战复活耗时 |
| 复活保护时间 | `spawnProtectionSec` | `0 – 5s` | 复活瞬间无敌，开火即提前解除 |
| 友军伤害 | `friendlyFire` / `friendlyFireScale` | `boolean` / `0.0 – 1.0` | 团队模式友伤开关与比例 |

### 1.2 视觉风格、视角与战场可读性（`global.visuals`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 视觉风格主题包 | `visualPack` | `whitebox_pro` \| `tactical_pbr` \| `scifi_clean` \| `custom_manifest` | **全局视觉风格**：竞技白膜、高精度复刻模型包、社区自定义视觉包 |
| 视觉包强制策略 | `visualPackPolicy` | `default_allow_override` \| `force_room` | 允许玩家本地切回白膜保帧率，或强制全员统一主题 |
| 光照与氛围预设 | `lightingPreset` | `daylight_comp` \| `overcast` \| `dusk` \| `night_contrast` | 控制天空盒、阴影方向与高对比度光照 |
| FOV 控制策略 | `fovPolicy` | `range_limited` \| `locked_uniform` | 允许在区间内自调，或全员强制统一 FOV |
| 默认水平 FOV | `fovDefault` | `70° – 125°` | UI 附带 CS(90/106)、Val(103)、OW(103)、TF2(110) 快捷锚点 |
| 允许 FOV 上下限 | `fovMin` / `fovMax` | `70° – 130°` | 防止极端鱼眼破坏竞技公平 |
| 敌我轮廓描边 | `enemyOutlineMode` | `off` \| `line_of_sight` \| `always_high_contrast` | CS 关闭 vs Val/OW 视野内高亮描边 |
| 敌方血条显示 | `showEnemyHealthBar` | `off` \| `on_hit` \| `in_sight` | CS 关闭 vs OW/The Finals 显示头顶血条 |
| 命中飘字伤害 | `showDamageNumbers` | `off` \| `sandbox_only` \| `on` | 直观查看单发伤害与衰减 |
| 命中反馈标记 | `hitmarkerEnabled` | `boolean` | 准星命中/爆头十字反馈 |
| 雷达 / 小地图模式 | `radarMode` | `off` \| `teammates_only` \| `competitive_los` \| `always_reveal` | 经典竞技雷达（队友+视线发现+开火暴露）或全关 |
| 第三人称视角允许 | `allowThirdPerson` | `boolean` | 默认关闭，娱乐或特定技能可扩展 |

### 1.3 体型、受击盒与生命/护甲模型（`global.vitality`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 体型职业模式 | `bodyClassMode` | `uniform` \| `light_medium_heavy` | 全员统一标准体型，或 The Finals / OW 式多体型（分别绑定血量、移速与碰撞箱） |
| 全局受击盒缩放 | `hitboxScale` | `0.7x – 1.5x` | 调整整体受击宽容度 |
| 头部受击盒倍率 | `headHitboxScale` | `0.8x – 1.5x` | 单独微调爆头判定宽容度 |
| 基础最大生命值 | `maxHealth` | `1 – 1000`（默认 `100`） | 如 CS/Val `100`、OW `200–250`、The Finals `150/250/350` |
| 护甲机制类型 | `armorSystem` | `none` \| `cs_kevlar` \| `val_shield` \| `ow_layered` | CS 穿甲减伤 / Val 固定吸收盾 / OW 白血+黄甲+可回复蓝盾 |
| 最大护甲 / 护盾值 | `maxArmor` | `0 – 500` | 初始或可购上限 |
| 独立头盔机制 | `helmetEnabled` | `boolean` | 决定是否减免爆头伤害（如 M4 无头盔一枪 vs 有头盔两枪） |
| 脱战自动回血 | `autoRegenEnabled` | `boolean` | TF2 / The Finals / OW 脱战回复 |
| 自动回血触发延迟 | `autoRegenDelaySec` | `1.0 – 15.0s` | 最后一次受伤后的等待时间 |
| 自动回血速率 | `autoRegenRatePerSec` | `1 – 100 HP/s` | 每秒恢复血量 |
| 击杀回血（吸血） | `killHealAmount` | `0 – 200` | 1v1 死斗连杀常用 |
| 击杀自动补满弹匣 | `killInstantReload` | `boolean` | 快节奏练枪房常用 |
| 坠落伤害 | `fallDamageEnabled` / `fallSafeHeight` / `fallDamageScale` | `boolean` / `m` / `0 – 3x` | CS/Val 开，OW/TF2 通常关 |
| 自身爆炸伤害倍率 | `selfDamageScale` | `0.0 – 1.0` | 决定火箭跳/手雷自伤比例 |

### 1.4 底层竞技与体验控制（`global.rules`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 权威仿真频率 | `tickRate` | `64Hz` \| `128Hz` | 房间固定物理步长（Cloudflare DO 默认推荐 64Hz） |
| 延迟补偿回溯上限 | `lagCompMaxMs` | `0 – 250ms`（默认 `150ms`） | 命中判定最大历史回溯窗口 |
| 配装 / 经济规则 | `economyMode` | `free_loadout` \| `round_economy` \| `arena_weapon_cycle` \| `hero_kit` | 自由选枪、CS/Val 经济买枪、1v1 每回合轮换武器、英雄套装 |
| 局内切换配装 | `allowMidMatchSwap` | `never` \| `respawn_only` \| `spawn_zone` \| `anytime` | 适配不同模式的换枪/换角色习惯 |
| 房主实时热调参 | `allowLiveHostTuning` | `boolean` | 热身或靶场中改参数下一 Tick 直接生效 |
| 脚步声响度与半径 | `footstepAudioScale` | `0.0 – 2.0x` | 调整听声辨位权重（0 为完全静音） |
| 音频墙体遮挡 | `soundOcclusionEnabled` | `boolean` | 隔墙声音低通衰减 |
| 速度计 / 身法遥测 | `allowMovementHud` | `boolean` | 允许玩家开启实时速度、加速度、连跳同步率显示 |
| 守望先锋同款全对局回放 | `replayRecordingEnabled` / `replayVisibility` | `boolean` / `room_only` \| `shareable_code` | 自动录制完整对局并生成短回放码（支持任意双向拖拽、4大相机与世界破坏回溯） |
| 死亡回放（Killcam） | `killcamEnabled` | `boolean` | 复用底层回放流，阵亡后即时回放击杀视角 |

---

## 二、移动设置（`movement`）

整套引擎的手感灵魂。全部参数驱动同构运动学控制器，房间 UI 默认分为**基础常用**与**高级物理参数（专家折叠面板）**。

### 2.1 地面移动与急停（`movement.ground`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 加速物理模型 | `accelModel` | `source_quake` \| `instant_arcade` \| `heavy_inertia` | 经典 Quake/Source 矢量加速 vs OW 瞬时变向 vs 重惯性 |
| 基础地速 | `baseSpeed` | `2.0 – 15.0 m/s` | 持标准武器或基准移动速度（附 CS u/s 换算显示） |
| 静步速度倍率 | `walkSpeedScale` | `0.3 – 0.8` | 按住静步键的移速比例 |
| 静步完全静音 | `walkSilentFootsteps` | `boolean` | 静步是否彻底消除脚步声 |
| 后退速度倍率 | `backpedalScale` | `0.6 – 1.0` | 后退是否比前进慢 |
| 横移速度倍率 | `strafeScale` | `0.7 – 1.0` | 左右横拉速度比例 |
| 地面加速度 | `groundAccel` | `1.0 – 60.0` | 越高起步和 AD 变向越瞬间（CS ~5.5，OW 极高） |
| 地面摩擦力 | `groundFriction` | `0.5 – 20.0` | 越低滑步惯性越明显（决定急停必要性） |
| 急停阻尼临界速度 | `stopSpeed` | `0.5 – 5.0 m/s` | Source `sv_stopspeed`，低于阈值以固定阻尼刹停 |
| 反向急停加成 | `counterStrafeBonus` | `1.0 – 2.5x` | 按反方向键时的额外刹车倍率 |
| 持枪重量影响移速 | `weaponWeightScale` | `0.0 – 1.5x` | `0` 表示拿狙和拿刀一样快，`1` 为按武器重量缩放 |
| 开镜移速倍率 | `adsSpeedScale` | `0.2 – 1.0` | ADS 开镜状态移动衰减 |

### 2.2 冲刺与体力（`movement.sprint`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 允许冲刺 | `enabled` | `boolean` | CS/Val/OW多数关闭，TF2/The Finals 开启 |
| 冲刺速度倍率 | `speedScale` | `1.1 – 2.0x` | 冲刺时的最高地速倍率 |
| 允许冲刺方向 | `directionRule` | `forward_only` \| `forward_diagonal` \| `omnidirectional` | 限制只能向前冲刺或全向冲刺 |
| 冲刺举枪延迟 | `sprintToFireMs` | `0 – 400ms` | 冲刺打断开火的硬直（TF2 跑打可设为 `0`） |
| 自动冲刺允许 | `allowAutoSprint` | `boolean` | 允许玩家开启前推即自动冲刺 |
| 体力消耗机制 | `staminaEnabled` / `maxStamina` / `regenRate` | `boolean` / 数值 | 无限冲刺或受体力限制 |

### 2.3 下蹲与姿态（`movement.crouch`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 允许下蹲 | `enabled` | `boolean` | 下蹲总开关 |
| 蹲行速度倍率 | `speedScale` | `0.2 – 0.8` | 蹲下移动速度 |
| 下蹲高度比例 | `heightRatio` | `0.45 – 0.8` | 碰撞箱与第一人称视角压缩比 |
| 下蹲过渡时间 | `transitionMs` | `0 – 300ms` | 蹲起丝滑度 |
| 速蹲疲劳惩罚 | `spamPenaltyEnabled` | `boolean` | 连续快速蹲起变慢（CS2/Val 机制） |
| 空中缩腿蹲跳 | `airCrouchJumpEnabled` | `boolean` | 起跳后按蹲收腿以跳上更高掩体 |
| 允许趴下（预留） | `proneEnabled` | `boolean` | 默认关闭 |

### 2.4 跳跃、重力与空中控制（`movement.air`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 重力加速度 | `gravity` | `3.0 – 40.0 m/s²` | 决定滞空时间与跳跃沉重感 |
| 跳跃高度 / 初速度 | `jumpHeight` | `0.5 – 4.0 m` | 换算为精确垂直起跳速度 |
| 空中控制模型 | `airControlModel` | `source_airstrafe` \| `direct_control` \| `locked_arc` | Source 旋转跳加速 / OW 自由变向 / 硬核抛物线锁死 |
| 空中加速度 | `airAccel` | `0 – 200` | Source `sv_airaccelerate`，决定空转弯与加速强度 |
| 空中速度投影上限 | `airSpeedCap` | `0.3 – 5.0 m/s` | 控制旋转跳单帧增益上限（Source 经典 `30 u/s` 概念） |
| 空中阻尼 | `airDrag` | `0.0 – 2.0` | 空中水平速度自然衰减 |
| 离台宽容时间 | `coyoteTimeMs` | `0 – 150ms` | 走下台阶边缘瞬间仍可起跳 |
| 预输入跳跃缓冲 | `jumpBufferMs` | `0 – 150ms` | 落地前提前按空格自动衔接跳跃 |
| 二段跳 / 多段跳 | `extraAirJumps` | `0 – 3` | `1` 即 TF2/源氏二段跳 |
| 额外跳高度倍率 | `extraJumpHeightScale` | `0.5 – 1.5x` | 二段跳相对一段跳的高度 |
| 额外跳方向重置 | `extraJumpRedirect` | `0.0 – 1.0` | 二段跳能否彻底扭转原有水平惯性方向 |
| **Lurch / Tap-Strafe 空中急转** | `lurchEnabled` / `lurchWindowSec` / `lurchStrength` | `boolean` / `0.1 – 0.6s` / `0.0 – 1.0` | Respawn（TF2/Apex）独有起跳窗口内方向键瞬时折弯机制 |

### 2.5 连跳（Bhop）与动量系统（`movement.bhop`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 自动连跳 | `autoBhop` | `boolean` | 按住空格落地自动无缝起跳 |
| 完美连跳判定窗 | `perfectWindowTicks` | `1 – 6 ticks` | 手动连跳触发保留的帧窗口 |
| 普通落地减速 | `landingSlowdown` | `0.0 – 0.8` | 落地瞬间扣除的速度比例（CS/Val 落地粘滞感来源） |
| 连跳动量保留率 | `speedRetention` | `0.5 – 1.05` | 完美连跳保留多少上一跳的水平速度 |
| 连跳速度硬上限 | `speedCapMultiplier` | `1.0 – 4.0x` \| `unlimited` | 相对基础地速的最大允许速度（CS ~1.15x，TF2 极高） |
| 超速软拉回衰减 | `overCapDecay` | `0.0 – 1.0` | 超速时温和衰减还是像 CS2 一样瞬间拉回 |
| 斜坡加速 / 冲浪 | `surfAndSlopeBoost` | `boolean` | 支持在陡坡滑行（Surf）与坡顶跃升动量转换 |

### 2.6 滑铲系统（`movement.slide`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 启用滑铲 | `enabled` | `boolean` | TF2 / The Finals / Apex 核心开关 |
| 触发最低速度 | `minTriggerSpeed` | `2.0 – 10.0 m/s` | 低于此速度按下蹲则执行普通下蹲 |
| 滑铲初始爆发加速 | `initialBoost` | `0.0 – 8.0 m/s` | 进滑铲瞬间获得的冲量 |
| 滑铲最高速度上限 | `maxSpeed` | `6.0 – 25.0 m/s` | 含下坡累计后的极限滑铲速度 |
| 滑铲地面摩擦 | `friction` | `0.2 – 8.0` | 平地滑铲减速快慢 |
| 下坡滑铲加速度 | `downhillAccel` | `0.0 – 25.0 m/s²` | 沿斜坡下滑越滑越快 |
| 滑铲转向操控度 | `steerControl` | `0.0 – 1.0` | 滑铲时左右微调方向的能力 |
| 滑铲最小时长 / 最大时长 | `minDurationSec` / `maxDurationSec` | `0.2 – 3.0s` | 控制滑铲节奏 |
| 滑铲冷却与连续疲劳 | `cooldownSec` / `chainFatigue` | `0.0 – 3.0s` / `boolean` | 防止平地原地无限滑铲永动机 |
| **滑铲跳动量继承（Slide-Hop）** | `slideHopEnabled` | `boolean` | 滑铲过程中起跳保留全额水平速度（TF2 身法核心） |
| 滑铲允许射击与散布倍率 | `allowFire` / `spreadScale` | `boolean` / `0.5 – 3.0x` | 滑铲中是否可开火/开镜及精准惩罚 |

### 2.7 滑墙 / 蹬墙跑与攀爬（`movement.wallrun`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 启用滑墙 | `enabled` | `boolean` | Titanfall 2 / 卢西奥核心开关 |
| 贴墙最低入射速度 | `minEntrySpeed` | `1.0 – 10.0 m/s` | 空中触墙自动吸附的速度门槛 |
| 允许吸附夹角 | `maxEntryAngleDeg` | `15° – 75°` | 相对墙面的最大撞墙角度 |
| 滑墙目标速度 / 倍率 | `speedMultiplier` | `1.0 – 2.2x` | 墙面奔跑时的加速目标 |
| 贴墙重力倍率 | `gravityScale` | `0.0 – 0.6` | `0` 为水平贴墙飞行，`0.15` 为微缓下坠 |
| 单次贴墙最大时长 | `maxDurationSec` | `0.5 – 6.0s` | 超时自动脱离墙面 |
| 滑墙镜头倾角 | `cameraTiltDeg` | `0° – 20°` | 增强速度感（客户端可单独调低防晕） |
| 蹬墙跳垂直推力 | `walljumpUpVelocity` | `3.0 – 12.0 m/s` | 离墙起跳高度 |
| 蹬墙跳法向离墙推力 | `walljumpAwayVelocity` | `2.0 – 12.0 m/s` | 蹬离墙面的横向推力 |
| **蹬墙跳切向爆发加速** | `walljumpForwardBoost` | `0.0 – 6.0 m/s` | 连续换墙蹬跳越跑越快的核心参数 |
| 允许同墙二次吸附 | `allowSameWallReattach` | `boolean` | 关闭则必须换另一面墙或落地重置 |
| 矮墙翻越（Mantle） | `mantleEnabled` / `mantleMaxHeight` | `boolean` / `0.8 – 2.5m` | 贴近掩体边缘自动/按空格翻越 |
| 垂直爬墙（Wall Climb） | `wallClimbEnabled` / `wallClimbMaxHeight` | `boolean` / `2.0 – 8.0m` | 源氏/半藏式垂直攀墙 |

### 2.8 受击减速与环境交互（`movement.interaction`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 受击减速（Tagging） | `taggingEnabled` | `boolean` | 中弹后速度骤降（CS/Val 核心机制） |
| 受击减速强度 | `taggingStrength` | `0% – 85%` | 最高减速幅度 |
| 受击减速持续时间 | `taggingDurationSec` | `0.1 – 1.5s` | 恢复正常速度耗时 |
| 武器伤害关联减速 | `taggingDamageScaled` | `boolean` | 大威力步枪比冲锋枪减速更狠 |
| 爆炸与技能击退倍率 | `knockbackScale` | `0.0 – 3.0x` | 调整火箭跳、冲击波等位移效果 |
| 最大可行走坡度 | `maxSlopeDeg` | `30° – 60°` | 超过该坡度进入滑落/冲浪判定 |
| 梯子互动与斜向加速 | `laddersEnabled` / `ladderStrafeBoost` | `boolean` / `boolean` | 支持 CS 经典斜爬加速 |

---

## 三、武器与技能设置（`arsenal`）

> **架构铁律**：武器与技能底层采用**无限制插件化行为管线**（见 `game_spec.md` 第 4 节），不同游戏的武器与技能**不需要共用同一套固定底层逻辑**（例如 CS 固定弹道表、Val 随机枪口摆动、OW/The Finals 蓄力弓箭、宽弧近战与盾反、光束、猎空 3 秒状态回溯、去物质化破墙各自运行独立行为模块）。房间内「全局法则」仅提供便捷倍率覆写，各武器/技能插件默认按自身原生机制执行。

### 3.1 全局射击倍率与通用法则（`arsenal.gunplay`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 移动散布惩罚倍率 | `moveInaccuracyScale` | `0.0 – 2.0x` | 乘算到各武器自身移动散布模块（`0.0` 为全武器跑打精准） |
| 精准射击移速阈值覆写 | `accurateSpeedRatioOverride` | `per_weapon` \| `0.05 – 1.0` | 默认跟随武器/流派（CS `0.34` / Val `0.275`），或全局强制统一 |
| 空中散布惩罚倍率 | `airInaccuracyScale` | `0.0 – 2.0x` | 乘算到各武器空中散布惩罚 |
| 下蹲精准 / 稳枪加成 | `crouchAccuracyBonus` | `0% – 60%` | 下蹲减少散布与后坐力 |
| 后坐力模式覆写 | `recoilModelOverride` | `per_weapon_native` \| `fixed_pattern` \| `semi_random_sway` \| `visual_kick_only` | 默认 **`per_weapon_native`**（保留每把武器原生独立后坐力插件），也可强制全员统一 |
| 全局后坐力强度 | `recoilScale` | `0.0 – 2.0x` | 整体调轻或加重压枪难度 |
| 全局随机散布倍率 | `spreadScale` | `0.0 – 2.0x` | `0` 为全激光枪 |
| 受击镜头上扬（Aim Punch） | `aimPunchEnabled` / `aimPunchScale` | `boolean` / `0 – 2x` | 无甲/破甲中弹时准星抖动 |
| 子弹穿墙（Wallbang） | `penetrationEnabled` / `penetrationScale` | `boolean` / `0 – 2x` | 基于材质厚度扣减伤害与穿透次数 |
| 全局伤害倍率 | `globalDamageScale` | `0.2 – 5.0x` | 一键调节 TTK |
| 爆头倍率覆盖 | `headshotMultiplierMode` | `per_weapon` \| `override_value` | 跟随单枪配置，或全局统一覆盖（如 `2.0x` / `4.0x`） |
| **仅爆头有效模式** | `headshotOnly` | `boolean` | 1v1 练定位爆头必备 |
| 弹药消耗规则 | `ammoMode` | `native` \| `limited` \| `infinite_reserve` \| `bottomless_mag` | 跟随武器原生（如弓箭无限、The Finals 无限备弹）或全局强制 |
| 换弹速度倍率 | `reloadSpeedScale` | `0.5 – 2.5x` | 全局快慢换弹 |
| 切枪速度倍率 | `switchSpeedScale` | `0.5 – 2.5x` | 影响瞬狙切刀、副武器补枪节奏 |
| 阵亡武器掉落 | `dropWeaponsOnDeath` | `boolean` | 允许拾取地上武器 |

### 3.2 开放武器池与单武器插件微调（`arsenal.weapons`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 装备槽位结构 | `slotLayout` | `{ primary, secondary, melee }` | 如 1 主 + 1 副 + 1 刀，或双主武器 |
| 武器分配模式 | `weaponSelectionMode` | `free_pick` \| `pool_restricted` \| `forced_single` \| `round_rotation` \| `gun_game` | 自由选枪、限定枪池、全员同枪（如纯 AK/纯狙/纯弓/纯剑）、每回合自动换枪、军备竞赛 |
| 启用武器分类 | `enabledCategories` | 多选：`rifle` `smg` `sniper` `dmr` `shotgun` `lmg` `pistol` `bow_thrown` `projectile_launcher` `beam` `melee_heavy` `shield_deflect` | 全覆盖热兵器、蓄力弓箭/飞刀、抛射物、光束、重近战/剑/匕首与盾反 |
| 具体武器开关表 | `enabledWeaponIds` | `string[]` | 精确勾选开放哪些具体武器插件（可跨流派自由混用） |
| **单武器专属参数覆写** | `weaponOverrides[weaponId]` | 由该武器插件 Schema 动态渲染 | 根据所选武器原生插件自动展示对应专属参数（如步枪显示弹道/射速/衰减，弓箭显示蓄力时长/箭速曲线，大锤显示挥砍弧度与破墙半径，匕首显示背刺角度与倍率） |

### 3.3 投掷物系统（`arsenal.throwables`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 启用投掷物 | `enabled` | `boolean` | 投掷物总开关 |
| 最大投掷物槽位 | `maxSlots` | `0 – 4` | 单人携带上限 |
| 投掷轨迹预览线 | `trajectoryPreview` | `off` \| `sandbox_only` \| `always` | 练道具神功能 |
| 投掷力度与反弹倍率 | `throwPowerScale` / `bouncinessScale` | `0.5 – 2.0x` | 统一手感或趣味高弹 |
| **各类投掷物独立开关与参数** | `items` | 按类型配置： | |
| ├ 闪光弹（Flash） | `flashbang` | 开关、携带数、全白时长、背闪减免比例、友军致盲 | CS/Val 核心道具 |
| ├ 烟雾弹（Smoke） | `smoke` | 开关、携带数、半径、持续时间、爆炸驱散开关 | 封视野与战术控图 |
| ├ 高爆雷（Frag/HE） | `frag` | 开关、携带数、最大伤害、半径、可捏雷（Cooking）、**结构破坏力** | 炸掩体与补伤害 |
| ├ 燃烧瓶（Molotov） | `molotov` | 开关、携带数、半径、DPS、持续时间、烟雾灭火开关 | 逼走位道具 |
| ├ 引力星（Gravity Star） | `gravity_star` | 开关、吸引半径、持续时间、偏转弹道开关 | TF2 特色道具 |
| └ 探测飞刀（Sonar） | `sonar_blade` | 开关、透视脉冲半径、持续时间 | 信息获取道具 |

### 3.4 小技能与战术装备（`arsenal.abilities`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 启用技能系统 | `enabled` | `boolean` | CS 预设默认关；Val/OW/TF2/The Finals 按需开 |
| 技能消耗模型 | `resourceModel` | `cooldown` \| `round_charges` \| `kill_reset` | 时间冷却 / 回合次数 / 击杀刷新 |
| 全局冷却倍率 | `cooldownScale` | `0.1 – 3.0x` | 极速模式可调至 `0.2x` |
| 单人技能槽位上限 | `maxSlots` | `0 – 3`（+ `allowUltimate` 终极技能开关） | 控制战场技能密度 |
| 技能装配方式 | `loadoutMode` | `free_diy` \| `preset_kits` | 自由混搭任意技能（如滑墙+钩爪+闪现），或绑定职业套装 |
| **模块化技能池独立开关与微调** | `pool` | 每个技能支持开/关 + 冷却/充能/核心强度微调： | |
| ├ 钩爪（Grapple） | `grapple` | 最大长度、拉力、甩荡动量继承 | TF2 / The Finals / 黑百合 |
| ├ 冲刺（Dash） | `dash` | 冲刺距离、方向模式、无敌帧开关 | 捷风 / 源氏 |
| ├ 空间闪现（Blink） | `blink` | 瞬移距离、最大充能层数 | 猎空 |
| ├ 兴奋剂（Stim） | `stim` | 移速加成、快速回血倍率、持续时间 | TF2 Stim / 动力小子 |
| ├ 相位穿梭（Phase） | `phase_shift` | 虚空隐身无敌时长、进出延迟 | TF2 铁驭 |
| ├ 便携跳板（Jump Pad） | `jump_pad` | 弹射高度/水平力、可摧毁耐久 | The Finals |
| ├ 便携滑索（Zipline） | `zipline` | 最大架设距离、滑行速度、可切断 | The Finals |
| ├ 能量掩体盾（Shield） | `deployable_shield` | 盾墙血量、宽度、持续时间 | OW / Val / TF2 |
| ├ 破墙 C4（Breach Charge） | `breach_c4` | 伤害、**高额环境破坏力**、遥控引爆 | The Finals |
| ├ 治疗站 / 治疗波 | `heal_field` | 治疗半径、每秒回复量、持续时间 | OW 76 / The Finals |
| └ 声呐扫描 / 沉默干扰 | `recon_pulse` / `emp_disrupt` | 扫描半径时长 / 禁技时长 | 信息与反制 |

---

## 四、地图设置（`map`）

控制地图池、布局层开关、交互机关以及面向未来的**高上限可破坏世界参数**。

### 4.1 地图选择与轮换（`map.selection`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 当前地图 | `mapId` | 内置地图列表 / 社区地图 ID | 按标签筛选：`1v1对称` `战术攻防` `立体跑酷` `靶场` |
| 地图池与轮换方式 | `mapPool` / `rotationMode` | `fixed` \| `sequential` \| `random` \| `end_vote` | 单图连打、顺序/随机切图、赛后投票换图 |
| 导入自定义地图 | `customMapPayload` | JSON / 分享码 / URL | 基于统一结构化地图格式，零审核本地或房内加载 |
| 地图镜像翻转 | `mirrorFlip` | `off` \| `on` \| `random_per_match` | 增加熟悉地图的新鲜感与对称公平性 |

### 4.2 布局变体与出生点（`map.layout`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 地图整体比例微调 | `mapScale` | `0.8x – 1.5x` | 同一张图切到 TF2 高速移动时可放大空间比例 |
| 出生点策略 | `spawnPolicy` | `team_fixed` \| `duel_lanes` \| `furthest_safe` \| `random` | 1v1 竞技场支持多条随机对枪出生线 |
| 掩体密度图层 | `coverLayer` | `minimal` \| `standard` \| `dense` | 利用地图逻辑图层开关，一张图适配纯拼枪与近战博弈 |
| **立体跑酷扩展层** | `parkourLayerEnabled` | `boolean` | 一键开启该图的额外高空跳台与专用滑墙板（适配 TF2/OW） |
| 越界处理规则 | `outOfBoundsRule` | `invisible_wall` \| `countdown_kill` \| `instant_kill` | 防止利用钩爪/二段跳卡出地图边界 |

### 4.3 地图机关与补给（`map.interactives`）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 地图原生跳板 | `mapJumpPadsEnabled` / `powerScale` | `boolean` / `0.5 – 2.0x` | 开启或关闭地图自带跳板 |
| 地图原生滑索 | `mapZiplinesEnabled` | `boolean` | 开启或关闭固定滑索 |
| 滑墙表面规则 | `wallrunSurfacePolicy` | `all_vertical_walls` \| `marked_surfaces_only` | 所有墙都能滑，或仅专用标记墙面可滑 |
| 地图刷新补给包 | `pickupsEnabled` / `pickupRespawnSec` | `boolean` / `5 – 60s` | 血包、护甲包、弹药包（OW/Quake/死斗体验） |
| 地图动态门 / 机关（预留） | `dynamicMechanismsEnabled` | `boolean` | 可开关门、电梯、触发式掩体 |

### 4.4 可破坏世界规则（`map.destruction` —— 高上限预留）

| 选项 | 字段名 | 类型 / 范围 | 说明 |
| :--- | :--- | :--- | :--- |
| 场景破坏级别 | `level` | `off` \| `props_only` \| `light_walls` \| `full_structural` | 前期支持关闭/轻型掩体，底层接口直通全结构破墙与塌落 |
| 结构耐久度倍率 | `structureHpScale` | `0.25 – 3.0x` | 调整破墙难易度 |
| 普通子弹破坏轻掩体 | `bulletDestruction` | `boolean` | 子弹能否打碎玻璃、木箱与薄板 |
| 爆炸 / 技能破墙威力 | `explosiveDestructionScale` | `0.0 – 3.0x` | 控制 C4 / 手雷 / 火箭筒拆墙效率 |
| 新回合地图复原 | `resetEachRound` | `boolean` | 回合制默认还原，死斗可保留满目疮痍 |
| 穿墙材质厚度系数 | `wallbangResistanceScale` | `0.25 – 2.5x` | 统一调高或降低整张图的穿射衰减 |
| 碎块残留时长 | `debrisLifetimeSec` | `0 – 30s` | 客户端装饰碎片保留时间（性能可控） |

---

## 五、验证：五大经典流派如何映射到这套选项？

| 维度 | CS2 预设 | Valorant 预设 | Overwatch 预设 | Titanfall 2 预设 | The Finals 预设 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **全局** | 100HP + Kevlar护甲头盔 / 无描边 / 关回血 | 100HP + 吸收护盾 / 视野描边 / 关回血 | 200-250HP + 分层甲盾 / 强描边 / 脱战回血 | 100HP / 极快脱战回血 / 110° FOV | 轻中重三体型(150/250/350) / 脱战回血 / 敌方血条 |
| **移动** | Source惯性急停 / 高Tagging / 蹲跳 / 低速上限Bhop / 无滑铲滑墙 | 偏低地速 / 强急停与强Tagging / 严禁连跳超速 | 极高加速度(零惯性AD) / 无Tagging / 空中微调 | 冲刺 + 滑铲 + **Slide-Hop** + 二段跳 + **滑墙蹬墙加速** | 冲刺 + 滑铲 + 翻越 + 跳板/滑索 + 体型差异速度 |
| **武器/技能** | 固定压枪图 / 移动空中大散布 / 穿墙 / 烟闪雷火 / **关技能** | 首发准+随机摆动 / 移动大散布 / 限次数战术技能 | 零移动散布 / 准星即落点 / Hitscan+抛射物 / 冷却技能 | 高腰射精准 / 低移动惩罚 / 冷却技能(钩爪/兴奋剂/相位) | 混合开镜腰射 / 冷却装备(C4/跳板/滑索/护盾) |
| **地图** | 标准掩体 / 关闭跑酷层 / 穿墙开 / 破坏关 | 标准掩体 / 关闭跑酷层 / 穿墙开 / 破坏关 | 立体高台 + 血包刷新 / 破坏关 | 开启**立体跑酷层** / 全墙面可滑 / 地图尺寸 `1.2x` | 跳板+滑索全开 / **场景破坏开启** |

---

## 六、房间内配置 UX 的关键设计建议（防选项爆炸）

上面合计有 100+ 项精细参数，如果全平铺在房间页面会吓退普通玩家。建议在房间 UI 层采用**三层渐进式呈现**：

1. **第一层：一键预设卡（10 秒开打）** —— 选 `CS2` / `Valorant` / `OW` / `Titanfall 2` / `The Finals` + 选地图 + 复制房间链接，直接开战。
2. **第二层：高频快捷开关（四大模块首页）** —— 每个模块只展示最常用的 8–12 个开关（如 FOV、视觉风格、地速、重力、滑铲/滑墙/连跳开关、仅爆头、武器池、技能开关、破坏级别）。
3. **第三层：专家参数抽屉 + 差异高亮（Diff Badge）** —— 展开后可调任意底层物理/单枪数值；凡是相对基础预设改动过的参数都会带高亮标记，并支持一键重置或导出为自定义预设分享码。
