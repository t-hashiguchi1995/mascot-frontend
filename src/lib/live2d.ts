// WebGL renderer for Live2D Cubism Core SDK.
// Uses Core SDK directly (no Framework layer). Implements clip mask via FBO.

import { Live2DPhysics } from './physics';
import { Live2DMotion } from './motion';
import { Live2DExpression } from './expression';
import { Live2DPose } from './pose';

interface Model3Json {
  FileReferences: {
    Moc: string;
    Textures: string[];
    Physics?: string;
    Motions?: Record<string, Array<{ File: string; FadeInTime?: number; FadeOutTime?: number }>>;
    Expressions?: Array<{ Name: string; File: string }>;
    Pose?: string;
  };
  Groups?: Array<{ Target: string; Name: string; Ids: string[] }>;
}

const VERT_SRC = `
  attribute vec2 aPos;
  attribute vec2 aUV;
  uniform vec4 uTrans;
  varying vec2 vUV;
  void main() {
    gl_Position = vec4(
      aPos.x * uTrans.x + uTrans.z,
      aPos.y * uTrans.y + uTrans.w,
      0.0, 1.0
    );
    vUV = vec2(aUV.x, 1.0 - aUV.y);
  }
`;

// Variant that also outputs mask UV (clip-space → [0,1] for mask texture sampling)
const MASKED_VERT_SRC = `
  attribute vec2 aPos;
  attribute vec2 aUV;
  uniform vec4 uTrans;
  uniform mat4 uClipMatrix;
  varying vec2 vUV;
  varying vec2 vMaskUV;
  void main() {
    gl_Position = vec4(
      aPos.x * uTrans.x + uTrans.z,
      aPos.y * uTrans.y + uTrans.w,
      0.0, 1.0
    );
    vUV = vec2(aUV.x, 1.0 - aUV.y);
    vec4 clipPos = uClipMatrix * vec4(aPos, 0.0, 1.0);
    vMaskUV = clipPos.xy;
  }
`;

const FRAG_SRC = `
  precision mediump float;
  varying vec2 vUV;
  uniform sampler2D uTex;
  uniform float uOpacity;
  uniform vec4 uMulColor;
  uniform vec4 uScrColor;
  void main() {
    vec4 c = texture2D(uTex, vUV);
    c.rgb = c.rgb * uMulColor.rgb;
    c.rgb = c.rgb + uScrColor.rgb * (1.0 - c.rgb);
    c.a *= uOpacity;
    gl_FragColor = c;
  }
`;

// Renders mask shape into FBO: writes alpha into selected channel(s)
const MASK_VERT_SRC = `
  attribute vec2 aPos;
  attribute vec2 aUV;
  uniform mat4 uClipMatrix;
  varying vec2 vUV;
  void main() {
    vec4 uv = uClipMatrix * vec4(aPos, 0.0, 1.0);
    // uv.xy is already in [0,1] for the assigned tile region
    gl_Position = vec4(uv.x * 2.0 - 1.0, uv.y * 2.0 - 1.0, 0.0, 1.0);
    vUV = vec2(aUV.x, 1.0 - aUV.y);
  }
`;

const MASK_FRAG_SRC = `
  precision mediump float;
  varying vec2 vUV;
  uniform sampler2D uTex;
  uniform float uOpacity;
  uniform vec4 uChannelFlag;
  void main() {
    float a = texture2D(uTex, vUV).a * uOpacity;
    gl_FragColor = uChannelFlag * a;
  }
`;

// Masked drawable: clips by mask texture alpha
const MASKED_FRAG_SRC = `
  precision mediump float;
  varying vec2 vUV;
  varying vec2 vMaskUV;
  uniform sampler2D uTex;
  uniform sampler2D uMaskTex;
  uniform vec4 uMaskChannel;
  uniform float uMaskInverted;
  uniform float uOpacity;
  uniform vec4 uMulColor;
  uniform vec4 uScrColor;
  void main() {
    vec4 m = texture2D(uMaskTex, vMaskUV);
    float maskA = dot(m, uMaskChannel);
    if (uMaskInverted > 0.5) maskA = 1.0 - maskA;
    if (maskA < 0.001) discard;
    vec4 c = texture2D(uTex, vUV);
    c.rgb = c.rgb * uMulColor.rgb;
    c.rgb = c.rgb + uScrColor.rgb * (1.0 - c.rgb);
    c.a *= uOpacity * maskA;
    gl_FragColor = c;
  }
`;

