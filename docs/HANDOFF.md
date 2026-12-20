# 《岩层之下 · Beneath the Massif》工程交接文档

**目标仓库**：`https://github.com/hitman9099/Beneath-the-Massif`  
**技术栈**：TypeScript 5.7 · Three.js `0.187` (WebGL2 + ACES/UnrealBloom) · Vite 6 · Vitest 3 · Web Audio API  
**当前状态**：Milestone 1–5 核心玩法、Three.js 3D PBR 地下剖面引擎、29 个本地 3D `.glb` 模型与骨骼动画已全部完成、测通并合入 `main`。

---

## 1. 交付范围与已完成模块一览

### 1.1 游戏机制（Milestone 1 – Milestone 5 全部实装）
- **核心循环与安全感反差**：`醒来初检` → `安全封闭期`（长时间基地发育、尸潮夜袭）→ `限时探索窗口`（开门搜打撤，超时阵亡触发智脑重生回溯，保留基地与科技、清空当次未入库背包）。
- **废料解析智脑（AI Brain）**：技能树（战斗被动/主动）、5 阶武器蓝图（手枪 / 连发弩 / 霰弹枪 / 脉冲步枪 / 轨道炮）、地层与防线权限模块、变异丧尸情报解析、余粮/净水支撑天数与防线耗损推演。
- **地下城掘进与深山扩建（B1–B7 + 跨山脉网络）**：
  - `G` 键规划框选岩层 + `MK-1/MK-2...` 履带掘进机器人自动施工与维护；支持 `B1–B7` 一键楼层模板与自定义面积划房。
  - **18 种地下功能舱室**：`warehouse`、`water_purifier`、`scrap_sorter`、`workshop`、`hydroponics`、`mushroom`、`generator`、`battery`、`air_filter`、`living_pod`、`lounge`、`aquaculture`、`geothermal_reactor`、`super_capacitor`、`rad_scrubber`、`med_bay`、`brain_cluster`、`armory_vault`。
  - **设备疲劳与幸存者自动化**：设备运行累积疲劳并可由野外救回的幸存者分派岗位自动维护，或玩家手动一键维修。
  - **深山扩展与跨山隧道**：扩展列数与深层岩脉，迁移为深山主堡垒并掘进跨山隧道、建立外山前哨站与调度补给专列。
- **防线、武器与生态**：
  - 防爆外闸 Lv.1–4、内部隔离闸、外围拒马/铁丝网、门外高压电弧电网、0F 机枪炮塔、房顶高能激光炮、巡逻攻击无人机、4 种地下纵深内防（`auto_sentry` / `laser_tripwire` / `tesla_coil` / `steel_barricade`）、天基轨道打击 `[O]` 与 EMP 脉冲 `[P]`。
  - 7 阶丧尸体系（`white` / `green` / `runner` / `armored` / `acid` / `howler` / `boss`）+ 敌对人类掠夺者（会与丧尸互相攻击）。
  - **严格楼层弹道隔离**：地下楼层开火不会穿墙打到地面或不同层的丧尸（见 `tests/combat.test.ts`）。
  - **昼夜天气与闪电**：破晓/白昼/黄昏/黑夜光影切换、暴雨/暴雪动态粒子与路面雪毯、云地闪电小概率直接劈杀地表丧尸。

### 1.2 Three.js WebGL2 PBR 渲染与 29 个 3D `.glb` 资产
已完成从 Canvas 2D 到 **Three.js 3D 剖面渲染器**的完整升级，并全部接入高精度 `gen3d`（TRELLIS.2-4B）+ `mia-rig`（Mixamo 骨骼）模型：

