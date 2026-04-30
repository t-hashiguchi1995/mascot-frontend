type PoseGroupEntry = { Id: string; Link?: string[] };

interface Pose3JsonA {
  Meta?: { FadeTime?: number };
  Groups: Array<{
    Parts: PoseGroupEntry[];
  }>;
}

// Common pose3.json format in sample models:
// { "Type": "Live2D Pose", "Groups": [ [ {Id, Link}, ... ], [ ... ] ] }
interface Pose3JsonB {
  Meta?: { FadeTime?: number };
  Groups: PoseGroupEntry[][];
}

interface PosePart {
  id: string;
  link: string[];
}

interface PoseGroup {
  parts: PosePart[];
  // resolved indices (cached after first update)
  partIndices: Int32Array | null;
  linkIndices: Array<Int32Array>;
}

export class Live2DPose {
  private fadeTimeSec = 0.5;
  private groups: PoseGroup[] = [];

  async load(url: string): Promise<void> {
    const jsonAny = await fetch(url).then(r => r.json()) as Pose3JsonA | Pose3JsonB;
    this.fadeTimeSec = Math.max(0.01, (jsonAny as Pose3JsonA).Meta?.FadeTime ?? (jsonAny as Pose3JsonB).Meta?.FadeTime ?? 0.5);

    const groupsRaw: PoseGroupEntry[][] =
      Array.isArray((jsonAny as Pose3JsonB).Groups?.[0])
        ? (jsonAny as Pose3JsonB).Groups
        : (jsonAny as Pose3JsonA).Groups.map(g => g.Parts);

    this.groups = (groupsRaw ?? []).map(parts => ({
      parts: (parts ?? []).map(p => ({ id: p.Id, link: p.Link ?? [] })),
      partIndices: null,
      linkIndices: [],
    }));
  }

  update(dt: number, parts: Live2DCubismCore.Parts): void {
    if (this.groups.length === 0) return;
    for (const g of this.groups) {
      this.ensureResolved(g, parts);
      const idxs = g.partIndices!;
      if (idxs.length === 0) continue;

      // Choose the most "active" part by current opacity; fallback to first.
      let best = 0;
      let bestOp = -1;
      for (let i = 0; i < idxs.length; i++) {
        const pi = idxs[i];
        const op = pi >= 0 ? parts.opacities[pi] : 0;
        if (op > bestOp) { bestOp = op; best = i; }
      }

      const targetVisible = best;
      const speed = 1 / this.fadeTimeSec;

      for (let i = 0; i < idxs.length; i++) {
        const pi = idxs[i];
        if (pi < 0) continue;

        const want = i === targetVisible ? 1 : 0;
        const cur = parts.opacities[pi];
        const next = approach(cur, want, dt * speed);
        parts.opacities[pi] = next;

        // Linked parts follow the main part opacity.
        const links = g.linkIndices[i];
        for (let li = 0; li < links.length; li++) {
          const lpi = links[li];
          if (lpi < 0) continue;
          parts.opacities[lpi] = next;
        }
      }
    }
  }

  private ensureResolved(group: PoseGroup, parts: Live2DCubismCore.Parts): void {
    if (group.partIndices) return;
    const idxs: number[] = [];
    const linkIdxs: Array<Int32Array> = [];

    for (const p of group.parts) {
      const pi = parts.ids.indexOf(p.id);
      idxs.push(pi);
      const links = p.link.map(id => parts.ids.indexOf(id));
      linkIdxs.push(Int32Array.from(links));
    }

    group.partIndices = Int32Array.from(idxs);
    group.linkIndices = linkIdxs;
  }
}

function approach(current: number, target: number, delta: number): number {
  if (current < target) return Math.min(target, current + delta);
  if (current > target) return Math.max(target, current - delta);
  return current;
}

