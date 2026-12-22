import { RULES, WEAPONS, type WeaponId } from '../types/index.js';
import { direction, dot, type Vec3 } from './pose.js';

export type DroneKind = 'scout' | 'hunter' | 'heavy' | 'boss';

interface DroneSpec {
  hp: number;
  /** Radius in Metern. */
  radius: number;
  /** Winkelgeschwindigkeit in Radiant pro Sekunde. */
  speed: number;
  damage: number;
  points: number;
}

export const DRONES: Readonly<Record<DroneKind, DroneSpec>> = {
  scout: { hp: 20, radius: 0.24, speed: 0.55, damage: 8, points: 100 },
  hunter: { hp: 60, radius: 0.32, speed: 0.38, damage: 15, points: 200 },
  heavy: { hp: 150, radius: 0.46, speed: 0.2, damage: 25, points: 500 },
  boss: { hp: 500, radius: 0.75, speed: 0.24, damage: 25, points: 2_000 },
};

export interface Drone {
  id: number;
  kind: DroneKind;
  hp: number;
  azimuth: number;
  elevation: number;
  distance: number;
  goal: { azimuth: number; elevation: number; distance: number };
  /** Zeitpunkt, an dem die geladene Attacke auslöst; 0 = lädt nicht. */
  chargeEndsAt: number;
  nextAttackAt: number;
  nextGoalAt: number;
  lastHitAt: number;
}

export type SoloPhase = 'countdown' | 'playing' | 'break' | 'over';

export type SoloEvent =
  | { type: 'hit'; drone: Drone; damage: number; critical: boolean; destroyed: boolean }
  | { type: 'charge'; drone: Drone }
  | { type: 'attack'; drone: Drone; shieldBroken: boolean }
  | { type: 'wave'; wave: number }
  | { type: 'cleared'; wave: number }
  | { type: 'reload'; durationMs: number }
  | { type: 'over' };

export const CHARGE_MS = 1_300;
const BREAK_MS = 3_000;
/** Kleine Zielhilfe, weil die Hand am Handy nie ganz ruhig ist. */
const AIM_ASSIST = 0.012;
const CRITICAL_ZONE = 0.4;
const HEAL_PER_WAVE = 30;

/** Endloser Wellenmodus. Läuft auf einer eigenen Uhr und lässt sich dadurch anhalten. */
export class DroneGame {
  phase: SoloPhase = 'countdown';
  time = 0;
  phaseEndsAt: number = RULES.countdownMs;
  wave = 0;
  score = 0;
  kills = 0;
  shotsFired = 0;
  shotsHit = 0;
  hp: number = RULES.maxHp;
  shield: number = RULES.maxShield;
  ammo: number;
  reloadUntil = 0;
  empReadyAt = 0;
  empUntil = 0;
  drones: Drone[] = [];

  /** Halber Bereich in Radiant, in dem Drohnen fliegen. π bedeutet rundherum. */
  spread = 0.8;

  private nextShotAt = 0;
  private lastDamageAt = -Infinity;
  private idCounter = 0;

  constructor(
    readonly weapon: WeaponId,
    private readonly emit: (event: SoloEvent) => void,
    private readonly random: () => number = Math.random,
  ) {
    this.ammo = WEAPONS[weapon].magazine;
  }

  get frozen(): boolean {
    return this.time < this.empUntil;
  }

  update(dtMs: number): void {
    if (this.phase === 'over') return;
    this.time += dtMs;
    if (this.reloadUntil > 0 && this.time >= this.reloadUntil) {
      this.ammo = WEAPONS[this.weapon].magazine;
      this.reloadUntil = 0;
    }
    if (this.shield < RULES.maxShield && this.time - this.lastDamageAt >= RULES.shieldRegenDelayMs) {
      this.shield = Math.min(RULES.maxShield, this.shield + (RULES.shieldRegenPerSec * dtMs) / 1000);
    }
    if (this.phase !== 'playing') {
      if (this.time >= this.phaseEndsAt) this.startWave();
      return;
    }
    if (this.frozen) return;
    for (const drone of this.drones) {
      this.moveDrone(drone, dtMs / 1000);
      this.attack(drone);
      if (this.hp <= 0) {
        this.phase = 'over';
        this.emit({ type: 'over' });
        return;
      }
    }
  }

