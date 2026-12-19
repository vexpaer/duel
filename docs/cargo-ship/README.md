# Cargo Ship · Petrel

[返回 DUEL](../../README.md)

![从本地 3v3 对局截取的 HUD 和持枪画面](match.webp)

## 蹲伏、持枪与甲板

![船尾蹲姿，开启后处理与动态阴影](crew.webp)

下表左列取自 [5ddf668](https://github.com/vexpaer/duel/commit/5ddf668447f5a0fa4c81bcabfc9108e5a39c27e0)，右列为修正后的同机位画面。两列都用 Chromium SwiftShader 的软件渲染配置，画布为 1088 × 612。上方双人图另开了后处理和动态阴影，分辨率为 1280 × 720。

| 机位 | 更新前 | 更新后 |
| --- | --- | --- |
| 双人蹲姿 | ![旧版双脚悬空](crouch-before.webp) | ![屈膝并保持双脚接地](crouch.webp) |
| 双人站姿 | ![旧版手臂和持枪方向](stand-before.webp) | ![双手握持和脚下阴影](stand.webp) |
| 甲板近景 | ![旧版钢板](plate-before.webp) | ![排水格栅、锈蚀与磨损](plate.webp) |
| 通道照明 | ![旧版暗部](lamp-before.webp) | ![通道灯照亮衣料和甲板](lamp.webp) |

[角色测试](../../packages/client/test/operators.test.ts) 直接读取两套 GLB。地面蹲伏时，头骨随游戏视点降低 45.72 厘米，两侧脚踝维持原高度。空中收腿时按规则抬升身体并隐藏脚下阴影。回放暂停时重复计算 60 帧，检查腕、踝、髋和头部位置是否漂移。此次只改客户端显示，命中判定与碰撞规则保持原样。

## 第一人称持枪

左右两列分别取自 [acaab7e](https://github.com/vexpaer/duel/commit/acaab7ee1b54f8166861ec10ab8c286297c559c9) 和 [5ddf668](https://github.com/vexpaer/duel/commit/5ddf668447f5a0fa4c81bcabfc9108e5a39c27e0)。两边都使用 DUEL 的运输船，分辨率 1280 × 720，水平视场角 96°。检视帧固定在按下 F 后 0.6 秒。

| 机位 | 更新前 | 更新后 |
| --- | --- | --- |
| 船尾 | ![旧袖口](hold-stern-before.webp) | ![新手套、袖口与枪身阴影](hold-stern.webp) |
| 通道内 | ![旧通道光照](hold-inside-before.webp) | ![遮住直射光后的枪身和手臂](hold-inside.webp) |
| 入口检视 | ![旧检视](hold-inspect-before.webp) | ![新检视](hold-inspect.webp) |

### 重拍同一帧

执行 `pnpm dev` 后，在开发服务器打开 [运输船取景页](http://localhost:5173/test/cargo.html?view=door&weapon=cs2_ak47&team=T&sky=daylight_comp&motion=inspect&phase=37.5)。共十个机位。七个第一人称机位可选武器、阵营、天光和动作进度。[双人蹲姿](http://localhost:5173/test/cargo.html?view=crouch)、[双人站姿](http://localhost:5173/test/cargo.html?view=crew) 和 [通道照明](http://localhost:5173/test/cargo.html?view=lit) 固定装备，只切换天光。地址栏会保存当前选择，「保存 PNG」只导出游戏画布。请在相同窗口大小、缩放和渲染模式下比较画面，实际像素尺寸见页面右上方。此页只用于本地开发，生产构建不包含入口。

取景页调用游戏的渲染器和地图查询，暂停对局逻辑。实战中的准星、移动和命中效果请在主菜单进入 3v3 查看。第一人称持枪对照图在 Chromium SwiftShader 中开启后处理与动态阴影采集，顶部的对局截图使用生产包自动选择的软件渲染模式。

[客户端回归测试](../../packages/client/test/viewmodel.test.ts) 读取项目 GLB，检查节点绑定、材质释放、动作时间和射线遮光。新增武器时，在 [ViewmodelHands.ts](../../packages/client/src/engine/visuals/ViewmodelHands.ts) 校准双手，在 [WeaponModels.ts](../../packages/client/src/engine/visuals/WeaponModels.ts) 调整机位。

## 甲板与港区对照

左列取自 [2ae820f](https://github.com/vexpaer/duel/commit/2ae820fbe128808906c5beb9b2491e48e439c348)，右列取自 [acaab7e](https://github.com/vexpaer/duel/commit/acaab7ee1b54f8166861ec10ab8c286297c559c9)。两列均由 DUEL 客户端渲染，采用同一机位、96° 水平视场角、1280 × 720 分辨率和日间光照。为了观察场景，画面隐藏了 HUD 和其他玩家。

| 更新前 | 更新后 |
| --- | --- |
| ![原中路](lane-before.webp) | ![中路梯架、甲板标线和箱体喷字](lane.webp) |
| ![原西侧栈道](catwalk-before.webp) | ![西侧栈道、桥楼与港区](catwalk.webp) |
| ![原隧道入口](tunnel-before.webp) | ![隧道入口、灯具和警示漆](tunnel.webp) |

## 复查方式

运行 `pnpm dev`，在主菜单选择「CS2 运输船经典对战」。画质设置使用「战术写实 PBR」，开启阴影。截图通过 Chromium 的 SwiftShader 执行高画质后处理，未测量独立显卡帧率。

| 机位 | 位置 (x, y, z)，米 | yaw，弧度 | pitch，弧度 |
| --- | --- | ---: | ---: |
| 船尾 | 0, 1.62, 23 | 0 | -0.04 |
| 中路 | 3.6, 1.62, 13.8 | 0.27 | -0.03 |
| 西侧栈道 | -12.4, 3.78, -12 | -2.57 | -0.10 |
| 通道内 | -6.65, 1.65, 4 | 0 | -0.03 |
| 船头 | 1, 1.62, -23 | 3.14 | 0 |
| 隧道入口 | -3.9, 1.62, 8.4 | 0.45 | 0.07 |
| 甲板近景 | 0, 1.62, 23 | 0 | -0.53 |
| 双人站姿 | 0, 1.45, 23 | 0 | -0.19 |
| 双人蹲姿 | 0, 1.32, 23 | 0 | -0.16 |
| 通道照明 | -6.65, 1.65, 4 | 0 | -0.19 |

## 地图维护

- 碰撞、出生点和可破坏物仍由 [cargoShip.ts](../../packages/presets/src/maps/cargoShip.ts) 定义。港区外景和吊机附件只参与渲染。
- [CargoLayout.ts](../../packages/client/src/engine/visuals/CargoLayout.ts) 根据甲板和隧道碰撞盒计算缩放与镜像。变更地图尺寸时，同步检查 [CargoHarbor.ts](../../packages/client/src/engine/visuals/CargoHarbor.ts) 中的设备位置和 [CargoPaint.ts](../../packages/client/src/engine/visuals/CargoPaint.ts) 中的标线。
- [回归测试](../../packages/client/test/cargoShip.test.ts) 覆盖镜像、缩放、箱体配色及港区实例资源释放。手动复查时，打碎中路木箱再回放至破坏前，确认箱体与阴影一起恢复。
