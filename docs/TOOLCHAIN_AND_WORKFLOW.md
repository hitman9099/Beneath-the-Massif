# 《岩层之下 · Beneath the Massif》工具链、环境与全流程说明

> 本文档完整记录本项目实际使用的**软硬件运行环境、AI 资产生产工具链（`godogen_assets`）、WebGL2 3D 渲染栈、端到端研发 SOP 与跨平台工程避坑经验**，供后续迭代与环境复现使用。

---

## 1. 全流程总览

项目从最初原型到 **Three.js 3D 剖面引擎 + 29 个高精度本地 PBR `.glb` 资产**，采用**Windows 宿主机前端研发/验收 + WSL2 单卡 GPU 资产工厂**的双端协同流水线：

```mermaid
flowchart TD
    A["1. 玩法设计与 TDD 纯逻辑层<br/>TypeScript · src/core & src/systems · Vitest"] --> B["2. 2D 精灵 / 贴图 / 写实音效生成<br/>WSL2 RTX 3090: Qwen-Image-2.1 + Stable Audio small-sfx"]
    B --> C["3. Three.js WebGL2 PBR 地下剖面引擎<br/>RoomEnvironment IBL · Bloom · Sobel法线 · 双区低通WebAudio"]
    C --> D["4. 正面对称宽 A-Pose 参考图重绘<br/>Qwen-Image-2.1 1024×1024 RGBA（去遮挡/空手）"]
    D --> E["5. 高精度 3D 网格重建与四视图目检<br/>TRELLIS.2-4B gen3d · 8角色+21道具 · 预览图质检"]
    E --> F["6. Mixamo 22骨骼自动绑定与元数据校准<br/>Make-It-Animatable mia-rig + Blender 4.5 + Python GLB检查"]
    F --> G["7. Three.js 运行时集成与闭环验收<br/>GlbOverrideCache · SkinnedCharacterInstance · 实机WebGL截图"]
    G --> H["8. Git 交付与仓库同步<br/>npm test (83/83) · vite build · GitHub main"]
```

---

## 2. 软硬件与双系统实测环境清单

### 2.1 硬件平台
- **GPU**：`NVIDIA GeForce RTX 3090`（`24,576 MiB` / 24 GB VRAM，驱动版本 `621.24`，CUDA Compute Capability `8.6`）

### 2.2 Windows 宿主机（编码、构建、单测、Git 与实机 WebGL 验收）
| 组件 | 实测版本 / 规格 | 用途 |
|---|---|---|
| OS & Shell | Windows + Windows PowerShell 5.1 | 日常开发、脚本编排（注意无 `&&`/`||` 语法） |
| Node.js / npm | `v25.2.1` / `npm 11.6.2` | 前端依赖管理、Vite 开发服务器与打包 |
| Git | `2.51.2.windows.1` + Git Credential Manager | 版本控制与 GitHub HTTPS 推送 |
| Python | `Python 3.13.5` | 快速读取 `.glb` 二进制 JSON chunk 校验 `Armature`、骨骼表与 `POSITION` 包围盒 |
| AI 研发环境 | **Google Antigravity** + `htdt/godogen` 技能集（`asset-gen` / `engine-guide` / `opengame`）+ `superpowers` + 内置 WebView `browser` 子代理 | 规划执行分离、本地资产生成编排、自动化浏览器点击与视觉截图验收 |

### 2.3 WSL2 子系统（本地离线 GPU 资产工厂）
| 组件 | 实测版本 / 路径 | 用途 |
|---|---|---|
| Linux 发行版 | `Ubuntu 26.04.1 LTS`（`Linux 6.18.58.1-microsoft-standard-WSL2`） | 运行 CUDA/PyTorch 模型与离线资产批处理 |
| 环境管理工具 | `micromamba 2.10.0`、`uv` / `uvx`（`~/.local/bin`） | 管理完全隔离的 PyTorch / CUDA / Blender Conda 环境 |
| 离线 3D 引擎 | **Blender `4.5.14 LTS`**（`~/godogen_assets/deps/blender`） | 配合 `mia-rig` 生成 Mixamo 骨架模板并执行 FBX ↔ GLB 转换 |

