import { RotateCw, Shield, Zap } from 'lucide-react';
import type { PointerEvent } from 'react';
import { RULES, type Weapon } from '../types/index.js';

interface CombatControlsProps {
  weapon: Weapon;
  ammo: number;
  reloading: boolean;
  empWaitMs: number;
  enabled: boolean;
  onFire: () => void;
  onReload: () => void;
  onEmp: () => void;
}

/** pointerdown statt click: kein Warten auf das Loslassen des Daumens. */
const press = (action: () => void) => (e: PointerEvent) => {
  e.preventDefault();
  action();
};

export function CombatControls({ weapon, ammo, reloading, empWaitMs, enabled, onFire, onReload, onEmp }: CombatControlsProps) {
  const empSeconds = Math.ceil(empWaitMs / 1000);
  return (
    <div className="flex items-end gap-3">
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onPointerDown={press(onEmp)}
          disabled={!enabled}
          aria-label={empWaitMs > 0 ? `EMP bereit in ${empSeconds} Sekunden` : 'Flash-EMP auslösen'}
          className={`relative grid size-16 place-items-center overflow-hidden rounded-full border-2 bg-ink/75 ${
            empWaitMs > 0 ? 'border-line text-fog' : 'border-[#19e3ff] text-[#19e3ff]'
          }`}
        >
          <span
            className="absolute inset-x-0 bottom-0 bg-[#19e3ff]/20"
            style={{ height: `${100 - (empWaitMs / RULES.empCooldownMs) * 100}%` }}
          />
          {empWaitMs > 0 ? (
            <span className="relative text-xl font-bold tabular-nums">{empSeconds}</span>
          ) : (
            <Zap className="relative" size={26} />
          )}
        </button>
        <button
          type="button"
          onPointerDown={press(onReload)}
          disabled={!enabled || reloading || ammo === weapon.magazine}
          aria-label="Nachladen"
          className="grid size-16 place-items-center rounded-full border-2 border-line bg-ink/75 disabled:opacity-50"
        >
          <RotateCw size={24} className={reloading ? 'animate-spin' : ''} />
        </button>
      </div>
      <button
        type="button"
        data-testid="fire"
        onPointerDown={press(onFire)}
        disabled={!enabled}
        aria-label="Feuer"
        className="grid size-32 touch-manipulation place-items-center rounded-full border-4 text-ink transition-transform active:scale-95 disabled:opacity-40"
        style={{ borderColor: weapon.beamColor, backgroundColor: reloading ? 'rgb(10 13 11 / 0.8)' : weapon.beamColor }}
      >
        {reloading ? (
          <span className="text-sm font-bold text-paper">Lädt nach</span>
        ) : (
          <span className="text-4xl leading-none font-bold tabular-nums" data-testid="ammo">
            {ammo}
            <span className="block text-center text-sm">von {weapon.magazine}</span>
          </span>
        )}
      </button>
    </div>
  );
}

export function VitalBars({ hp, shield }: { hp: number; shield: number }) {
  return (
    <>
      <Bar label="Schild" value={shield} max={RULES.maxShield} color="#19e3ff" />
      <Bar label="Leben" value={hp} max={RULES.maxHp} color={hp > 30 ? '#f1f5ec' : '#ff3347'} />
    </>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="mt-2">
      <div className="flex items-end justify-between text-sm">
        <span className="flex items-center gap-1 text-fog">
          {label === 'Schild' && <Shield size={13} />}
          {label}
        </span>
        <span className="text-lg leading-none font-bold tabular-nums">{value}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        className="mt-1 h-2 overflow-hidden rounded-xs bg-line"
      >
        <div className="h-full transition-[width] duration-150" style={{ width: `${(value / max) * 100}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}
