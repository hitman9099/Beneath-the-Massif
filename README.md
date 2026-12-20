# 《重生智脑：深山堡垒》

2.5D 横版地下剖面一镜到底末世生存与限时搜打撤游戏（Milestone 1 可玩版）。

## 操作指南

- **移动 / 冲刺**：`A` / `D` 左右移动，`Shift` 冲刺（消耗体力）
- **地下升降梯**：在电梯井内（`0F / B1 / B2` 中部）按 `W` / `S` 上下楼层
- **瞄准与战斗**：鼠标瞄准 + `左键` 射击，`R` 换弹，`Space` 近身推撞击退，`Q` 应急烟雾弹，`1`–`4` 切换已制造武器
- **基地与搜刮**：`E` 交互（废墟搜刮、开关防爆外闸/内部隔离闸、操作智脑台、管理 B1/B2 房间槽位、床铺休息与 8x 快进），`B` 快捷打开智脑台，`滚轮` 缩放镜头（`0.55x`–`1.35x`）

## 本地运行与测试

```powershell
cd d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress
npm install
npm test        # Vitest 单元测试
npm run build   # TypeScript 类型检查 + Vite 生产打包
npm run dev     # 启动开发服务器（http://localhost:5173）
```

URL 调试参数：`?new`（重置存档）、`?seed=N`（固定随机种子）、`?capture=1`（冻结循环并挂载 `window.__stepFrame(dt)`）。

## Asset Manifest (`godogen_assets` 本地 RTX 3090 写实生成)

