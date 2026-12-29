import {
  VERTEX_SHADER_SOURCE,
  FRAGMENT_SHADER_SOURCE,
  SEPARABLE_BLUR_FRAGMENT_SHADER_SOURCE,
  createLiquidProgram,
} from './liquidGlassShader';
import { createConfiguredTexture } from './drawDockTexture';

export interface LiquidGlassFrameUniforms {
  canvasW: number;
  canvasH: number;
  dpr: number;
  isDark: boolean;
  dockCx: number;
  dockCy: number;
  dockHalfW: number;
  dockHalfH: number;
  dockRadius: number;
  dropCx: number;
  dropCy: number;
  dropHalfW: number;
  dropHalfH: number;
  dropRadius: number;
  trigger: number;
  dockGlow: number;
  dockExpand: number;
  deform: number;
  flowSkew: number;
  velocityX: number;
  backdropLuma: number;
  dockShiftX: number;
  backdropUvScaleY?: number;
  backdropUvOffsetY?: number;
  refraction: number;
  dispersion: number;
  rimStrength: number;
}

const UNIFORM_NAMES = [
  'uResolution',
  'uCanvasSize',
  'uDpr',
  'uDark',
  'uDockRect',
  'uDropletRect',
  'uDockRadius',
  'uDropletRadius',
  'uTrigger',
  'uDockGlow',
  'uDockExpand',
  'uDeform',
  'uFlowSkew',
  'uVelocity',
  'uBackdropLuma',
  'uDockShiftX',
  'uBackdropUvTransform',
  'uBlurUvTransform',
  'uRefraction',
  'uDispersion',
  'uRimStrength',
  'uInactiveTex',
  'uActiveTex',
  'uBackdropTex',
  'uMidBlurTex',
  'uWideBlurTex',
] as const;

type UniformName = (typeof UNIFORM_NAMES)[number];

interface BlurPipeline {
  program: WebGLProgram;
  aPos: number;
  uSourceTex: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uDirection: WebGLUniformLocation | null;
  uSourceUvTransform: WebGLUniformLocation | null;
  fboA: WebGLFramebuffer;
  fboB: WebGLFramebuffer;
  fboC: WebGLFramebuffer;
  texA: WebGLTexture;
  texB: WebGLTexture;
  texC: WebGLTexture;
  width: number;
  height: number;
}

export type LiquidCanvasLike = HTMLCanvasElement | OffscreenCanvas;
export type LiquidTextureSource = HTMLCanvasElement | ImageBitmap;

export class LiquidGlassRenderer {
  public readonly gl: WebGLRenderingContext;
  public readonly inactiveTex: WebGLTexture;
  public readonly activeTex: WebGLTexture;
  public readonly backdropTex: WebGLTexture;
  private readonly canvas: LiquidCanvasLike;
  private readonly program: WebGLProgram;
  private readonly mainAPos: number;
  private readonly buffer: WebGLBuffer | null;
  private readonly uniforms: Record<UniformName, WebGLUniformLocation | null>;
  private blur: BlurPipeline | null = null;
  private hasBlurredBackdrop = false;
  private backdropBlurDirty = false;
  private lastBlurWinScaleY = -1;
  private lastBlurWinOffsetY = -1;
  private backdropTexW = 0;
  private backdropTexH = 0;

  private constructor(
    canvas: LiquidCanvasLike,
    gl: WebGLRenderingContext,
    program: WebGLProgram
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = program;

    gl.useProgram(program);

    const buf = gl.createBuffer();
    this.buffer = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    this.mainAPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(this.mainAPos);
    gl.vertexAttribPointer(this.mainAPos, 2, gl.FLOAT, false, 0, 0);

    const uniformMap = {} as Record<UniformName, WebGLUniformLocation | null>;
    for (const name of UNIFORM_NAMES) {
      uniformMap[name] = gl.getUniformLocation(program, name);
    }
    this.uniforms = uniformMap;

    this.inactiveTex = createConfiguredTexture(gl);
    this.activeTex = createConfiguredTexture(gl);
    this.backdropTex = createConfiguredTexture(gl);

    this.blur = this.initBlurPipeline(gl);
  }

