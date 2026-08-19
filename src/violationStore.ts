/**
 * Structured, DB-persistable log of fired violations.
 *
 * Kept separate from the on-screen violation list (see `ui.ts`) so the record shape is
 * decoupled from display formatting - this is the shape meant to be persisted downstream
 * (e.g. inserted into a database once ported into the real product).
 */

import type { ViolationEvent, ViolationType } from './violationStateMachine';

export interface ViolationRecord {
  /** ISO 8601 timestamp of when the violation fired. */
  timestamp: string;
  violationType: ViolationType;
  /** Head yaw in degrees at the moment of firing; null when not applicable (e.g. no/multiple faces). */
  yaw: number | null;
  /** Head pitch in degrees at the moment of firing; null when not applicable. */
  pitch: number | null;
  /** Number of faces detected at the moment of firing - 0 for FACE_NOT_VISIBLE, >1 for MULTIPLE_FACES_DETECTED. */
  faceCount: number;
}

const STORAGE_KEY = 'faceProctoringPoc.violationRecords';

let records: ViolationRecord[] = [];

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (error) {
    console.warn('Failed to persist violation records to localStorage:', error);
  }
}

export function loadPersistedRecords(): ViolationRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    records = raw ? (JSON.parse(raw) as ViolationRecord[]) : [];
  } catch (error) {
    console.warn('Failed to load persisted violation records:', error);
    records = [];
  }
  return [...records];
}

export function recordFromEvent(event: ViolationEvent): ViolationRecord {
  return {
    timestamp: new Date(event.timestampMs).toISOString(),
    violationType: event.type,
    yaw: event.yaw === null ? null : Number(event.yaw.toFixed(2)),
    pitch: event.pitch === null ? null : Number(event.pitch.toFixed(2)),
    faceCount: event.faceCount,
  };
}

export function addViolation(event: ViolationEvent): ViolationRecord {
  const record = recordFromEvent(event);
  records.push(record);
  persist();
  return record;
}

export function getAllRecords(): ViolationRecord[] {
  return [...records];
}

export function clearRecords(): void {
  records = [];
  persist();
}

/** Reconstructs a human-readable detail string for a persisted record (used to hydrate the on-screen log). */
export function formatRecordDetail(record: ViolationRecord): string {
  switch (record.violationType) {
    case 'FACE_NOT_VISIBLE':
      return 'No face detected in frame';
    case 'FACE_OUT_OF_FRAME':
      return 'Face extends outside the capture window';
    case 'MULTIPLE_FACES_DETECTED':
      return `${record.faceCount} faces detected simultaneously`;
    case 'LOOKING_AWAY':
      return `yaw=${record.yaw ?? '-'}deg pitch=${record.pitch ?? '-'}deg`;
    default:
      return '';
  }
}

/** Triggers a browser download of all logged violations as a single JSON file. */
export function downloadRecordsAsJson(filename = 'proctoring-violations.json'): void {
  const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
