import type {
  ViolationConfig,
  ViolationEvent,
  ViolationType,
} from './violationStateMachine';
import { VIOLATION_LABELS } from './violationStateMachine';

export function setStatus(message: string | null): void {
  const el = document.getElementById('status-overlay') as HTMLDivElement;
  if (!message) {
    el.classList.add('hidden');
    return;
  }
  el.textContent = message;
  el.classList.remove('hidden');
}

export interface ReadoutData {
  faceCount: number;
  yaw: number | null;
  pitch: number | null;
  roll: number | null;
  latencyMs: number | null;
}

export function updateReadout(
  data: ReadoutData,
  flaggedLookingAway: boolean,
): void {
  const facesEl = document.getElementById('readout-faces') as HTMLSpanElement;
  const yawEl = document.getElementById('readout-yaw') as HTMLSpanElement;
  const pitchEl = document.getElementById('readout-pitch') as HTMLSpanElement;
  const rollEl = document.getElementById('readout-roll') as HTMLSpanElement;
  const latencyEl = document.getElementById(
    'readout-latency',
  ) as HTMLSpanElement;

  facesEl.textContent = String(data.faceCount);
  facesEl.classList.toggle('flag', data.faceCount !== 1);

  yawEl.textContent = data.yaw === null ? '-' : `${data.yaw.toFixed(1)}\u00b0`;
  pitchEl.textContent =
    data.pitch === null ? '-' : `${data.pitch.toFixed(1)}\u00b0`;
  rollEl.textContent =
    data.roll === null ? '-' : `${data.roll.toFixed(1)}\u00b0`;
  yawEl.classList.toggle('flag', flaggedLookingAway);
  pitchEl.classList.toggle('flag', flaggedLookingAway);

  latencyEl.textContent =
    data.latencyMs === null ? '-' : `${data.latencyMs.toFixed(1)}`;
}

export function updateBanner(activeTypes: ViolationType[]): void {
  const banner = document.getElementById('warning-banner') as HTMLDivElement;
  if (activeTypes.length === 0) {
    banner.classList.add('hidden');
    banner.textContent = '';
    return;
  }
  banner.classList.remove('hidden');
  banner.textContent = `\u26a0 ${activeTypes.map((t) => VIOLATION_LABELS[t]).join(' + ')} - please face the camera`;
}

export function appendLogEntry(event: ViolationEvent): void {
  const log = document.getElementById('violation-log') as HTMLUListElement;
  const empty = log.querySelector('.empty');
  if (empty) empty.remove();

  const li = document.createElement('li');
  const time = new Date(event.timestampMs).toLocaleTimeString();
  li.innerHTML = `<span class="log-time">${time}</span><span class="log-type">${VIOLATION_LABELS[event.type]}</span><span class="log-detail">${event.detail}</span>`;
  log.appendChild(li);
}

export function clearLog(): void {
  const log = document.getElementById('violation-log') as HTMLUListElement;
  log.innerHTML = '<li class="empty">No violations logged yet.</li>';
}

export function updateLogCount(count: number): void {
  const el = document.getElementById('log-count') as HTMLSpanElement;
  el.textContent = `${count} logged`;
}

interface SliderSpec {
  key: keyof ViolationConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

const SLIDER_SPECS: SliderSpec[] = [
  {
    key: 'yawThresholdDeg',
    label: 'Yaw threshold',
    min: 5,
    max: 60,
    step: 1,
    unit: '\u00b0',
  },
  {
    key: 'pitchThresholdDeg',
    label: 'Pitch threshold',
    min: 5,
    max: 60,
    step: 1,
    unit: '\u00b0',
  },
  {
    key: 'lookingAwaySustainedMs',
    label: 'Looking-away sustained',
    min: 200,
    max: 5000,
    step: 100,
    unit: 'ms',
  },
  {
    key: 'noFaceSustainedMs',
    label: 'No-face sustained',
    min: 200,
    max: 6000,
    step: 100,
    unit: 'ms',
  },
  {
    key: 'multipleFaceSustainedMs',
    label: 'Multiple-faces sustained',
    min: 200,
    max: 5000,
    step: 100,
    unit: 'ms',
  },
  {
    key: 'frameMarginPercent',
    label: 'Capture window margin',
    min: 0,
    max: 35,
    step: 1,
    unit: '%',
  },
  {
    key: 'faceOutOfFrameSustainedMs',
    label: 'Out-of-frame sustained',
    min: 100,
    max: 4000,
    step: 100,
    unit: 'ms',
  },
  {
    key: 'cooldownMs',
    label: 'Cooldown between warnings',
    min: 1000,
    max: 20000,
    step: 500,
    unit: 'ms',
  },
];

export function setupControls(
  config: ViolationConfig,
  onChange: (partial: Partial<ViolationConfig>) => void,
): void {
  const container = document.getElementById('controls') as HTMLDivElement;
  container.innerHTML = '';

  for (const spec of SLIDER_SPECS) {
    const row = document.createElement('div');
    row.className = 'control-row';

    const label = document.createElement('label');
    const labelText = document.createElement('span');
    labelText.textContent = spec.label;
    const valueText = document.createElement('span');
    valueText.className = 'control-value';
    valueText.textContent = `${config[spec.key]}${spec.unit}`;
    label.appendChild(labelText);
    label.appendChild(valueText);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(config[spec.key]);

    input.addEventListener('input', () => {
      const value = Number(input.value);
      valueText.textContent = `${value}${spec.unit}`;
      onChange({ [spec.key]: value } as Partial<ViolationConfig>);
    });

    row.appendChild(label);
    row.appendChild(input);
    container.appendChild(row);
  }
}

/** Clears the overlay canvas - call before drawing anything else on it each frame. */
export function clearOverlayCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
): void {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

export function setVideoWrapperViolating(active: boolean): void {
  const wrapper = document.getElementById('video-wrapper') as HTMLDivElement;
  wrapper.classList.toggle('violating', active);
}

/** Draws the "safe" capture window guide (dashed rectangle) that the face must stay within. */
export function drawCaptureWindow(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  marginFraction: number,
  breached: boolean,
): void {
  const x = canvas.width * marginFraction;
  const y = canvas.height * marginFraction;
  const width = canvas.width * (1 - 2 * marginFraction);
  const height = canvas.height * (1 - 2 * marginFraction);

  ctx.save();
  ctx.setLineDash([10, 8]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = breached
    ? 'rgba(255, 77, 79, 0.9)'
    : 'rgba(230, 232, 236, 0.35)';
  ctx.strokeRect(x, y, width, height);
  ctx.restore();
}

/** Resizes the overlay canvas' backing resolution to match the video's intrinsic resolution. */
export function syncCanvasToVideo(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): void {
  if (video.videoWidth === 0 || video.videoHeight === 0) return;
  if (
    canvas.width !== video.videoWidth ||
    canvas.height !== video.videoHeight
  ) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
}