  private initBlurPipeline(gl: WebGLRenderingContext): BlurPipeline | null {
    if (
      typeof gl.createFramebuffer !== 'function' ||
      typeof gl.bindFramebuffer !== 'function' ||
      typeof gl.framebufferTexture2D !== 'function' ||
      typeof gl.checkFramebufferStatus !== 'function'
    ) {
      return null;
    }

    try {
      const program = createLiquidProgram(
        gl,
        VERTEX_SHADER_SOURCE,
        SEPARABLE_BLUR_FRAGMENT_SHADER_SOURCE
      );
      const fboA = gl.createFramebuffer();
      const fboB = gl.createFramebuffer();
      const fboC = gl.createFramebuffer();
      if (!fboA || !fboB || !fboC) {
        gl.deleteProgram(program);
        if (fboA) gl.deleteFramebuffer(fboA);
        if (fboB) gl.deleteFramebuffer(fboB);
        if (fboC) gl.deleteFramebuffer(fboC);
        return null;
      }

      const texA = createConfiguredTexture(gl);
      const texB = createConfiguredTexture(gl);
      const texC = createConfiguredTexture(gl);

      return {
        program,
        aPos: gl.getAttribLocation(program, 'aPos'),
        uSourceTex: gl.getUniformLocation(program, 'uSourceTex'),
        uResolution: gl.getUniformLocation(program, 'uResolution'),
        uDirection: gl.getUniformLocation(program, 'uDirection'),
        uSourceUvTransform: gl.getUniformLocation(program, 'uSourceUvTransform'),
        fboA,
        fboB,
        fboC,
        texA,
        texB,
        texC,
        width: 0,
        height: 0,
      };
    } catch {
      return null;
    }
  }

  private ensureBlurSize(blur: BlurPipeline, w: number, h: number): boolean {
    const gl = this.gl;
    if (blur.width === w && blur.height === h) return true;

    const alloc = (fbo: WebGLFramebuffer, tex: WebGLTexture): boolean => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    };

