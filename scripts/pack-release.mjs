import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const extDir = path.resolve('extension');
const manifestPath = path.join(extDir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

// Validate required referenced files exist
const requiredFiles = [
  manifest.background?.service_worker,
  manifest.side_panel?.default_path,
  manifest.icons?.['16'],
  manifest.icons?.['32'],
  manifest.icons?.['48'],
  manifest.icons?.['128'],
  ...(manifest.content_scripts || []).flatMap((cs) => cs.js || []),
].filter(Boolean);

for (const rel of requiredFiles) {
  const full = path.join(extDir, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing manifest asset: ${full}`);
  }
}

const distDir = path.resolve('dist');
fs.mkdirSync(distDir, { recursive: true });
const zipName = `cursorpilot-v${manifest.version}.zip`;
const zipPath = path.join(distDir, zipName);
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path '${extDir}\\*' -DestinationPath '${zipPath}' -Force`,
  ],
  { stdio: 'inherit' }
);

const stat = fs.statSync(zipPath);
console.log(`Packed ${zipPath} (${stat.size} bytes)`);
