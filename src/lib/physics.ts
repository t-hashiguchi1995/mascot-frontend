// Live2D physics simulation: parses physics3.json and runs a spring-pendulum chain.
// Input parameters (e.g. ParamAngleX) drive the anchor; the pendulum angle is
// written back to output parameters (e.g. ParamHairFront).

interface Vec2 { x: number; y: number; }
interface NormRange { minimum: number; default: number; maximum: number; }

interface PhysicsParticle {
  position: Vec2;
  velocity: Vec2;
  radius: number;
  mobility: number;
  delay: number;
  acceleration: number;
}

interface PhysicsInput {
  paramId: string;
  weight: number;
  type: 'X' | 'Y' | 'Angle';
  reflect: boolean;
}

interface PhysicsOutput {
  paramId: string;
  vertexIndex: number;
  scale: number;
  weight: number;
  type: 'X' | 'Y' | 'Angle';
  reflect: boolean;
}

interface PhysicsSetting {
  inputs: PhysicsInput[];
  outputs: PhysicsOutput[];
  particles: PhysicsParticle[];
  normPosition: NormRange;
  normAngle: NormRange;
}

interface Physics3Json {
  Meta: {
    EffectiveForces: {
      Gravity: { X: number; Y: number };
      Wind:    { X: number; Y: number };
    };
  };
  PhysicsSettings: Array<{
    Input: Array<{
      Source: { Target: string; Id: string };
      Weight: number; Type: string; Reflect: boolean;
    }>;
    Output: Array<{
      Destination: { Target: string; Id: string };
      VertexIndex: number; Scale: number; Weight: number; Type: string; Reflect: boolean;
    }>;
    Vertices: Array<{
      Position: { X: number; Y: number };
      Mobility: number; Delay: number; Acceleration: number; Radius: number;
    }>;
    Normalization: {
      Position: { Minimum: number; Default: number; Maximum: number };
      Angle:    { Minimum: number; Default: number; Maximum: number };
    };
  }>;
}

export class Live2DPhysics {
  private settings: PhysicsSetting[] = [];
  private gravity: Vec2 = { x: 0, y: -1 };