    const ok =
      alloc(blur.fboA, blur.texA) &&
      alloc(blur.fboB, blur.texB) &&
      alloc(blur.fboC, blur.texC);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) return false;
    blur.width = w;
    blur.height = h;
    return true;
  }

  private runSeparableBlur(
    blur: BlurPipeline,
    srcW: number,
    srcH: number,
    winScaleY: number,
    winOffsetY: number
  ): void {
    const gl = this.gl;
    // Blur only the active dock window (+ bleed) at half-res to avoid wasting ~80% of GPU fill on offscreen overscan.
    const w = Math.max(2, Math.round(srcW * 0.5));
    const h = Math.max(2, Math.round(srcH * winScaleY * 0.5));
    if (!this.ensureBlurSize(blur, w, h)) {
      this.hasBlurredBackdrop = false;
      return;
    }

    gl.useProgram(blur.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (blur.aPos >= 0) {
      gl.enableVertexAttribArray(blur.aPos);
      gl.vertexAttribPointer(blur.aPos, 2, gl.FLOAT, false, 0, 0);
    }

    gl.viewport(0, 0, w, h);
    gl.uniform2f(blur.uResolution, w, h);

    // Unbind blur textures before writing FBO attachments to prevent Metal/WebKit feedback-loop flicker.
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, blur.fboA);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.uniform1i(blur.uSourceTex, 2);
    gl.uniform2f(blur.uSourceUvTransform, winScaleY, winOffsetY);
    gl.uniform2f(blur.uDirection, 1.15, 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.uniform2f(blur.uSourceUvTransform, 1.0, 0.0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, blur.fboB);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, blur.texA);
    gl.uniform1i(blur.uSourceTex, 3);
    gl.uniform2f(blur.uDirection, 0.0, 1.15);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, blur.fboA);
    gl.bindTexture(gl.TEXTURE_2D, blur.texB);
    gl.uniform1i(blur.uSourceTex, 3);
    gl.uniform2f(blur.uDirection, 2.45, 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, blur.fboC);
    gl.bindTexture(gl.TEXTURE_2D, blur.texA);
    gl.uniform1i(blur.uSourceTex, 3);
    gl.uniform2f(blur.uDirection, 0.0, 2.45);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.hasBlurredBackdrop = true;
    this.backdropBlurDirty = false;
    this.lastBlurWinScaleY = winScaleY;
    this.lastBlurWinOffsetY = winOffsetY;
  }

  public static create(canvas: LiquidCanvasLike): LiquidGlassRenderer | null {
    // Analytical SDF anti-aliasing renders on a full-screen quad; disable hardware MSAA/depth/stencil
    // to eliminate 4x MSAA resolve bandwidth overhead on mobile GPUs.
    const attrs: WebGLContextAttributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    };

    let gl: WebGLRenderingContext | null;
    try {
      gl =
        (canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null) ||
        (canvas.getContext('webgl', attrs) as WebGLRenderingContext | null);
    } catch {
      gl = null;
    }

    if (!gl || gl.isContextLost()) {
      return null;
    }

    try {
      const program = createLiquidProgram(gl, VERTEX_SHADER_SOURCE, FRAGMENT_SHADER_SOURCE);
      return new LiquidGlassRenderer(canvas, gl, program);
    } catch (e) {
      console.error('Failed to create LiquidGlassRenderer program:', e);
      return null;
    }
  }

  public resize(pixelW: number, pixelH: number): boolean {
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
      this.gl.viewport(0, 0, pixelW, pixelH);
      return true;
    }
    return false;
  }

  public uploadGlyphSource(target: 'inactive' | 'active', source: LiquidTextureSource): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    gl.activeTexture(target === 'inactive' ? gl.TEXTURE0 : gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, target === 'inactive' ? this.inactiveTex : this.activeTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  public uploadBackdropCanvas(backdropSource: LiquidTextureSource): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (
      this.backdropTexW === backdropSource.width &&
      this.backdropTexH === backdropSource.height &&
      typeof gl.texSubImage2D === 'function'
    ) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, backdropSource);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, backdropSource);
      this.backdropTexW = backdropSource.width;
      this.backdropTexH = backdropSource.height;
    }

    if (this.blur && backdropSource.width > 1 && backdropSource.height > 1) {
      this.backdropBlurDirty = true;
    }
  }

  public draw(u: LiquidGlassFrameUniforms): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;

    const uvScaleY = u.backdropUvScaleY ?? 1.0;
    const uvOffsetY = u.backdropUvOffsetY ?? 0.0;
    const winScaleY = Math.min(1.0, uvScaleY * 1.55);
    const desiredPad = (winScaleY - uvScaleY) * 0.5;
    const winOffsetY = Math.max(0, Math.min(1 - winScaleY, uvOffsetY - desiredPad));

    if (this.blur && this.backdropTexW > 1 && this.backdropTexH > 1) {
      const offsetEps = 0.5 / this.backdropTexH;
      const scaleChanged = Math.abs(winScaleY - this.lastBlurWinScaleY) > 0.0005;
      const offsetChanged = Math.abs(winOffsetY - this.lastBlurWinOffsetY) > offsetEps;
      if (this.backdropBlurDirty || !this.hasBlurredBackdrop || scaleChanged || offsetChanged) {
        this.runSeparableBlur(this.blur, this.backdropTexW, this.backdropTexH, winScaleY, winOffsetY);
      }
    }

    const blurScaleY = this.hasBlurredBackdrop ? uvScaleY / Math.max(0.001, winScaleY) : uvScaleY;
    const blurOffsetY = this.hasBlurredBackdrop
      ? (uvOffsetY - winOffsetY) / Math.max(0.001, winScaleY)
      : uvOffsetY;

    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (this.mainAPos >= 0) {
      gl.enableVertexAttribArray(this.mainAPos);
      gl.vertexAttribPointer(this.mainAPos, 2, gl.FLOAT, false, 0, 0);
    }

    gl.uniform2f(this.uniforms.uResolution, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.uniforms.uCanvasSize, u.canvasW, u.canvasH);
    gl.uniform1f(this.uniforms.uDpr, u.dpr);
    gl.uniform1f(this.uniforms.uDark, u.isDark ? 1.0 : 0.0);

    gl.uniform4f(this.uniforms.uDockRect, u.dockCx, u.dockCy, u.dockHalfW, u.dockHalfH);
    gl.uniform4f(this.uniforms.uDropletRect, u.dropCx, u.dropCy, u.dropHalfW, u.dropHalfH);
    gl.uniform1f(this.uniforms.uDockRadius, u.dockRadius);
    gl.uniform1f(this.uniforms.uDropletRadius, u.dropRadius);
    gl.uniform1f(this.uniforms.uTrigger, u.trigger);
    gl.uniform1f(this.uniforms.uDockGlow, u.dockGlow);
    gl.uniform1f(this.uniforms.uDockExpand, u.dockExpand);
    gl.uniform1f(this.uniforms.uDeform, u.deform);
    gl.uniform1f(this.uniforms.uFlowSkew, u.flowSkew);
    gl.uniform1f(this.uniforms.uVelocity, u.velocityX);
    gl.uniform1f(this.uniforms.uBackdropLuma, u.backdropLuma);
    gl.uniform1f(this.uniforms.uDockShiftX, u.dockShiftX);
    gl.uniform2f(this.uniforms.uBackdropUvTransform, uvScaleY, uvOffsetY);
    gl.uniform2f(this.uniforms.uBlurUvTransform, blurScaleY, blurOffsetY);

    gl.uniform1f(this.uniforms.uRefraction, u.refraction);
    gl.uniform1f(this.uniforms.uDispersion, u.dispersion);
    gl.uniform1f(this.uniforms.uRimStrength, u.rimStrength);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.inactiveTex);
    gl.uniform1i(this.uniforms.uInactiveTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.activeTex);
    gl.uniform1i(this.uniforms.uActiveTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.uniform1i(this.uniforms.uBackdropTex, 2);

    gl.activeTexture(gl.TEXTURE3);
    const midBlurTex = this.hasBlurredBackdrop && this.blur ? this.blur.texB : this.backdropTex;
    gl.bindTexture(gl.TEXTURE_2D, midBlurTex);
    gl.uniform1i(this.uniforms.uMidBlurTex, 3);

    gl.activeTexture(gl.TEXTURE4);
    const wideBlurTex = this.hasBlurredBackdrop && this.blur ? this.blur.texC : this.backdropTex;
    gl.bindTexture(gl.TEXTURE_2D, wideBlurTex);
    gl.uniform1i(this.uniforms.uWideBlurTex, 4);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  public dispose(releaseContext: boolean): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    if (this.blur) {
      gl.deleteFramebuffer(this.blur.fboA);
      gl.deleteFramebuffer(this.blur.fboB);
      gl.deleteFramebuffer(this.blur.fboC);
      gl.deleteTexture(this.blur.texA);
      gl.deleteTexture(this.blur.texB);
      gl.deleteTexture(this.blur.texC);
      gl.deleteProgram(this.blur.program);
      this.blur = null;
    }
    gl.deleteTexture(this.inactiveTex);
    gl.deleteTexture(this.activeTex);
    gl.deleteTexture(this.backdropTex);
    if (this.buffer) {
      gl.deleteBuffer(this.buffer);
    }
    gl.deleteProgram(this.program);
    if (releaseContext) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}
