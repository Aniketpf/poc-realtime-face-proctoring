/**
 * Debounce/cooldown state machine for the three proctoring violation types.
 *
 * Debounce: a condition (e.g. "looking away") must be continuously true for `sustainedMs`
 * before it counts as a violation - this filters out blinks, quick glances, and momentary
 * detection noise.
 *
 * Cooldown: once a violation has fired, it will not fire again for `cooldownMs`, even if the
 * underlying condition is still true - this prevents spamming warnings/log entries every
 * detection tick while the candidate remains in violation.
 *
 * `isActive(type)` reflects the *live* state (condition currently true past the sustained
 * threshold), independent of cooldown, so the UI can keep a banner visible for the whole
 * duration of an ongoing violation even between cooldown-gated log entries.
 */

export type ViolationType = 'LOOKING_AWAY' | 'FACE_NOT_VISIBLE' | 'FACE_OUT_OF_FRAME' | 'MULTIPLE_FACES_DETECTED';

export const VIOLATION_TYPES: ViolationType[] = ['FACE_NOT_VISIBLE', 'FACE_OUT_OF_FRAME', 'MULTIPLE_FACES_DETECTED', 'LOOKING_AWAY'];

export const VIOLATION_LABELS: Record<ViolationType, string> = {
  LOOKING_AWAY: 'Looking away',
  FACE_NOT_VISIBLE: 'Face not visible',
  FACE_OUT_OF_FRAME: 'Face out of frame',
  MULTIPLE_FACES_DETECTED: 'Multiple faces detected',
};

export interface ViolationConfig {
  yawThresholdDeg: number;
  pitchThresholdDeg: number;
  lookingAwaySustainedMs: number;
  noFaceSustainedMs: number;
  multipleFaceSustainedMs: number;
  /** Face bounding box must stay within the frame inset by this percentage on every side (10 = 10% margin). */
  frameMarginPercent: number;
  faceOutOfFrameSustainedMs: number;
  cooldownMs: number;
}

export const DEFAULT_VIOLATION_CONFIG: ViolationConfig = {
  yawThresholdDeg: 25,
  pitchThresholdDeg: 20,
  lookingAwaySustainedMs: 1500,
  noFaceSustainedMs: 2000,
  multipleFaceSustainedMs: 1000,
  frameMarginPercent: 10,
  faceOutOfFrameSustainedMs: 800,
  cooldownMs: 8000,
};

export interface FrameState {
  faceCount: number;
  yaw: number | null;
  pitch: number | null;
  roll: number | null;
  /** True when the single detected face's bounding box extends outside the safe capture window. */
  faceOutOfFrame: boolean;
  timestampMs: number;
}

export interface ViolationEvent {
  type: ViolationType;
  timestampMs: number;
  detail: string;
  /** Raw frame values at the moment the violation fired - useful for structured logging/persistence. */
  yaw: number | null;
  pitch: number | null;
  faceCount: number;
}

interface TrackedCondition {
  conditionStartMs: number | null;
  lastFiredMs: number | null;
  active: boolean;
}

function createTrackedCondition(): TrackedCondition {
  return { conditionStartMs: null, lastFiredMs: null, active: false };
}

export class ViolationStateMachine {
  private config: ViolationConfig;
  private tracked: Record<ViolationType, TrackedCondition> = {
    LOOKING_AWAY: createTrackedCondition(),
    FACE_NOT_VISIBLE: createTrackedCondition(),
    FACE_OUT_OF_FRAME: createTrackedCondition(),
    MULTIPLE_FACES_DETECTED: createTrackedCondition(),
  };

  constructor(config: ViolationConfig = DEFAULT_VIOLATION_CONFIG) {
    this.config = { ...config };
  }

  updateConfig(partial: Partial<ViolationConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  getConfig(): ViolationConfig {
    return { ...this.config };
  }

  reset(): void {
    this.tracked = {
      LOOKING_AWAY: createTrackedCondition(),
      FACE_NOT_VISIBLE: createTrackedCondition(),
      FACE_OUT_OF_FRAME: createTrackedCondition(),
      MULTIPLE_FACES_DETECTED: createTrackedCondition(),
    };
  }

  isActive(type: ViolationType): boolean {
    return this.tracked[type].active;
  }

  /** Feed one detection frame's state in; returns any violations that just fired (past debounce + cooldown). */
  process(frame: FrameState): ViolationEvent[] {
    const fired: ViolationEvent[] = [];

    // When the face is partially cropped out of frame, its extrapolated pose is unreliable
    // (yaw/pitch can swing wildly), so we report it as FACE_OUT_OF_FRAME rather than also
    // double-flagging it as LOOKING_AWAY.
    const lookingAwayTrue =
      frame.faceCount === 1 &&
      !frame.faceOutOfFrame &&
      frame.yaw !== null &&
      frame.pitch !== null &&
      (Math.abs(frame.yaw) > this.config.yawThresholdDeg || Math.abs(frame.pitch) > this.config.pitchThresholdDeg);

    const conditions: Record<ViolationType, { isTrue: boolean; sustainedMs: number; detail: string }> = {
      FACE_NOT_VISIBLE: {
        isTrue: frame.faceCount === 0,
        sustainedMs: this.config.noFaceSustainedMs,
        detail: 'No face detected in frame',
      },
      FACE_OUT_OF_FRAME: {
        isTrue: frame.faceCount === 1 && frame.faceOutOfFrame,
        sustainedMs: this.config.faceOutOfFrameSustainedMs,
        detail: 'Face extends outside the capture window - move back into frame',
      },
      MULTIPLE_FACES_DETECTED: {
        isTrue: frame.faceCount > 1,
        sustainedMs: this.config.multipleFaceSustainedMs,
        detail: `${frame.faceCount} faces detected simultaneously`,
      },
      LOOKING_AWAY: {
        isTrue: lookingAwayTrue,
        sustainedMs: this.config.lookingAwaySustainedMs,
        detail: `yaw=${frame.yaw?.toFixed(1) ?? '-'}deg pitch=${frame.pitch?.toFixed(1) ?? '-'}deg`,
      },
    };

    for (const type of VIOLATION_TYPES) {
      const { isTrue, sustainedMs, detail } = conditions[type];
      const track = this.tracked[type];

      if (!isTrue) {
        track.conditionStartMs = null;
        track.active = false;
        continue;
      }

      if (track.conditionStartMs === null) {
        track.conditionStartMs = frame.timestampMs;
      }

      const elapsedMs = frame.timestampMs - track.conditionStartMs;
      track.active = elapsedMs >= sustainedMs;

      const pastCooldown = track.lastFiredMs === null || frame.timestampMs - track.lastFiredMs >= this.config.cooldownMs;

      if (track.active && pastCooldown) {
        track.lastFiredMs = frame.timestampMs;
        fired.push({
          type,
          timestampMs: frame.timestampMs,
          detail,
          yaw: frame.yaw,
          pitch: frame.pitch,
          faceCount: frame.faceCount,
        });
      }
    }

    return fired;
  }
}