| 类别 | 数量 | 位置 | 说明 |
|---|---:|---|---|
| Mixamo 骨骼角色/丧尸 | 8 个 | `public/assets/models/characters/*_rigged.glb` | 约 23 MB，22 根骨骼，实时 FK 行走/屈膝/瞄准/后坐力/近战推击/丧尸扑抓/受击闪烁 |
| 场景/设施/防线/载具/枪械 | 21 个 | `public/assets/models/props/*.glb` | 约 19 MB，自动包围盒归一化落地，保留全息核心/实时监控纹理/激光与电弧粒子 |
| 贴图与背景 | 7 张 | `public/assets/{bg,textures}/*.png` | Sobel 实时法线与粗糙度贴图生成、视差远景与多层花岗岩群峰 |
| 音效资产 | 28 个 | `public/assets/audio/*.ogg` | 室内/室外/停电三档平滑低通混音（18000 / 320 / 150 Hz）+ 距离衰减 |
| 2D 精灵（保留回退） | 27 张 | `public/assets/sprites/*.png` | 作为制作参考与资源加载完成前同步回退基线 |

---

## 2. 核心架构与文件职责

```text
src/
├── core/
│   ├── types.ts                 # 全部强类型定义（18种RoomType、防线、机器人、山脉节点、GameState）
│   ├── constants.ts             # 世界坐标常数 (WORLD)、武器参数、技能/蓝图/权限/房间数值
│   ├── state.ts                 # createInitialState、存档序列化与反序列化、安全 localStorage 适配
│   ├── simulation.ts            # 纯逻辑仿真推进（阶段倒计时、尸潮AI、疲劳/消耗、闪电、隧道）
│   ├── gameLoop.ts              # stepWorld(state, dt, input) 单步主循环
│   └── rng.ts                   # SeededRNG（配合 ?seed=N 做可复现测试与回放）
├── systems/
│   ├── combat.ts                # 玩家射击、getPlayerMuzzleWorldPos(state) 精确枪口位置、分层隔离碰撞
│   ├── shelter.ts               # 建造、升级、掘进、模板应用、机器人的控制、跨山调度与测试作弊辅助
│   └── worldInteract.ts         # 鼠标点击拾取（点击地面/地下设备、闸门、电梯井、岩格弹出控制面板）
├── render/
│   ├── hud.ts                   # 非破坏式 DOM HUD 与智脑/工坊/设备配置弹窗
│   ├── worldRenderer.ts         # 对外渲染门面（封装 WorldRenderer3D 并导出 Overlay 兼容接口）
│   └── three/
│       ├── coords.ts            # WORLD_SCALE = 0.02 2D↔3D 精确转换与射影几何 (raycastScreenToWorld)
│       ├── pbrMaterials.ts      # PBR 材质库 + computeSobelNormalAndRoughnessBuffers 法线合成
│       ├── glbLoader.ts         # CHARACTER_MODEL_URLS / PROP_MODEL_URLS、GlbOverrideCache、fitPropGlbToBox、normalizeBoneName
│       ├── skinnedCharacter.ts  # SkinnedCharacterInstance（Mixamo 骨骼动画与 RightHand 枪械挂点）
│       ├── worldRenderer3d.ts   # WebGL2 渲染管线（RoomEnvironment IBL + ACES + Selective Bloom + 共享 glbCache）
│       ├── characterMeshes.ts   # 角色/丧尸/尸体/掠夺者/幸存者/矿机同步更新（含同步 Node 测试回退）
│       ├── facilityMeshes.ts    # 0F 四大设备 + B1–B7 18 种房间类型模型挂载 + 实时监控屏 CanvasTexture
│       ├── defenseMeshes.ts     # 0F 机枪塔、房顶激光炮、无人机、4 种纵深内防、激光束池
│       ├── bunkerScene.ts       # 地堡切面结构、岩格 InstancedMesh、外/内防爆闸、电梯轿厢、深山穹顶与跨山隧道
│       ├── exteriorScene.ts     # GLSL 天空盒（云层/极光/闪电高亮）、3 层群山、门外电网、卡车搜刮点、雨雪粒子
│       ├── vfxSystem.ts         # 枪口火光、弹道光束、激光电弧与击杀粒子效果
│       └── overlay2d.ts         # 投影在 WebGL 之上的气泡提示、掘进框选线框与伤害飘字
├── audio/
│   ├── soundEngine.ts           # Web Audio 双区低通混音与多阶段雷暴/电网/电梯/枪械音效触发
│   └── bgmComposer.ts           # 程序化双情绪背景音乐（「深山暖灯」72 BPM &「末世倒计时」112 BPM）
└── assets/manifest.ts           # 分批（6个一组）异步加载清单，禁用 HEAD 探测防 Vite 并发拥塞
```