| Name | Description | Size / Spec | Path | Cost |
|---|---|---|---|---|
| sprite_player | 写实战术幸存者主角侧视透明精灵 | 512x512 RGBA (90px display) | `public/assets/sprites/player.png` | local |
| sprite_zombie_white | 写实白阶普通丧尸透明精灵 | 512x512 RGBA (90px display) | `public/assets/sprites/zombie_white.png` | local |
| sprite_zombie_green | 写实绿阶强化丧尸透明精灵 | 512x512 RGBA (90px display) | `public/assets/sprites/zombie_green.png` | local |
| sprite_zombie_runner | 写实变异疾跑者透明精灵 | 512x512 RGBA (85px display) | `public/assets/sprites/zombie_runner.png` | local |
| sprite_zombie_heavy | 写实重甲与喷酸高阶丧尸透明精灵 | 512x512 RGBA (108px display) | `public/assets/sprites/zombie_heavy.png` | local |
| sprite_zombie_boss | 写实深渊领主 Boss 透明精灵 | 512x512 RGBA (136px display) | `public/assets/sprites/zombie_boss.png` | local |
| sprite_raider | 写实武装人类掠夺者透明精灵 | 512x512 RGBA (84px display) | `public/assets/sprites/raider.png` | local |
| sprite_survivor | 写实获救/待援幸存者工程师精灵 | 512x512 RGBA (72px display) | `public/assets/sprites/survivor.png` | local |
| sprite_brain_console | 写实地下废料解析智脑全息控制台 | 512x512 RGBA (112px display) | `public/assets/sprites/brain_console.png` | local |
| sprite_turret | 写实 0F 自动机枪双管炮塔精灵 | 512x512 RGBA | `public/assets/sprites/turret.png` | local |
| sprite_rooftop_laser | 写实房顶高能定向激光炮台精灵 | 512x512 RGBA | `public/assets/sprites/rooftop_laser.png` | local |
| sprite_drone | 写实战术四旋翼侦察攻击无人机 | 512x512 RGBA | `public/assets/sprites/drone.png` | local |
| sprite_shock_pylon | 写实门外高压电弧铁塔立柱精灵 | 512x512 RGBA | `public/assets/sprites/shock_pylon.png` | local |
| sprite_generator | 写实地下重型柴油/地热发电机组 | 512x512 RGBA | `public/assets/sprites/generator.png` | local |
| sprite_hydroponics | 写实地下立体水培植物工厂舱段 | 512x512 RGBA | `public/assets/sprites/hydroponics.png` | local |
| sprite_bot | 写实履带式地下掘进维修机器人 | 512x512 RGBA | `public/assets/sprites/bot.png` | local |
| sprite_blast_gate | 写实核防爆重型液压钢甲外闸门 | 512x512 RGBA | `public/assets/sprites/blast_gate.png` | local |
| sprite_isolation_gate | 写实地下气密舷窗滑轨隔离防爆内门 | 512x512 RGBA | `public/assets/sprites/isolation_gate.png` | local |
| sprite_airlock | 写实不锈钢负压消毒缓冲风淋舱 | 512x512 RGBA | `public/assets/sprites/airlock.png` | local |
| sprite_elevator_cab | 写实重工业钢网井道升降梯轿厢 | 512x512 RGBA | `public/assets/sprites/elevator_cab.png` | local |
| sprite_monitor_wall | 写实六联屏战术监控墙机柜 | 512x512 RGBA | `public/assets/sprites/monitor_wall.png` | local |
| sprite_rest_cot | 写实军用钢架掩体战备休息床 | 512x512 RGBA | `public/assets/sprites/rest_cot.png` | local |
| sprite_water_purifier | 写实反渗透净水加压罐与UV杀菌装置 | 512x512 RGBA | `public/assets/sprites/water_purifier.png` | local |
| sprite_workshop | 写实重工业枪械台与CNC武器工坊 | 512x512 RGBA | `public/assets/sprites/workshop.png` | local |
| sprite_warehouse | 写实重型工业钢货架与战备物资库 | 512x512 RGBA | `public/assets/sprites/warehouse.png` | local |
| sprite_med_bay | 写实地下无菌战地急救监护隔离舱 | 512x512 RGBA | `public/assets/sprites/med_bay.png` | local |
| sprite_server_cluster | 写实液冷智脑超算机柜与电容阵列 | 512x512 RGBA | `public/assets/sprites/server_cluster.png` | local |
| bg_ruins_parallax | 写实废土都市与深山远景视差背景 | 1024x384 RGB tiled | `public/assets/bg/ruins_parallax.png` | local |
| bg_storm_clouds | 写实层积暴雨乌云透明滚动云层贴图 | 1024x384 RGBA tiled | `public/assets/bg/storm_clouds.png` | local |
| bg_mountain_massif | 写实高寒深山花岗岩主峰崖壁背景 | 1024x512 RGBA tiled | `public/assets/bg/mountain_massif.png` | local |
| tex_rock_granite | 写实浅层花岗岩与页岩断面纹理 | 512x512 RGB tiled | `public/assets/textures/rock_granite.png` | local |
| tex_rock_deep | 写实深层玄武岩板岩矿脉纹理 | 512x512 RGB tiled | `public/assets/textures/rock_deep.png` | local |
| tex_metal_bulkhead | 写实军工铆接装甲钢板与承重梁纹理 | 512x512 RGB tiled | `public/assets/textures/metal_bulkhead.png` | local |
| tex_bunker_wall | 写实地下掩体混凝钢壁内墙纹理 | 512x512 RGB tiled | `public/assets/textures/bunker_wall.png` | local |
| sfx_horde_loop | 门外尸潮低吼与风声循环 | loop OGG (227.8 KB) | `public/assets/audio/sfx_horde_loop.ogg` | local |
| sfx_gate_slam | 防爆液压闸门砸落锁闭声 | one-shot OGG (33.1 KB) | `public/assets/audio/sfx_gate_slam.ogg` | local |
| sfx_door_bang | 丧尸撞击金属门沉闷回响 | one-shot OGG (29.6 KB) | `public/assets/audio/sfx_door_bang.ogg` | local |
| sfx_shelter_hum_loop | 发电机与通风管稳定嗡鸣循环 | loop OGG (161.3 KB) | `public/assets/audio/sfx_shelter_hum_loop.ogg` | local |
| sfx_hydro_loop | 水培种植舱柔和循环水流声 | loop OGG (188.6 KB) | `public/assets/audio/sfx_hydro_loop.ogg` | local |
| sfx_elevator_loop | 工业升降梯钢缆与电机近距循环声 | loop OGG (149.4 KB) | `public/assets/audio/sfx_elevator_loop.ogg` | local |
| sfx_shock_grid_loop | 门外高压电网电弧持续滋啦声 | loop OGG (205.1 KB) | `public/assets/audio/sfx_shock_grid_loop.ogg` | local |
| sfx_shock_zap | 高压电网瞬间电击爆裂电弧 | one-shot OGG (36.3 KB) | `public/assets/audio/sfx_shock_zap.ogg` | local |
| sfx_generator_loop | 地下柴油/地热机房近距轰鸣声 | loop OGG (168.6 KB) | `public/assets/audio/sfx_generator_loop.ogg` | local |
| sfx_rain_loop | 写实暴雨砸落掩体与湿地环境循环 | loop OGG (237.4 KB) | `public/assets/audio/sfx_rain_loop.ogg` | local |
| sfx_wind_loop | 暴雪寒风掠过深山废墟呼啸循环 | loop OGG (203.8 KB) | `public/assets/audio/sfx_wind_loop.ogg` | local |
| sfx_lightning_crack | 近距云地闪电击穿空气爆裂电鞭声 | one-shot OGG (36.8 KB) | `public/assets/audio/sfx_lightning_crack.ogg` | local |
| sfx_thunder | 写实重雷爆炸与山谷深沉滚雷声 | one-shot OGG (116.6 KB) | `public/assets/audio/sfx_thunder.ogg` | local |
| sfx_thunder_rumble | 群山深处低频滚雷透岩震颤余响 | one-shot OGG (114.4 KB) | `public/assets/audio/sfx_thunder_rumble.ogg` | local |
| sfx_laser_fire | 房顶定向高能激光炮击发脉冲 | one-shot OGG (38.3 KB) | `public/assets/audio/sfx_laser_fire.ogg` | local |
| sfx_drone_shot | 侦察无人机消音短点射 | one-shot OGG (35.3 KB) | `public/assets/audio/sfx_drone_shot.ogg` | local |
| sfx_gun_pistol | 旧式手枪实弹射击声 | one-shot OGG (26.3 KB) | `public/assets/audio/sfx_gun_pistol.ogg` | local |
| sfx_gun_crossbow | 战术复合弩发射弦震与破空声 | one-shot OGG (25.2 KB) | `public/assets/audio/sfx_gun_crossbow.ogg` | local |
| sfx_gun_shotgun | 泵动霰弹枪轰击声 | one-shot OGG (30.8 KB) | `public/assets/audio/sfx_gun_shotgun.ogg` | local |
| sfx_gun_pulse | 穿甲脉冲步枪高能点射声 | one-shot OGG (26.9 KB) | `public/assets/audio/sfx_gun_pulse.ogg` | local |
| sfx_gun_railgun | 电磁轨道炮超音速激射冲击波 | one-shot OGG (37.0 KB) | `public/assets/audio/sfx_gun_railgun.ogg` | local |
| sfx_orbital_strike | 天基轨道激光打击轰鸣冲击 | one-shot OGG (61.1 KB) | `public/assets/audio/sfx_orbital_strike.ogg` | local |
| sfx_emp_pulse | 量子 EMP 电磁冲击波放电 | one-shot OGG (40.1 KB) | `public/assets/audio/sfx_emp_pulse.ogg` | local |
| sfx_alarm | 柔和潜艇式基地低频提醒蜂鸣（低音量重设计） | one-shot OGG (36.3 KB) | `public/assets/audio/sfx_alarm.ogg` | local |
| sfx_zombie_attack | 丧尸扑击嘶吼声 | one-shot OGG (26.2 KB) | `public/assets/audio/sfx_zombie_attack.ogg` | local |
| sfx_player_hurt | 幸存者受击痛呼声 | one-shot OGG (33.2 KB) | `public/assets/audio/sfx_player_hurt.ogg` | local |
| sfx_zombie_bite | 丧尸近身撕咬啃食声 | one-shot OGG (39.3 KB) | `public/assets/audio/sfx_zombie_bite.ogg` | local |
| sfx_gate_lock_safe | 安全屋气闸锁闭提示音 | one-shot OGG (38.9 KB) | `public/assets/audio/sfx_gate_lock_safe.ogg` | local |

## 自适应背景音乐（Web Audio 实时双情绪作曲）

- **安全封闭期「深山暖灯」**：约 72 BPM 低通暖音垫（Dm9 → Bbmaj7 → Fmaj7 → C6/9）与柔和钢琴分解和弦，营造闭门后温暖安稳的安全感。
- **外出/破防/断电「末世倒计时」**：约 112 BPM D-Phrygian 低音长鸣、脉冲拨奏与心跳底鼓（随窗口倒计时紧迫度动态提速），与室内安全区平滑淡入淡出切换（`1.2s` crossfade），右上角提供独立「音乐: 开/关」按钮。
