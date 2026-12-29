export const VERTEX_SHADER_SOURCE = `
  attribute vec2 aPos;
  void main() {
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

export const LIQUID_GLASS_PRECISION_GLSL = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
`;

export const LIQUID_GLASS_SDF_MATH_GLSL = `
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
`;

export const SEPARABLE_BLUR_FRAGMENT_SHADER_SOURCE = `
  ${LIQUID_GLASS_PRECISION_GLSL}

  uniform sampler2D uSourceTex;
  uniform vec2 uResolution;
  uniform vec2 uDirection;
  uniform vec2 uSourceUvTransform;

  void main() {
    vec2 uv = gl_FragCoord.xy / max(vec2(1.0), uResolution);
    vec2 baseUV = vec2(uv.x, uv.y * uSourceUvTransform.x + uSourceUvTransform.y);
    vec2 stepUV = (uDirection / max(vec2(1.0), uResolution)) * vec2(1.0, uSourceUvTransform.x);

    vec4 sum = texture2D(uSourceTex, clamp(baseUV, 0.002, 0.998)) * 0.227027;
    sum += texture2D(uSourceTex, clamp(baseUV + stepUV * 1.384615, 0.002, 0.998)) * 0.316216;
    sum += texture2D(uSourceTex, clamp(baseUV - stepUV * 1.384615, 0.002, 0.998)) * 0.316216;
    sum += texture2D(uSourceTex, clamp(baseUV + stepUV * 3.230769, 0.002, 0.998)) * 0.070270;
    sum += texture2D(uSourceTex, clamp(baseUV - stepUV * 3.230769, 0.002, 0.998)) * 0.070270;
    gl_FragColor = sum;
  }
`;

