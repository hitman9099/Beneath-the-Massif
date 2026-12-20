export interface AssetManifestEntry {
  id: string;
  kind: 'image' | 'audio';
  path: string;
  description: string;
  size: string;
}

export const ASSET_MANIFEST: AssetManifestEntry[] = [
  {
    id: 'sprite_player',
    kind: 'image',
    path: '/assets/sprites/player.png',
    description: '幸存者主角侧视透明精灵',
    size: '64x96 px',
  },
  {
    id: 'sprite_zombie_white',
    kind: 'image',
    path: '/assets/sprites/zombie_white.png',
    description: '白阶普通丧尸透明精灵',
    size: '64x96 px',
  },
  {
    id: 'sprite_zombie_green',
    kind: 'image',
    path: '/assets/sprites/zombie_green.png',
    description: '绿阶强化丧尸透明精灵',
    size: '68x100 px',
  },
  {
    id: 'sprite_zombie_runner',
    kind: 'image',
    path: '/assets/sprites/zombie_runner.png',
    description: '变异疾跑者透明精灵',
    size: '68x92 px',
  },
  {
    id: 'sprite_zombie_heavy',
    kind: 'image',
    path: '/assets/sprites/zombie_heavy.png',
    description: '重甲与喷酸高阶丧尸透明精灵',
    size: '84x112 px',
  },
  {
    id: 'sprite_brain_console',
    kind: 'image',
    path: '/assets/sprites/brain_console.png',
    description: '废料解析智脑台精灵',
    size: '110x110 px',
  },
  {
    id: 'bg_ruins_parallax',
    kind: 'image',
    path: '/assets/bg/ruins_parallax.png',
    description: '外部废墟城市视差远景',
    size: '1920x720 px',
  },
  {
    id: 'sfx_horde_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_horde_loop.ogg',
    description: '门外尸潮低吼与风声循环',
    size: '16 s loop',
  },
  {
    id: 'sfx_gate_slam',
    kind: 'audio',
    path: '/assets/audio/sfx_gate_slam.ogg',
    description: '防爆液压闸门砸落锁闭声',
    size: '1.8 s one-shot',
  },
  {
    id: 'sfx_door_bang',
    kind: 'audio',
    path: '/assets/audio/sfx_door_bang.ogg',
    description: '丧尸撞击金属门沉闷回响',
    size: '0.9 s one-shot',
  },
  {
    id: 'sfx_shelter_hum_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_shelter_hum_loop.ogg',
    description: '发电机与通风管稳定嗡鸣循环',
    size: '12 s loop',
  },
  {
    id: 'sfx_hydro_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_hydro_loop.ogg',
    description: '水培种植舱柔和循环水流声',
    size: '12 s loop',
  },
  {
    id: 'sfx_gun_pistol',
    kind: 'audio',
    path: '/assets/audio/sfx_gun_pistol.ogg',
    description: '旧式手枪实弹射击声',
    size: '0.5 s one-shot',
  },
  {
    id: 'sfx_gun_shotgun',
    kind: 'audio',
    path: '/assets/audio/sfx_gun_shotgun.ogg',
    description: '泵动霰弹枪轰击声',
    size: '0.8 s one-shot',
  },
  {
    id: 'sfx_gun_pulse',
    kind: 'audio',
    path: '/assets/audio/sfx_gun_pulse.ogg',
    description: '穿甲脉冲步枪高能点射声',
    size: '0.6 s one-shot',
  },
  {
    id: 'sfx_alarm',
    kind: 'audio',
    path: '/assets/audio/sfx_alarm.ogg',
    description: '基地警报/停电紧急蜂鸣',
    size: '1.4 s one-shot',
  },
  {
    id: 'sfx_zombie_attack',
    kind: 'audio',
    path: '/assets/audio/sfx_zombie_attack.ogg',
    description: '丧尸扑击嘶吼声',
    size: '1.9 s one-shot',
  },
  {
    id: 'sfx_player_hurt',
    kind: 'audio',
    path: '/assets/audio/sfx_player_hurt.ogg',
    description: '主角受击惨叫痛呼声',
    size: '2.5 s one-shot',
  },
  {
    id: 'sfx_zombie_bite',
    kind: 'audio',
    path: '/assets/audio/sfx_zombie_bite.ogg',
    description: '丧尸撕咬啃食声',
    size: '2.6 s one-shot',
  },
  {
    id: 'sfx_gate_lock_safe',
    kind: 'audio',
    path: '/assets/audio/sfx_gate_lock_safe.ogg',
    description: '防爆闸门落锁加压安全提示音',
    size: '2.6 s one-shot',
  },
  {
    id: 'sfx_shock_grid_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_shock_grid_loop.ogg',
    description: '门外高压电网真实高频电流嘶鸣与电弧噼啪声循环',
    size: '12 s loop',
  },
  {
    id: 'sfx_shock_zap',
    kind: 'audio',
    path: '/assets/audio/sfx_shock_zap.ogg',
    description: '高压电网电击电弧迸发声',
    size: '2.0 s one-shot',
  },
  {
    id: 'sfx_elevator_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_elevator_loop.ogg',
    description: '工业货运电梯绞盘电机与钢缆滑行声循环',
    size: '10 s loop',
  },
  {
    id: 'sfx_generator_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_generator_loop.ogg',
    description: '重型柴油地热发电机组轰鸣与机械振动循环',
    size: '12 s loop',
  },
  {
    id: 'sfx_rain_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_rain_loop.ogg',
    description: '废土暴雨击打混凝土顶棚与积水地面真实雨声循环',
    size: '14 s loop',
  },
  {
    id: 'sfx_wind_loop',
    kind: 'audio',
    path: '/assets/audio/sfx_wind_loop.ogg',
    description: '极寒暴雪呼啸山风循环',
    size: '14 s loop',
  },
  {
    id: 'sfx_thunder',
    kind: 'audio',
    path: '/assets/audio/sfx_thunder.ogg',
    description: '炸裂闪电霹雳与深山回荡雷鸣声',
    size: '5.0 s one-shot',
  },
  {
    id: 'sfx_laser_fire',
    kind: 'audio',
    path: '/assets/audio/sfx_laser_fire.ogg',
    description: '高能定向激光炮电容激发与穿透轰鸣',
    size: '2.0 s one-shot',
  },
  {
    id: 'sfx_drone_shot',
    kind: 'audio',
    path: '/assets/audio/sfx_drone_shot.ogg',
    description: '武装无人机旋翼与消音点射连发声',
    size: '2.0 s one-shot',
  },
  {
    id: 'sfx_gun_crossbow',
    kind: 'audio',
    path: '/assets/audio/sfx_gun_crossbow.ogg',
    description: '战术复合连发弩弓弦弹射与破风声',
    size: '2.0 s one-shot',
  },
  {
    id: 'sfx_gun_railgun',
    kind: 'audio',
    path: '/assets/audio/sfx_gun_railgun.ogg',
    description: '电磁穿透轨道炮超音速电爆音',
    size: '3.0 s one-shot',
  },
  {
    id: 'sfx_orbital_strike',
    kind: 'audio',
    path: '/assets/audio/sfx_orbital_strike.ogg',
    description: '天基轨道聚变光柱降临轰击与冲击波震响',
    size: '4.0 s one-shot',
  },
  {
    id: 'sfx_emp_pulse',
    kind: 'audio',
    path: '/assets/audio/sfx_emp_pulse.ogg',
    description: '全频 EMP 电磁脉冲扩散震荡声',
    size: '3.0 s one-shot',
  },
  {
    id: 'sprite_zombie_boss',
    kind: 'image',
    path: '/assets/sprites/zombie_boss.png',
    description: '写实风深渊领主重甲巨型丧尸透明精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_raider',
    kind: 'image',
    path: '/assets/sprites/raider.png',
    description: '写实风废土防毒面具人类掠夺者透明精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_survivor',
    kind: 'image',
    path: '/assets/sprites/survivor.png',
    description: '写实风避难所工程与医疗幸存者透明精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_turret',
    kind: 'image',
    path: '/assets/sprites/turret.png',
    description: '写实风 0F 军事自动防卫机枪炮塔精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_rooftop_laser',
    kind: 'image',
    path: '/assets/sprites/rooftop_laser.png',
    description: '写实风屋顶高能定向激光炮台精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_drone',
    kind: 'image',
    path: '/assets/sprites/drone.png',
    description: '写实风军用四旋翼侦察打击无人机精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_shock_pylon',
    kind: 'image',
    path: '/assets/sprites/shock_pylon.png',
    description: '写实风工业高压电网变压器塔柱精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_generator',
    kind: 'image',
    path: '/assets/sprites/generator.png',
    description: '写实风地下重型柴油地热发电机组精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_hydroponics',
    kind: 'image',
    path: '/assets/sprites/hydroponics.png',
    description: '写实风地下多层不锈钢水培种植舱精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_bot',
    kind: 'image',
    path: '/assets/sprites/bot.png',
    description: '写实风履带式矿山掘进与维修工程机器人精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sfx_lightning_crack',
    kind: 'audio',
    path: '/assets/audio/sfx_lightning_crack.ogg',
    description: '近距云地闪电击穿空气爆裂电鞭声',
    size: '2.5 s one-shot',
  },
  {
    id: 'sfx_thunder_rumble',
    kind: 'audio',
    path: '/assets/audio/sfx_thunder_rumble.ogg',
    description: '群山深处低频滚雷透岩震颤余响',
    size: '8.5 s one-shot',
  },
  {
    id: 'bg_storm_clouds',
    kind: 'image',
    path: '/assets/bg/storm_clouds.png',
    description: '写实黑压压积雨云风暴雷云透明云层贴图',
    size: '1024x384 RGBA',
  },
  {
    id: 'bg_mountain_massif',
    kind: 'image',
    path: '/assets/bg/mountain_massif.png',
    description: '写实高寒深山花岗岩主峰崖壁轮廓背景',
    size: '1024x512 RGBA',
  },
  {
    id: 'tex_rock_granite',
    kind: 'image',
    path: '/assets/textures/rock_granite.png',
    description: '写实可平铺浅层暗花岗岩与页岩断面纹理',
    size: '512x512 RGB tiled',
  },
  {
    id: 'tex_rock_deep',
    kind: 'image',
    path: '/assets/textures/rock_deep.png',
    description: '写实可平铺深层玄武岩板岩矿脉岩层纹理',
    size: '512x512 RGB tiled',
  },
  {
    id: 'tex_metal_bulkhead',
    kind: 'image',
    path: '/assets/textures/metal_bulkhead.png',
    description: '写实重装军工铆接装甲钢板与结构梁纹理',
    size: '512x512 RGB tiled',
  },
  {
    id: 'tex_bunker_wall',
    kind: 'image',
    path: '/assets/textures/bunker_wall.png',
    description: '写实地下掩体混凝钢壁与嵌入式管线内墙纹理',
    size: '512x512 RGB tiled',
  },
  {
    id: 'sprite_blast_gate',
    kind: 'image',
    path: '/assets/sprites/blast_gate.png',
    description: '写实核防爆重型液压钢甲外闸门精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_isolation_gate',
    kind: 'image',
    path: '/assets/sprites/isolation_gate.png',
    description: '写实地下气密舷窗滑轨隔离防爆内门精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_airlock',
    kind: 'image',
    path: '/assets/sprites/airlock.png',
    description: '写实不锈钢负压消毒缓冲风淋舱实物精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_elevator_cab',
    kind: 'image',
    path: '/assets/sprites/elevator_cab.png',
    description: '写实重工业钢网井道升降梯轿厢精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_monitor_wall',
    kind: 'image',
    path: '/assets/sprites/monitor_wall.png',
    description: '写实地下指挥所六联屏战术监控墙机柜',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_rest_cot',
    kind: 'image',
    path: '/assets/sprites/rest_cot.png',
    description: '写实军用钢架掩体双层战备休息床精灵',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_water_purifier',
    kind: 'image',
    path: '/assets/sprites/water_purifier.png',
    description: '写实地下反渗透净水加压罐与UV杀菌设备',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_workshop',
    kind: 'image',
    path: '/assets/sprites/workshop.png',
    description: '写实重工业枪械台虎钳与小型CNC武器工坊',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_warehouse',
    kind: 'image',
    path: '/assets/sprites/warehouse.png',
    description: '写实重型工业钢货架与战备物资箱大仓库',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_med_bay',
    kind: 'image',
    path: '/assets/sprites/med_bay.png',
    description: '写实地下无菌战地急救监护手术隔离舱',
    size: '512x512 RGBA',
  },
  {
    id: 'sprite_server_cluster',
    kind: 'image',
    path: '/assets/sprites/server_cluster.png',
    description: '写实液冷机架智脑超算中心与高压电容阵列',
    size: '512x512 RGBA',
  },
];

