// The machine's own folder picker (Finder, Explorer, or the Linux desktop's dialog).
// The dashboard runs on this machine, so the server can open it; a browser can't hand a page
// a real folder path.
import fs from 'node:fs';
import { exec } from './proc.js';
import { expandHome } from './paths.js';

const WAIT = 10 * 60 * 1000; // the dialog stays open while you browse

const clean = (s) => String(s || '').replace(/["'`$\\\r\n]/g, '').slice(0, 200);

async function which(bin) {
  const r = await exec(process.platform === 'win32' ? 'where' : 'which', [bin], { timeout: 5000 });
  return r.ok;
}

/** Resolves { path } with the chosen folder, or { path: null } if cancelled. */
export async function chooseFolder({ prompt = 'Choose a folder', start } = {}) {
  const title = clean(prompt);
  const from = start && fs.existsSync(expandHome(start)) ? expandHome(start) : null;

  if (process.platform === 'darwin') {
    const def = from ? ` default location (POSIX file "${clean(from)}")` : '';
    const r = await exec('osascript', ['-e', `POSIX path of (choose folder with prompt "${title}"${def})`], { timeout: WAIT });
    return { path: r.ok ? r.stdout.trim().replace(/\/$/, '') : null };
  }

  if (process.platform === 'win32') {
    const ps = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$d.Description = '${title}'`,
      '$d.ShowNewFolderButton = $true',
      from ? `$d.SelectedPath = '${clean(from)}'` : '',
      "$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }",
      'if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
    ].filter(Boolean).join('; ');
    const r = await exec('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { timeout: WAIT });
    const out = r.stdout.trim();
    return { path: r.ok && out ? out : null };
  }

  // Linux and other Unix desktops.
  if (await which('zenity')) {
    const args = ['--file-selection', '--directory', `--title=${title}`];
    if (from) args.push(`--filename=${from.replace(/\/?$/, '/')}`);
    const r = await exec('zenity', args, { timeout: WAIT });
    return { path: r.ok ? r.stdout.trim() || null : null };
  }
  if (await which('kdialog')) {
    const r = await exec('kdialog', ['--getexistingdirectory', from || expandHome('~'), '--title', title], { timeout: WAIT });
    return { path: r.ok ? r.stdout.trim() || null : null };
  }
  throw Object.assign(new Error('No folder picker found on this machine (install zenity or kdialog). Type the path instead.'), { status: 501 });
}
