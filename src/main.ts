import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
} from '@mediapipe/tasks-vision';
import './style.css';
import {
  computeFaceBoundingBox,
  eulerAnglesFromMatrix,
  isBoundingBoxOutsideWindow,
} from './facePose';
import {
  DEFAULT_VIOLATION_CONFIG,
  ViolationStateMachine,
  VIOLATION_TYPES,
  type ViolationConfig,
} from './violationStateMachine';
import {
  appendLogEntry,
  clearLog,
  clearOverlayCanvas,
  drawCaptureWindow,
  setStatus,
  setVideoWrapperViolating,
  setupControls,
  syncCanvasToVideo,
  updateBanner,
  updateLogCount,
  updateReadout,
} from './ui';
import {
  addViolation,
  clearRecords,
  downloadRecordsAsJson,
  formatRecordDetail,
  getAllRecords,
  loadPersistedRecords,
} from './violationStore';

const DETECTION_INTERVAL_MS = 400;
const WASM_BASE_PATH = '/mediapipe/wasm';
const MODEL_ASSET_PATH = '/mediapipe/face_landmarker.task';

const video = document.getElementById('webcam') as HTMLVideoElement;
const canvas = document.getElementById('overlay') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const stateMachine = new ViolationStateMachine(DEFAULT_VIOLATION_CONFIG);

async function setupWebcam(): Promise<void> {
  setStatus('Requesting camera access\u2026');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: 'user',
    },
    audio: false,
  });
  video.srcObject = stream;
  await new Promise<void>((resolve) => {
    video.onloadedmetadata = () => resolve();
  });
  await video.play();
}

async function setupFaceLandmarker(): Promise<FaceLandmarker> {
  setStatus('Loading MediaPipe FaceLandmarker model\u2026');
  const filesetResolver = await FilesetResolver.forVisionTasks(WASM_BASE_PATH);
  return FaceLandmarker.createFromOptions(filesetResolver, {
    baseOptions: {
      modelAssetPath: MODEL_ASSET_PATH,
      delegate: 'GPU',
    },
    runningMode: 'VIDEO',
    numFaces: 2,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: true,
  });
}

function handleConfigChange(partial: Partial<ViolationConfig>): void {
  stateMachine.updateConfig(partial);
}

function runDetectionLoop(faceLandmarker: FaceLandmarker): void {
  let lastDetectionAt = 0;
  let lastLatencyMs: number | null = null;

  const tick = () => {
    requestAnimationFrame(tick);

    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

    const now = performance.now();
    if (now - lastDetectionAt < DETECTION_INTERVAL_MS) return;
    lastDetectionAt = now;

    syncCanvasToVideo(video, canvas);

    const detectStart = performance.now();
    const result: FaceLandmarkerResult = faceLandmarker.detectForVideo(
      video,
      now,
    );
    lastLatencyMs = performance.now() - detectStart;

    const faceCount = result.faceLandmarks.length;
    const primaryLandmarks = faceCount === 1 ? result.faceLandmarks[0] : null;
    const primaryMatrix =
      faceCount === 1
        ? result.facialTransformationMatrixes?.[0]?.data
        : undefined;
    const angles = primaryMatrix ? eulerAnglesFromMatrix(primaryMatrix) : null;

    const marginFraction = stateMachine.getConfig().frameMarginPercent / 100;
    const boundingBox = primaryLandmarks
      ? computeFaceBoundingBox(primaryLandmarks)
      : null;
    const faceOutOfFrame =
      boundingBox !== null &&
      isBoundingBoxOutsideWindow(boundingBox, marginFraction);

    const firedEvents = stateMachine.process({
      faceCount,
      yaw: angles?.yaw ?? null,
      pitch: angles?.pitch ?? null,
      roll: angles?.roll ?? null,
      faceOutOfFrame,
      timestampMs: Date.now(),
    });

    for (const event of firedEvents) {
      appendLogEntry(event);
      addViolation(event);
    }
    if (firedEvents.length > 0) {
      updateLogCount(getAllRecords().length);
    }

    const activeTypes = VIOLATION_TYPES.filter((type) =>
      stateMachine.isActive(type),
    );
    updateBanner(activeTypes);
    setVideoWrapperViolating(activeTypes.length > 0);

    updateReadout(
      {
        faceCount,
        yaw: angles?.yaw ?? null,
        pitch: angles?.pitch ?? null,
        roll: angles?.roll ?? null,
        latencyMs: lastLatencyMs,
      },
      stateMachine.isActive('LOOKING_AWAY'),
    );

    clearOverlayCanvas(ctx, canvas);
    drawCaptureWindow(
      ctx,
      canvas,
      marginFraction,
      stateMachine.isActive('FACE_OUT_OF_FRAME'),
    );
  };

  requestAnimationFrame(tick);
}

function hydrateLogFromPersistedRecords(): void {
  const persisted = loadPersistedRecords();
  clearLog();

  for (const record of persisted) {
    appendLogEntry({
      type: record.violationType,
      timestampMs: new Date(record.timestamp).getTime(),
      detail: formatRecordDetail(record),
      yaw: record.yaw,
      pitch: record.pitch,
      faceCount: record.faceCount,
    });
  }

  updateLogCount(persisted.length);
}

async function bootstrap(): Promise<void> {
  setupControls(stateMachine.getConfig(), handleConfigChange);
  hydrateLogFromPersistedRecords();

  document.getElementById('clear-log')?.addEventListener('click', () => {
    clearLog();
    clearRecords();
    updateLogCount(0);
  });

  document.getElementById('export-log')?.addEventListener('click', () => {
    downloadRecordsAsJson();
  });

  try {
    await setupWebcam();
    const faceLandmarker = await setupFaceLandmarker();
    setStatus(null);
    runDetectionLoop(faceLandmarker);
  } catch (error) {
    console.error('Failed to initialize face proctoring PoC:', error);
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`Failed to start: ${message}`);
  }
}

bootstrap();
