import { Volume2, VolumeX } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { audio } from '../services/audioEngine.js';

export function MuteButton() {
  const muted = useSyncExternalStore(audio.subscribe, audio.isMuted);
  return (
    <button type="button" className="hud-icon" onClick={audio.toggleMute} aria-pressed={muted} aria-label={muted ? 'Ton einschalten' : 'Ton ausschalten'}>
      {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
    </button>
  );
}
