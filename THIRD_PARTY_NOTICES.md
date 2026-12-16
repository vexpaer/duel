# Third-Party Notices & Asset Attributions

This project includes third-party open-source code, 3D assets, PBR textures, and audio recordings used in accordance with their respective licenses:

## 1. CS2 WebGL Asset Pipeline & Rigged Operator / Weapon Models
- **Source**: [StarKnightt/counter-strike-in-browser](https://github.com/StarKnightt/counter-strike-in-browser)
- **License**: MIT License (Copyright (c) 2026 StarKnightt)
- **Used**:
  - `packages/client/public/models/bots/{bot_mask,bot_mask_cap,bot_wrap,bot_wrap_goggles}.glb` (built from Mixamo `Soldier.glb` skeleton from Three.js examples & MPFB2 mesh pipeline)
  - `packages/client/public/models/weapons/{cs2_ak47,cs2_awp,cs2_knife,cs2_c4}.glb`
  - Weapon dressing shader methodology (`WeaponTextures.ts`, `applyClothShader`)

## 2. Photo-Scanned 3D Props & PBR Surfaces
- **Source**: [Poly Haven](https://polyhaven.com/) (`wooden_crate_01`, `wooden_military_crate`, `Barrel_01`, `concrete_road_barrier`, `flood_lights`, `ammo_box`)
- **License**: CC0 1.0 Universal (Public Domain)

## 3. Weapon, Impact, and Movement Audio Samples
- **Source**: Freesound contributors via `StarKnightt/counter-strike-in-browser/public/audio/`
- **License**: CC0 1.0 Universal (full per-file attribution in `packages/client/public/audio/cs2/CREDITS.txt`)
