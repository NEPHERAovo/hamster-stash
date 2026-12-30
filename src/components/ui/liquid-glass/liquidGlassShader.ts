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
  uniform float uBackdropMix;
  uniform float uDockShiftX;
  uniform vec2 uBackdropUvTransform;
  uniform float uRingWrap;

  uniform float uRefraction;
  uniform float uDispersion;
  uniform float uRimStrength;

  uniform sampler2D uInactiveTex;
  uniform sampler2D uActiveTex;
  uniform sampler2D uBackdropTex;

  ${LIQUID_GLASS_SDF_MATH_GLSL}

  vec2 mapBackdropUV(vec2 uv) {
    float x = clamp(uv.x, 0.002, 0.998);
    float rawY = clamp(uv.y, 0.001, 0.999) * uBackdropUvTransform.x + uBackdropUvTransform.y;
    float y = uRingWrap > 0.5 ? fract(rawY) : clamp(rawY, 0.002, 0.998);
    return vec2(x, y);
  }

  float smoothGlassBevel(float depth, float amount, float height) {
    float t = 1.0 - clamp(depth / max(height, 0.001), 0.0, 1.0);
    return amount * t * t;
  }

  // Exact plano-convex Snell ray displacement: bends rays inward (-grad) so the steep
  // curved bevel passes through a caustic fold (d* ~ 6.5px) and reflects interior content.
  float computeSnellFoldShift(float inward, float bevelH, float opticalDepth, float maxTilt) {
    float u = 1.0 - clamp(inward / max(bevelH, 0.001), 0.0, 1.0);
    float tilt = maxTilt * pow(u, 2.30);
    float sinT = sin(tilt);
    float cosT = cos(tilt);
    float eta = 1.0 / 1.54;
    float under = max(0.04, 1.0 - eta * eta * sinT * sinT);
    float k = eta * cosT - sqrt(under);
    float txy = -k * sinT;
    float tz = sqrt(under);
    return opticalDepth * (txy / tz);
  }

  vec3 computeDomeNormal(vec2 grad, float inward, float bevelH) {
    float rimT = 1.0 - clamp(inward / max(bevelH, 0.001), 0.0, 1.0);
    float tilt = sin(1.24 * pow(rimT, 1.55));
    vec2 nxy = grad * tilt;
    float nz = sqrt(max(0.05, 1.0 - dot(nxy, nxy)));
    return vec3(nxy, nz);
  }

  float computeFresnel(vec3 normal) {
    float f = 1.0 - clamp(normal.z, 0.0, 1.0);
    float f2 = f * f;
    return 0.04 + 0.96 * f2 * f * sqrt(f);
  }

  vec3 boostSaturation(vec3 col, float sat) {
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    return clamp(mix(vec3(l), col, sat), 0.0, 1.0);
  }

  vec3 screenBlend(vec3 base, vec3 top, float alpha) {
    vec3 screened = 1.0 - (1.0 - base) * (1.0 - top);
    return mix(base, screened, clamp(alpha, 0.0, 1.0));
  }

  vec3 sampleSharpBackdrop(vec2 uv) {
    vec3 raw = texture2D(uBackdropTex, mapBackdropUV(uv)).rgb;
    if (uBackdropMix >= 0.999) {
      return raw;
    }
    vec3 neutral = uDark > 0.5 ? vec3(0.055, 0.062, 0.088) : vec3(0.955, 0.962, 0.980);
    return mix(neutral, raw, clamp(uBackdropMix, 0.0, 1.0));
  }

  vec3 sampleCauchyBackdrop(vec2 centreUV, vec2 aberrOffsetUV, float rimFactor) {
    if (dot(aberrOffsetUV, aberrOffsetUV) < 1e-7) {
      return sampleSharpBackdrop(centreUV);
    }
    vec3 sR0 = sampleSharpBackdrop(centreUV - aberrOffsetUV);
    vec3 sR1 = sampleSharpBackdrop(centreUV - aberrOffsetUV * 0.48);
    vec3 sG = sampleSharpBackdrop(centreUV);
    vec3 sB1 = sampleSharpBackdrop(centreUV + aberrOffsetUV * 0.48);
    vec3 sB0 = sampleSharpBackdrop(centreUV + aberrOffsetUV);

    float r = sR0.r * 0.78 + sR1.r * 0.22;
    float g = sR1.g * 0.16 + sG.g * 0.68 + sB1.g * 0.16;
    float b = sB1.b * 0.22 + sB0.b * 0.78;
    vec3 dispersed = vec3(r, g, b);

    // Keep chromatic dispersion optically pure: amplify chroma subtly strictly where
    // spectral taps diverge or colored content meets the curved bevel rim, avoiding neon clipping.
    vec3 specDiff = abs(sR0 - sB0);
    float splitEnergy = max(specDiff.r, max(specDiff.g, specDiff.b));
    float maxC = max(dispersed.r, max(dispersed.g, dispersed.b));
    float minC = min(dispersed.r, min(dispersed.g, dispersed.b));
    float chromaEnergy = maxC - minC;
    float prismBoost = rimFactor * smoothstep(0.025, 0.24, max(splitEnergy * 1.15, chromaEnergy));
    float satGain = 1.0 + prismBoost * (uDark > 0.5 ? 0.42 : 0.34);
    return clamp(boostSaturation(dispersed, satGain), 0.0, 1.0);
  }

  vec3 applyTintedGlassVeil(
    vec3 transmittedCol,
    float inward,
    float edgeWindowPx,
    float lensClarity
  ) {
    float glowEase = uDockGlow * uDockGlow * (3.0 - 2.0 * uDockGlow);
    float edgeClarity = smoothstep(2.5, edgeWindowPx, inward);
    float satLevel = mix(uDark > 0.5 ? 1.24 : 1.18, uDark > 0.5 ? 1.16 : 1.12, edgeClarity);
    vec3 vibrant = boostSaturation(transmittedCol, satLevel);

    if (uDark > 0.5) {
      vec3 compressed = mix(vibrant, vec3(0.115, 0.128, 0.168), 0.09 * edgeClarity);
      vec3 restTint = vec3(0.100, 0.112, 0.150);
      vec3 activeTint = vec3(0.165, 0.186, 0.244);
      vec3 veilCol = mix(restTint, activeTint, glowEase);
      float baseAlpha = mix(0.06, 0.54, edgeClarity);
      float lensAlpha = mix(0.03, 0.22, edgeClarity);
      float veilAlpha = mix(baseAlpha, lensAlpha, lensClarity);
      return clamp(mix(compressed, veilCol, veilAlpha), 0.0, 1.0);
    }

    vec3 compressed = mix(vibrant, vec3(0.968, 0.974, 0.990), 0.08 * edgeClarity);
    vec3 restVeil = vec3(0.958, 0.966, 0.984);
    vec3 activeVeil = vec3(0.982, 0.988, 0.998);
    vec3 veilCol = mix(restVeil, activeVeil, glowEase);
    float baseAlpha = mix(0.04, 0.50, edgeClarity);
    float lensAlpha = mix(0.02, 0.18, edgeClarity);
    float veilAlpha = mix(baseAlpha, lensAlpha, lensClarity);
    return clamp(mix(compressed, veilCol, veilAlpha), 0.0, 1.0);
  }

  vec3 applyGlassReflections(
    vec3 col,
    vec3 rimTransmittedCol,
    vec2 grad,
    float inward,
    float bevelH,
    vec2 keyDir,
    float fresnelBoost,
    float envBounceStrength,
    float specBoost,
    float px
  ) {
    vec3 normal = computeDomeNormal(grad, inward, bevelH);
    float fresnel = computeFresnel(normal);

    // Chromatic rim internal-reflection caustic picks up live dispersed background color
    // (cyan/red/mint edges glow with their own refracted color, while white stays crystal silver).
    float rimCausticMask = pow(1.0 - clamp(inward / 6.2, 0.0, 1.0), 1.65);
    if (rimCausticMask > 0.01 && envBounceStrength > 0.001) {
      vec3 rimChroma = boostSaturation(rimTransmittedCol, uDark > 0.5 ? 1.48 : 1.38);
      vec3 liftedRim = uDark > 0.5
        ? clamp(rimChroma * 1.42 + vec3(0.10, 0.13, 0.20), 0.0, 1.0)
        : clamp(rimChroma * 1.08 + vec3(0.14, 0.15, 0.17), 0.0, 1.0);
      col = screenBlend(col, liftedRim, fresnel * rimCausticMask * envBounceStrength);
    }

    // Grazing Fresnel sky sheen + soft upper-dome reflective crescent.
    float skyLobe = pow(max(0.0, dot(grad, normalize(vec2(-0.18, -0.98)))), 1.65);
    float bottomCaustic = pow(max(0.0, dot(grad, normalize(vec2(0.16, 0.98)))), 2.1);
    float grazingBand = 1.0 - smoothstep(0.0, 13.5, inward);
    vec3 sheenTint = uDark > 0.5 ? vec3(0.72, 0.84, 1.0) : vec3(1.0, 1.0, 1.0);
    float sheenAlpha =
      fresnel *
      grazingBand *
      (0.18 + 0.28 * skyLobe + 0.14 * bottomCaustic) *
      fresnelBoost;
    col = screenBlend(col, sheenTint, sheenAlpha);

    // Subtle glass meniscus wall thickness shading creates crisp optical contrast behind specular arcs.
    float wallRamp = 1.0 - smoothstep(0.0, 4.6, inward);
    col *= 1.0 - wallRamp * wallRamp * (uDark > 0.5 ? 0.16 : 0.068) * specBoost;

    // Razor-sharp diagonal Key/Fill specular arcs along Retina shoulders.
    float specH = max(1.05, 3.2 * px);
    float keyFill = keyFillHighlight(inward, grad, specH, keyDir, 0.38, 1.72) * uRimStrength * specBoost;
    col = applySpecularBias(col, keyFill, uDark > 0.5 ? 0.94 : 0.64);
    vec3 gleamTint = uDark > 0.5 ? vec3(0.90, 0.96, 1.0) : vec3(1.0, 1.0, 1.0);
    col = clamp(col + gleamTint * keyFill * (uDark > 0.5 ? 0.44 : 0.40), 0.0, 1.0);
    return col;
  }

  vec3 sampleUnderLensSurface(vec2 uv, vec2 dockHalfSize, float dockR) {
    vec2 clampedUV = clamp(uv, 0.002, 0.998);
    vec2 pSample = clampedUV * uCanvasSize;
    float dDockSample = sdRoundBox(pSample - uDockRect.xy, dockHalfSize, dockR);
    float insideDock = 1.0 - smoothstep(-0.5, 0.5, dDockSample);

    vec3 pageCol = sampleSharpBackdrop(clampedUV);
    float dockInwardSample = max(0.0, -dDockSample);
    vec3 dockSurface = applyTintedGlassVeil(pageCol, dockInwardSample, 13.0, 0.85);

    float dockEdgeLine = 1.0 - smoothstep(0.12, 1.05, abs(dDockSample));
    vec3 dockEdgeCol = uDark > 0.5 ? vec3(0.74, 0.80, 0.92) : vec3(0.38, 0.42, 0.50);
    vec3 baseSurface = mix(pageCol, dockSurface, insideDock);
    return mix(baseSurface, dockEdgeCol, dockEdgeLine * (uDark > 0.5 ? 0.22 : 0.12));
  }

  vec3 sampleSpectralUnderLens(
    vec2 centreUV,
    vec2 aberrOffsetUV,
    vec2 dockHalfSize,
    float dockR,
    float rimFactor
  ) {
    if (dot(aberrOffsetUV, aberrOffsetUV) < 1e-7) {
      return sampleUnderLensSurface(centreUV, dockHalfSize, dockR);
    }
    vec3 sR0 = sampleUnderLensSurface(centreUV - aberrOffsetUV, dockHalfSize, dockR);
    vec3 sR1 = sampleUnderLensSurface(centreUV - aberrOffsetUV * 0.48, dockHalfSize, dockR);
    vec3 sG = sampleUnderLensSurface(centreUV, dockHalfSize, dockR);
    vec3 sB1 = sampleUnderLensSurface(centreUV + aberrOffsetUV * 0.48, dockHalfSize, dockR);
    vec3 sB0 = sampleUnderLensSurface(centreUV + aberrOffsetUV, dockHalfSize, dockR);

    float r = sR0.r * 0.78 + sR1.r * 0.22;
    float g = sR1.g * 0.16 + sG.g * 0.68 + sB1.g * 0.16;
    float b = sB1.b * 0.22 + sB0.b * 0.78;
    vec3 dispersed = vec3(r, g, b);

    vec3 specDiff = abs(sR0 - sB0);
    float splitEnergy = max(specDiff.r, max(specDiff.g, specDiff.b));
    float maxC = max(dispersed.r, max(dispersed.g, dispersed.b));
    float minC = min(dispersed.r, min(dispersed.g, dispersed.b));
    float prismBoost = rimFactor * smoothstep(0.025, 0.24, max(splitEnergy * 1.15, maxC - minC));
    return clamp(boostSaturation(dispersed, 1.0 + prismBoost * (uDark > 0.5 ? 0.42 : 0.34)), 0.0, 1.0);
  }

  vec4 sampleMenuGlyphAt(vec2 uv, vec2 dropHalfWarp, float dropR) {
    vec2 clampedUV = clamp(uv, 0.002, 0.998);
    vec2 pSample = clampedUV * uCanvasSize;
    float dSample = sdRoundBox(pSample - uDropletRect.xy, dropHalfWarp, dropR);
    float activeMix = 1.0 - smoothstep(-2.4, 2.4, dSample);
    vec4 act = texture2D(uActiveTex, clampedUV);
    vec4 inact = texture2D(uInactiveTex, clampedUV);
    return mix(inact, act, activeMix);
  }

  vec3 compositeSpectralGlyph(
    vec3 bgCol,
    vec2 centreUV,
    vec2 aberrOffsetUV,
    vec2 glyphShiftUV,
    vec2 dropHalfWarp,
    float dropR
  ) {
    vec2 baseG = centreUV + glyphShiftUV;
    if (dot(aberrOffsetUV, aberrOffsetUV) < 1e-7) {
      vec4 t = texture2D(uActiveTex, clamp(baseG, 0.002, 0.998));
      return mix(bgCol, t.rgb, t.a);
    }

    vec4 tR0 = sampleMenuGlyphAt(baseG - aberrOffsetUV, dropHalfWarp, dropR);
    vec4 tR1 = sampleMenuGlyphAt(baseG - aberrOffsetUV * 0.45, dropHalfWarp, dropR);
    vec4 tG = sampleMenuGlyphAt(baseG, dropHalfWarp, dropR);
    vec4 tB1 = sampleMenuGlyphAt(baseG + aberrOffsetUV * 0.45, dropHalfWarp, dropR);
    vec4 tB0 = sampleMenuGlyphAt(baseG + aberrOffsetUV, dropHalfWarp, dropR);

    float rA = tR0.a * 0.74 + tR1.a * 0.26;
    float gA = tR1.a * 0.14 + tG.a * 0.72 + tB1.a * 0.14;
    float bA = tB1.a * 0.26 + tB0.a * 0.74;

    float rC = tR0.r * tR0.a * 0.74 + tR1.r * tR1.a * 0.26;
    float gC = tR1.g * tR1.a * 0.14 + tG.g * tG.a * 0.72 + tB1.g * tB1.a * 0.14;
    float bC = tB1.b * tB1.a * 0.26 + tB0.b * tB0.a * 0.74;

    vec3 outCol = vec3(
      bgCol.r * (1.0 - rA) + rC,
      bgCol.g * (1.0 - gA) + gC,
      bgCol.b * (1.0 - bA) + bC
    );

    // Pure-blue active glyphs have near-zero red channel; add physically-gated spectral
    // fringe strictly where alpha splits across R/B so empty glass stays 100% colorless.
    float splitWarm = max(0.0, rA - bA);
    float splitCool = max(0.0, bA - rA);
    float fringeGain = uDark > 0.5 ? 0.38 : 0.30;
    vec3 warmFringe = uDark > 0.5 ? vec3(1.0, 0.48, 0.24) : vec3(0.94, 0.36, 0.20);
    vec3 coolFringe = uDark > 0.5 ? vec3(0.20, 0.84, 1.0) : vec3(0.04, 0.60, 0.98);
    outCol = mix(outCol, warmFringe, clamp(splitWarm * fringeGain, 0.0, 0.45));
    outCol = mix(outCol, coolFringe, clamp(splitCool * fringeGain, 0.0, 0.45));
    return clamp(outCol, 0.0, 1.0);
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

    float dDockAmbient = sdRoundBox(
      dockRel - vec2(0.0, 3.2),
      max(vec2(2.0), dockHalfSize - vec2(2.0, 1.4)),
      max(1.0, dockR - 1.4)
    );
    float dockShadowAlpha = smoothstep(11.0, 0.0, dDockAmbient) * (uDark > 0.5 ? 0.24 : 0.042);
    vec3 shadowBase = uDark > 0.5 ? vec3(0.0, 0.0, 0.02) : vec3(0.05, 0.07, 0.14);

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
      dropRelW - vec2(0.0, 3.2 * uTrigger),
      max(vec2(2.0), dropHalfWarp - vec2(1.4, 0.8)),
      max(1.0, dropR - 1.2)
    );
    float dropShadowAlpha = smoothstep(11.0, 0.0, dDropShadow) * (uDark > 0.5 ? 0.26 : 0.052) * uTrigger;

    float dockFinalAlpha = dockMask * (uDark > 0.5 ? 0.97 : 0.98);
    if (dropMask <= 0.001 && dockFinalAlpha <= 0.001 && dockShadowAlpha <= 0.001 && dropShadowAlpha <= 0.001) {
      discard;
    }

    float lensBlend = smoothstep(0.04, 0.24, uTrigger);
    vec2 dockGlyphUV = clamp(baseUV - (dockRel * invSize) * (0.022 * uDockExpand) + glyphShiftUV, 0.002, 0.998);

    vec3 dockGlassCol = vec3(0.0);
    vec3 dockFinalCol = vec3(0.0);
    if (dockFinalAlpha > 0.001 || (dropMask > 0.001 && lensBlend < 0.999)) {
      vec2 dockGrad = sdRoundBoxGrad(dockRel, dockHalfSize, dockR);
      float dockSideWeight = pow(abs(dockGrad.x), 1.5);
      vec2 dockRadial = dockRel / max(length(dockRel), 1.0);
      vec2 dockDispAxis = normalize(dockGrad + dockRadial * 0.36);

      // Physical inward Snell fold refraction (-dockGrad) creates the authentic iOS 26
      // caustic pinch (~6.5px inward) and inverted rim mirror reflection ("倒影").
      float dockBevelH = 16.5;
      float dockShiftPx = computeSnellFoldShift(dockInward, dockBevelH, 29.5 * refScale, 1.26);
      float dockRimT = 1.0 - clamp(dockInward / 15.5, 0.0, 1.0);
      float dockFlareMask = pow(1.0 - clamp(dockInward / 8.0, 0.0, 1.0), 1.8);
      vec2 dockTangent = vec2(-dockGrad.y, dockGrad.x);
      float tangentSign = dot(dockRel, dockTangent) / max(dockHalfSize.x, 1.0);
      vec2 dockFlarePx = -dockTangent * tangentSign * 3.8 * dockFlareMask;
      vec2 dockZoomUV = -(dockRel * invSize) * 0.018;
      vec2 dockCenterUV = clamp(
        baseUV + (-dockGrad * dockShiftPx + dockFlarePx) * invSize + dockZoomUV,
        0.002,
        0.998
      );

      float dockDispEnv = pow(dockRimT, 1.72);
      float dockAberrPx = dockDispEnv * 4.2 * dispScale;
      vec3 dockTransmitted = sampleCauchyBackdrop(
        dockCenterUV,
        dockDispAxis * dockAberrPx * invSize,
        dockDispEnv
      );

      dockGlassCol = applyTintedGlassVeil(dockTransmitted, dockInward, 13.5, 0.0);

      vec2 dockKeyDir = normalize(vec2(-0.74, -0.67));
      dockGlassCol = applyGlassReflections(
        dockGlassCol,
        dockTransmitted,
        dockGrad,
        dockInward,
        dockBevelH,
        dockKeyDir,
        1.15,
        uDark > 0.5 ? 0.50 : 0.40,
        0.95,
        px
      );

      float dockEdge = 1.0 - smoothstep(0.0, 1.25 * px, abs(dDock));
      vec3 dockEdgeCol = mix(
        uDark > 0.5 ? vec3(0.80, 0.86, 0.96) : vec3(0.36, 0.40, 0.48),
        boostSaturation(dockTransmitted, 1.45),
        uDark > 0.5 ? 0.38 : 0.30
      );
      float dockEdgeAlpha = uDark > 0.5
        ? mix(0.20, 0.36, dockSideWeight)
        : mix(0.14, 0.26, dockSideWeight);
      dockGlassCol = mix(dockGlassCol, dockEdgeCol, dockEdge * dockEdgeAlpha);

      if (dockFinalAlpha > 0.001) {
        vec4 inactiveGlyph = texture2D(uInactiveTex, dockGlyphUV);
        dockFinalCol = mix(dockGlassCol, inactiveGlyph.rgb, inactiveGlyph.a);
      }
    }

    vec4 outPremul = vec4(shadowBase * dockShadowAlpha, dockShadowAlpha);
    if (dockFinalAlpha > 0.001) {
      outPremul = overPremul(vec4(dockFinalCol * dockFinalAlpha, dockFinalAlpha), outPremul);
    }
    if (dropShadowAlpha > 0.001) {
      outPremul = overPremul(vec4(shadowBase * dropShadowAlpha, dropShadowAlpha), outPremul);
    }

    if (dropMask > 0.001) {
      vec3 finalDropCol;

      vec3 restPillCol = vec3(0.0);
      if (lensBlend < 0.999) {
        restPillCol = uDark > 0.5
          ? mix(dockGlassCol, vec3(0.95, 0.97, 1.0), 0.135)
          : mix(dockGlassCol, vec3(0.07, 0.09, 0.15), 0.068);
        float pillTopRim =
          (1.0 - smoothstep(0.0, 2.4, dropInward)) *
          clamp(-dropRelW.y / max(1.0, dropHalfWarp.y), 0.0, 1.0);
        restPillCol = screenBlend(
          restPillCol,
          vec3(1.0),
          pillTopRim * (uDark > 0.5 ? 0.14 : 0.18)
        );
        vec4 activeGlyphRest = texture2D(uActiveTex, dockGlyphUV);
        restPillCol = mix(restPillCol, activeGlyphRest.rgb, activeGlyphRest.a);
      }

      if (lensBlend > 0.001) {
        vec2 dropGrad = sdRoundBoxGrad(dropRelW, dropHalfWarp, dropR);
        float dropSideWeight = pow(abs(dropGrad.x), 1.4);
        vec2 dropRadial = dropRelW / max(length(dropRelW), 1.0);
        vec2 dropDispAxis = normalize(dropGrad + dropRadial * 0.30);

        // Layer 1 (Background/Dock under lifted droplet): inward Snell fold reflection + vivid Cauchy dispersion.
        float bgBevelH = min(dropHalfWarp.y * 0.65, 17.0);
        float bgShiftPx = computeSnellFoldShift(dropInward, bgBevelH, 26.5 * refScale * uTrigger, 1.22);
        vec2 dropZoomUV = -(dropRelW * invSize) * (0.030 * uTrigger);
        vec2 bgCentreUV = baseUV - dropGrad * bgShiftPx * invSize + dropZoomUV;
        float bgDispEnv = pow(1.0 - clamp(dropInward / 15.5, 0.0, 1.0), 1.60);
        float bgAberrPx = bgDispEnv * 4.6 * dispScale * uTrigger;
        vec3 bgDisp = sampleSpectralUnderLens(
          bgCentreUV,
          dropDispAxis * bgAberrPx * invSize,
          dockHalfSize,
          dockR,
          bgDispEnv * uTrigger
        );
        vec3 bgCol = applyTintedGlassVeil(bgDisp, dropInward, 13.5, uTrigger);

        // Layer 2 (Foreground menu icons & labels): crisp inward bending + controlled prism dispersion
        // so sliced CJK strokes show clean chromatic fringes without detaching into wide color smears.
        float fgBevelH = min(dropHalfWarp.y * 0.62, 16.0);
        float fgShiftPx = smoothGlassBevel(dropInward, 4.6 * refScale * uTrigger, fgBevelH);
        vec2 fgCentreUV = baseUV - dropGrad * fgShiftPx * invSize + dropZoomUV * 0.40;
        float fgDispEnv = pow(1.0 - clamp(dropInward / 13.0, 0.0, 1.0), 1.55);
        float fgAberrPx = fgDispEnv * 2.4 * dispScale * uTrigger;
        vec3 lensCol = compositeSpectralGlyph(
          bgCol,
          fgCentreUV,
          dropGrad * fgAberrPx * invSize,
          glyphShiftUV,
          dropHalfWarp,
          dropR
        );

        float velTilt = clamp(uVelocity * 0.00024, -0.18, 0.18);
        vec2 dropKeyDir = normalize(vec2(-0.74 + velTilt, -0.67));
        lensCol = applyGlassReflections(
          lensCol,
          bgDisp,
          dropGrad,
          dropInward,
          bgBevelH,
          dropKeyDir,
          1.35 * uTrigger,
          (uDark > 0.5 ? 0.52 : 0.42) * uTrigger,
          1.15 * uTrigger,
          px
        );

        float dropEdge = (1.0 - smoothstep(0.0, 1.45 * px, abs(dDrop))) * uTrigger;
        vec3 dropEdgeCol = mix(
          uDark > 0.5 ? vec3(0.84, 0.90, 1.0) : vec3(0.30, 0.34, 0.42),
          boostSaturation(bgDisp, 1.45),
          uDark > 0.5 ? 0.40 : 0.32
        );
        float dropEdgeAlpha = uDark > 0.5
          ? mix(0.26, 0.42, dropSideWeight)
          : mix(0.20, 0.32, dropSideWeight);
        lensCol = mix(lensCol, dropEdgeCol, dropEdge * dropEdgeAlpha);

        finalDropCol = mix(restPillCol, lensCol, lensBlend);
      } else {
        finalDropCol = restPillCol;
      }

      float dropAlpha = mix(uDark > 0.5 ? 0.96 : 0.98, 0.992, lensBlend);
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
