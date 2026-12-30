import {
  VERTEX_SHADER_SOURCE,
  FRAGMENT_SHADER_SOURCE,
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
  backdropMix?: number;
  dockShiftX: number;
  backdropUvScaleY?: number;
  backdropUvOffsetY?: number;
  ringWrap?: boolean;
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
  'uBackdropMix',
  'uDockShiftX',
  'uBackdropUvTransform',
  'uRingWrap',
  'uRefraction',
  'uDispersion',
  'uRimStrength',
  'uInactiveTex',
  'uActiveTex',
  'uBackdropTex',
] as const;

type UniformName = (typeof UNIFORM_NAMES)[number];

export type LiquidCanvasLike = HTMLCanvasElement | OffscreenCanvas;
export type LiquidTextureSource = HTMLCanvasElement | ImageBitmap;

export class LiquidGlassRenderer {
  public readonly gl: WebGLRenderingContext;
  public readonly inactiveTex: WebGLTexture;
  public readonly activeTex: WebGLTexture;
  public readonly backdropTex: WebGLTexture;
  public readonly isWebGL2: boolean;
  private readonly canvas: LiquidCanvasLike;
  private readonly program: WebGLProgram;
  private readonly mainAPos: number;
  private readonly buffer: WebGLBuffer | null;
  private readonly uniforms: Record<UniformName, WebGLUniformLocation | null>;
  private backdropTexW = 0;
  private backdropTexH = 0;

  private constructor(
    canvas: LiquidCanvasLike,
    gl: WebGLRenderingContext,
    program: WebGLProgram,
    isWebGL2: boolean
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = program;
    this.isWebGL2 = isWebGL2;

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
    if (isWebGL2) {
      // WebGL2 permits GL_REPEAT on NPOT textures for seamless ring-buffer vertical wrapping.
      gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    }
  }

  public static create(canvas: LiquidCanvasLike): LiquidGlassRenderer | null {
    const attrs: WebGLContextAttributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    };

    let gl: WebGLRenderingContext | null;
    let isWebGL2 = false;
    try {
      const gl2 = canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null;
      if (gl2) {
        gl = gl2;
        isWebGL2 = true;
      } else {
        gl = canvas.getContext('webgl', attrs) as WebGLRenderingContext | null;
      }
    } catch {
      gl = null;
    }

    if (!gl || gl.isContextLost()) {
      return null;
    }

    try {
      const program = createLiquidProgram(gl, VERTEX_SHADER_SOURCE, FRAGMENT_SHADER_SOURCE);
      return new LiquidGlassRenderer(canvas, gl, program, isWebGL2);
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
  }

  public uploadBackdropSlice(dstY: number, sliceSource: LiquidTextureSource): boolean {
    const gl = this.gl;
    if (gl.isContextLost()) return false;
    if (
      typeof gl.texSubImage2D !== 'function' ||
      this.backdropTexW !== sliceSource.width ||
      dstY < 0 ||
      dstY + sliceSource.height > this.backdropTexH
    ) {
      return false;
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.backdropTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, dstY, gl.RGBA, gl.UNSIGNED_BYTE, sliceSource);
    return true;
  }

  public draw(u: LiquidGlassFrameUniforms): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;

    const uvScaleY = u.backdropUvScaleY ?? 1.0;
    const uvOffsetY = u.backdropUvOffsetY ?? 0.0;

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
    gl.uniform1f(this.uniforms.uBackdropMix, u.backdropMix ?? 1.0);
    gl.uniform1f(this.uniforms.uDockShiftX, u.dockShiftX);
    gl.uniform2f(this.uniforms.uBackdropUvTransform, uvScaleY, uvOffsetY);
    gl.uniform1f(this.uniforms.uRingWrap, u.ringWrap ? 1.0 : 0.0);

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

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  public dispose(releaseContext: boolean): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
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
