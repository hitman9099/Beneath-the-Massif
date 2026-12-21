import { DECOR_ITEMS, INTERIOR_DEFENSES, MOUNTAIN_RANGES, ROOMS, WORLD } from '../core/constants';
import { getActiveRockCols, getActiveUndergroundFloors, getSlotColRange } from '../core/simulation';
import type { DecorItemId, GameState, InspectTarget, MountainId } from '../core/types';

export interface WorldHitBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type WorldHitResult =
  | {
      kind: 'modal';
      modal: 'brain' | 'workshop' | 'mountains';
      label: string;
      box: WorldHitBox;
    }
  | {
      kind: 'build_slot';
      slotId: string;
      label: string;
      box: WorldHitBox;
    }
  | {
      kind: 'inspect';
      target: InspectTarget;
      label: string;
      box: WorldHitBox;
    };

function inBox(wx: number, wy: number, b: WorldHitBox): boolean {
  return wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h;
}

/**
 * Resolves a world-space coordinate (from canvas hover/click) into an interactive
 * bunker device, defense turret, underground slot, rock tile, tunnel portal,
 * exterior loot node, or wasteland zone. Priority goes front-to-back.
 */
export function hitTestWorldTarget(state: GameState, wx: number, wy: number): WorldHitResult | null {
  // 1. Rooftop Aerial Drone (in flight) or Rooftop Drone Landing Bay
  if ((state.shelter.droneLevel ?? 0) > 0 && state.shelter.drone) {
    const d = state.shelter.drone;
    const box: WorldHitBox = { x: d.x - 36, y: d.y - 26, w: 72, h: 48 };
    if (inBox(wx, wy, box)) {
      return { kind: 'inspect', target: { kind: 'drone' }, label: `巡逻侦察无人机 Lv.${state.shelter.droneLevel}`, box };
    }
  }
  if ((state.shelter.droneLevel ?? 0) > 0 || state.tech.modules.aerial_defense) {
    const padBox: WorldHitBox = { x: WORLD.DRONE_BAY_X - 30, y: -230, w: 60, h: 40 };
    if (inBox(wx, wy, padBox)) {
      return { kind: 'inspect', target: { kind: 'drone' }, label: '无人机停机坪与中枢', box: padBox };
    }
  }

  // 2. Rooftop Laser Cannon
  if ((state.shelter.rooftopLaserLevel ?? 0) > 0 || state.tech.modules.aerial_defense) {
    const laserBox: WorldHitBox = { x: WORLD.LASER_X - 38, y: -242, w: 76, h: 56 };
    if (inBox(wx, wy, laserBox)) {
      const lvl = state.shelter.rooftopLaserLevel ?? 0;
      return {
        kind: 'inspect',
        target: { kind: 'rooftop_laser' },
        label: lvl > 0 ? `房顶激光炮 Lv.${lvl}` : '房顶激光炮基座（未部署）',
        box: laserBox,
      };
    }
  }

  // 3. 0F Outer Blast Gate
  const outerBox: WorldHitBox = { x: WORLD.OUTER_GATE_X - 28, y: -212, w: 56, h: 218 };
  if (inBox(wx, wy, outerBox)) {
    return {
      kind: 'inspect',
      target: { kind: 'outer_gate' },
      label: `防爆外闸 Lv.${state.shelter.outerGateLevel ?? 1}`,
      box: outerBox,
    };
  }

  // 4. 0F Interior Isolation Gate
  if (state.tech.modules.turret_isolation) {
    const isoBox: WorldHitBox = { x: WORLD.ISOLATION_GATE_X - 22, y: -195, w: 44, h: 202 };
    if (inBox(wx, wy, isoBox)) {
      return {
        kind: 'inspect',
        target: { kind: 'isolation_gate' },
        label: `内部隔离闸 Lv.${state.shelter.isolationGateLevel ?? 1}`,
        box: isoBox,
      };
    }
  }

  // 5. 0F Automated Machine-Gun Turret
  const turretBox: WorldHitBox = { x: WORLD.TURRET_X - 50, y: -144, w: 84, h: 58 };
  if (inBox(wx, wy, turretBox)) {
    const tLvl = Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0);
    return {
      kind: 'inspect',
      target: { kind: 'turret' },
      label: tLvl > 0 ? `0F 自动机枪炮塔 Lv.${tLvl}` : '0F 机枪炮塔挂载点',
      box: turretBox,
    };
  }

  // 6. 0F Interior Depth Defenses (ID1..ID4)
  for (const defSlot of state.shelter.interiorDefenses ?? []) {
    const box: WorldHitBox = { x: defSlot.x - 28, y: -80, w: 56, h: 86 };
    if (inBox(wx, wy, box)) {
      const lbl = defSlot.kind
        ? `${defSlot.id} · ${INTERIOR_DEFENSES[defSlot.kind].name} Lv.${defSlot.level ?? 1}`
        : `${defSlot.id} · 室内防线空位`;
      return { kind: 'inspect', target: { kind: 'interior_def', id: defSlot.id }, label: lbl, box };
    }
  }

  // 7. 0F Disinfection Airlock
  const airlockBox: WorldHitBox = { x: WORLD.AIRLOCK_X - 38, y: -162, w: 76, h: 166 };
  if (inBox(wx, wy, airlockBox)) {
    return { kind: 'inspect', target: { kind: 'airlock' }, label: '消毒缓冲舱', box: airlockBox };
  }

  // 8. 0F Tactical Monitor Wall
  const monBox: WorldHitBox = { x: WORLD.MONITOR_X - 54, y: -152, w: 108, h: 100 };
  if (inBox(wx, wy, monBox)) {
    return { kind: 'inspect', target: { kind: 'monitor' }, label: '战术监控墙', box: monBox };
  }

  // 9. 0F Brain Console (opens Brain modal directly for full tech/skills/bots)
  const brainBox: WorldHitBox = { x: WORLD.BRAIN_X - 56, y: -134, w: 112, h: 138 };
  if (inBox(wx, wy, brainBox)) {
    return { kind: 'modal', modal: 'brain', label: '废料解析智脑台', box: brainBox };
  }

  // 10. 0F Rest Cot
  const cotBox: WorldHitBox = { x: WORLD.COT_X - 48, y: -62, w: 96, h: 66 };
  if (inBox(wx, wy, cotBox)) {
    return { kind: 'inspect', target: { kind: 'cot' }, label: '0F 战备休息床', box: cotBox };
  }

  // 11. 0F Decor Items (foreground before shaft/rugs)
  const unlockedDecor: Partial<Record<DecorItemId, boolean>> = state.shelter.decor?.unlocked ?? {};
  if (unlockedDecor.coffee_bar) {
    const cBox: WorldHitBox = { x: 878, y: -76, w: 74, h: 80 };
    if (inBox(wx, wy, cBox)) {
      return { kind: 'inspect', target: { kind: 'decor', id: 'coffee_bar' }, label: DECOR_ITEMS.coffee_bar.name, box: cBox };
    }
  }
  if (unlockedDecor.bookshelf_lounge) {
    const bBox: WorldHitBox = { x: 1042, y: -116, w: 74, h: 120 };
    if (inBox(wx, wy, bBox)) {
      return { kind: 'inspect', target: { kind: 'decor', id: 'bookshelf_lounge' }, label: DECOR_ITEMS.bookshelf_lounge.name, box: bBox };
    }
  }

  // 12. Elevator Cab (priority across any floor)
  const elevCabBox: WorldHitBox = {
    x: WORLD.ELEVATOR_MIN_X,
    y: state.player.y - 95,
    w: WORLD.ELEVATOR_MAX_X - WORLD.ELEVATOR_MIN_X,
    h: 100,
  };
  if (inBox(wx, wy, elevCabBox)) {
    return { kind: 'inspect', target: { kind: 'elevator' }, label: '垂直升降电梯轿厢', box: elevCabBox };
  }

  // Aquarium wall sits near x=[390..518], y=[-144..-68]; allow clicking outer edges when unlocked
  if (unlockedDecor.aquarium_wall) {
    const aqBox: WorldHitBox = { x: 388, y: -144, w: 132, h: 76 };
    if (inBox(wx, wy, aqBox)) {
      return { kind: 'inspect', target: { kind: 'decor', id: 'aquarium_wall' }, label: DECOR_ITEMS.aquarium_wall.name, box: aqBox };
    }
  }

  // 13. Full Elevator Shaft (spanning 0F to deepest active/unlocked floor)
  const activeFloors = getActiveUndergroundFloors(state);
  let maxShaftY = 0;
  for (const f of activeFloors) {
    if (state.shelter.unlockedFloors[f] || (state.shelter.rockGrid ?? []).some((c) => c.floor === f && c.state !== 'solid')) {
      maxShaftY = Math.max(maxShaftY, WORLD.FLOOR_Y[f]);
    }
  }
  const shaftBox: WorldHitBox = {
    x: WORLD.ELEVATOR_MIN_X,
    y: -180,
    w: WORLD.ELEVATOR_MAX_X - WORLD.ELEVATOR_MIN_X,
    h: maxShaftY + 185,
  };
  if (inBox(wx, wy, shaftBox)) {
    return { kind: 'inspect', target: { kind: 'elevator' }, label: '地下升降电梯井', box: shaftBox };
  }

  // 14. 0F Warm Rugs Decor (low floor height)
  if (unlockedDecor.warm_rugs) {
    const rugBox: WorldHitBox = { x: 720, y: -14, w: 360, h: 20 };
    if (inBox(wx, wy, rugBox)) {
      return { kind: 'inspect', target: { kind: 'decor', id: 'warm_rugs' }, label: DECOR_ITEMS.warm_rugs.name, box: rugBox };
    }
  }

  // 15. Exterior Traps & Perimeter High-Voltage Shock Grid
  for (const trap of state.shelter.traps) {
    const tBox: WorldHitBox = { x: trap.x - 24, y: -56, w: 48, h: 60 };
    if (inBox(wx, wy, tBox)) {
      const lbl = trap.kind
        ? `${trap.id} · ${trap.kind === 'barricade' ? '加固拒马' : '铁丝捕兽陷阱'}`
        : `${trap.id} · 门外防御空位`;
      return { kind: 'inspect', target: { kind: 'trap', id: trap.id }, label: lbl, box: tBox };
    }
  }
  if ((state.shelter.shockGridLevel ?? 0) > 0) {
    const shockBox: WorldHitBox = { x: -116, y: -96, w: 108, h: 98 };
    if (inBox(wx, wy, shockBox)) {
      return {
        kind: 'inspect',
        target: { kind: 'shock_grid' },
        label: `门外高压电网 Lv.${state.shelter.shockGridLevel}`,
        box: shockBox,
      };
    }
  }

  // 16. Exterior Loot Nodes / Expedition Landmarks
  for (const node of state.lootNodes) {
    const nBox: WorldHitBox = { x: node.x - 46, y: -112, w: 92, h: 116 };
    if (inBox(wx, wy, nBox)) {
      return { kind: 'inspect', target: { kind: 'loot_node', id: node.id }, label: node.label, box: nBox };
    }
  }

  // 17. Right-wall Inter-Mountain Tunnel Portals
  const activeCols = getActiveRockCols(state);
  const rightWallX = activeCols * WORLD.ROCK_CELL_W;
  const tunnelAnchors: { id: MountainId; yTop: number }[] = [
    { id: 'mt_iron', yTop: 220 },
    { id: 'mt_glacier', yTop: 420 },
    { id: 'mt_geo', yTop: 620 },
  ];
  for (const anchor of tunnelAnchors) {
    const node = (state.shelter.mountains ?? []).find((m) => m.id === anchor.id);
    const width = node && node.status === 'connected' ? 340 : 240;
    const tBox: WorldHitBox = { x: rightWallX + 24, y: anchor.yTop + 8, w: width, h: 146 };
    if (inBox(wx, wy, tBox)) {
      return {
        kind: 'inspect',
        target: { kind: 'mountain_tunnel', id: anchor.id },
        label: `${MOUNTAIN_RANGES[anchor.id].name}跨山隧道`,
        box: tBox,
      };
    }
  }

  // 18. Underground B1-B7 Room Slots (built or dug empty slots)
  const rockGrid = state.shelter.rockGrid ?? [];
  for (const slot of state.shelter.slots) {
    if (!activeFloors.includes(slot.floor)) continue;
    const yBottom = WORLD.FLOOR_Y[slot.floor];
    const span = slot.colSpan ?? 2;
    const halfW = Math.max(34, span * WORLD.ROCK_CELL_W * 0.5 - 6);
    const sBox: WorldHitBox = { x: slot.x - halfW, y: yBottom - 154, w: halfW * 2, h: 156 };
    if (inBox(wx, wy, sBox)) {
      if (!slot.room) {
        const range = getSlotColRange(slot);
        const allDug = Array.from({ length: range.end - range.start + 1 }, (_, i) => range.start + i).every((col) => {
          const cell = rockGrid.find((c) => c.floor === slot.floor && c.col === col);
          return cell ? cell.state === 'dug' : state.shelter.unlockedFloors[slot.floor];
        });
        if (!allDug) continue;
      }
      const lbl = slot.room
        ? `${slot.floor} ${ROOMS[slot.room].name} Lv.${slot.level ?? 1}`
        : `${slot.floor} ${slot.id} 空房间槽位`;
      return { kind: 'build_slot', slotId: slot.id, label: lbl, box: sBox };
    }
  }

  // 19. Underground B1-B7 Individual Rock Cells (solid / marked / excavated empty grid)
  const col = Math.floor(wx / WORLD.ROCK_CELL_W);
  if (col >= 0 && col < activeCols && col !== WORLD.ELEVATOR_COL) {
    for (const floor of activeFloors) {
      const yBottom = WORLD.FLOOR_Y[floor];
      const yTop = yBottom - WORLD.FLOOR_HEIGHT;
      if (wy >= yTop && wy <= yBottom) {
        const cell = rockGrid.find((c) => c.floor === floor && c.col === col);
        const rBox: WorldHitBox = { x: col * WORLD.ROCK_CELL_W, y: yTop, w: WORLD.ROCK_CELL_W, h: WORLD.FLOOR_HEIGHT };
        const stName = cell?.state === 'dug' ? '已掘进巷道' : cell?.state === 'marked' ? '待掘岩层' : '未掘进岩层';
        return {
          kind: 'inspect',
          target: { kind: 'rock_cell', floor, col },
          label: `${floor} 第${col + 1}格 · ${stName}`,
          box: rBox,
        };
      }
    }
  }

  // 20. Exterior Wasteland Zones
  if (wx >= WORLD.EXTERIOR_MIN_X - 40 && wx <= -10 && wy >= -220 && wy <= 20) {
    const zone = wx >= -820 ? 'near' : wx >= -1620 ? 'blocks' : 'hazard';
    const zoneLabel = zone === 'near' ? '近郊废墟区' : zone === 'blocks' ? '废墟街区' : '高危污染区';
    const zBox: WorldHitBox = {
      x: zone === 'near' ? -820 : zone === 'blocks' ? -1620 : -2420,
      y: -200,
      w: 800,
      h: 210,
    };
    return { kind: 'inspect', target: { kind: 'exterior_zone', zone }, label: zoneLabel, box: zBox };
  }

  return null;
}

/**
 * Filters `hitTestWorldTarget` results for passive hover highlighting during normal play.
 * Excludes background terrain hitboxes (`exterior_zone`, `rock_cell`) so aiming and sweeping
 * across the wasteland or rock strata never flashes giant distracting blue boxes.
 */
export function isCombatHoverTarget(hit: WorldHitResult | null): boolean {
  if (!hit) return false;
  if (hit.kind === 'inspect') {
    if (hit.target.kind === 'exterior_zone' || hit.target.kind === 'rock_cell') {
      return false;
    }
  }
  return true;
}
