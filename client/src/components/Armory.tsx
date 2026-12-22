import { damageFor } from '../services/colorMatcher.js';
import { RULES, WEAPON_IDS, WEAPONS, type WeaponId } from '../types/index.js';

interface ArmoryProps {
  selected: WeaponId;
  onSelect: (weapon: WeaponId) => void;
  /** Kompakte Reihe für den Respawn-Bildschirm. */
  compact?: boolean;
  /** Solo-Modus: Die Drohnenmitte ersetzt den Kopf. */
  solo?: boolean;
}

export function Armory({ selected, onSelect, compact = false, solo = false }: ArmoryProps) {
  return (
    <div role="group" aria-label="Waffe wählen" className={compact ? 'grid grid-cols-3 gap-2' : 'grid gap-3 sm:grid-cols-3'}>
      {WEAPON_IDS.map((id) => {
        const w = WEAPONS[id];
        const active = id === selected;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(id)}
            className={`rounded-lg border text-left transition-colors ${compact ? 'min-h-16 p-2' : 'p-4'} ${
              active ? 'bg-panel-2' : 'border-line bg-panel hover:border-fog'
            }`}
            style={active ? { borderColor: w.beamColor } : undefined}
          >
            <Beam id={id} />
            <span className={`mt-2 block font-bold ${compact ? 'text-sm leading-tight' : 'text-lg'}`}>{w.name}</span>
            {!compact && (
              <>
                <span className="block text-sm text-fog">{w.tagline}</span>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm tabular-nums">
                  <Stat label="Schaden" value={`${w.damage}`} />
                  <Stat label={solo ? 'Mitte' : 'Kopf'} value={`${damageFor(w.damage, true)}`} />
                  <Stat label="Magazin" value={`${w.magazine}`} />
                  <Stat label="Feuerpause" value={`${seconds(w.cooldownMs, 2)} s`} />
                  <Stat label="Nachladen" value={`${seconds(w.reloadMs, 1)} s`} />
                </dl>
              </>
            )}
          </button>
        );
      })}
      {!compact && !solo && (
        <p className="text-sm text-fog sm:col-span-3">
          Dazu trägt jeder einen Flash-EMP: blendet das Ziel {seconds(RULES.empDurationMs, 1)} s lang, danach{' '}
          {RULES.empCooldownMs / 1000} s Pause.
        </p>
      )}
    </div>
  );
}

const seconds = (ms: number, digits: number): string => (ms / 1000).toFixed(digits).replace('.', ',');

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 sm:flex-col sm:gap-0 lg:flex-row">
      <dt className="text-fog">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function Beam({ id }: { id: WeaponId }) {
  const { beamColor } = WEAPONS[id];
  return (
    <svg viewBox="0 0 120 24" className="h-5 w-full max-w-32" aria-hidden="true">
      <g stroke={beamColor} strokeLinecap="round">
        {id === 'pulse' && <path d="M4 12h22M40 12h22M76 12h22" strokeWidth="4" />}
        {id === 'scatter' && <path d="M4 12L96 2M4 12l96-4M4 12h98M4 12l96 4M4 12l92 10" strokeWidth="2" />}
        {id === 'rail' && <path d="M6 12h108" strokeWidth="11" />}
        {id === 'rail' && <path d="M6 12h108" strokeWidth="3" stroke="#fff" />}
      </g>
    </svg>
  );
}
