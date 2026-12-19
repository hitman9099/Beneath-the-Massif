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
];

export class AssetRegistry {
  private images = new Map<string, HTMLImageElement>();
  private audio = new Map<string, AudioBuffer>();

  async preloadAll(audioCtx?: AudioContext): Promise<void> {
    if (typeof window === 'undefined') return;

    await Promise.allSettled(
      ASSET_MANIFEST.map(async (entry) => {
        if (entry.kind === 'image') {
          if (this.images.has(entry.id)) return;
          const resp = await fetch(entry.path, { method: 'HEAD' }).catch(() => null);
          const ct = resp?.headers.get('content-type') ?? '';
          if (!resp || !resp.ok || !ct.startsWith('image/')) return;
          const img = new Image();
          img.src = entry.path;
          await new Promise<void>((resolve) => {
            img.onload = () => {
              this.images.set(entry.id, img);
              resolve();
            };
            img.onerror = () => resolve();
          });
        } else if (entry.kind === 'audio' && audioCtx) {
          if (this.audio.has(entry.id)) return;
          try {
            const resp = await fetch(entry.path);
            const ct = resp.headers.get('content-type') ?? '';
            if (!resp.ok || ct.includes('text/html')) return;
            const buf = await resp.arrayBuffer();
            const decoded = await audioCtx.decodeAudioData(buf);
            this.audio.set(entry.id, decoded);
          } catch {
            // fallback to procedural synth
          }
        }
      }),
    );
  }

  getImage(id: string): HTMLImageElement | null {
    return this.images.get(id) ?? null;
  }

  getAudio(id: string): AudioBuffer | null {
    return this.audio.get(id) ?? null;
  }
}
