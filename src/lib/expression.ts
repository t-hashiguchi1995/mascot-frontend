type Blend = 'Add' | 'Multiply' | 'Overwrite';

interface ExpressionJson {
  FadeInTime?: number;
  FadeOutTime?: number;
  Parameters: Array<{ Id: string; Value: number; Blend: Blend }>;
}

interface ExprParam {
  id: string;
  value: number;
  blend: Blend;
}

export class Live2DExpression {
  private params: ExprParam[] = [];
  private fadeInSec = 0;
  private fadeOutSec = 0;

  private startTime = -1;
  private endTime: number | null = null;
  private active = false;

  async load(url: string): Promise<void> {
    const json = await fetch(url).then(r => r.json()) as ExpressionJson;
    this.fadeInSec = Math.max(0, json.FadeInTime ?? 0);
    this.fadeOutSec = Math.max(0, json.FadeOutTime ?? 0);
    this.params = (json.Parameters ?? []).map(p => ({
      id: p.Id,
      value: p.Value,
      blend: p.Blend,
    }));
  }

  play(currentTimeSec: number): void {
    this.startTime = currentTimeSec;
    this.endTime = null;
    this.active = true;
  }

  // Request fade-out (keeps applying until fully faded out).
  stop(currentTimeSec: number): void {
    if (!this.active) return;
    if (this.fadeOutSec <= 0) {
      this.active = false;
      this.endTime = null;
      return;
    }
    this.endTime = currentTimeSec;
  }

  get playing(): boolean { return this.active; }

  apply(currentTimeSec: number, params: Live2DCubismCore.Parameters): void {
    if (!this.active || this.startTime < 0) return;
    const w = this.calcWeight(currentTimeSec);
    if (w <= 0) {
      this.active = false;
      return;
    }

    for (const ep of this.params) {
      const idx = params.ids.indexOf(ep.id);
      if (idx < 0) continue;
      const base = params.values[idx];
      const out = blend(base, ep.value, ep.blend);
      params.values[idx] = base * (1 - w) + out * w;
    }
  }

  private calcWeight(currentTimeSec: number): number {
    const t = Math.max(0, currentTimeSec - this.startTime);
    let w = 1;
    if (this.fadeInSec > 0) w *= Math.min(1, t / this.fadeInSec);

    if (this.endTime != null && this.fadeOutSec > 0) {
      const tOut = Math.max(0, currentTimeSec - this.endTime);
      w *= Math.max(0, 1 - tOut / this.fadeOutSec);
    }
    return w;
  }
}

function blend(base: number, v: number, b: Blend): number {
  switch (b) {
    case 'Add':
      return base + v;
    case 'Multiply':
      return base * v;
    case 'Overwrite':
      return v;
    default:
      return v;
  }
}

