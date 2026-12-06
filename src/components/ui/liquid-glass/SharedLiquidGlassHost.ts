import { VERTEX_SHADER_SOURCE, createLiquidProgram } from './liquidGlassShader';
import { createConfiguredTexture } from './drawDockTexture';

const CONTROL_GLASS_FRAGMENT_SHADER = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif

  uniform vec2 uResolution;
  uniform vec2 uCanvasSize;
  uniform float uDpr;
  uniform float uDark;
  uniform float uMode;

  uniform vec4 uTrackRect;
  uniform vec4 uThumbRect;
  uniform float uTrackRadius;
  uniform float uThumbRadius;
  uniform float uTrigger;
  uniform float uDeform;
  uniform float uFlowSkew;
  uniform float uVelocity;
  uniform vec4 uTrackColor;
  uniform vec3 uPageColor;

  uniform sampler2D uContentTex;

  float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  vec2 sdRoundBoxGrad(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - (b - r);
    if (max(q.x, q.y) > 0.0) {
      return normalize(sign(p) * max(q, 0.0) + vec2(1e-5));
    }
    return abs(q.x) > abs(q.y) ? vec2(sign(p.x), 0.0) : vec2(0.0, sign(p.y));
  }

  float glassProfile(float depth, float amount, float height) {
    float s = clamp(depth / max(height, 0.001), 0.0, 1.0);
    return amount * (1.0 - sqrt(max(0.0, (2.0 - s) * s)));
  }

  float keyFillHighlight(float depth, vec2 grad, float height, vec2 keyDir, float spread, float gainBias) {
    if (depth < -0.5 || depth > height + 0.5) return 0.0;
    float t = 1.0 - clamp(depth / max(height, 0.001), 0.0, 1.0);
    float radial = mix(1.0, t, 0.78);
    float band = radial * smoothstep(-0.35, 0.35, depth) * smoothstep(height + 0.35, height - 0.35, depth);
    float invSpread = 1.0 / max(1.0 - spread, 0.001);
    float c = dot(keyDir, grad);
    vec2 lobes = clamp((vec2(c, -c) - spread) * invSpread, 0.0, 1.0) * band;
    vec2 resp = lobes / max(gainBias * (1.0 - lobes) + 1.0, vec2(0.001));
    return clamp(resp.x + resp.y, 0.0, 1.0);
  }

  vec3 applySpecularBias(vec3 rgb, float highlight, float colorBias) {
    float b = colorBias * highlight;
    return clamp((b * (-2.0 * rgb + 3.0) + 1.0) * rgb, 0.0, 1.0);
  }

  vec4 overPremul(vec4 src, vec4 dst) {
    return src + dst * (1.0 - src.a);
  }

  vec3 sampleTrackSurface(vec2 uv, vec2 trackHalf, float trackR) {
    vec2 clampedUV = clamp(uv, 0.002, 0.998);
    vec2 pSample = clampedUV * uCanvasSize;
    float dTrack = sdRoundBox(pSample - uTrackRect.xy, trackHalf, trackR);
    float insideTrack = 1.0 - smoothstep(-0.45, 0.45, dTrack);

    vec3 trackFill = uTrackColor.rgb;
    if (uMode > 0.5) {
      return mix(uPageColor, trackFill, insideTrack);
    }

    float edgeLine = 1.0 - smoothstep(0.1, 0.85, abs(dTrack));
    vec3 edgeCol = uDark > 0.5 ? vec3(0.68, 0.72, 0.84) : vec3(0.42, 0.45, 0.52);
    vec3 col = mix(uPageColor, trackFill, insideTrack);
    return mix(col, edgeCol, edgeLine * (uDark > 0.5 ? 0.14 : 0.09));
  }

  vec3 sampleSpectralTrack(vec2 centreUV, vec2 aberrOffsetUV, vec2 trackHalf, float trackR) {
    vec3 s0 = sampleTrackSurface(centreUV + aberrOffsetUV * 1.0, trackHalf, trackR);
    vec3 s1 = sampleTrackSurface(centreUV + aberrOffsetUV * 0.6667, trackHalf, trackR);
    vec3 s2 = sampleTrackSurface(centreUV + aberrOffsetUV * 0.3333, trackHalf, trackR);
    vec3 s3 = sampleTrackSurface(centreUV, trackHalf, trackR);
    vec3 s4 = sampleTrackSurface(centreUV - aberrOffsetUV * 0.3333, trackHalf, trackR);
    vec3 s5 = sampleTrackSurface(centreUV - aberrOffsetUV * 0.6667, trackHalf, trackR);
    vec3 s6 = sampleTrackSurface(centreUV - aberrOffsetUV * 1.0, trackHalf, trackR);

    float r = (s0.r * 1.0 + s1.r * 0.6667 + s2.r * 0.3333) * 0.5;
    float g = (s1.g * 0.3333 + s2.g * 0.6667 + s3.g * 1.0 + s4.g * 0.6667 + s5.g * 0.3333) * 0.333333;
    float b = (s4.b * 0.3333 + s5.b * 0.6667 + s6.b * 1.0) * 0.5;
    return vec3(r, g, b);
  }

  vec4 sampleSoftContent(vec2 uv, vec2 perpBlurUV) {
    vec4 a = texture2D(uContentTex, clamp(uv + perpBlurUV, 0.002, 0.998));
    vec4 b = texture2D(uContentTex, clamp(uv - perpBlurUV, 0.002, 0.998));
    return (a + b) * 0.5;
  }

  vec3 compositeSpectralContent(vec3 bgCol, vec2 centreUV, vec2 aberrOffsetUV, vec2 blurPerpUV) {
    vec4 t0 = sampleSoftContent(centreUV + aberrOffsetUV * 1.0, blurPerpUV * 0.85);
    vec4 t1 = sampleSoftContent(centreUV + aberrOffsetUV * 0.6667, blurPerpUV * 0.65);
    vec4 t2 = sampleSoftContent(centreUV + aberrOffsetUV * 0.3333, blurPerpUV * 0.40);
    vec4 t3 = sampleSoftContent(centreUV, blurPerpUV * 0.20);
    vec4 t4 = sampleSoftContent(centreUV - aberrOffsetUV * 0.3333, blurPerpUV * 0.40);
    vec4 t5 = sampleSoftContent(centreUV - aberrOffsetUV * 0.6667, blurPerpUV * 0.65);
    vec4 t6 = sampleSoftContent(centreUV - aberrOffsetUV * 1.0, blurPerpUV * 0.85);

    float rA = (t0.a * 1.0 + t1.a * 0.6667 + t2.a * 0.3333) * 0.5;
    float gA = (t1.a * 0.3333 + t2.a * 0.6667 + t3.a * 1.0 + t4.a * 0.6667 + t5.a * 0.3333) * 0.333333;
    float bA = (t4.a * 0.3333 + t5.a * 0.6667 + t6.a * 1.0) * 0.5;

    float rC = (t0.r * t0.a * 1.0 + t1.r * t1.a * 0.6667 + t2.r * t2.a * 0.3333) * 0.5;
    float gC = (t1.g * t1.a * 0.3333 + t2.g * t2.a * 0.6667 + t3.g * t3.a * 1.0 + t4.g * t4.a * 0.6667 + t5.g * t5.a * 0.3333) * 0.333333;
    float bC = (t4.b * t4.a * 0.3333 + t5.b * t5.a * 0.6667 + t6.b * t6.a * 1.0) * 0.5;

    return vec3(
      bgCol.r * (1.0 - rA) + rC,
      bgCol.g * (1.0 - gA) + gC,
      bgCol.b * (1.0 - bA) + bC
    );
  }

  void main() {
    vec2 p = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y) / uDpr;
    vec2 baseUV = vec2(gl_FragCoord.x / uResolution.x, (uResolution.y - gl_FragCoord.y) / uResolution.y);
    vec2 invSize = 1.0 / max(vec2(1.0), uCanvasSize);
    float px = 1.0 / max(1.0, uDpr);
    float aa = 0.65 * px;

    vec2 trackHalf = uTrackRect.zw + (uMode > 0.5 ? vec2(0.0, 0.0) : vec2(2.2, 1.0)) * uTrigger;
    float trackR = min(trackHalf.y, uTrackRadius);
    vec2 trackRel = p - uTrackRect.xy;
    float dTrack = sdRoundBox(trackRel, trackHalf, trackR);
    float trackMask = 1.0 - smoothstep(-aa, aa, dTrack);
    float trackInward = max(0.0, -dTrack);
    vec2 trackGrad = sdRoundBoxGrad(trackRel, trackHalf, trackR);

    vec3 trackCol = uTrackColor.rgb;
    if (uMode < 0.5) {
      vec3 activeLift = uDark > 0.5 ? vec3(0.18, 0.195, 0.24) : vec3(0.985, 0.988, 0.996);
      trackCol = mix(trackCol, activeLift, 0.48 * uTrigger);
      vec2 trackKeyDir = normalize(vec2(-0.74, -0.67));
      float trackSpec = keyFillHighlight(trackInward, trackGrad, max(0.85, 2.6 * px), trackKeyDir, 0.48, 2.0);
      trackCol = applySpecularBias(trackCol, trackSpec, uDark > 0.5 ? 0.70 : 0.35);
      trackCol = clamp(trackCol + vec3(trackSpec * (uDark > 0.5 ? 0.12 : 0.10)), 0.0, 1.0);
      float trackEdge = 1.0 - smoothstep(0.0, 1.35 * px, abs(dTrack));
      vec3 trackEdgeCol = uDark > 0.5 ? vec3(0.74, 0.78, 0.88) : vec3(0.28, 0.30, 0.36);
      trackCol = mix(trackCol, trackEdgeCol, trackEdge * (uDark > 0.5 ? 0.14 : 0.055));
      vec4 baseContent = texture2D(uContentTex, clamp(baseUV, 0.002, 0.998));
      trackCol = mix(trackCol, baseContent.rgb, baseContent.a);
    }

    float trackAlpha = trackMask * uTrackColor.a;

    // Asymmetric viscoelastic droplet SDF warp.
    vec2 dropRel = p - uThumbRect.xy;
    float xSigned = clamp(dropRel.x / max(1.0, uThumbRect.z), -1.0, 1.0);
    float xNorm = abs(xSigned);
    float trailTaper = -xSigned * uFlowSkew * (uMode > 0.5 ? 1.6 : 2.2);
    float waistPinch = (1.0 - xNorm * xNorm) * max(0.0, uDeform) * (uMode > 0.5 ? 1.2 : 1.8);
    float squashPuff = (1.0 - xNorm * xNorm) * max(0.0, -uDeform) * 1.4;
    vec2 thumbHalf = vec2(
      uThumbRect.z,
      max(7.0, uThumbRect.w + trailTaper - waistPinch + squashPuff)
    );
    float thumbR = min(thumbHalf.y, uThumbRadius);
    float dThumb = sdRoundBox(dropRel, thumbHalf, thumbR);
    float thumbMask = 1.0 - smoothstep(-aa, aa, dThumb);
    float thumbInward = max(0.0, -dThumb);

    float shadowSpread = uMode > 0.5 ? mix(3.8, 4.2, uTrigger) : mix(4.5, 8.5, uTrigger);
    vec2 shadowShrink = uMode > 0.5 ? vec2(2.2, 1.2) : vec2(0.8, 0.4);
    float dThumbShadow = sdRoundBox(
      dropRel - vec2(0.0, uMode > 0.5 ? mix(1.2, 1.8, uTrigger) : mix(1.4, 2.4, uTrigger)),
      max(vec2(1.5), thumbHalf - shadowShrink),
      max(1.0, thumbR - 1.2)
    );
    float shadowFalloff = smoothstep(shadowSpread, 0.0, dThumbShadow);
    float shadowGain = uMode > 0.5
      ? mix(uDark > 0.5 ? 0.18 : 0.055, uDark > 0.5 ? 0.10 : 0.016, uTrigger)
      : mix(uDark > 0.5 ? 0.24 : 0.075, uDark > 0.5 ? 0.30 : 0.065, uTrigger);
    float thumbShadowAlpha = shadowFalloff * shadowFalloff * shadowGain;
    vec3 shadowBase = uDark > 0.5 ? vec3(0.0, 0.0, 0.02) : vec3(0.05, 0.07, 0.14);

    if (thumbMask <= 0.001 && trackAlpha <= 0.001 && thumbShadowAlpha <= 0.001) {
      discard;
    }

    vec2 thumbGrad = sdRoundBoxGrad(dropRel, thumbHalf, thumbR);
    vec2 thumbPerp = vec2(-thumbGrad.y, thumbGrad.x);
    float thumbSideWeight = pow(abs(thumbGrad.x), 1.4);

    // Resting pill appearance (plump white glass pill on SegToggle and Switch).
    vec3 restCol = uDark > 0.5 ? vec3(0.32, 0.35, 0.44) : vec3(0.992, 0.994, 0.998);
    if (uMode > 0.5) {
      restCol = vec3(0.992, 0.994, 0.998);
    } else {
      vec4 restGlyph = texture2D(uContentTex, clamp(baseUV, 0.002, 0.998));
      restCol = mix(restCol, restGlyph.rgb, restGlyph.a);
    }
    vec2 restKeyDir = normalize(vec2(-0.74, -0.67));
    float restSpec = keyFillHighlight(thumbInward, thumbGrad, max(0.9, 2.8 * px), restKeyDir, 0.42, 1.9);
    restCol = applySpecularBias(restCol, restSpec, uDark > 0.5 ? 0.72 : 0.42);
    restCol = clamp(restCol + vec3(restSpec * (uDark > 0.5 ? 0.18 : 0.14)), 0.0, 1.0);
    float restEdge = 1.0 - smoothstep(0.0, 1.35 * px, abs(dThumb));
    restCol = mix(restCol, uDark > 0.5 ? vec3(0.75, 0.80, 0.92) : vec3(0.30, 0.32, 0.38), restEdge * (uDark > 0.5 ? 0.18 : 0.085));

    // Lifted Clear Liquid Glass lens (uTrigger -> 1):
    // - SegToggle (uMode < 0.5): outward backdrop refraction + inward convex text refraction + spectral dispersion.
    // - Switch (uMode > 0.5): iOS 26 overhanging crystal dome — slight radial interior lens compression
    //   exposing clean white margins above/below/past the track, strong inward bezel refraction pulling
    //   the live track along the curved top/bottom rims, and optical vibrancy/saturation boost.
    vec3 lensCol;
    if (uMode < 0.5) {
      float bevelH = min(thumbHalf.y * 0.58, 12.5);
      float bgAmt = 7.5 * uTrigger;
      vec2 bgCentreUV = baseUV + thumbGrad * glassProfile(thumbInward, bgAmt, bevelH) * invSize;
      float bgAberr = glassProfile(thumbInward, 3.2 * uTrigger, bevelH * 0.85);
      vec3 lensBg = sampleSpectralTrack(bgCentreUV, thumbGrad * bgAberr * invSize, trackHalf, trackR);

      float outerBlend = smoothstep(-1.5, -0.1, dThumb) * 0.18 * uTrigger;
      if (outerBlend > 0.002) {
        vec2 outerUV = baseUV - thumbGrad * glassProfile(thumbInward, 5.5 * uTrigger, 3.0) * invSize;
        lensBg = mix(lensBg, sampleTrackSurface(outerUV, trackHalf, trackR), outerBlend);
      }

      float fgShift = glassProfile(thumbInward, 9.5 * uTrigger, min(thumbHalf.y * 0.60, 13.5));
      vec2 fgCentreUV = baseUV - thumbGrad * fgShift * invSize;
      float fgAberr = glassProfile(thumbInward, 3.6 * uTrigger, 9.5);
      float fgBlur = glassProfile(thumbInward, 1.3 * uTrigger, 10.0);
      lensCol = compositeSpectralContent(lensBg, fgCentreUV, thumbGrad * fgAberr * invSize, thumbPerp * fgBlur * invSize);
      lensCol = mix(lensCol, uDark > 0.5 ? vec3(0.24, 0.27, 0.34) : vec3(0.995, 0.997, 1.0), 0.24 * uTrigger);
    } else {
      float swBevelH = min(thumbHalf.y * 0.30, 5.0);
      // Slight interior radial magnification offset makes the track slim cleanly inside the center
      // of the overhanging dome while exposing crisp margins above/below/past the track ends;
      // narrow steep bevel pulls only a razor-thin meniscus along the top/bottom left rim.
      float centerWeight = smoothstep(0.0, swBevelH * 0.85, thumbInward);
      vec2 interiorZoom = vec2(dropRel.x * 0.08, dropRel.y * 0.24) * centerWeight * uTrigger;
      vec2 rawRimPull = -thumbGrad * glassProfile(thumbInward, 9.2 * uTrigger, swBevelH);
      vec2 rimPull = vec2(rawRimPull.x * 0.34, rawRimPull.y * 0.96);
      vec2 swCentreUV = baseUV + (interiorZoom + rimPull) * invSize;
      float swAberr = glassProfile(thumbInward, 0.32 * uTrigger, swBevelH * 0.85);
      lensCol = sampleSpectralTrack(swCentreUV, thumbGrad * swAberr * invSize, trackHalf, trackR);

      // Refined vibrancy & saturation boost for the track color seen through the active liquid glass dome.
      float luma = dot(lensCol, vec3(0.299, 0.587, 0.114));
      float satBoost = 1.0 + 0.10 * uTrigger;
      lensCol = clamp(mix(vec3(luma), lensCol, satBoost), 0.0, 1.0);
      lensCol = clamp(lensCol * (1.0 + 0.03 * uTrigger) + vec3(0.008 * uTrigger), 0.0, 1.0);

      // Subtle glossy meniscus highlight near inner rim without washing out the vibrant track color.
      float rimFresnel = (1.0 - smoothstep(0.0, 4.2, thumbInward)) * (uDark > 0.5 ? 0.16 : 0.09) * uTrigger;
      lensCol = mix(lensCol, vec3(1.0), rimFresnel);
    }

    // Physical curved meniscus rim thickness shading + diagonal Key/Fill specular arcs.
    float wallRamp = smoothstep(uMode > 0.5 ? -3.4 : -4.8, -0.2, dThumb);
    lensCol *= 1.0 - wallRamp * wallRamp * (uDark > 0.5 ? 0.16 : (uMode > 0.5 ? 0.065 : 0.08)) * uTrigger;

    float velTilt = clamp(uVelocity * 0.00025, -0.18, 0.18);
    vec2 dropKeyDir = normalize(vec2(-0.74 + velTilt, -0.67));
    float dropKeyFill = keyFillHighlight(thumbInward, thumbGrad, max(0.95, 2.9 * px), dropKeyDir, 0.38, 1.8) * uTrigger;
    lensCol = applySpecularBias(lensCol, dropKeyFill, uDark > 0.5 ? 0.95 : 0.65);
    lensCol = clamp(lensCol + vec3(dropKeyFill * (uDark > 0.5 ? 0.42 : (uMode > 0.5 ? 0.26 : 0.38))), 0.0, 1.0);

    float dropEdge = (1.0 - smoothstep(0.0, 1.35 * px, abs(dThumb))) * uTrigger;
    vec3 dropEdgeCol = uDark > 0.5 ? vec3(0.80, 0.85, 0.96) : vec3(0.24, 0.27, 0.34);
    lensCol = mix(lensCol, dropEdgeCol, dropEdge * mix(uMode > 0.5 ? 0.20 : 0.16, uMode > 0.5 ? 0.30 : 0.28, thumbSideWeight));

    float lensBlend = smoothstep(0.04, 0.28, uTrigger);
    vec3 finalThumbCol = mix(restCol, lensCol, lensBlend);
    float thumbAlpha = thumbMask * mix(0.985, 0.992, lensBlend);

    vec4 outPremul = vec4(trackCol * trackAlpha, trackAlpha);
    if (thumbShadowAlpha > 0.001) {
      outPremul = overPremul(vec4(shadowBase * thumbShadowAlpha, thumbShadowAlpha), outPremul);
    }
    if (thumbAlpha > 0.001) {
      outPremul = overPremul(vec4(finalThumbCol * thumbAlpha, thumbAlpha), outPremul);
    }

    if (outPremul.a <= 0.001) discard;
    gl_FragColor = outPremul;
  }