// Multi-level Liquid Glass optical pipeline:
// - 3-level continuous LOD blur pyramid (sharp / midBlur / wideBlur) with blur_fill (darken/lighten)
//   so resting TabBar shows a cool smoky-gray frosted veil that illuminates cleanly to white on press.
// - Hydrodynamic teardrop/waist-pinch SDF deformation driven by uDeform & uFlowSkew.
// - Inward-anchored foreground glassProfile refraction with tight box-filtered spectral dispersion
//   and razor-sharp angular Key/Fill specular highlights (no wide flat white edge band).
export const FRAGMENT_SHADER_SOURCE = `
  ${LIQUID_GLASS_PRECISION_GLSL}

  uniform vec2 uResolution;
  uniform vec2 uCanvasSize;
  uniform float uDpr;
  uniform float uDark;

  uniform vec4 uDockRect;
  uniform vec4 uDropletRect;
  uniform float uDockRadius;
  uniform float uDropletRadius;
  uniform float uTrigger;
  uniform float uDockGlow;
  uniform float uDockExpand;
  uniform float uDeform;
  uniform float uFlowSkew;
  uniform float uVelocity;
  uniform float uBackdropLuma;
  uniform float uDockShiftX;
  uniform vec2 uBackdropUvTransform;
  uniform vec2 uBlurUvTransform;

  uniform float uRefraction;
  uniform float uDispersion;
  uniform float uRimStrength;

  uniform sampler2D uInactiveTex;
  uniform sampler2D uActiveTex;
  uniform sampler2D uBackdropTex;
  uniform sampler2D uMidBlurTex;
  uniform sampler2D uWideBlurTex;

  ${LIQUID_GLASS_SDF_MATH_GLSL}

  vec2 mapBackdropUV(vec2 uv) {
    vec2 c = clamp(uv, 0.002, 0.998);
    return vec2(c.x, clamp(c.y * uBackdropUvTransform.x + uBackdropUvTransform.y, 0.002, 0.998));
  }

  vec2 mapBlurUV(vec2 uv) {
    vec2 c = clamp(uv, 0.002, 0.998);
    return vec2(c.x, clamp(c.y * uBlurUvTransform.x + uBlurUvTransform.y, 0.002, 0.998));
  }

  float dockGlassProfile(float depth, float amount, float height) {
    // Small positive bias removes the infinite slope at depth = 0 so outer rim pixels never fold.
    float s = clamp((depth + 0.65) / max(height + 0.65, 0.001), 0.0, 1.0);
    return amount * (1.0 - sqrt(max(0.0, (2.0 - s) * s)));
  }

  vec3 sampleLodBackdrop(vec2 uv, float lod) {
    vec2 sharpUV = mapBackdropUV(uv);
    vec2 blurUV = mapBlurUV(uv);
    if (lod <= 1.0) {
      return mix(texture2D(uBackdropTex, sharpUV).rgb, texture2D(uMidBlurTex, blurUV).rgb, clamp(lod, 0.0, 1.0));
    }
    return mix(texture2D(uMidBlurTex, blurUV).rgb, texture2D(uWideBlurTex, blurUV).rgb, clamp(lod - 1.0, 0.0, 1.0));
  }

  vec3 sampleDockSpectral(vec2 centreUV, vec2 aberrOffsetUV, float lod) {
    if (dot(aberrOffsetUV, aberrOffsetUV) < 1e-7) {
      return sampleLodBackdrop(centreUV, lod);
    }
    vec3 s0 = sampleLodBackdrop(centreUV + aberrOffsetUV, lod);
    vec3 s1 = sampleLodBackdrop(centreUV + aberrOffsetUV * 0.5, lod);
    vec3 s2 = sampleLodBackdrop(centreUV, lod);
    vec3 s3 = sampleLodBackdrop(centreUV - aberrOffsetUV * 0.5, lod);
    vec3 s4 = sampleLodBackdrop(centreUV - aberrOffsetUV, lod);

    float r = s0.r * 0.60 + s1.r * 0.40;
    float g = s1.g * 0.25 + s2.g * 0.50 + s3.g * 0.25;
    float b = s3.b * 0.40 + s4.b * 0.60;
    return vec3(r, g, b);
  }

  vec3 applyPrismaticRim(
    vec3 col,
    float inward,
    vec2 grad,
    float sideWeight,
    vec2 keyDir,
    float strength
  ) {
    float prismBand = smoothstep(0.0, 1.8, inward) * (1.0 - smoothstep(2.2, 8.8, inward));
    float prismAlign = dot(grad, keyDir);
    float prismMask = prismBand * (0.30 + 0.70 * sideWeight) * (0.45 + 0.55 * abs(prismAlign));
    vec3 warmPrism = vec3(1.00, 0.78, 0.56);
    vec3 coolPrism = vec3(0.56, 0.84, 1.00);
    vec3 prismTint = mix(coolPrism, warmPrism, smoothstep(-0.65, 0.65, prismAlign));
    return mix(col, prismTint, prismMask * strength);
  }

  float sampleGpuLuma() {
    // 6-tap spatial average prevents a single contrasting card crossing the center from flashing the whole dock.
    vec3 avg = (
      texture2D(uWideBlurTex, mapBlurUV(vec2(0.20, 0.35))).rgb +
      texture2D(uWideBlurTex, mapBlurUV(vec2(0.50, 0.35))).rgb +
      texture2D(uWideBlurTex, mapBlurUV(vec2(0.80, 0.35))).rgb +
      texture2D(uWideBlurTex, mapBlurUV(vec2(0.20, 0.65))).rgb +
      texture2D(uWideBlurTex, mapBlurUV(vec2(0.50, 0.65))).rgb +
      texture2D(uWideBlurTex, mapBlurUV(vec2(0.80, 0.65))).rgb
    ) * (1.0 / 6.0);
    float l = dot(avg, vec3(0.2126, 0.7152, 0.0722));
    return mix(uBackdropLuma, l, 0.50);
  }

  vec3 boostSaturation(vec3 col, float sat) {
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    return clamp(mix(vec3(l), col, sat), 0.0, 1.0);
  }

  vec3 shadeDockGlass(vec3 faceCol, vec3 wideFill, float gpuLuma, float lensClear) {
    float glowEase = uDockGlow * uDockGlow * (3.0 - 2.0 * uDockGlow);
    vec3 boosted = boostSaturation(faceCol, uDark > 0.5 ? 1.38 : 1.24);
    vec3 fillBoosted = boostSaturation(wideFill, uDark > 0.5 ? 1.28 : 1.16);
    float clarityScale = mix(1.0, 0.62, lensClear);

    if (uDark > 0.5) {
      float darkenOp = mix(0.24, 0.08, glowEase);
      float lightenOp = mix(0.06, 0.22, glowEase);
      vec3 combined = lightenOp * max(boosted, fillBoosted)
        + darkenOp * min(boosted, fillBoosted)
        + (1.0 - darkenOp - lightenOp) * boosted;
      vec3 restTint = vec3(0.085, 0.090, 0.118);
      vec3 activeTint = vec3(0.195, 0.210, 0.255);
      float tintMix = mix(mix(0.40, 0.48, gpuLuma), mix(0.32, 0.40, gpuLuma), glowEase) * clarityScale;
      return clamp(mix(combined, mix(restTint, activeTint, glowEase), tintMix), 0.0, 1.0);
    }

    float darkenOp = mix(0.22, 0.05, glowEase);
    float lightenOp = mix(0.10, 0.34, glowEase);
    vec3 combined = lightenOp * max(boosted, fillBoosted)
      + darkenOp * min(boosted, fillBoosted)
      + (1.0 - darkenOp - lightenOp) * boosted;

    vec3 restVeil = vec3(0.905, 0.912, 0.928);
    vec3 activeGlow = vec3(0.996, 0.998, 1.0);
    float tintMix = mix(mix(0.46, 0.38, gpuLuma), mix(0.60, 0.52, gpuLuma), glowEase) * clarityScale;
    vec3 col = mix(combined, mix(restVeil, activeGlow, glowEase), tintMix);
    return clamp(col + vec3(0.010) * glowEase, 0.0, 1.0);
  }

  vec3 sampleBackdropUnderLens(vec2 uv, vec2 dockHalfSize, float dockR, float gpuLuma) {
    vec2 clampedUV = clamp(uv, 0.002, 0.998);
    vec2 pSample = clampedUV * uCanvasSize;

    float dDockSample = sdRoundBox(pSample - uDockRect.xy, dockHalfSize, dockR);
    float insideDock = 1.0 - smoothstep(-0.5, 0.5, dDockSample);

    vec3 pageCol = texture2D(uBackdropTex, mapBackdropUV(clampedUV)).rgb;
    float lod = mix(0.45, 1.75, smoothstep(0.0, 11.0, max(0.0, -dDockSample)));
    vec3 dockBackCol = sampleLodBackdrop(clampedUV, lod);
    vec3 wideFill = texture2D(uWideBlurTex, mapBlurUV(clampedUV)).rgb;
    vec3 dockSurface = shadeDockGlass(dockBackCol, wideFill, gpuLuma, 1.0);

    float dockEdgeLine = 1.0 - smoothstep(0.12, 0.95, abs(dDockSample));
    vec3 dockEdgeCol = uDark > 0.5 ? vec3(0.70, 0.74, 0.85) : vec3(0.46, 0.48, 0.54);
    vec3 baseSurface = mix(pageCol, dockSurface, insideDock);
    return mix(baseSurface, dockEdgeCol, dockEdgeLine * (uDark > 0.5 ? 0.14 : 0.07));
  }

  vec3 sampleSpectralBackdrop(
    vec2 centreUV,
    vec2 aberrOffsetUV,
    vec2 dockHalfSize,
    float dockR,
    float gpuLuma
  ) {
    // Fast-path flat interior where dispersion is negligible (1 lookup instead of 5).
    if (dot(aberrOffsetUV, aberrOffsetUV) < 1e-7) {
      return sampleBackdropUnderLens(centreUV, dockHalfSize, dockR, gpuLuma);
    }
    vec3 s0 = sampleBackdropUnderLens(centreUV + aberrOffsetUV, dockHalfSize, dockR, gpuLuma);
    vec3 s1 = sampleBackdropUnderLens(centreUV + aberrOffsetUV * 0.5, dockHalfSize, dockR, gpuLuma);
    vec3 s2 = sampleBackdropUnderLens(centreUV, dockHalfSize, dockR, gpuLuma);
    vec3 s3 = sampleBackdropUnderLens(centreUV - aberrOffsetUV * 0.5, dockHalfSize, dockR, gpuLuma);
    vec3 s4 = sampleBackdropUnderLens(centreUV - aberrOffsetUV, dockHalfSize, dockR, gpuLuma);

    float r = (s0.r * 0.60 + s1.r * 0.40);
    float g = (s1.g * 0.25 + s2.g * 0.50 + s3.g * 0.25);
    float b = (s3.b * 0.40 + s4.b * 0.60);
    return vec3(r, g, b);
  }

  vec4 sampleSoftGlyphTap(vec2 uv, vec2 perpBlurUV) {
    if (dot(perpBlurUV, perpBlurUV) < 1e-7) {
      return texture2D(uActiveTex, clamp(uv, 0.002, 0.998));
    }
    vec4 a = texture2D(uActiveTex, clamp(uv + perpBlurUV, 0.002, 0.998));
    vec4 b = texture2D(uActiveTex, clamp(uv - perpBlurUV, 0.002, 0.998));
    return (a + b) * 0.5;
  }

  // Tight box-filtered 5-tap spectral dispersion confined to the steep curved meniscus wall,
  // with a 1-tap fast path across the flat droplet center for 90/120fps mobile throughput.
  vec3 compositeSpectralGlyph(
    vec3 bgCol,
    vec2 centreUV,
    vec2 aberrOffsetUV,
    vec2 blurPerpUV,
    vec2 glyphShiftUV
  ) {
    vec2 baseG = centreUV + glyphShiftUV;
    if (dot(aberrOffsetUV, aberrOffsetUV) < 1e-7 && dot(blurPerpUV, blurPerpUV) < 1e-7) {
      vec4 t = texture2D(uActiveTex, clamp(baseG, 0.002, 0.998));
      return mix(bgCol, t.rgb, t.a);
    }
    vec4 t0 = sampleSoftGlyphTap(baseG + aberrOffsetUV, blurPerpUV * 0.85);
    vec4 t1 = sampleSoftGlyphTap(baseG + aberrOffsetUV * 0.5, blurPerpUV * 0.55);
    vec4 t2 = sampleSoftGlyphTap(baseG, blurPerpUV * 0.25);
    vec4 t3 = sampleSoftGlyphTap(baseG - aberrOffsetUV * 0.5, blurPerpUV * 0.55);
    vec4 t4 = sampleSoftGlyphTap(baseG - aberrOffsetUV, blurPerpUV * 0.85);

    float rA = t0.a * 0.60 + t1.a * 0.40;
    float gA = t1.a * 0.25 + t2.a * 0.50 + t3.a * 0.25;
    float bA = t3.a * 0.40 + t4.a * 0.60;

    float rC = t0.r * t0.a * 0.60 + t1.r * t1.a * 0.40;
    float gC = t1.g * t1.a * 0.25 + t2.g * t2.a * 0.50 + t3.g * t3.a * 0.25;
    float bC = t3.b * t3.a * 0.40 + t4.b * t4.a * 0.60;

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
    vec2 glyphShiftUV = vec2(-uDockShiftX * invSize.x, 0.0);
    float refScale = uRefraction / 1.48;
    float dispScale = uDispersion / 1.25;
    float px = 1.0 / max(1.0, uDpr);
    float aa = 0.65 * px;

    vec2 dockHalfSize = uDockRect.zw + vec2(4.5, 2.0) * uDockExpand;
    float dockR = min(dockHalfSize.y, uDockRadius + 1.2 * max(0.0, uDockExpand));
    vec2 dockRel = p - uDockRect.xy;
    float dDock = sdRoundBox(dockRel, dockHalfSize, dockR);
    float dockMask = 1.0 - smoothstep(-aa, aa, dDock);
    float dockInward = max(0.0, -dDock);

    // Soft downward-only floating shadow (no dark halo hugging top/side edges).
    float dDockAmbient = sdRoundBox(
      dockRel - vec2(0.0, 3.2),
      max(vec2(2.0), dockHalfSize - vec2(2.0, 1.4)),
      max(1.0, dockR - 1.4)
    );
    float dockShadowAlpha = smoothstep(10.5, 0.0, dDockAmbient) * (uDark > 0.5 ? 0.18 : 0.024);
    vec3 shadowBase = uDark > 0.5 ? vec3(0.0, 0.0, 0.02) : vec3(0.05, 0.07, 0.14);

    // Asymmetric hydrodynamic teardrop & waist-pinch SDF warp during motion / impact squash.
    vec2 dropRel = p - uDropletRect.xy;
    float xSigned = clamp(dropRel.x / max(1.0, uDropletRect.z), -1.0, 1.0);
    float xNorm = abs(xSigned);
    float camber = (1.0 - xNorm * xNorm) * 0.60 * uTrigger;
    vec2 pDropWarp = p;
    pDropWarp.y -= sign(dropRel.y) * camber;

    float trailTaper = -xSigned * uFlowSkew * 2.6;
    float waistPinch = (1.0 - xNorm * xNorm) * max(0.0, uDeform) * 2.1;
    float squashPuff = (1.0 - xNorm * xNorm) * max(0.0, -uDeform) * 1.9;
    vec2 dropHalfWarp = vec2(
      uDropletRect.z,
      max(12.0, uDropletRect.w + trailTaper - waistPinch + squashPuff)
    );

    vec2 dropRelW = pDropWarp - uDropletRect.xy;
    float dropR = min(dropHalfWarp.y, uDropletRadius);
    float dDrop = sdRoundBox(dropRelW, dropHalfWarp, dropR);
    float dropMask = 1.0 - smoothstep(-aa, aa, dDrop);
    float dropInward = max(0.0, -dDrop);

    float dDropShadow = sdRoundBox(
      dropRelW - vec2(0.0, 3.0 * uTrigger),
      max(vec2(2.0), dropHalfWarp - vec2(1.4, 0.8)),
      max(1.0, dropR - 1.2)
    );
    float dropShadowAlpha = smoothstep(10.5, 0.0, dDropShadow) * (uDark > 0.5 ? 0.22 : 0.036) * uTrigger;

    // Early discard skips ~45% transparent padding pixels before any texture fetches.
    float dockFinalAlpha = dockMask * (uDark > 0.5 ? 0.96 : 0.975);
    if (dropMask <= 0.001 && dockFinalAlpha <= 0.001 && dockShadowAlpha <= 0.001 && dropShadowAlpha <= 0.001) {
      discard;
    }

    float lensBlend = smoothstep(0.04, 0.24, uTrigger);
    float gpuLuma = (dockFinalAlpha > 0.001 || dropMask > 0.001) ? sampleGpuLuma() : uBackdropLuma;
    vec2 dockGlyphUV = clamp(baseUV - (dockRel * invSize) * (0.022 * uDockExpand) + glyphShiftUV, 0.002, 0.998);

    vec3 dockGlassCol = vec3(0.0);
    vec3 dockFinalCol = vec3(0.0);
    if (dockFinalAlpha > 0.001 || (dropMask > 0.001 && lensBlend < 0.999)) {
      vec2 dockGrad = sdRoundBoxGrad(dockRel, dockHalfSize, dockR);
      float dockSideWeight = pow(abs(dockGrad.x), 1.6);

      float dockShift = dockGlassProfile(dockInward, 10.5 * refScale, 15.0);
      float dockDispEnv = pow(1.0 - clamp(dockInward / 11.5, 0.0, 1.0), 1.85);
      float dockAberr = dockDispEnv * 4.4 * dispScale;
      vec2 dockConvexUV = -(dockRel * invSize) * 0.012;
      vec2 dockCenterUV = clamp(baseUV + dockGrad * dockShift * invSize + dockConvexUV, 0.002, 0.998);

      float dockLod = mix(0.50, 1.95, smoothstep(0.0, 12.0, dockInward));
      vec3 dockBackCol = sampleDockSpectral(dockCenterUV, dockGrad * dockAberr * invSize, dockLod);
      vec3 dockWideFill = texture2D(uWideBlurTex, mapBlurUV(dockCenterUV)).rgb;
      dockGlassCol = shadeDockGlass(dockBackCol, dockWideFill, gpuLuma, 0.0);

      vec2 dockKeyDir = normalize(vec2(-0.74, -0.67));
      dockGlassCol = applyPrismaticRim(
        dockGlassCol,
        dockInward,
        dockGrad,
        dockSideWeight,
        dockKeyDir,
        (uDark > 0.5 ? 0.16 : 0.11) * dispScale
      );

      float dockBevelDepth = (1.0 - smoothstep(0.0, 2.8, dockInward)) * (0.25 + 0.75 * dockSideWeight);
      dockGlassCol *= 1.0 - dockBevelDepth * (uDark > 0.5 ? 0.06 : 0.020);

      float dockSpecH = max(0.85, 2.8 * px);
      float dockKeyFill = keyFillHighlight(dockInward, dockGrad, dockSpecH, dockKeyDir, 0.50, 2.2);
      dockGlassCol = applySpecularBias(
        dockGlassCol,
        dockKeyFill * uRimStrength,
        uDark > 0.5 ? 0.85 : mix(0.42, 0.56, uDockGlow)
      );
      float dockSpecLift = dockKeyFill * uRimStrength * (uDark > 0.5 ? 0.16 : 0.14);
      dockGlassCol = clamp(dockGlassCol + vec3(dockSpecLift), 0.0, 1.0);

      float dockEdge = 1.0 - smoothstep(0.0, 1.15 * px, abs(dDock));
      vec3 dockEdgeCol = uDark > 0.5 ? vec3(0.76, 0.80, 0.90) : vec3(0.30, 0.32, 0.38);
      float dockEdgeAlpha = uDark > 0.5
        ? mix(0.08, 0.18, dockSideWeight)
        : mix(0.025, 0.085, dockSideWeight);
      dockGlassCol = mix(dockGlassCol, dockEdgeCol, dockEdge * dockEdgeAlpha);

      if (dockFinalAlpha > 0.001) {
        vec4 inactiveGlyph = texture2D(uInactiveTex, dockGlyphUV);
        dockFinalCol = mix(dockGlassCol, inactiveGlyph.rgb, inactiveGlyph.a);
      }
    }

    // Exact premultiplied Porter-Duff source-over compositing prevents dark AA edge fringing.
    vec4 outPremul = vec4(shadowBase * dockShadowAlpha, dockShadowAlpha);
    if (dockFinalAlpha > 0.001) {
      outPremul = overPremul(vec4(dockFinalCol * dockFinalAlpha, dockFinalAlpha), outPremul);
    }
    if (dropShadowAlpha > 0.001) {
      outPremul = overPremul(vec4(shadowBase * dropShadowAlpha, dropShadowAlpha), outPremul);
    }

    // Only evaluate droplet shading & spectral lens fetches inside the droplet mask.
    if (dropMask > 0.001) {
      vec3 finalDropCol;

      vec3 restPillCol = vec3(0.0);
      if (lensBlend < 0.999) {
        restPillCol = uDark > 0.5
          ? mix(dockGlassCol, vec3(0.95, 0.97, 1.0), 0.15)
          : mix(dockGlassCol, vec3(0.0, 0.0, 0.02), 0.072);
        vec4 activeGlyphRest = texture2D(uActiveTex, dockGlyphUV);
        restPillCol = mix(restPillCol, activeGlyphRest.rgb, activeGlyphRest.a);
      }

      if (lensBlend > 0.001) {
        vec2 dropGrad = sdRoundBoxGrad(dropRelW, dropHalfWarp, dropR);
        vec2 dropPerp = vec2(-dropGrad.y, dropGrad.x);
        float dropSideWeight = pow(abs(dropGrad.x), 1.4);

        // Layer 1 (Background/Dock under droplet): outward glassProfile preserves the protruding outer
        // backdrop cap and refracts the dock edge smoothly inward.
        float bgBevelH = min(dropHalfWarp.y * 0.58, 22.0);
        vec2 bgShiftPx = vec2(
          glassProfile(dropInward, 16.5 * refScale * uTrigger, bgBevelH),
          glassProfile(dropInward, 13.5 * refScale * uTrigger, bgBevelH)
        );
        vec2 bgCentreUV = baseUV + dropGrad * bgShiftPx * invSize;
        float bgAberr = glassProfile(dropInward, 4.4 * dispScale * uTrigger, 13.0);
        vec3 bgCol = sampleSpectralBackdrop(bgCentreUV, dropGrad * bgAberr * invSize, dockHalfSize, dockR, gpuLuma);

        // Subtle grazing crystal lip on outermost 1.6px only (never creates a wide flat white band).
        float outerBlend = smoothstep(-1.7, -0.1, dDrop) * 0.14 * uTrigger;
        if (outerBlend > 0.002) {
          float outerShiftPx = glassProfile(dropInward, 7.5 * refScale * uTrigger, 3.5);
          vec2 outerUV = baseUV - dropGrad * outerShiftPx * invSize;
          vec3 outerCol = sampleBackdropUnderLens(outerUV, dockHalfSize, dockR, gpuLuma);
          bgCol = mix(bgCol, outerCol, outerBlend);
        }

        // Layer 2 (Foreground glyphs): inward-anchored convex glass dome (zero artificial outward center push)
        // with radial inward bevel bending and tight box-filtered spectral dispersion on the steep curved rim.
        float fgBevelH = min(dropHalfWarp.y * 0.52, 17.5);
        float fgShiftPx = glassProfile(dropInward, 14.5 * refScale * uTrigger, fgBevelH);
        vec2 fgCentreUV = baseUV - dropGrad * fgShiftPx * invSize;
        float fgAberrAmp = glassProfile(dropInward, 4.2 * dispScale * uTrigger, 10.5);
        float fgBlurPx = glassProfile(dropInward, 1.8 * uTrigger, 11.5);
        vec3 lensCol = compositeSpectralGlyph(
          bgCol,
          fgCentreUV,
          dropGrad * fgAberrAmp * invSize,
          dropPerp * fgBlurPx * invSize,
          glyphShiftUV
        );

        // Physical glass meniscus edge-bleed darkening along curved outer wall provides contrast for specular arcs.
        float wallRamp = smoothstep(-5.8, -0.25, dDrop);
        float wallShade = wallRamp * wallRamp * (uDark > 0.5 ? 0.17 : 0.068) * uTrigger;
        lensCol *= 1.0 - wallShade;

        // Razor-sharp directional Key/Fill specular arcs on diagonal curved shoulders (no flat wide white stripe).
        float velTilt = clamp(uVelocity * 0.00022, -0.18, 0.18);
        vec2 dropKeyDir = normalize(vec2(-0.74 + velTilt, -0.67));
        lensCol = applyPrismaticRim(
          lensCol,
          dropInward,
          dropGrad,
          dropSideWeight,
          dropKeyDir,
          (uDark > 0.5 ? 0.18 : 0.12) * dispScale * uTrigger
        );
        float dropSpecH = max(0.95, 3.0 * px);
        float dropKeyFill = keyFillHighlight(dropInward, dropGrad, dropSpecH, dropKeyDir, 0.42, 1.9) * uTrigger;
        lensCol = applySpecularBias(lensCol, dropKeyFill * uRimStrength, uDark > 0.5 ? 0.95 : 0.65);
        vec3 gleamTint = uDark > 0.5 ? vec3(0.88, 0.94, 1.0) : vec3(1.0, 1.0, 1.0);
        lensCol = clamp(lensCol + gleamTint * dropKeyFill * (uDark > 0.5 ? 0.36 : 0.32) * uRimStrength, 0.0, 1.0);

        // True Retina 1.4-physical-pixel continuous 360-degree glass hairline.
        float dropEdge = (1.0 - smoothstep(0.0, 1.45 * px, abs(dDrop))) * uTrigger;
        vec3 dropEdgeCol = uDark > 0.5 ? vec3(0.76, 0.82, 0.94) : vec3(0.24, 0.26, 0.32);
        float dropEdgeAlpha = uDark > 0.5
          ? mix(0.20, 0.34, dropSideWeight)
          : mix(0.14, 0.24, dropSideWeight);
        lensCol = mix(lensCol, dropEdgeCol, dropEdge * dropEdgeAlpha);

        finalDropCol = mix(restPillCol, lensCol, lensBlend);
      } else {
        finalDropCol = restPillCol;
      }

      float dropAlpha = mix(uDark > 0.5 ? 0.955 : 0.975, 0.992, lensBlend);
      float dropLayerAlpha = dropMask * dropAlpha;
      outPremul = overPremul(vec4(finalDropCol * dropLayerAlpha, dropLayerAlpha), outPremul);
    }

    if (outPremul.a <= 0.001) discard;
    gl_FragColor = outPremul;
  }
`;

export function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to create WebGL shader');
  }
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown error';
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

export function createLiquidProgram(
  gl: WebGLRenderingContext,
  vsSource: string,
  fsSource: string
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  let fs: WebGLShader | null = null;
  try {
    fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    const prog = gl.createProgram();
    if (!prog) {
      throw new Error('Failed to create WebGL program');
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) || 'Unknown link error';
      gl.deleteProgram(prog);
      throw new Error(`Program link error: ${info}`);
    }

    return prog;
  } finally {
    gl.deleteShader(vs);
    if (fs) {
      gl.deleteShader(fs);
    }
  }
}