### 2.4 Web 运行时与测试技术栈
| 模块 | 版本 / 实现 | 核心职责 |
|---|---|---|
| 语言与构建 | `TypeScript 5.7.3` · `Vite 6.4.6` | 严格静态类型检查（`tsc --noEmit`）与生产构建 |
| 3D 渲染引擎 | `Three.js 0.187` | `WebGL2Renderer`、`PMREMGenerator` + `RoomEnvironment` IBL、`PCFSoftShadowMap`、`EffectComposer` + `UnrealBloomPass` + `ACESFilmicToneMapping`、`GLTFLoader` + `SkeletonUtils` |
| 材质与贴图处理 | `src/render/three/pbrMaterials.ts` | Sobel 高度滤波实时合成切线空间法线贴图（Normal Map）与粗糙度贴图（Roughness Map） |
| 音频引擎 | 原生 `Web Audio API`（`soundEngine.ts` + `bgmComposer.ts`） | 室外 / 室内 / 断电三档平滑低通滤波（`18000 / 320 / 150 Hz`）、距离衰减、多阶段雷声与双情绪自适应 BGM |
| 自动化测试 | `Vitest 3.2.7` | **19 个测试文件 / 83 项单元测试**（含纯逻辑仿真、弹道隔离、坐标反算、Sobel 滤波与 Mixamo 骨架姿态测试） |

---

## 3. 本地 AI 资产工具链详解（`~/godogen_assets`）

仓库中的可执行入口均软链接至 `/home/mahe/.local/bin`（`qwen-image`、`stable-audio`、`gen3d`、`mia-rig` 等），实现 100% 本地离线生成、零外部付费 API 依赖。

### 3.1 2D 立绘、贴图与 3D A-Pose 参考图：`qwen-image`（Qwen-Image-2.1）
- **环境位置**：`~/godogen_assets/image`
- **推理规格**：`--dit-quant int8 --steps 28`，启用 `use_kv_cache=True` 驻留显存批量出图，并调用 `clean_alpha()` 清理 RGBA 透明边缘。
- **游戏产出**：
  - `512×512` RGBA 角色/丧尸/建筑立绘与 UI 参考图（`public/assets/sprites/*.png`，共 27 张）。
  - 视差废土城市远景、群山峰林、带透明通道的暴雨乌云贴图（`public/assets/bg/*.png`，共 3 张）与无缝岩层/钢板贴图（`public/assets/textures/*.png`，共 4 张）。
  - **专为 3D 重建重绘的 `1024×1024` 宽 A-Pose 参考图**（`gen_apose_refs.py`）：将原侧视图主角、幸存者、掠夺者及 5 阶丧尸统一重绘为**正面对称、双臂外展 45°、空手无武器遮挡、双腿微开**的 RGBA 标准构图，避免 3D 生成出现粘连或缺臂；同时生成横置军用补给卡车与战术步枪参考图。

### 3.2 写实环境与武器音效：`stable-audio`（Stable Audio `small-sfx`）
- **环境位置**：`~/godogen_assets/sfx`
- **推理参数**：CUDA 离线加载 `small-sfx`，`steps=8`、`cfg_scale=3.0`；循环音效经 `sfx_cli.make_loop()` 做交叉淡化（crossfade）无缝拼接，触发音效经 `sfx_cli.trim()` 剪去静音，所有音轨统一做 `-1 dBFS` 峰值归一化后保存为 `.ogg`（`public/assets/audio/` 共 28 个）。