interface ProgInfo {
  prog: WebGLProgram;
  uTrans: WebGLUniformLocation;
  uTex: WebGLUniformLocation;
  uOpacity: WebGLUniformLocation;
  uMulColor: WebGLUniformLocation | null;
  uScrColor: WebGLUniformLocation | null;
  uMaskTex?: WebGLUniformLocation;
  uMaskInverted?: WebGLUniformLocation;
  uMaskChannel?: WebGLUniformLocation;
  uClipMatrix?: WebGLUniformLocation;
  uChannelFlag?: WebGLUniformLocation;
}

interface ClipContext {
  masks: Int32Array;
  channel: 0 | 1 | 2 | 3;
  channelFlag: Float32Array; // length 4
  clipMatrix: Float32Array; // 4x4
}

export class Live2DRenderer {
  private gl!: WebGLRenderingContext;
  private canvas!: HTMLCanvasElement;
  private moc!: Live2DCubismCore.Moc;
  private model!: Live2DCubismCore.Model;
  private textures: WebGLTexture[] = [];
  private modelUrl = '';
  private debugLog = false;

  // attrib locations forced to 0/1 for all programs via bindAttribLocation
  private readonly ATTR_POS = 0;
  private readonly ATTR_UV = 1;

  private progNormal!: ProgInfo;
  private progMaskRender!: ProgInfo;
  private progMasked!: ProgInfo;

  private posBuf!: WebGLBuffer;
  private uvBuf!: WebGLBuffer;
  private idxBuf!: WebGLBuffer;

  private maskFBO!: WebGLFramebuffer;
  private maskTex!: WebGLTexture;

  // drawables that serve as masks should not render to main canvas
  private maskOnlySet: Set<number> = new Set();

  // Cubism-style clipping contexts: unique mask sets packed into RGBA channels.
  private clipContexts: ClipContext[] = [];
  private drawableToClipCtx: Int32Array | null = null;

  private readonly trans = new Float32Array(4);
  private mouseX = 0;
  private mouseY = 0;
  private prevTimeSec = -1;
  private physics: Live2DPhysics | null = null;
  private motion: Live2DMotion | null = null;
  private pose: Live2DPose | null = null;
  private idleMotions: Array<{ motion: Live2DMotion; fadeInSec: number; fadeOutSec: number }> = [];
  private nextIdleSwitchAtSec = Infinity;
  private expressionByName: Map<string, Live2DExpression> = new Map();
  private activeExpressionName: string | null = null;
  private eyeBlinkIds: string[] = [];
  private nextBlinkAtSec = Infinity;
  private blinkStartSec = -1;
  private initialized = false;
  private debugFrame = 0;
  private frameNo = 0;
  private disableMask = false;

