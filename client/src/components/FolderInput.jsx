import { api } from '../api.js';
import { toast } from '../App.jsx';
import { FolderIcon } from './Icons.jsx';

/**
 * A path box with a Browse button that opens this machine's folder picker (Finder, Explorer,
 * or the Linux desktop's dialog). With `inspect`, onPicked also gets { isRepo, ghRepo }.
 */
export default function FolderInput({ value, onChange, prompt = 'Choose a folder', placeholder, list, inspect = false, onPicked, label = 'Browse…' }) {
  const choose = async () => {
    try {
      const r = await api('/system/choose-folder', { method: 'POST', body: { prompt, start: value || undefined, inspect } });
      if (!r.path) return; // cancelled
      onChange(r.path);
      onPicked?.(r);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  return (
    <div className="input-row">
      <input className="mono" list={list} value={value || ''} title={value || undefined} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="btn" onClick={choose} title="Open this machine's folder picker">
        <FolderIcon width={15} height={15} /> {label}
      </button>
    </div>
  );
}

/** owner/name from a GitHub URL or slug (mirrors the server's parseGithubRepo), or null. */
export function parseGithubRepo(input) {
  const t = String(input || '').trim().replace(/\/+$/, '');
  if (!t) return null;
  const m =
    t.match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?(?:www\.)?github\.com[:/]+([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i) ||
    t.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);
  if (!m || m[1] === '.' || m[1] === '..') return null;
  return `${m[1]}/${m[2]}`;
}