### 3.3 3D PBR 网格生成：`gen3d`（TRELLIS.2-4B）
- **环境位置**：`~/godogen_assets/mesh/.conda`（`Python 3.10` + `torch 2.6.0+cu124` + Conda `gcc/g++ 12.4.0`）
- **本地编译 CUDA 扩展**：在 `MAX_JOBS=2` 与 `TORCH_CUDA_ARCH_LIST="8.6"` 下本地构建 `nvdiffrast`、`nvdiffrec_render`、`cumesh`、`flex_gemm`、`o_voxel` 五个扩展，模型权重通过 `HF_ENDPOINT=https://hf-mirror.com` 缓存至本地。
- **生产参数**：
  - **8 个角色/丧尸网格**：`gen3d --type 1024_cascade --faces 20000 --tex 1024 --seed 42 --json`（单个 `.glb` 约 `1.0 MB`）。
  - **21 个场景道具/设施/防线/载具/枪械**：`gen3d --type 1024_cascade --faces 12000 --tex 1024 --seed 42 --json`（分 B1 10 个 / B2 11 个两批串行跑完，共 `19 MB`）。
  - 每个模型同时导出 `*_preview.png` 四视图（上排 PBR 彩色、下排切线空间法线），**必须全部目检通过后再进入绑骨与场景接入**。

### 3.4 角色自动骨骼绑定：`mia-rig`（Make-It-Animatable）
- **环境位置**：`~/godogen_assets/rig/.conda`（`torch 2.1.2+cu121`、`pytorch3d 0.7.7+pt2.1.2cu121`、`torch-cluster`、`bpy 4.3.0`）
- **Skeleton 模板**：通过 `make_templates.py` 重建 `data/Mixamo/bones.fbx`（22 根标准 Mixamo 骨骼：`mixamorig:Hips` 至 `LeftToeBase` / `RightToeBase`）。
- **执行命令**：`mia-rig "${name}_apose.glb" --anim none --json`，单模型仅耗时 `6.6–9.1s`，输出 8 个 `public/assets/models/characters/*_rigged.glb`（总计 `23 MB`）。

---

## 4. 标准化 3D 模型接入与研发 SOP（五步闭环）

1. **Step 1 · 核心仿真与 TDD 先行**
   - 任何新玩法先在 `src/core` / `src/systems` 落地纯函数逻辑与边界守护，编写对应 `tests/*.test.ts` 验证通过后再接入 3D 表现层。
2. **Step 2 · 串行资产生成与四视图质检**
   - RTX 3090 单卡**严禁并发运行** `qwen-image`、`gen3d` 与 `mia-rig`（`step3a` 角色网格 → 目检 `*_preview.png` → `step3b` 自动绑骨 → `step3c` 道具 B1 → `step3d` 道具 B2）。
3. **Step 3 · glTF 元数据与四视图朝向校准**
   - 使用 Python 快速解析 `.glb` 的二进制 JSON chunk，核对顶点包围盒与节点层级：
   - 依据 `gen3d` 四视图相机方位规律（**第 1 列 `+X` 相机、第 2 列 `+Z` 相机、第 3 列 `-X` 相机、第 4 列 `-Z` 相机**）精准计算场景所需的 `rotation.y`（例如：`brain_console` / `rest_cot` 为 `-π/2`，`workshop` / `hydroponics` / `med_bay` / `blast_gate` 为 `+π/2`，`elevator_cab` 翻转 `π` 将敞开轿厢面向摄像机，`turret` 为 `-π/2` 炮口朝向左方废土，`tactical_rifle` `-π/2` 使 `+X` 枪管对齐局部 `+Z`）。
4. **Step 4 · Three.js 异步升级与同步降级双轨设计**
   - [src/render/three/glbLoader.ts](../src/render/three/glbLoader.ts) 维护 `CHARACTER_MODEL_URLS` 与 `PROP_MODEL_URLS` 并在浏览器启动时并行预加载；在 `typeof window === 'undefined'` 时安全返回 `null`，保证 Vitest Node 无头测试零网络报错。
   - 每个子场景（`facilityMeshes` / `defenseMeshes` / `bunkerScene` / `exteriorScene` / `characterMeshes`）保留轻量同步回退结构，待 `.glb` 就绪后调用 `fitPropGlbToBox()` 自动缩放到目标物理包络盒并贴合地面 `y = 0`，同时隐去回退网格、保留全息核/实时雷达纹理/激光束/电弧光束。
   - 角色统一交给 [src/render/three/skinnedCharacter.ts](../src/render/three/skinnedCharacter.ts) 中的 `SkinnedCharacterInstance` 驱动。
