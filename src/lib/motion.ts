// Live2D motion playback: parses motion3.json and evaluates Bezier/Linear keyframes.

// Segment type codes as defined by the Cubism SDK.
const LINEAR          = 0;
const BEZIER          = 1;
const STEPPED         = 2;
const INVERSE_STEPPED = 3;

interface Keypoint { t: number; v: number; }

interface Segment {
  p0: Keypoint;
  p3: Keypoint;  // end point (also p1 for linear/stepped)
  cp1?: Keypoint; // Bezier control point 1
  cp2?: Keypoint; // Bezier control point 2
  type: number;
}

interface Curve {
  target: string;  // 'Parameter' | 'Model' | 'PartOpacity'
  id: string;
  segments: Segment[];
}

export class Live2DMotion {
  private curves: Curve[] = [];
  private duration = 0;
  private loop = false;

  private startTime = -1;
  private isPlaying = false;
  private fadeInSec = 0;
  private fadeOutSec = 0;

  async load(motionUrl: string): Promise<void> {
    const json = await fetch(motionUrl).then(r => r.json());
    this.duration = json.Meta.Duration as number;
    this.loop      = json.Meta.Loop as boolean;
    this.curves    = (json.Curves as Array<{ Target: string; Id: string; Segments: number[] }>)
      .map(c => ({
        target:   c.Target,
        id:       c.Id,
        segments: parseSegments(c.Segments),
      }));
  }

  play(currentTime: number, opts?: { fadeInSec?: number; fadeOutSec?: number }): void {
    this.startTime = currentTime;
    this.isPlaying = true;
    this.fadeInSec = Math.max(0, opts?.fadeInSec ?? 0);
    this.fadeOutSec = Math.max(0, opts?.fadeOutSec ?? 0);
  }

  stop(): void {
    this.isPlaying = false;
    this.startTime = -1;
  }

  get playing(): boolean { return this.isPlaying; }

  // Call this each frame BEFORE physics update.
  update(currentTime: number, params: Live2DCubismCore.Parameters, parts?: Live2DCubismCore.Parts): void {
    if (!this.isPlaying || this.startTime < 0) return;

    let t = currentTime - this.startTime;

    if (this.loop) {
      if (this.duration > 0) t = t % this.duration;
    } else if (t >= this.duration) {
      this.stop();
      return;
    }

    const weight = this.calcWeight(t);
    for (const curve of this.curves) {
      const value = evalCurve(curve.segments, t);

      if (curve.target === 'Parameter') {
        const idx = params.ids.indexOf(curve.id);
        if (idx < 0) continue;
        const clamped = Math.max(params.minimumValues[idx], Math.min(params.maximumValues[idx], value));
        const base = params.values[idx];
        params.values[idx] = base * (1 - weight) + clamped * weight;
        continue;
      }

      if (curve.target === 'PartOpacity' && parts) {
        const pidx = parts.ids.indexOf(curve.id);
        if (pidx < 0) continue;
        const clamped = Math.max(0, Math.min(1, value));
        const base = parts.opacities[pidx];
        parts.opacities[pidx] = base * (1 - weight) + clamped * weight;
      }
    }
  }

  private calcWeight(t: number): number {
    // Fade-in
    let w = 1;
    if (this.fadeInSec > 0) w *= Math.min(1, t / this.fadeInSec);

    // Fade-out (only meaningful for non-loop motions; for loop, keep weight at 1)
    if (!this.loop && this.fadeOutSec > 0) {
      const rem = this.duration - t;
      if (rem <= this.fadeOutSec) w *= Math.max(0, rem / this.fadeOutSec);
    }

    return w;
  }
}

// --- Segment parsing ---

function parseSegments(raw: number[]): Segment[] {
  const out: Segment[] = [];
  if (raw.length < 2) return out;

  let i = 0;
  let p0: Keypoint = { t: raw[i++], v: raw[i++] };

  while (i < raw.length) {
    const segType = raw[i++];
    if (segType === BEZIER) {
      if (raw.length - i < 6) break;
      const cp1: Keypoint = { t: raw[i++], v: raw[i++] };
      const cp2: Keypoint = { t: raw[i++], v: raw[i++] };
      const p3:  Keypoint = { t: raw[i++], v: raw[i++] };
      out.push({ p0, p3, cp1, cp2, type: BEZIER });
      p0 = p3;
    } else {
      if (raw.length - i < 2) break;
      const p3: Keypoint = { t: raw[i++], v: raw[i++] };
      out.push({ p0, p3, type: segType });
      p0 = p3;
    }
  }

  return out;
}

// --- Curve evaluation ---

function evalCurve(segments: Segment[], t: number): number {
  if (segments.length === 0) return 0;
  if (t <= segments[0].p0.t) return segments[0].p0.v;

  const last = segments[segments.length - 1];
  if (t >= last.p3.t) return last.p3.v;

  // Binary search for the segment that contains t.
  let lo = 0, hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].p3.t < t) lo = mid + 1;
    else hi = mid;
  }

  const seg = segments[lo];
  if (t <= seg.p0.t) return seg.p0.v;

  switch (seg.type) {
    case LINEAR: {
      const u = (t - seg.p0.t) / (seg.p3.t - seg.p0.t);
      return seg.p0.v + u * (seg.p3.v - seg.p0.v);
    }
    case BEZIER: {
      const u = solveBezierParam(seg.p0.t, seg.cp1!.t, seg.cp2!.t, seg.p3.t, t);
      return cubicBezier(seg.p0.v, seg.cp1!.v, seg.cp2!.v, seg.p3.v, u);
    }
    case STEPPED:
      return seg.p0.v;
    case INVERSE_STEPPED:
      return seg.p3.v;
    default:
      return seg.p0.v;
  }
}

function cubicBezier(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u1 = 1 - u;
  return u1 * u1 * u1 * p0 + 3 * u1 * u1 * u * p1 + 3 * u1 * u * u * p2 + u * u * u * p3;
}

// Binary search: find u ∈ [0,1] such that cubicBezier(t0,t1,t2,t3, u) ≈ targetT.
// The time component of a Cubism Bezier is monotone in u.
function solveBezierParam(t0: number, t1: number, t2: number, t3: number, targetT: number): number {
  let lo = 0, hi = 1;
  for (let iter = 0; iter < 20; iter++) {
    const mid = (lo + hi) * 0.5;
    if (cubicBezier(t0, t1, t2, t3, mid) < targetT) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}