  /** Gibt false zurück, wenn die Waffe gerade nicht feuern kann. */
  fire(aim: Vec3): boolean {
    if (this.phase === 'over' || this.phase === 'countdown') return false;
    if (this.reloadUntil > 0 || this.ammo <= 0 || this.time < this.nextShotAt) return false;
    const weapon = WEAPONS[this.weapon];
    this.nextShotAt = this.time + weapon.cooldownMs;
    this.ammo -= 1;
    this.shotsFired += 1;

    const inSight = this.targetsAt(aim);
    // Streuschuss trifft bis zu drei Drohnen, der Rail Beam durchschlägt alle in der Linie.
    const maxTargets = { pulse: 1, scatter: 3, rail: Infinity }[this.weapon];
    const targets = inSight.slice(0, maxTargets);
    if (targets.length > 0) this.shotsHit += 1;
    for (const { drone, critical } of targets) this.damage(drone, critical);

    if (this.ammo === 0) this.reload();
    return true;
  }

  reload(): void {
    const weapon = WEAPONS[this.weapon];
    if (this.phase === 'over' || this.reloadUntil > 0 || this.ammo >= weapon.magazine) return;
    this.reloadUntil = this.time + weapon.reloadMs;
    this.emit({ type: 'reload', durationMs: weapon.reloadMs });
  }

  /** Legt alle Drohnen kurz lahm und bricht geladene Angriffe ab. */
  emp(): boolean {
    if (this.phase !== 'playing' || this.time < this.empReadyAt) return false;
    this.empReadyAt = this.time + RULES.empCooldownMs;
    this.empUntil = this.time + RULES.empDurationMs;
    for (const drone of this.drones) this.postpone(drone, RULES.empDurationMs);
    return true;
  }

  /** Alle Drohnen unter dem Fadenkreuz, die nächste zuerst. */
  targetsAt(aim: Vec3): Array<{ drone: Drone; critical: boolean }> {
    const { hitboxScale } = WEAPONS[this.weapon];
    return this.drones
      .map((drone) => {
        const angle = Math.acos(Math.min(1, Math.max(-1, dot(aim, direction(drone.azimuth, drone.elevation)))));
        const size = Math.atan(DRONES[drone.kind].radius / drone.distance);
        return { drone, hit: angle <= size * hitboxScale + AIM_ASSIST, critical: angle <= size * CRITICAL_ZONE };
      })
      .filter((t) => t.hit)
      .sort((a, b) => a.drone.distance - b.drone.distance);
  }

  private damage(drone: Drone, critical: boolean): void {
    const damage = Math.round(WEAPONS[this.weapon].damage * (critical ? RULES.headshotMultiplier : 1));
    drone.hp -= damage;
    drone.lastHitAt = this.time;
    if (drone.chargeEndsAt > 0) this.postpone(drone, 0);
    const destroyed = drone.hp <= 0;
    if (destroyed) {
      this.kills += 1;
      this.score += DRONES[drone.kind].points;
      this.drones = this.drones.filter((d) => d !== drone);
    }
    this.emit({ type: 'hit', drone, damage, critical, destroyed });
    if (this.drones.length === 0 && this.phase === 'playing') {
      this.score += this.wave * 100;
      this.hp = Math.min(RULES.maxHp, this.hp + HEAL_PER_WAVE);
      this.phase = 'break';
      this.phaseEndsAt = this.time + BREAK_MS;
      this.emit({ type: 'cleared', wave: this.wave });
    }
  }

  private startWave(): void {
    this.wave += 1;
    this.phase = 'playing';
    this.phaseEndsAt = 0;
    this.drones = waveKinds(this.wave).map((kind) => this.spawn(kind));
    this.emit({ type: 'wave', wave: this.wave });
  }

