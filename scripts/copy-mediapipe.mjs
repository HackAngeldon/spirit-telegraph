// Copies the MediaPipe Tasks Vision WASM files into public/models/wasm/ so the face model can be
// self-hosted and work offline (switch-input task 4.1). Safe to run repeatedly: files that are
// already up to date are skipped. No dependencies. Usage: node scripts/copy-mediapipe.mjs
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const to = join(root, 'public', 'models', 'wasm');

async function upToDate(src, dest) {
  try {
    const [a, b] = await Promise.all([stat(src), stat(dest)]);
    return a.size === b.size && a.mtimeMs <= b.mtimeMs;
  } catch {
    return false;
  }
}

async function main() {
  let names;
  try {
    names = (await readdir(from, { withFileTypes: true }))
      .filter((e) => e.isFile())
      .map((e) => e.name);
  } catch {
    console.error(`copy-mediapipe: ${from} not found. Run npm install first.`);
    process.exit(1);
  }

  await mkdir(to, { recursive: true });
  let copied = 0;
  for (const name of names) {
    const src = join(from, name);
    const dest = join(to, name);
    if (await upToDate(src, dest)) continue;
    await copyFile(src, dest);
    copied += 1;
  }
  console.log(
    `copy-mediapipe: ${copied} of ${names.length} file(s) copied to public/models/wasm` +
      (copied < names.length ? ` (${names.length - copied} already up to date)` : ''),
  );
}

await main();
