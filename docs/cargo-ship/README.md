# Cargo Ship · Petrel

[返回 DUEL](../../README.md)

![从船尾出生点看向中路](stern.webp)

## 同机位对照

左列取自 [2ae820f](https://github.com/vexpaer/duel/commit/2ae820fbe128808906c5beb9b2491e48e439c348)，右列是本次更新。两列均由 DUEL 客户端渲染，采用同一机位、96° 水平视场角、1280 × 720 分辨率和日间光照。为了观察场景，画面隐藏了 HUD 和其他玩家。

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
| 隧道入口 | -3.9, 1.62, 8.4 | 0.45 | 0.07 |

## 地图维护

- 碰撞、出生点和可破坏物仍由 [cargoShip.ts](../../packages/presets/src/maps/cargoShip.ts) 定义。港区外景和吊机附件只参与渲染。
- [CargoLayout.ts](../../packages/client/src/engine/visuals/CargoLayout.ts) 根据甲板和隧道碰撞盒计算缩放与镜像。变更地图尺寸时，同步检查 [CargoHarbor.ts](../../packages/client/src/engine/visuals/CargoHarbor.ts) 中的设备位置和 [CargoPaint.ts](../../packages/client/src/engine/visuals/CargoPaint.ts) 中的标线。
- [回归测试](../../packages/client/test/cargoShip.test.ts) 覆盖镜像、缩放、箱体配色及港区实例资源释放。手动复查时，打碎中路木箱再回放至破坏前，确认箱体与阴影一起恢复。
