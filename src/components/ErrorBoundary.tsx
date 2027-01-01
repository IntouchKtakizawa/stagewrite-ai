import { Component, type ErrorInfo, type ReactNode } from 'react';
import { rawStorageDump } from '../state/library';
import { FILE_KINDS } from '../features/io/fileNames';
import { download } from '../features/io/saveFile';

interface State { error: Error | null }

/**
 * Last line of defence: if rendering fails, show a way out instead of a blank page.
 * Song data is never deleted from here; the user can download it first.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('StageWrite crashed', error, info.componentStack);
  }

  private downloadData = async () => {
    download(JSON.stringify({ app: 'stagewrite', recovered: new Date().toISOString(), storage: await rawStorageDump() }, null, 2), 'stagewrite-recovery', FILE_KINDS.json);
  };

  private openNewSong = () => {
    try { localStorage.removeItem('stagewrite3:current'); } catch { /* ignore */ }
    location.hash = '';
    location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="crash" role="alert">
        <h1>Something went wrong</h1>
        <p>StageWrite hit an error while showing this song. Your saved songs are still on this device.</p>
        <p className="crash-detail"><code>{this.state.error.message}</code></p>
        <div className="crash-actions">
          <button className="btn primary" onClick={this.openNewSong}>Open a new song</button>
          <button className="btn" onClick={() => location.reload()}>Reload</button>
          <button className="btn" onClick={this.downloadData}>Download my data</button>
        </div>
        <p className="muted">If this keeps happening, download your data and include it when you report the problem.</p>
      </main>
    );
  }
}