export class AssetRegistry {
  private images = new Map<string, HTMLImageElement>();
  private audio = new Map<string, AudioBuffer>();
  private pending = new Set<string>();

  async preloadAll(audioCtx?: AudioContext): Promise<void> {
    if (typeof window === 'undefined') return;

    const imageEntries = ASSET_MANIFEST.filter((e) => e.kind === 'image');
    const audioEntries = audioCtx ? ASSET_MANIFEST.filter((e) => e.kind === 'audio') : [];

    // Load images directly in small chunks of 4 without redundant HEAD requests
    for (let i = 0; i < imageEntries.length; i += 4) {
      const chunk = imageEntries.slice(i, i + 4);
      await Promise.allSettled(
        chunk.map(async (entry) => {
          if (this.images.has(entry.id) || this.pending.has(entry.id)) return;
          this.pending.add(entry.id);
          try {
            const img = new Image();
            await new Promise<void>((resolve) => {
              img.onload = () => {
                if (img.naturalWidth > 0) this.images.set(entry.id, img);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = entry.path;
            });
          } finally {
            this.pending.delete(entry.id);
          }
        }),
      );
    }

    // Load and decode OGG audio buffers in chunks of 4 when AudioContext is unlocked
    if (audioCtx) {
      for (let i = 0; i < audioEntries.length; i += 4) {
        const chunk = audioEntries.slice(i, i + 4);
        await Promise.allSettled(
          chunk.map(async (entry) => {
            if (this.audio.has(entry.id) || this.pending.has(entry.id)) return;
            this.pending.add(entry.id);
            try {
              const resp = await fetch(entry.path);
              const ct = resp.headers.get('content-type') ?? '';
              if (!resp.ok || ct.includes('text/html')) return;
              const buf = await resp.arrayBuffer();
              const decoded = await audioCtx.decodeAudioData(buf);
              this.audio.set(entry.id, decoded);
            } catch {
              // fallback to procedural synth
            } finally {
              this.pending.delete(entry.id);
            }
          }),
        );
      }
    }
  }

  getImage(id: string): HTMLImageElement | null {
    return this.images.get(id) ?? null;
  }

  getAudio(id: string): AudioBuffer | null {
    return this.audio.get(id) ?? null;
  }
}
