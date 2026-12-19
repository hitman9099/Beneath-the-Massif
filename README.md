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

## Asset Manifest (Milestone 2 · `godogen_assets` 已生成)

| Name | Description | Size / Spec | Path | Cost |
|---|---|---|---|---|
| sprite_player | 幸存者主角侧视透明精灵 | 512x512 RGBA (90px display) | `public/assets/sprites/player.png` | local |
| sprite_zombie_white | 白阶普通丧尸透明精灵 | 512x512 RGBA (90px display) | `public/assets/sprites/zombie_white.png` | local |
| sprite_zombie_green | 绿阶强化丧尸透明精灵 | 512x512 RGBA (90px display) | `public/assets/sprites/zombie_green.png` | local |
| sprite_zombie_runner | 变异疾跑者透明精灵 | 512x512 RGBA (85px display) | `public/assets/sprites/zombie_runner.png` | local |
| sprite_zombie_heavy | 重甲与喷酸高阶丧尸透明精灵 | 512x512 RGBA (108px display) | `public/assets/sprites/zombie_heavy.png` | local |
| sprite_brain_console | 废料解析智脑台精灵 | 512x512 RGBA (112px display) | `public/assets/sprites/brain_console.png` | local |
| bg_ruins_parallax | 外部废墟城市视差远景 | 1024x384 RGB tiled | `public/assets/bg/ruins_parallax.png` | local |
| sfx_horde_loop | 门外尸潮低吼与风声循环 | 16.0 s loop (227.8 KB) | `public/assets/audio/sfx_horde_loop.ogg` | local |
| sfx_gate_slam | 防爆液压闸门砸落锁闭声 | 2.22 s one-shot (33.1 KB) | `public/assets/audio/sfx_gate_slam.ogg` | local |
| sfx_door_bang | 丧尸撞击金属门沉闷回响 | 2.43 s one-shot (29.6 KB) | `public/assets/audio/sfx_door_bang.ogg` | local |
| sfx_shelter_hum_loop | 发电机与通风管稳定嗡鸣循环 | 12.0 s loop (161.3 KB) | `public/assets/audio/sfx_shelter_hum_loop.ogg` | local |
| sfx_hydro_loop | 水培种植舱柔和循环水流声 | 12.0 s loop (188.6 KB) | `public/assets/audio/sfx_hydro_loop.ogg` | local |
| sfx_gun_pistol | 旧式手枪实弹射击声 | 2.29 s one-shot (26.3 KB) | `public/assets/audio/sfx_gun_pistol.ogg` | local |
| sfx_gun_shotgun | 泵动霰弹枪轰击声 | 2.36 s one-shot (30.8 KB) | `public/assets/audio/sfx_gun_shotgun.ogg` | local |
| sfx_gun_pulse | 穿甲脉冲步枪高能点射声 | 1.66 s one-shot (26.9 KB) | `public/assets/audio/sfx_gun_pulse.ogg` | local |
| sfx_alarm | 基地警报/停电紧急蜂鸣 | 2.63 s one-shot (36.8 KB) | `public/assets/audio/sfx_alarm.ogg` | local |