  async load(canvas: HTMLCanvasElement, model3Url: string): Promise<void> {
    this.modelUrl = model3Url;
    try {
      this.disableMask = new URLSearchParams(window.location.search).has('nomask');
      this.debugLog = new URLSearchParams(window.location.search).has('debug');
      if (this.debugLog && this.disableMask) console.log('[Live2D] Mask disabled via ?nomask=1');
    } catch {
      this.disableMask = false;
      this.debugLog = false;
    }
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false }) as WebGLRenderingContext | null;
    if (!gl) throw new Error('WebGL not supported');
    this.gl = gl;
    this.canvas = canvas;

    const basePath = model3Url.substring(0, model3Url.lastIndexOf('/'));
    const model3 = await fetch(model3Url).then(r => r.json()) as Model3Json;
    this.eyeBlinkIds = (model3.Groups ?? [])
      .filter(g => g.Target === 'Parameter' && g.Name === 'EyeBlink')
      .flatMap(g => g.Ids ?? []);

    const mocBuf = await fetch(`${basePath}/${model3.FileReferences.Moc}`).then(r => r.arrayBuffer());
    this.moc = Live2DCubismCore.Moc.fromArrayBuffer(mocBuf);
    this.model = Live2DCubismCore.Model.fromMoc(this.moc);

    // Initialize parameters to their documented defaults (some models start with zeros otherwise).
    try {
      const params = this.model.parameters;
      params.values.set(params.defaultValues);
    } catch {
      // ignore
    }

    // Initialize parts opacity to visible by default (Framework behavior expectation).
    try {
      this.model.parts.opacities.fill(1);
    } catch {
      // ignore
    }

    const info = this.model.canvasinfo;
    if (this.debugLog) {
      console.log('[Live2D] Offscreens', {
        offscreenCount: this.model.offscreens?.count ?? 0,
        partsCount: this.model.parts?.count ?? 0,
        drawablesCount: this.model.drawables?.count ?? 0,
      });
    }

    if (this.debugLog && model3Url.includes('/Haru/')) {
      const params = this.model.parameters;
      const eyeParams = params.ids
        .filter(id => /Eye/i.test(id))
        .slice(0, 60)
        .map(id => {
          const idx = params.ids.indexOf(id);
          return { id, def: params.defaultValues[idx], cur: params.values[idx], min: params.minimumValues[idx], max: params.maximumValues[idx] };
        });
      console.log('[Live2D] haruEyeParamsJson', JSON.stringify(eyeParams));
    }
    // Cap DPR at 2 to limit VRAM usage on high-DPI displays (see ADR-003 S-03).
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayH = 600;
    const displayW = Math.round(displayH * info.CanvasWidth / info.CanvasHeight);
    canvas.style.width = `${displayW}px`;
    canvas.style.height = `${displayH}px`;
    canvas.width = Math.round(displayW * dpr);
    canvas.height = Math.round(displayH * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);

    const { PixelsPerUnit: ppu, CanvasWidth: cw, CanvasHeight: ch, CanvasOriginX: ox, CanvasOriginY: oy } = info;
    console.log('[Live2D] CanvasInfo', { ppu, cw, ch, ox, oy });
    this.trans[0] =  2 * ppu / cw;
    this.trans[1] =  2 * ppu / ch;
    this.trans[2] = 2 * ox / cw - 1;
    this.trans[3] = 1 - 2 * oy / ch;

    for (const texPath of model3.FileReferences.Textures) {
      this.textures.push(await this.loadTexture(`${basePath}/${texPath}`));
    }

    this.progNormal     = this.buildProg(VERT_SRC,        FRAG_SRC,        true);
    this.progMaskRender = this.buildProg(MASK_VERT_SRC,   MASK_FRAG_SRC,   false);
    this.progMasked     = this.buildProg(MASKED_VERT_SRC, MASKED_FRAG_SRC, true);
    this.progMasked.uMaskTex = gl.getUniformLocation(this.progMasked.prog, 'uMaskTex')!;
    this.progMasked.uMaskInverted = gl.getUniformLocation(this.progMasked.prog, 'uMaskInverted')!;
    this.progMasked.uMaskChannel = gl.getUniformLocation(this.progMasked.prog, 'uMaskChannel')!;
    this.progMasked.uClipMatrix = gl.getUniformLocation(this.progMasked.prog, 'uClipMatrix')!;
    this.progMaskRender.uClipMatrix = gl.getUniformLocation(this.progMaskRender.prog, 'uClipMatrix')!;
    this.progMaskRender.uChannelFlag = gl.getUniformLocation(this.progMaskRender.prog, 'uChannelFlag')!;

    this.posBuf = gl.createBuffer()!;
    this.uvBuf  = gl.createBuffer()!;
    this.idxBuf = gl.createBuffer()!;

    // Mask FBO (same pixel size as canvas)
    this.maskTex = this.createEmptyTexture(canvas.width, canvas.height);
    this.maskFBO = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.maskTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Pre-compute which drawables are mask-only (never drawn to main canvas)
    const d = this.model.drawables;
    for (let i = 0; i < d.count; i++) {
      for (let mi = 0; mi < d.maskCounts[i]; mi++) {
        this.maskOnlySet.add(d.masks[i][mi]);
      }
    }
    console.log(`[Live2D] drawables=${d.count} maskOnly=${this.maskOnlySet.size}`);

    this.buildClipContexts(d);

    if (this.debugLog && d.count <= 60) {
      const masked: Array<{ drawable: string; masks: string[] }> = [];
      for (let i = 0; i < d.count; i++) {
        if (d.maskCounts[i] <= 0) continue;
        const masks: string[] = [];
        for (let mi = 0; mi < d.maskCounts[i]; mi++) {
          const midx = d.masks[i][mi];
          masks.push(d.ids[midx] ?? String(midx));
        }
        masked.push({ drawable: d.ids[i] ?? String(i), masks });
      }
      console.log('[Live2D] maskedDrawablesJson', JSON.stringify(masked));
    }

    if (this.debugLog && model3Url.includes('/Haru/')) {
      const eyeMasked: Array<{ drawable: string; maskCount: number; masks: string[] }> = [];
      for (let i = 0; i < d.count; i++) {
        const id = d.ids[i] ?? '';
        if (!/Eye/i.test(id)) continue;
        const mc = d.maskCounts[i];
        const masks: string[] = [];
        for (let mi = 0; mi < mc; mi++) {
          const midx = d.masks[i][mi];
          masks.push(d.ids[midx] ?? String(midx));
        }
        eyeMasked.push({ drawable: id || String(i), maskCount: mc, masks });
      }
      console.log('[Live2D] haruEyeMaskedJson', JSON.stringify(eyeMasked));
    }

    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);

    // Load physics if referenced in model3.json.
    if (model3.FileReferences.Physics) {
      const physicsUrl = `${basePath}/${model3.FileReferences.Physics}`;
      this.physics = new Live2DPhysics();
      await this.physics.load(physicsUrl);
    }

    // Load pose if referenced in model3.json.
    if (model3.FileReferences.Pose) {
      const poseUrl = `${basePath}/${model3.FileReferences.Pose}`;
      this.pose = new Live2DPose();
      await this.pose.load(poseUrl);
    }

    // Load Idle motions if referenced in model3.json (preload to allow random switching).
    const idleRefs = model3.FileReferences.Motions?.['Idle'];
    if (idleRefs && idleRefs.length > 0) {
      this.idleMotions = [];
      for (const mref of idleRefs) {
        const motionUrl = `${basePath}/${mref.File}`;
        const mtn = new Live2DMotion();
        await mtn.load(motionUrl);
        this.idleMotions.push({
          motion: mtn,
          fadeInSec: Math.max(0, mref.FadeInTime ?? 0),
          fadeOutSec: Math.max(0, mref.FadeOutTime ?? 0),
        });
      }
      this.motion = this.idleMotions[0].motion;
    }

    // Load Expressions if referenced in model3.json.
    const exprRefs = model3.FileReferences.Expressions;
    if (exprRefs && exprRefs.length > 0) {
      this.expressionByName.clear();
      for (const eref of exprRefs) {
        const exprUrl = `${basePath}/${eref.File}`;
        const expr = new Live2DExpression();
        await expr.load(exprUrl);
        this.expressionByName.set(eref.Name, expr);
      }
    }

    this.initialized = true;
  }

  // Start playing the idle motion (if one was loaded).
  startIdleMotion(currentTimeSec: number): void {
    if (this.idleMotions.length === 0) return;
    const idx = Math.floor(Math.random() * this.idleMotions.length);
    this.motion = this.idleMotions[idx].motion;
    this.motion.play(currentTimeSec, {
      fadeInSec: this.idleMotions[idx].fadeInSec,
      fadeOutSec: this.idleMotions[idx].fadeOutSec,
    });
    this.scheduleNextIdleSwitch(currentTimeSec);
    if (!this.modelUrl.includes('/Haru/')) this.scheduleNextBlink(currentTimeSec);
  }

  getExpressionNames(): string[] {
    return Array.from(this.expressionByName.keys());
  }

  setExpression(name: string | null, currentTimeSec: number): void {
    if (this.activeExpressionName && this.activeExpressionName !== name) {
      this.expressionByName.get(this.activeExpressionName)?.stop(currentTimeSec);
    }
    this.activeExpressionName = name;
    if (name) this.expressionByName.get(name)?.play(currentTimeSec);
  }

  setMouse(x: number, y: number): void {
    this.mouseX = x;
    this.mouseY = y;
  }

  render(timeSec: number): void {
    if (!this.initialized) return;
    const gl = this.gl;
    const m = this.model;
    this.frameNo++;

    const dt = this.prevTimeSec < 0 ? 1 / 60 : Math.min(timeSec - this.prevTimeSec, 1 / 15);
    this.prevTimeSec = timeSec;

    const breath = (Math.sin(timeSec * Math.PI * 2 / 3) + 1) / 2;

    // 1. Set base interaction parameters.
    this.setParam('ParamBreath', breath);
    this.setParam('ParamAngleX', this.mouseX * 30);
    this.setParam('ParamAngleY', this.mouseY * 30);
    this.setParam('ParamBodyAngleX', this.mouseX * 10);
    this.setParam('ParamEyeBallX', this.mouseX);
    this.setParam('ParamEyeBallY', this.mouseY * 0.5);
    // Genka-ai ships with closed-eye defaults; keep eyes open for usability.
    if (this.modelUrl.includes('/Genka-ai/')) {
      this.setParam01('ParamEyeLOpen', 1);
      this.setParam01('ParamEyeROpen', 1);
    }

    // 2. Apply motion keyframes (overwrites animated parameters).
    this.tickIdle(timeSec);
    this.motion?.update(timeSec, m.parameters, m.parts);

    // 2.25 EyeBlink (applied after motion, before expressions).
    if (!this.modelUrl.includes('/Haru/')) this.applyEyeBlink(timeSec);

    // 2.5 Apply expression (layered on top of motion).
    if (this.activeExpressionName) {
      this.expressionByName.get(this.activeExpressionName)?.apply(timeSec, m.parameters);
    }

    // Haru: avoid "sleepy eyes" by pinning fully-open.
    if (this.modelUrl.includes('/Haru/')) {
      this.setParam01('ParamEyeLOpen', 1);
      this.setParam01('ParamEyeROpen', 1);
    }

    // 3. Apply physics simulation (reads input params, writes hair/physics output params).
    this.physics?.update(dt, m.parameters);

    // 3.5 Apply pose (drives part opacity switching).
    this.pose?.update(dt, m.parts);

    m.update();

    const d = m.drawables;
    const parts = m.parts;
    const partOpacity = this.computeEffectivePartOpacities(parts);

    // 0. Render all clip masks into maskFBO (Cubism-style: packed into RGBA channels).
    if (!this.disableMask) this.renderClipMasks(d, partOpacity);

    // Sort non-mask drawables by render order (Core-computed order).
    const renderOrders = m.getRenderOrders();
    const order: number[] = [];
    for (let i = 0; i < d.count; i++) {
      if (!this.maskOnlySet.has(i)) order.push(i);
    }
    order.sort((a, b) => renderOrders[a] - renderOrders[b]);

    if (this.debugFrame < 2) {
      let visible = 0, masked = 0;
      for (let i = 0; i < d.count; i++) {
        if (Live2DCubismCore.Utils.hasIsVisibleBit(d.dynamicFlags[i])) visible++;
        if (d.maskCounts[i] > 0) masked++;
      }
      console.log(`[Live2D] visible=${visible} masked=${masked} maskOnly=${this.maskOnlySet.size}`);
      this.debugFrame++;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);

    let drawn = 0;
    let skippedInvisible = 0;
    let skippedZeroGeo = 0;
    let skippedOpacity = 0;
    let skippedMaskCtx = 0;

    for (const i of order) {
      if (!Live2DCubismCore.Utils.hasIsVisibleBit(d.dynamicFlags[i])) continue;
      if (d.vertexCounts[i] === 0 || d.indexCounts[i] === 0) continue;
      const opacity = this.drawableOpacity(i, d, partOpacity);
      if (opacity <= 0.0001) continue;

      if (!this.disableMask && d.maskCounts[i] > 0 && this.drawableToClipCtx) {
        const ctxIndex = this.drawableToClipCtx[i];
        if (ctxIndex < 0) { skippedMaskCtx++; continue; }
        const ctx = this.clipContexts[ctxIndex];

        const p = this.progMasked;
        gl.useProgram(p.prog);
        gl.uniform4fv(p.uTrans, this.trans);
        gl.uniformMatrix4fv(p.uClipMatrix!, false, ctx.clipMatrix);
        this.applyBlendForDrawable(i, d);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[d.textureIndices[i]]);
        gl.uniform1i(p.uTex, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
        gl.uniform1i(p.uMaskTex!, 1);

        gl.uniform4fv(p.uMaskChannel!, ctx.channelFlag);
        gl.uniform1f(p.uMaskInverted!, Live2DCubismCore.Utils.hasIsInvertedMaskBit(d.constantFlags[i]) ? 1 : 0);
        gl.uniform1f(p.uOpacity, opacity);
        const mc = d.multiplyColors.subarray(i * 4, i * 4 + 4);
        const sc = d.screenColors.subarray(i * 4, i * 4 + 4);
        gl.uniform4f(p.uMulColor!, mc[0] || 1, mc[1] || 1, mc[2] || 1, mc[3] || 1);
        gl.uniform4fv(p.uScrColor!, sc);
        this.draw(d, i);
        drawn++;
      } else {
        const p = this.progNormal;
        gl.useProgram(p.prog);
        gl.uniform4fv(p.uTrans, this.trans);
        this.applyBlendForDrawable(i, d);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[d.textureIndices[i]]);
        gl.uniform1i(p.uTex, 0);
        gl.uniform1f(p.uOpacity, opacity);
        const mc = d.multiplyColors.subarray(i * 4, i * 4 + 4);
        const sc = d.screenColors.subarray(i * 4, i * 4 + 4);
        gl.uniform4f(p.uMulColor!, mc[0] || 1, mc[1] || 1, mc[2] || 1, mc[3] || 1);
        gl.uniform4fv(p.uScrColor!, sc);
        this.draw(d, i);
        drawn++;
      }
    }

    if (this.debugLog && this.debugFrame < 2) {
      // compute detailed skip reasons only for first frames (avoid perf hit)
      for (let i = 0; i < d.count; i++) {
        if (this.maskOnlySet.has(i)) continue;
        if (!Live2DCubismCore.Utils.hasIsVisibleBit(d.dynamicFlags[i])) { skippedInvisible++; continue; }
        if (d.vertexCounts[i] === 0 || d.indexCounts[i] === 0) { skippedZeroGeo++; continue; }
        const op = this.drawableOpacity(i, d, partOpacity);
        if (op <= 0.0001) { skippedOpacity++; continue; }
      }
      console.log('[Live2D] drawStatsJson', JSON.stringify({
        model: this.modelUrl.split('/').slice(-2).join('/'),
        total: d.count,
        drawn,
        skippedInvisible,
        skippedZeroGeo,
        skippedOpacity,
        skippedMaskCtx,
        disableMask: this.disableMask,
      }));

      if (this.modelUrl.includes('/Haru/')) {
        const params = m.parameters;
        const l = params.ids.indexOf('ParamEyeLOpen');
        const r = params.ids.indexOf('ParamEyeROpen');
        console.log('[Live2D] haruEyeOpenJson', JSON.stringify({
          l: l >= 0 ? params.values[l] : null,
          r: r >= 0 ? params.values[r] : null,
          lDef: l >= 0 ? params.defaultValues[l] : null,
          rDef: r >= 0 ? params.defaultValues[r] : null,
        }));
      }
    }

    d.resetDynamicFlags();
  }

  dispose(): void {
    if (!this.initialized) return;
    const gl = this.gl;
    for (const t of this.textures) gl.deleteTexture(t);
    this.textures = [];
    gl.deleteTexture(this.maskTex);
    gl.deleteFramebuffer(this.maskFBO);
    gl.deleteProgram(this.progNormal.prog);
    gl.deleteProgram(this.progMaskRender.prog);
    gl.deleteProgram(this.progMasked.prog);
    gl.deleteBuffer(this.posBuf);
    gl.deleteBuffer(this.uvBuf);
    gl.deleteBuffer(this.idxBuf);
    this.model.release();
    const mocAny = this.moc as unknown as { release?: () => void; _release?: () => void };
    if (typeof mocAny.release === 'function') mocAny.release();
    else mocAny._release?.();
    this.initialized = false;
  }

  private renderClipMasks(d: Live2DCubismCore.Drawables, partOpacity: Float32Array): void {
    const gl = this.gl;
    if (this.clipContexts.length === 0) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskFBO);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    const p = this.progMaskRender;
    gl.useProgram(p.prog);

    // Cubism-style union blend: a_out = a_src + a_dst * (1 - a_src)
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Clear mask buffer once per frame.
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Render each clipping context into its assigned channel + tile via clipMatrix.
    for (const ctx of this.clipContexts) {
      gl.uniformMatrix4fv(p.uClipMatrix!, false, ctx.clipMatrix);
      gl.uniform4fv(p.uChannelFlag!, ctx.channelFlag);

      for (let mi = 0; mi < ctx.masks.length; mi++) {
        const maskIdx = ctx.masks[mi];
        if (!Live2DCubismCore.Utils.hasIsVisibleBit(d.dynamicFlags[maskIdx])) continue;
        if (d.vertexCounts[maskIdx] === 0 || d.indexCounts[maskIdx] === 0) continue;
        const op = this.drawableOpacity(maskIdx, d, partOpacity);
        if (op <= 0.0001) continue;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[d.textureIndices[maskIdx]]);
        gl.uniform1i(p.uTex, 0);
        gl.uniform1f(p.uOpacity, op);
        this.draw(d, maskIdx);
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private applyBlendForDrawable(drawIdx: number, d: Live2DCubismCore.Drawables): void {
    const gl = this.gl;
    const mode = d.blendModes?.[drawIdx] ?? -1;

    // Cubism blend modes are typically 0: Normal, 1: Additive, 2: Multiplicative.
    // Fall back to constantFlags bits if blendModes isn't available.
    if (mode === 1) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
      return;
    }
    if (mode === 2) {
      gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      return;
    }

    const cf = d.constantFlags[drawIdx];
    if (Live2DCubismCore.Utils.hasBlendAdditiveBit(cf)) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
    } else if (Live2DCubismCore.Utils.hasBlendMultiplicativeBit(cf)) {
      gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    } else {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  private draw(d: Live2DCubismCore.Drawables, i: number): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d.vertexPositions[i], gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.ATTR_POS);
    gl.vertexAttribPointer(this.ATTR_POS, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, d.vertexUvs[i], gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.ATTR_UV);
    gl.vertexAttribPointer(this.ATTR_UV, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.indices[i], gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES, d.indexCounts[i], gl.UNSIGNED_SHORT, 0);
  }

  private setParam(id: string, value: number): void {
    const p = this.model.parameters;
    const idx = p.ids.indexOf(id);
    if (idx < 0) return;
    p.values[idx] = Math.max(p.minimumValues[idx], Math.min(p.maximumValues[idx], value));
  }

  private setParam01(id: string, t01: number): void {
    const p = this.model.parameters;
    const idx = p.ids.indexOf(id);
    if (idx < 0) return;
    const t = Math.max(0, Math.min(1, t01));
    const v = p.minimumValues[idx] + (p.maximumValues[idx] - p.minimumValues[idx]) * t;
    p.values[idx] = Math.max(p.minimumValues[idx], Math.min(p.maximumValues[idx], v));
  }

  private buildProg(vert: string, frag: string, hasMulScr: boolean): ProgInfo {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vert);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, frag);
    const prog = gl.createProgram()!;
    gl.bindAttribLocation(prog, this.ATTR_POS, 'aPos');
    gl.bindAttribLocation(prog, this.ATTR_UV,  'aUV');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Shader link failed: ${gl.getProgramInfoLog(prog)}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return {
      prog,
      uTrans:    gl.getUniformLocation(prog, 'uTrans')!,
      uTex:      gl.getUniformLocation(prog, 'uTex')!,
      uOpacity:  gl.getUniformLocation(prog, 'uOpacity')!,
      uMulColor: hasMulScr ? gl.getUniformLocation(prog, 'uMulColor') : null,
      uScrColor: hasMulScr ? gl.getUniformLocation(prog, 'uScrColor') : null,
    };
  }

  private compileShader(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(sh)}`);
    }
    return sh;
  }

  private createEmptyTexture(width: number, height: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  private async loadTexture(url: string): Promise<WebGLTexture> {
    const gl = this.gl;
    return new Promise<WebGLTexture>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        resolve(tex);
      };
      img.onerror = () => reject(new Error(`Failed to load: ${url}`));
      img.src = url;
    });
  }

  private buildClipContexts(d: Live2DCubismCore.Drawables): void {
    this.clipContexts = [];
    this.drawableToClipCtx = new Int32Array(d.count);
    this.drawableToClipCtx.fill(-1);

    const keyToCtx = new Map<string, number>();
    const channelCounts = [0, 0, 0, 0];
    const ctxTemp: Array<{
      masks: Int32Array;
      channel: 0 | 1 | 2 | 3;
      channelFlag: Float32Array;
      clipped: number[];
    }> = [];

    for (let i = 0; i < d.count; i++) {
      if (d.maskCounts[i] <= 0) continue;
      const count = d.maskCounts[i];
      const masks = d.masks[i].slice(0, count);
      const key = Array.from(masks).join(',');
      let ctxIndex = keyToCtx.get(key);
      if (ctxIndex == null) {
        // Assign channels by round-robin, but count how many contexts per channel for tiling later.
        const channel = (ctxTemp.length % 4) as 0 | 1 | 2 | 3;
        channelCounts[channel]++;
        const flag = new Float32Array([0, 0, 0, 0]);
        flag[channel] = 1;
        ctxIndex = ctxTemp.length;
        ctxTemp.push({ masks, channel, channelFlag: flag, clipped: [] });
        keyToCtx.set(key, ctxIndex);
      }
      this.drawableToClipCtx[i] = ctxIndex;
      ctxTemp[ctxIndex].clipped.push(i);
    }

    // Build final contexts with tile layout + clip matrices.
    const perChannelIndex = [0, 0, 0, 0];
    const grid = channelCounts.map(c => c <= 1 ? 1 : Math.ceil(Math.sqrt(c)));

    this.clipContexts = ctxTemp.map((c) => {
      const ch = c.channel;
      const idx = perChannelIndex[ch]++;
      const g = grid[ch];
      const tx = (idx % g) / g;
      const ty = Math.floor(idx / g) / g;
      const tw = 1 / g;
      const th = 1 / g;
      const clipMatrix = this.computeClipMatrixForContext(c.clipped, d, tx, ty, tw, th);
      return { ...c, clipMatrix };
    });

    if (this.debugLog) {
      console.log('[Live2D] ClipContextsJson', JSON.stringify({
        total: this.clipContexts.length,
        perChannel: {
          r: channelCounts[0],
          g: channelCounts[1],
          b: channelCounts[2],
          a: channelCounts[3],
        },
        grid,
      }));
    }
  }

  private drawableOpacity(drawIdx: number, d: Live2DCubismCore.Drawables, partOpacity: Float32Array): number {
    const partIdx = d.parentPartIndices[drawIdx];
    const po = partIdx >= 0 ? partOpacity[partIdx] : 1;
    return d.opacities[drawIdx] * po;
  }

  private computeEffectivePartOpacities(parts: Live2DCubismCore.Parts): Float32Array {
    // In practice, many models already bake parent influence into part opacities.
    // Multiplying parent opacity can incorrectly zero-out large hierarchies (e.g. body missing),
    // so we use the per-part opacity as-is.
    return parts.opacities;
  }

  private computeClipMatrixForContext(
    clippedDrawables: number[],
    d: Live2DCubismCore.Drawables,
    tileX: number,
    tileY: number,
    tileW: number,
    tileH: number,
  ): Float32Array {
    // Cubism-style: clip matrix is derived from the bounds of the clipped drawables (not the masks),
    // to maximize effective resolution for the actually clipped region.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const drawIdx of clippedDrawables) {
      const vp = d.vertexPositions[drawIdx];
      for (let vi = 0; vi < vp.length; vi += 2) {
        const x = vp[vi];
        const y = vp[vi + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY) || maxX <= minX || maxY <= minY) {
      return new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
      ]);
    }

    const mx = (maxX - minX) * 0.05;
    const my = (maxY - minY) * 0.05;
    minX -= mx; maxX += mx;
    minY -= my; maxY += my;

    const sx = tileW / (maxX - minX);
    const sy = tileH / (maxY - minY);
    const tx = tileX - minX * sx;
    const ty = tileY - minY * sy;

    return new Float32Array([
      sx, 0,  0, 0,
      0,  sy, 0, 0,
      0,  0,  1, 0,
      tx, ty, 0, 1,
    ]);
  }

  private tickIdle(timeSec: number): void {
    if (this.idleMotions.length <= 1) return;
    if (!this.motion) return;
    if (timeSec < this.nextIdleSwitchAtSec) return;

    const current = this.idleMotions.findIndex(x => x.motion === this.motion);
    let next = Math.floor(Math.random() * this.idleMotions.length);
    if (this.idleMotions.length > 1 && next === current) next = (next + 1) % this.idleMotions.length;

    this.motion = this.idleMotions[next].motion;
    this.motion.play(timeSec, {
      fadeInSec: this.idleMotions[next].fadeInSec,
      fadeOutSec: this.idleMotions[next].fadeOutSec,
    });
    this.scheduleNextIdleSwitch(timeSec);
  }

  private scheduleNextIdleSwitch(timeSec: number): void {
    const jitter = 10 + Math.random() * 8;
    this.nextIdleSwitchAtSec = timeSec + jitter;
  }

  private scheduleNextBlink(timeSec: number): void {
    const minDelay = 2.0;
    const interval = 3.0 + Math.random() * 4.5; // 3.0 - 7.5 sec
    this.nextBlinkAtSec = timeSec + Math.max(minDelay, interval);
  }

  private applyEyeBlink(timeSec: number): void {
    if (this.eyeBlinkIds.length === 0) return;

    if (this.blinkStartSec < 0 && timeSec >= this.nextBlinkAtSec) {
      this.blinkStartSec = timeSec;
      this.scheduleNextBlink(timeSec);
    }

    let v = 1;
    if (this.blinkStartSec >= 0) {
      const t = timeSec - this.blinkStartSec;
      const closeDur = 0.08;
      const holdDur = 0.03;
      const openDur = 0.12;
      const total = closeDur + holdDur + openDur;

      if (t < closeDur) v = 1 - (t / closeDur);
      else if (t < closeDur + holdDur) v = 0;
      else if (t < total) v = (t - closeDur - holdDur) / openDur;
      else {
        v = 1;
        this.blinkStartSec = -1;
      }
    }

    for (const id of this.eyeBlinkIds) this.setParam01(id, v);
  }
}
