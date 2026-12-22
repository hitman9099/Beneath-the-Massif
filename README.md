# 《岩层之下》 · Beneath the Massif

> **外面是必死的无序末世，防爆闸门一落即是深山可控安全域。**  
> 一款基于 **Three.js WebGL2 PBR 地下剖面一镜到底引擎** 的末世生存、地下掘进建造与限时搜打撤游戏。

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.187_WebGL2_PBR-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![three.quarks](https://img.shields.io/badge/three.quarks-0.18_GPU_VFX-38bdf8)](https://github.com/Alchemist0823/three.quarks)
[![Vite](https://img.shields.io/badge/Vite-6.x-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tests](https://img.shields.io/badge/Vitest-19_files_%2F_86_passed-6E9F18?logo=vitest&logoColor=white)](#-本地运行与测试)

---

## 游戏实机截图 Showcase

### 0F 地面警戒层与废料解析智脑台
![0F Command Deck Close-up](docs/screenshots/indoor-command.png)

### Boss 尸潮攻门与 B1–B2 地下剖面设施
![Boss Siege & Underground Cutaway](docs/screenshots/boss-siege.png)

### 限时窗口废土探索与幸存者救援
![Wasteland Expedition](docs/screenshots/outdoor-expedition.png)

---

## 核心玩法特色

### 1. 「安全封闭期 × 限时探索窗口」双段生存节奏
- **安全封闭期（基地主场）**：外闸液压落锁，隔绝地表尸潮与暴雨暴雪。在避难所内看雷达监控、向地下掘进矿脉、规划设施布局、操作智脑台解析废料、生产水粮与弹药、让获救幸存者进驻维护。
- **限时探索窗口（高压搜打撤）**：丧尸活跃间隙开启短暂探索倒计时，出门清理变异丧尸、救援野外幸存者、搜刮废墟与军事补给点并抢在闭闸前撤回；若超时死在门外，触发**智脑重生回溯**（保留基地与科技，清空当次未入库背包物资），强化「回家才安全」的反差体验。
- **分区隔离机制**：即使防爆外闸被高阶尸潮攻破，也可拉下内部隔离闸放弃外区，守住地下核心生活与能源舱室；支持防线/设备点击直查配置。

### 2. 废料解析智脑（AI Brain Console）
- **战斗技能树**：耐力强化、伤口自愈、毒素抗性、高阶丧尸弱点识别、快速换弹等被动与主动成长。
- **5 阶武器蓝图与工坊制造**：`旧式手枪` → `静音连发弩` → `泵动霰弹枪` → `穿甲脉冲步枪` → `电磁穿透轨道炮`，配合精细枪口坐标对齐与不同噪声半径。
- **避难所权限模块 & 情报图鉴**：解锁地下 B1–B7 掘进深度、监控预警、防线蓝图与变异丧尸情报解析。

### 3. 地下城守护者式掘进、B1–B7 分层与跨山脉网络
- **框选掘进与自由建房**：按 `G` 进入规划模式，左键拖拽框选实心花岗岩/深层玄武岩脉，派遣 **MK 履带掘进机器人**自动采掘稀缺矿脉（废料/晶核/高阶残骸）与维护疲劳设备，或一键套用 `B1–B7` 楼层模板。
- **18 种功能舱室**：涵盖 `分类大仓库`、`净水循环室`、`废料分拣台`、`武器工坊`、`水培种植舱`、`食用菌培育`、`发电机组`、`储能电池组`、`空气过滤核心`、`生活休息舱`、`水产养殖箱`、`地热反应堆`、`超级电容阵`、`辐射净洗室`、`战地医疗舱`、`智脑超算阵列`、`战备军械库` 等，供电、疲劳、产水产粮与安全指标全程可视化。
- **向深山扩展与跨山隧道**：扩展山体宽度/深度并完成深山主堡垒迁移，掘进**跨山脉隧道**建立外山前哨站与调度磁浮补给专列。

### 4. 多维立体防线与三方末世生态
- **多维立体防线与 `three.quarks` + GLSL 高能特效**：
  - 集成 **`three.quarks@0.18.0` GPU 合批粒子引擎**（拉伸金属火花、写实枪口爆焰与硝烟、血雾/酸液飞溅、防爆外闸落锁液压蒸汽云、消毒舱喷淋雾幕、室内柔和暖色浮尘粒子）与 3D 物理抛壳弹壳。
  - 4 套定制 **GLSL 着色器**：多丝分形电弧（高压电网 & 云地劈雷）、双螺旋等离子光柱（房顶激光炮 / 电磁轨道炮 / 天基轨道打击 `[O]`）、湍流冲击波环（EMP `[P]` / Boss 陨落 / 轨道炮）以及冷却灼烧地面焦痕贴花。
- **7 阶丧尸 + 人类掠夺者**：普通白阶、绿阶强化、疾跑者、喷酸腐蚀、重甲特警、召唤嘶吼者及周期性 Boss「深渊领主」；武装人类掠夺者会同时与丧尸交火形成真实三方生态。
- **动态天气昼夜与双区空间音效**：破晓/白昼/黄昏/黑夜光影、暴雨乌云、暴雪积雪、会小概率劈中丧尸的多段云地闪电、多段滚雷；室内外低通滤波切换（`18000 / 320 / 150 Hz`）与两套 Web Audio 实时合成自适应背景音乐（「深山暖灯」与「末世倒计时」）。

---

## 操作指南

| 操作 | 按键 / 方式 | 说明 |
|---|---|---|
| 左右移动 / 冲刺 | `A` / `D`，`Shift` | 横向移动与消耗体力冲刺 |
| 地下升降梯 | `W` / `S`（电梯井内） | 在 `0F` 与已掘进 `B1–B7` 楼层间垂直切换 |
| 瞄准与射击 | 鼠标动态准星 + `左键`（点击/连射） | 左键始终开火不误触弹窗；支持分层隔离弹道、换弹进度环与命中/暴击准星反馈 |
| 战术动作 | `R` 换弹 · `Space` 近身推撞 · `Q` 烟雾弹 | 击退贴脸丧尸并争取换弹窗口 |
| 武器切换 | `1` – `5` 或点击左下武器条 | 切换手枪 / 连发弩 / 霰弹枪 / 脉冲步枪 / 轨道炮 |
| 基地交互 | `E` 近身交互 · 鼠标 `右键` 检视设备 | 搜刮、救援、开关门闸、休整或右键直查任意设备与槽位面板 |
| 快捷控制 | `T` 开关外闸 · `Tab` 展开/收起监控终端 | 窗口期一键开关防爆门，随时收放右侧监控详览 |
| 系统面板 | `B` 智脑台（4标签） · `G` 掘进规划 · `M` 山脉网络 | 顶部单行精简 HUD 含实时单行目标引导与渐进式功能解锁 |
| 超级武器 | `O` 轨道打击 · `P` EMP 脉冲 | 解锁对应权限后在基地外部或守夜时释放 |
| 镜头缩放 | 鼠标 `滚轮`（规划模式下可用 `WASD`/方向键平移） | `0.55x` 全景地下剖面 ↔ `1.35x` 室内特写 |

### 调试 URL 参数
- `?new`：清空本地存档以全新状态开局
- `?seed=N`：指定确定性随机种子（例如 `?new&seed=42`）
- `?capture=1`：冻结自动 `requestAnimationFrame` 循环，在 `window` 上暴露 `__stepFrame(dt)` 与 `__getState()` 供自动化步进验收

---

## 本地运行与测试

```bash
git clone https://github.com/hitman9099/Beneath-the-Massif.git
cd Beneath-the-Massif

npm install
npm test        # 运行全部 19 个 Vitest 测试文件（86 项单元测试）
npm run build   # TypeScript 严格检查 (tsc --noEmit) + Vite 生产构建
npm run dev     # 启动本地开发服务器 (http://localhost:5173)
```

---

## 项目结构

```text
├── docs/
│   ├── HANDOFF.md                                       # 技术交接与后续开发指南
│   ├── screenshots/                                     # 实机 WebGL 截图
│   └── superpowers/                                     # 原始设计规格与 MVP 实施计划
├── public/assets/
│   ├── models/characters/                               # 8 个 Mixamo 骨骼绑定角色/丧尸 .glb (约 23 MB)
│   ├── models/props/                                    # 21 个场景设施/防线/武器/载具 .glb (约 19 MB)
│   ├── sprites/                                         # 27 张高清立绘/参考图（并用于 UI 与回退）
│   ├── bg/                                              # 3 张视差远景与暴雨乌云贴图
│   ├── textures/                                        # 4 张 PBR 岩层/钢板无缝贴图
│   └── audio/                                           # 28 组空间化 OGG 音效
├── src/
│   ├── core/                                            # 状态模型 state/types/constants、纯函数仿真 simulation、固定步长 gameLoop
│   ├── systems/                                         # 战斗弹道 combat、基地建造与扩山 shelter、世界拾取 worldInteract
│   ├── render/
│   │   ├── three/                                       # Three.js WebGL2 PBR 剖面渲染引擎与骨骼动画系统
│   │   ├── hud.ts                                       # 战术 HUD 面板与交互弹窗
│   │   └── worldRenderer.ts                             # 渲染器外观封装与 2D 兼容导出
│   ├── audio/                                           # 双区低通空间音效引擎与自适应 BGM 实时作曲器
│   └── assets/manifest.ts                               # 分批无阻塞资产清单元数据
└── tests/                                               # 19 个自动化测试套件（83 项断言）
```

---

## 资产清单摘要（全本地生成，无需运行时外部 API）

- **3D 骨骼角色（8 个，TRELLIS.2-4B + `mia-rig` 22 根 Mixamo 骨骼）**：`player_rigged.glb`、`survivor_rigged.glb`、`raider_rigged.glb`、`zombie_white_rigged.glb`、`zombie_green_rigged.glb`、`zombie_runner_rigged.glb`、`zombie_heavy_rigged.glb`、`zombie_boss_rigged.glb`（`acid` 与 `howler` 通过实例化自发光叠加呈现）
- **3D 场景与武器模型（21 个，TRELLIS.2-4B）**：`brain_console`、`monitor_wall`、`airlock`、`rest_cot`、`blast_gate`、`isolation_gate`、`elevator_cab`、`turret`、`rooftop_laser`、`drone`、`shock_pylon`、`bot`、`tactical_rifle`、`supply_truck`、`warehouse`、`water_purifier`、`workshop`、`hydroponics`、`generator`、`med_bay`、`server_cluster`
- **2D 贴图与音频**：4 张 Sobel 动态生成法线/粗糙度贴图，3 张废土/群山/风暴云背景，27 张高清精灵图，28 组写实循环与触发 OGG 音效

---

## 研发工具链与制作流程概览

本项目在 **Windows 宿主机（前端引擎 + 测试构建 + 实机 WebGL 验收）** 与 **WSL2 `Ubuntu 26.04.1 LTS` + `RTX 3090 24GB`（本地离线 AI 资产工厂）** 双环境下协作完成，全流程零外部运行时 API 依赖：

- **2D 与参考图**：`Qwen-Image-2.1` INT8 生成 27 张写实立绘/贴图/乌云，以及专为 3D 重建规范化的 `1024×1024` 正面对称宽 A-Pose 透明参考图。
- **3D 建模与骨骼绑定**：`TRELLIS.2-4B` (`gen3d`) 生成 8 个角色/丧尸网格与 21 个硬表面设施/防线/载具/枪械 `.glb`；`Make-It-Animatable` (`mia-rig` + `Blender 4.5.14 LTS`) 自动绑定 22 根 Mixamo 标准骨骼。
- **写实音效与音乐**：`Stable Audio small-sfx` 生成 28 个 `.ogg` 音效，配合原生 Web Audio 三档低通滤波（`18000 / 320 / 150 Hz`）与自适应双情绪 BGM 实时作曲器。
- **3D 引擎与闭环验收**：`TypeScript 5.7` + `Three.js 0.187`（PMREM IBL、ACES 色调映射、UnrealBloom、Sobel 动态法线、`SkinnedCharacterInstance` FK 骨骼驱动）+ `Vitest 3.2`（19 套件 / 83 项测试）+ 浏览器 WebGL 多视角截图实测。

> 详细环境版本、软件架构与踩坑避雷指南请参阅 [《工具链、环境与全流程说明》](./docs/TOOLCHAIN_AND_WORKFLOW.md)。

---

## 文档导航

- 🛠️ **工具链、环境与制作全流程**：[`docs/TOOLCHAIN_AND_WORKFLOW.md`](./docs/TOOLCHAIN_AND_WORKFLOW.md) — 双系统软硬件版本、AI 资产管线 SOP、Mixamo `Armature` 等工程踩坑实录
- 📘 **工程交接文档**：[`docs/HANDOFF.md`](./docs/HANDOFF.md) — 架构剖析、Mixamo GLB 关键坑点、验收标准与待办路线图
- 📐 **MVP 设计规格**：[`docs/superpowers/specs/2026-12-19-mountain-fortress-mvp-design.md`](./docs/superpowers/specs/2026-12-19-mountain-fortress-mvp-design.md)
- 📋 **MVP 实施计划**：[`docs/superpowers/plans/2026-12-19-milestone-1-playable-mvp.md`](./docs/superpowers/plans/2026-12-19-milestone-1-playable-mvp.md)
