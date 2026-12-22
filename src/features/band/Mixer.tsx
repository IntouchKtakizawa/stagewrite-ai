import { useStudio } from '../../app/studio';

export function Mixer() {
  const { api, project: p } = useStudio();
  const pb = p.playback;
  return (
    <div className="mixer">
      {(['chords', 'bass', 'drums', 'click'] as const).map((k) => (
        <label className="fader" key={k}>
          <input type="range" min={0} max={100} value={Math.round(pb.mix[k] * 100)} aria-label={`${k} volume`}
            onChange={(e) => api.update((prev) => ({ ...prev, playback: { ...prev.playback, mix: { ...prev.playback.mix, [k]: Number(e.target.value) / 100 } } }), { key: `mix-${k}` })} />
          <span>{k}</span>
        </label>
      ))}
    </div>
  );
}