  async load(physicsUrl: string): Promise<void> {
    const json = await fetch(physicsUrl).then(r => r.json()) as Physics3Json;
    const grav = json.Meta.EffectiveForces.Gravity;
    this.gravity = { x: grav.X, y: grav.Y };

    const gLen = Math.sqrt(grav.X ** 2 + grav.Y ** 2) || 1;
    const gravDir: Vec2 = { x: grav.X / gLen, y: grav.Y / gLen };

    for (const ps of json.PhysicsSettings) {
      // Initialize particles at equilibrium (hanging in gravity direction).
      let px = 0, py = 0;
      const particles: PhysicsParticle[] = ps.Vertices.map((v, i) => {
        if (i === 0) {
          return { position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 }, radius: 0, mobility: 1, delay: 1, acceleration: 1 };
        }
        px += gravDir.x * v.Radius;
        py += gravDir.y * v.Radius;
        return {
          position: { x: px, y: py },
          velocity: { x: 0, y: 0 },
          radius: v.Radius,
          mobility: v.Mobility,
          delay: v.Delay,
          acceleration: v.Acceleration,
        };
      });

      this.settings.push({
        inputs: ps.Input.map(inp => ({
          paramId: inp.Source.Id,
          weight:  inp.Weight,
          type:    inp.Type as 'X' | 'Y' | 'Angle',
          reflect: inp.Reflect,
        })),
        outputs: ps.Output.map(out => ({
          paramId:     out.Destination.Id,
          vertexIndex: out.VertexIndex,
          scale:       out.Scale,
          weight:      out.Weight,
          type:        out.Type as 'X' | 'Y' | 'Angle',
          reflect:     out.Reflect,
        })),
        particles,
        normPosition: {
          minimum: ps.Normalization.Position.Minimum,
          default: ps.Normalization.Position.Default,
          maximum: ps.Normalization.Position.Maximum,
        },
        normAngle: {
          minimum: ps.Normalization.Angle.Minimum,
          default: ps.Normalization.Angle.Default,
          maximum: ps.Normalization.Angle.Maximum,
        },
      });
    }
  }

  // Call this each frame AFTER setting input parameters and BEFORE model.update().
  update(dt: number, params: Live2DCubismCore.Parameters): void {
    // Cap dt to avoid instability when tab is backgrounded.
    const safeDt = Math.min(dt, 1 / 15);
    for (const s of this.settings) this.updateSetting(s, safeDt, params);
  }

  private norm(
    value: number, min: number, max: number, def: number,
    normMin: number, normMax: number, normDef: number,
  ): number {
    if (value >= def) {
      return max === def ? normMax : normDef + (value - def) / (max - def) * (normMax - normDef);
    }
    return min === def ? normMin : normDef + (value - def) / (def - min) * (normDef - normMin);
  }

  private denorm(
    normValue: number, normMin: number, normMax: number, normDef: number,
    paramMin: number, paramMax: number, paramDef: number,
  ): number {
    if (normValue >= normDef) {
      return normMax === normDef ? paramMax : paramDef + (normValue - normDef) / (normMax - normDef) * (paramMax - paramDef);
    }
    return normMin === normDef ? paramMin : paramDef + (normValue - normDef) / (normDef - normMin) * (paramDef - paramMin);
  }

  private updateSetting(s: PhysicsSetting, dt: number, params: Live2DCubismCore.Parameters): void {
    const { particles, inputs, outputs, normPosition, normAngle } = s;

    // --- 1. Compute anchor displacement from input parameters ---
    let anchorX = 0, anchorY = 0;

    for (const inp of inputs) {
      const idx = params.ids.indexOf(inp.paramId);
      if (idx < 0) continue;

      const normalized = this.norm(
        params.values[idx],
        params.minimumValues[idx], params.maximumValues[idx], params.defaultValues[idx],
        normPosition.minimum, normPosition.maximum, normPosition.default,
      ) * (inp.reflect ? -1 : 1) * (inp.weight / 100);

      if (inp.type === 'X') {
        anchorX += normalized;
      } else if (inp.type === 'Y') {
        anchorY += normalized;
      } else {
        // Angle: approximate as horizontal translation for near-vertical pendulums.
        anchorX += normalized;
      }
    }

    particles[0].position.x = anchorX;
    particles[0].position.y = anchorY;

    // --- 2. Simulate spring-pendulum for each subsequent particle ---
    for (let i = 1; i < particles.length; i++) {
      const p = particles[i];
      const parent = particles[i - 1];
      const delay = p.delay * dt * 30.0;

      const fx = this.gravity.x * p.acceleration;
      const fy = this.gravity.y * p.acceleration;

      // Velocity update with exponential damping.
      const damp = Math.pow(p.mobility, delay);
      p.velocity.x = p.velocity.x * damp + fx * delay;
      p.velocity.y = p.velocity.y * damp + fy * delay;

      p.position.x += p.velocity.x * delay;
      p.position.y += p.velocity.y * delay;

      // Constrain to fixed radius from parent.
      const dx = p.position.x - parent.position.x;
      const dy = p.position.y - parent.position.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1e-6;
      p.position.x = parent.position.x + (dx / dist) * p.radius;
      p.position.y = parent.position.y + (dy / dist) * p.radius;
    }

    // --- 3. Write output parameters from pendulum state ---
    for (const out of outputs) {
      const vi = out.vertexIndex;
      if (vi < 1 || vi >= particles.length) continue;

      const idx = params.ids.indexOf(out.paramId);
      if (idx < 0) continue;

      const dx = particles[vi].position.x - particles[vi - 1].position.x;
      const dy = particles[vi].position.y - particles[vi - 1].position.y;

      let rawDeg: number;
      if (out.type === 'Angle') {
        // Angle from straight-down (-Y in Y-UP space).
        rawDeg = Math.atan2(dx, -dy) * (180 / Math.PI);
      } else if (out.type === 'X') {
        rawDeg = dx;
      } else {
        rawDeg = dy;
      }

      if (out.reflect) rawDeg = -rawDeg;
      rawDeg *= out.weight / 100;

      // scale converts degrees → normalized physics angle value.
      const normValue = rawDeg / out.scale;
      const paramValue = this.denorm(
        normValue,
        normAngle.minimum, normAngle.maximum, normAngle.default,
        params.minimumValues[idx], params.maximumValues[idx], params.defaultValues[idx],
      );

      params.values[idx] = Math.max(params.minimumValues[idx], Math.min(params.maximumValues[idx], paramValue));
    }
  }
}