5. **Step 5 · 三道门禁发布验收**
   - **门禁 A**：`npm test`（全部 19 个测试文件 / 83 项测试通过，含 `Mixamo Armature` 骨骼世界坐标与 `RightHand` 武器指向校验）。
   - **门禁 B**：`npm run build`（`tsc --noEmit && vite build` 0 错误通过）。
   - **门禁 C**：浏览器实机 WebGL 验收（确认控制台 0 报错、0 `404` 请求，核验 0F 室内 `1.0x`、地下 `B1–B2` 剖面 `~0.6x` 及废土战斗 `1.0x` 实拍截图）。

---

## 5. 实操环境与工程避坑速查表

| 问题现象 / 风险 | 根因分析 | 解决方案（已固化至脚本与代码） |
|---|---|---|
| **Three.js 中绑定角色缩成地面上几厘米的扁片** | Blender 导出的 `mia-rig` 根节点 `Armature` 带有 `scale=0.01, rot=+90° X`；调用 `sk.skeleton.pose()` 会按 `boneInverses` 反算位置并忽略 `Armature` 变换 | **删除 `skeleton.pose()`** 保留原始绑定变换；行走上下起伏改在 `modelPivot.position.y` 施加；`weaponSocket` 挂入 `RightHand` 时乘以 `1 / handWorldScale` 恢复 `1:1` 米制尺寸 |
| **手部/枪口朝向反向或骨骼找不着** | `GLTFLoader` 会自动删去 `mixamorig:Hips` 中的冒号变成 `mixamorigHips`；且右手 T-Pose 指向 `-X`，绕 `+Y` 向前（`+Z`）旋转是 `+π/2` 而非 `-π/2` | 骨骼索引统一经过 `normalizeBoneName()`；`rightarm` 旋转 `+0.48π` 向前，并用单测直接断言 `head.y`、`rightHand.x > hips.x` 与枪口世界 `+X > 0.7` |
| **单只丧尸中弹闪烁连带全屏丧尸变红** | `SkeletonUtils.clone` 默认复用几何体和材质实例 | 在 `prepareGlbMeshes` 中传入 `cloneMaterials: true`，并强制对所有 `SkinnedMesh` 设置 `frustumCulled = false` 防侧视图边界被误剔除 |
| **WSL2 编译 `nvdiffrast`/`cumesh` 断连或 OOM** | WSL2 默认内存约 16 GB，8 并发 `nvcc` 峰值内存直接触发宿主机断连（`WSAETIMEDOUT`） | 安装脚本强制 `export MAX_JOBS=2` 与单架构 `TORCH_CUDA_ARCH_LIST="8.6"` |
| **无 `sudo` 权限时 Blender / `bpy` 启动报缺 X11 库** | 无头 Ubuntu 镜像缺少 `libSM.so.6` / `libICE.so.6` / `libuuid.so.1` | 从 Conda 环境的 `lib/` 目录直接拷贝 `.so*` 至 `deps/blender/lib` 与 `rig/.conda/lib`；单独调用 Blender 时加 `env -u LD_LIBRARY_PATH` |
| **WSL2 拉取 HuggingFace 权重超时 / 仓库直连卡死** | WSL NAT 网络访问部分外部域名不稳定 | 在 WSL 中注入 `HF_ENDPOINT=https://hf-mirror.com`；无法直连的轮子由 Windows 宿主机下载后通过 `/mnt/d/` 或 `scratch/` 传入 WSL，并注意禁用进程自杀式 `pkill -f` |
| **Windows 写的 `.sh` 到 WSL 报错 / PS 5.1 报错** | CRLF 换行导致 Linux `bash` 解析异常；PowerShell 5.1 不支持 `&&` / `||` | 跨端执行前先 `sed 's/\r$//'` 转换；PowerShell 命令行统一使用 `;` 与 `$LASTEXITCODE` 判断 |
| **Vite 开发服资源探测卡死 / 切图报错** | 启动时若对 80+ 本地资产同步发 `HEAD` 探测会打满浏览器并发连接 | `src/assets/manifest.ts` 改为分批（每批 6 个）直接 `Image`/`Audio` 异步加载，禁用 `HEAD` 预探测 |
