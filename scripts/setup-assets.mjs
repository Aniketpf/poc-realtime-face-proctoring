// Copies the MediaPipe wasm runtime out of node_modules and downloads the
// FaceLandmarker model file into public/mediapipe/, so the app is fully
// self-hosted (no runtime dependency on Google's CDN).
import { existsSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const WASM_SRC_DIR = join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const WASM_DEST_DIR = join(ROOT, 'public', 'mediapipe', 'wasm');
const MODEL_DEST_PATH = join(ROOT, 'public', 'mediapipe', 'face_landmarker.task');
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

function copyWasmAssets() {
  if (!existsSync(WASM_SRC_DIR)) {
    throw new Error(`Could not find ${WASM_SRC_DIR}. Did you run "npm install" first?`);
  }
  mkdirSync(WASM_DEST_DIR, { recursive: true });

  const files = readdirSync(WASM_SRC_DIR);
  for (const file of files) {
    copyFileSync(join(WASM_SRC_DIR, file), join(WASM_DEST_DIR, file));
  }
  console.log(`Copied ${files.length} wasm asset(s) to ${WASM_DEST_DIR}`);
}

async function downloadModel() {
  if (existsSync(MODEL_DEST_PATH)) {
    console.log('face_landmarker.task already present, skipping download.');
    return;
  }

  mkdirSync(dirname(MODEL_DEST_PATH), { recursive: true });
  console.log(`Downloading FaceLandmarker model from ${MODEL_URL} ...`);
  const response = await fetch(MODEL_URL);
  if (!response.ok) {
    throw new Error(`Failed to download model: ${response.status} ${response.statusText}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  await import('node:fs/promises').then(({ writeFile }) => writeFile(MODEL_DEST_PATH, buffer));
  console.log(`Saved model to ${MODEL_DEST_PATH} (${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB)`);
}

copyWasmAssets();
await downloadModel();
