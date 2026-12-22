import { useState } from 'react';
import { Dialog } from '../../components/ui';

export interface NameRequest { title: string; label: string; value: string; max: number; action: string; /** A reason the name cannot be used, or null. */ check?: (name: string) => string | null; run: (name: string) => void }

/** Asks for one name. */
export function NameDialog({ request, onClose }: { request: NameRequest | null; onClose: () => void }) {
  return (
    <Dialog open={!!request} onClose={onClose} title={request?.title ?? ''}>
      {request && <NameForm request={request} onClose={onClose} />}
    </Dialog>
  );
}

function NameForm({ request, onClose }: { request: NameRequest; onClose: () => void }) {
  const [name, setName] = useState(request.value);
  const [error, setError] = useState<string | null>(null);
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const clean = name.trim();
      const wrong = clean ? request.check?.(clean) ?? null : 'Type a name first.';
      if (wrong) { setError(wrong); return; }
      onClose();
      request.run(clean);
    }}>
      <div className="dialog-body">
        <label className="field"><span className="pj-label">{request.label}</span>
          <input className="input" data-autofocus value={name} maxLength={request.max} autoComplete="off" onFocus={(e) => e.currentTarget.select()} onChange={(e) => { setName(e.target.value); setError(null); }} aria-invalid={!!error} aria-describedby={error ? 'name-error' : undefined} />
        </label>
        {error && <p id="name-error" role="alert" className="field-error">{error}</p>}
      </div>
      <footer className="dialog-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary">{request.action}</button></footer>
    </form>
  );
}

export interface Question { title: string; text: string; action: string; danger?: boolean; run: () => void }
export function ConfirmDialog({ question, onClose }: { question: Question | null; onClose: () => void }) {
  return (
    <Dialog open={!!question} onClose={onClose} title={question?.title ?? ''}>
      {question && (
        <>
          <div className="dialog-body"><p>{question.text}</p></div>
          <footer className="dialog-foot">
            <button type="button" className="btn" data-autofocus onClick={onClose}>Cancel</button>
            <button type="button" className={`btn ${question.danger ? 'danger' : 'primary'}`} onClick={() => { onClose(); question.run(); }}>{question.action}</button>
          </footer>
        </>
      )}
    </Dialog>
  );
}
