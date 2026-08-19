/**
 * Head-pose math.
 *
 * MediaPipe's FaceLandmarker, when created with `outputFacialTransformationMatrixes: true`,
 * returns a 4x4 transformation matrix per detected face that maps a canonical 3D face model
 * into the camera/image coordinate space. This is functionally the same result a manual
 * `cv.solvePnP(objectPoints, imagePoints, cameraMatrix, distCoeffs)` call would produce from
 * the 2D landmarks - MediaPipe just computes it for us internally, so we only need to decode
 * yaw/pitch/roll (Euler angles) from the rotation submatrix.
 *
 * The matrix data is a 16-element, column-major array (standard OpenGL/graphics convention),
 * so element at row r, col c lives at `data[c * 4 + r]`.
 */

export interface EulerAngles {
  /** Rotation around the X axis (nodding up/down), degrees. Positive = looking up. */
  pitch: number;
  /** Rotation around the Y axis (turning left/right), degrees. Positive = turning to the viewer's right. */
  yaw: number;
  /** Rotation around the Z axis (tilting ear-to-shoulder), degrees. */
  roll: number;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Decomposes the rotation submatrix of a 4x4 column-major transformation matrix into
 * yaw/pitch/roll Euler angles (degrees), using the standard R = Rz * Ry * Rx convention.
 * Handles the gimbal-lock case near +/-90deg pitch.
 */
export function eulerAnglesFromMatrix(matrixData: Float32Array | number[]): EulerAngles {
  const at = (row: number, col: number) => matrixData[col * 4 + row];

  const r00 = at(0, 0);
  const r10 = at(1, 0);
  const r20 = at(2, 0);
  const r21 = at(2, 1);
  const r22 = at(2, 2);

  const sy = Math.sqrt(r00 * r00 + r10 * r10);
  const singular = sy < 1e-6;

  let xRad: number;
  let yRad: number;
  let zRad: number;

  if (!singular) {
    xRad = Math.atan2(r21, r22);
    yRad = Math.atan2(-r20, sy);
    zRad = Math.atan2(r10, r00);
  } else {
    xRad = Math.atan2(-at(1, 2), at(1, 1));
    yRad = Math.atan2(-r20, sy);
    zRad = 0;
  }

  return {
    pitch: radToDeg(xRad),
    yaw: radToDeg(yRad),
    roll: radToDeg(zRad),
  };
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Computes the normalized (0-1) bounding box spanning all landmarks of a single face.
 *
 * Important: MediaPipe still predicts a full 478-point mesh even when part of the face is
 * outside the camera's field of view (it extrapolates the occluded geometry), so occluded
 * landmarks can land outside the [0, 1] range or right at the image edge. That makes this
 * bounding box a reliable signal for "face is partially out of frame" - it's not just clamped
 * to visible pixels the way a naive crop/box would be.
 */
export function computeFaceBoundingBox(landmarks: Array<{ x: number; y: number }>): BoundingBox | null {
  if (landmarks.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const { x, y } of landmarks) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Returns true when a face's bounding box extends outside the "safe" capture window - a
 * rectangle inset from each edge of the frame by `marginFraction` (e.g. 0.1 = 10% margin on
 * all sides, so the face must stay within the central 80% of the frame).
 */
export function isBoundingBoxOutsideWindow(box: BoundingBox, marginFraction: number): boolean {
  return box.minX < marginFraction || box.maxX > 1 - marginFraction || box.minY < marginFraction || box.maxY > 1 - marginFraction;
}