`;

export interface LiquidControlFrame {
  mode: 'segmented' | 'switch';
  canvasW: number;
  canvasH: number;
  dpr: number;
  isDark: boolean;
  trackCx: number;
  trackCy: number;
  trackHalfW: number;
  trackHalfH: number;
  trackRadius: number;
  thumbCx: number;
  thumbCy: number;
  thumbHalfW: number;
  thumbHalfH: number;
  thumbRadius: number;
  trigger: number;
  deform: number;
  flowSkew: number;
  velocityX: number;
  trackColor: [number, number, number, number];
  pageColor: [number, number, number];
  contentCanvas?: HTMLCanvasElement | null;
}

const UNIFORM_KEYS = [
  'uResolution',
  'uCanvasSize',
  'uDpr',
  'uDark',
  'uMode',
  'uTrackRect',
  'uThumbRect',
  'uTrackRadius',
  'uThumbRadius',
  'uTrigger',
  'uDeform',
  'uFlowSkew',
  'uVelocity',
  'uTrackColor',
  'uPageColor',
  'uContentTex',
] as const;

type ControlUniform = (typeof UNIFORM_KEYS)[number];

class SharedLiquidGlassHost {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly contentTex: WebGLTexture;
  private readonly uniforms: Record<ControlUniform, WebGLUniformLocation | null>;
  private readonly blankPixel = new Uint8Array([0, 0, 0, 0]);

  private constructor(canvas: HTMLCanvasElement, gl: WebGLRenderingContext, program: WebGLProgram) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = program;

    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const map = {} as Record<ControlUniform, WebGLUniformLocation | null>;
    for (const k of UNIFORM_KEYS) {
      map[k] = gl.getUniformLocation(program, k);
    }
    this.uniforms = map;
    this.contentTex = createConfiguredTexture(gl);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.contentTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.blankPixel);
  }

  public static tryCreate(): SharedLiquidGlassHost | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    const attrs: WebGLContextAttributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    };
    let gl: WebGLRenderingContext | null;
    try {
      gl =
        (canvas.getContext('webgl2', attrs) as WebGLRenderingContext | null) ||
        canvas.getContext('webgl', attrs);
    } catch {
      gl = null;
    }
    if (!gl || gl.isContextLost()) return null;
    try {
      const program = createLiquidProgram(gl, VERTEX_SHADER_SOURCE, CONTROL_GLASS_FRAGMENT_SHADER);
      return new SharedLiquidGlassHost(canvas, gl, program);
    } catch {
      return null;
    }
  }

  public isAvailable(): boolean {
    return !this.gl.isContextLost();
  }

  public renderTo(target: HTMLCanvasElement, frame: LiquidControlFrame): boolean {
    const gl = this.gl;
    if (gl.isContextLost()) return false;

    const pixelW = Math.max(1, Math.round(frame.canvasW * frame.dpr));
    const pixelH = Math.max(1, Math.round(frame.canvasH * frame.dpr));

    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }
    if (target.width !== pixelW || target.height !== pixelH) {
      target.width = pixelW;
      target.height = pixelH;
    }

    gl.viewport(0, 0, pixelW, pixelH);
    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.contentTex);
    if (frame.contentCanvas && frame.contentCanvas.width > 0 && frame.contentCanvas.height > 0) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame.contentCanvas);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.blankPixel);
    }

    gl.uniform2f(this.uniforms.uResolution, pixelW, pixelH);
    gl.uniform2f(this.uniforms.uCanvasSize, frame.canvasW, frame.canvasH);
    gl.uniform1f(this.uniforms.uDpr, frame.dpr);
    gl.uniform1f(this.uniforms.uDark, frame.isDark ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.uMode, frame.mode === 'switch' ? 1.0 : 0.0);

    gl.uniform4f(
      this.uniforms.uTrackRect,
      frame.trackCx,
      frame.trackCy,
      frame.trackHalfW,
      frame.trackHalfH
    );
    gl.uniform4f(
      this.uniforms.uThumbRect,
      frame.thumbCx,
      frame.thumbCy,
      frame.thumbHalfW,
      frame.thumbHalfH
    );
    gl.uniform1f(this.uniforms.uTrackRadius, frame.trackRadius);
    gl.uniform1f(this.uniforms.uThumbRadius, frame.thumbRadius);
    gl.uniform1f(this.uniforms.uTrigger, frame.trigger);
    gl.uniform1f(this.uniforms.uDeform, frame.deform);
    gl.uniform1f(this.uniforms.uFlowSkew, frame.flowSkew);
    gl.uniform1f(this.uniforms.uVelocity, frame.velocityX);
    gl.uniform4f(
      this.uniforms.uTrackColor,
      frame.trackColor[0],
      frame.trackColor[1],
      frame.trackColor[2],
      frame.trackColor[3]
    );
    gl.uniform3f(
      this.uniforms.uPageColor,
      frame.pageColor[0],
      frame.pageColor[1],
      frame.pageColor[2]
    );
    gl.uniform1i(this.uniforms.uContentTex, 0);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const ctx2d = target.getContext('2d');
    if (!ctx2d) return false;
    ctx2d.clearRect(0, 0, pixelW, pixelH);
    ctx2d.drawImage(this.canvas, 0, 0, pixelW, pixelH);
    return true;
  }
}

let cachedHost: SharedLiquidGlassHost | null | undefined;

export function getSharedLiquidGlassHost(): SharedLiquidGlassHost | null {
  if (cachedHost && !cachedHost.isAvailable()) {
    cachedHost = undefined;
  }
  if (cachedHost === undefined) {
    cachedHost = SharedLiquidGlassHost.tryCreate();
  }
  return cachedHost;
}