  private spawn(kind: DroneKind): Drone {
    const goal = this.randomGoal(kind);
    return {
      id: ++this.idCounter,
      kind,
      hp: DRONES[kind].hp,
      ...goal,
      // Einflug aus der Ferne
      distance: goal.distance + 7,
      goal,
      chargeEndsAt: 0,
      nextAttackAt: this.time + 3_000 + this.random() * 4_500,
      nextGoalAt: this.time + 2_000 + this.random() * 2_000,
      lastHitAt: -Infinity,
    };
  }

  private randomGoal(kind: DroneKind): Drone['goal'] {
    const far = kind === 'boss' ? 1.2 : 0;
    return {
      azimuth: (this.random() * 2 - 1) * this.spread,
      elevation: -0.12 + this.random() * 0.6,
      distance: 2.2 + far + this.random() * 2.4,
    };
  }

  private moveDrone(drone: Drone, dt: number): void {
    if (this.time >= drone.nextGoalAt) {
      const goal = this.randomGoal(drone.kind);
      // Höchstens ein Stück weiter statt quer durch den Raum
      goal.azimuth = clamp(drone.azimuth + (this.random() * 2 - 1) * 1.1, -this.spread, this.spread);
      drone.goal = goal;
      drone.nextGoalAt = this.time + 1_600 + this.random() * 2_200;
    }
    // Beim Laden schwebt die Drohne fast still: das ist die Chance zum Kontern.
    const pace = drone.chargeEndsAt > 0 ? 0.25 : 1;
    const step = DRONES[drone.kind].speed * (1 + Math.min(this.wave, 12) * 0.04) * pace * dt;
    drone.azimuth = approach(drone.azimuth, drone.goal.azimuth, step);
    drone.elevation = approach(drone.elevation, drone.goal.elevation, step * 0.6);
    drone.distance = approach(drone.distance, drone.goal.distance, (drone.distance > 6 ? 5 : 0.8) * dt);
  }

  private attack(drone: Drone): void {
    if (drone.chargeEndsAt > 0) {
      if (this.time < drone.chargeEndsAt) return;
      this.postpone(drone, 0);
      const { damage } = DRONES[drone.kind];
      const absorbed = Math.min(this.shield, damage);
      const shieldBroken = this.shield > 0 && absorbed === this.shield;
      this.shield -= absorbed;
      this.hp = Math.max(0, this.hp - (damage - absorbed));
      this.lastDamageAt = this.time;
      this.emit({ type: 'attack', drone, shieldBroken });
      return;
    }
    if (this.time < drone.nextAttackAt) return;
    const charging = this.drones.filter((d) => d.chargeEndsAt > 0).length;
    if (charging >= 1 + Math.floor(this.wave / 4)) return;
    drone.chargeEndsAt = this.time + CHARGE_MS;
    this.emit({ type: 'charge', drone });
  }

  private postpone(drone: Drone, extraMs: number): void {
    drone.chargeEndsAt = 0;
    const base = drone.kind === 'boss' ? 1_800 : 3_500;
    drone.nextAttackAt = this.time + extraMs + base + this.random() * 3_000;
  }
}

/** Jede fünfte Welle bringt einen Boss mit Begleitung. */
export function waveKinds(wave: number): DroneKind[] {
  if (wave % 5 === 0) return ['boss', ...Array<DroneKind>(Math.min(5, wave / 5 + 1)).fill('scout')];
  const count = Math.min(10, 2 + wave);
  return Array.from({ length: count }, (_, i): DroneKind => {
    if (wave >= 4 && i % 5 === 4) return 'heavy';
    return wave >= 2 && i % 2 === 1 ? 'hunter' : 'scout';
  });
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function approach(value: number, goal: number, step: number): number {
  return Math.abs(goal - value) <= step ? goal : value + Math.sign(goal - value) * step;
}