---

## 3. 关键技术坑点与设计约定（接手必读）

> 以下问题均已在实机调试中彻底定位并解决，后续维护请务必保留对应约束。

### 3.1 `mia-rig` / Mixamo GLB 的 `Armature` 缩放与骨骼命名坑点
用 `mia-rig` 从 `gen3d` 输出绑定的 `*_rigged.glb` 中，Blender 导出根节点 `Armature` 带有 **`scale = [0.01, 0.01, 0.01]` 与 `rotation = +90° X`**：
1. **绝对禁止调用 `sk.skeleton.pose()`**：Three.js 的 `Skeleton.pose()` 会根据 `boneInverses` 反推位置并忽略父级 `Armature` 的 `0.01` 尺度，直接导致角色缩成地面上的几厘米扁片。`SkinnedCharacterInstance` 已改为完整保留 glTF 原始绑定矩阵，仅从绑定位姿的相对局部四元数计算 FK 旋转增量。
2. **`weaponSocket` 必须做世界尺度反补偿**：`weaponSocket` 挂在 `mixamorig:RightHand` 之下，会继承 `Armature(0.01) × modelNormalizeScale` 的微缩缩放；构造时通过 `1 / handWorldScale` 抵消，使接入 `weaponSocket` 的 `tactical_rifle.glb` 始终保持 `1:1` 真实米制尺寸。
3. **行走上下起伏挂在 `modelPivot.position.y`**：不要直接修改 `hips.bone.position.y`（因 `hips` 处于 `Armature` 缩放系下）。
4. **骨骼名正则化**：Three.js `GLTFLoader` 会剥离 `mixamorig:LeftArm` 中的冒号变成 `mixamorigLeftArm`，务必统一经 `normalizeBoneName()` 查询骨骼表。
5. **`SkinnedMesh` 必须关闭视锥剔除并克隆实例材质**：每条蒙皮网格设置 `frustumCulled = false`，并在 `prepareGlbMeshes(..., { cloneMaterials: true })` 中克隆材质，否则一只丧尸受击变红会让同阶全屏丧尸一起闪烁。

### 3.2 2D 物理与 3D 表现的坐标与枪口同步
- 所有游戏逻辑（移动、血量、射程、门闸判定、楼层隔离）全部运行在 2D 逻辑坐标系中，通过 [`src/render/three/coords.ts`](../src/render/three/coords.ts) 的 `WORLD_SCALE = 0.02` 精确映射到 Three.js（Y 轴取反，`Z = 0` 为主活动面）。
- 枪口与弹道位置由 [`src/systems/combat.ts`](../src/systems/combat.ts) 的 `getPlayerMuzzleWorldPos(state)` 唯一权威计算，[`src/render/three/characterMeshes.ts`](../src/render/three/characterMeshes.ts) 通过 `getPlayerMuzzleThreePos` 直接映射给 `VfxSystem3D`，确保子弹、枪口火光与命中判定完全对齐。

### 3.3 单元测试与 Node 无头兼容性
- `GlbOverrideCache.load()` 在 `typeof window === 'undefined'` 时会安全返回 `null`，不触发 `fetch`。
- `buildZombieMesh`、`buildWeaponMesh`、`buildUndergroundRoomMesh`、`buildInteriorDefenseMesh` 仍保留同步几何体构建，并在浏览器异步 `.glb` 就绪后在视觉层面无缝隐藏回退几何体、挂载高精度 `.glb`，因此全套 Vitest 单测无需启动 WebGL 上下文即可在 3 秒内完整运行。

