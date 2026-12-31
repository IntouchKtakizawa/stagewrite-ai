import { useStudio } from '../../app/studio';
import { DAW_LIMITS } from '../../state/daw';

/** Notes about the work, such as who plays what or what is left to do. Lyrics have a place of their own. */
export function ProjectNotes() {
  const { api, project: p } = useStudio();
  return (
    <textarea className="input" rows={4} aria-label="Project notes" placeholder="Ideas, settings, what is left to do" maxLength={DAW_LIMITS.memo} value={p.memo}
      onChange={(e) => { const memo = e.target.value.slice(0, DAW_LIMITS.memo); api.update((now) => (now.memo === memo ? now : { ...now, memo }), { key: 'memo' }); }} />
  );
}