### 3.4 本地 3D 资产生产环境（仅供二次制作用）
本项目的 29 个 `.glb` 由作者在本地 WSL2 (`Ubuntu-26.04.1 LTS`) + RTX 3090 (24 GB VRAM) 上生成，工具链安装目录在 `/home/mahe/godogen_assets/`（完整软件版本、CUDA 扩展编译参数、SOP 步骤与跨平台踩坑排查见 [《工具链、环境与全流程说明》](./TOOLCHAIN_AND_WORKFLOW.md)）：
- `gen3d`（TRELLIS.2-4B）：单卡务必**串行**执行 `--type 1024_cascade --faces 12000~20000 --tex 1024 --seed 42`，不要与图像模型并发抢显存；生成后先检查 4 视图预览图（`Col 1 = +X相机, Col 2 = +Z相机, Col 3 = -X相机, Col 4 = -Z相机`）与 `glb` 包围盒，再确定场景中的 `rotation.y`。
- `mia-rig`（Make-It-Animatable）：使用 `--anim none --json` 为 A/T-pose 角色生成纯骨骼绑定 `.glb`。
- 仓库内已直接打包所有最终 `.glb` 文件，**普通前端运行和二次开发无需配置上述 GPU 环境**。

---

## 4. 开发、验证与构建命令

```bash
npm test        # 全部 19 个单测文件 / 83 项断言（含坐标反算、Sobel法线、Mixamo骨架、弹道与核心逻辑）
npm run build   # tsc --noEmit + Vite 生产打包，产出至 dist/
npm run dev     # 本地热更新开发服务器，默认端口 5173
```

### 实机验收建议清单
使用 `http://localhost:5173/?new&seed=42` 启动后重点确认：
1. 控制台无 `404`（所有 `.glb` / `.ogg` / `.png` 正常加载）与 WebGL 报错。
2. `0F` 室内近景：主角 `player_rigged.glb` 直立贴地手持 `tactical_rifle.glb`，`brain_console` / `monitor_wall` / `elevator_cab` / `airlock` / `rest_cot` 朝向正确。
3. 打开智脑 `B` → 测试标签建满 `B1/B2`、电网、无人机与房顶激光炮后滚轮缩至 `~0.6x` 查看剖面、`hydroponics` / `generator` / `bot` 状态。
4. 点击「立即开门探索」外出至 `-360` 查看 `supply_truck.glb`（翻倒货车补给箱）、幸存者与丧尸迎击。

---

## 5. 待办项与下一阶段建议

1. **正式数值平衡回调**：开发测试期间 `src/core/state.ts` 预置了较充裕的初始测试资源（废料/电子/晶核/金币），正式对外发布玩法前需调整回渐进开荒数值，并视需要隐藏/门控智脑弹窗内的「测试」快捷按钮。
2. **首屏体积与传输优化**：
   - 目前 `vite build` 主 JS chunk 约 `1.05 MB`（`three` 未分包），可在 `vite.config.ts` 配置 `build.rollupOptions.output.manualChunks` 将 `three` 与引擎拆分缓存。
   - 29 个 `.glb` 原始未压缩共约 `42 MB`（单个 `0.7–3.4 MB`），后续上线公网 CDN 前建议用 `gltfpack -cc` / Draco 压缩进一步减半加载体积，并搭配渐进式预加载策略（优先预加载 `0F` 与主角，其余按需/空闲加载）。
3. **3D 资产与动画精细化**：
   - 当前地下 18 种房间共用了 7 套房间 `.glb`、5 种武器共用了缩放版 `tactical_rifle.glb`，后续可为 `mushroom`、`aquaculture`、`geothermal_reactor`、`armory_vault` 与 5 把武器分别制作独立 `.glb`。
   - 可选进一步从 Mixamo 导出真实待机/奔跑/射击 `AnimationClip` 与 `SkinnedCharacterInstance` 的程序化瞄准做混合（upper-body blend）。
