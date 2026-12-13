/**
 * Live2D parameter model, expression presets, and per-layer 2D grid mesh deformers.
 */
(function (global) {
  "use strict";

  const NS = (global.LannaStudio = global.LannaStudio || {});

  const IMG_W = 768;
  const IMG_H = 1024;

  const EXPRESSIONS = {
    neutral: {
      label: "Neutral",
      happyEyes: 0.0,
      sleepyEyes: 0.0,
      mouthSmile: 0.0,
      mouthOpenBase: 0.0,
      blush: 0.08,
      headBiasY: 0.0,
    },
    smile: {
      label: "Smile",
      happyEyes: 1.0,
      sleepyEyes: 0.0,
      mouthSmile: 0.85,
      mouthOpenBase: 1.0,
      blush: 0.36,
      headBiasY: -2.0,
    },
    shy: {
      label: "Shy",
      happyEyes: 0.0,
      sleepyEyes: 0.0,
      mouthSmile: 0.2,
      mouthOpenBase: 0.0,
      blush: 0.88,
      headBiasY: 5.5,
    },
    sleepy: {
      label: "Sleepy",
      happyEyes: 0.0,
      sleepyEyes: 1.0,
      mouthSmile: 0.0,
      mouthOpenBase: 0.0,
      blush: 0.18,
      headBiasY: 5.5,
    },
    talk: {
      label: "Talk",
      happyEyes: 0.0,
      sleepyEyes: 0.0,
      mouthSmile: 0.6,
      mouthOpenBase: 0.65,
      blush: 0.24,
      headBiasY: -1.5,
    },
  };

  const LAYER_DEFS = [
    {
      id: "back_hair",
      label: "Back Hair",
      file: "assets/layers/back_hair.png",
      bounds: [40, 62, 725, 795],
      cols: 22,
      rows: 28,
      explodeOffset: [-215, 12],
    },
    {
      id: "body",
      label: "Body & Dress",
      file: "assets/layers/body.png",
      bounds: [165, 310, 640, 1024],
      cols: 18,
      rows: 22,
      explodeOffset: [-75, 24],
    },
    {
      id: "head_base",
      label: "Head & Face",
      file: "assets/layers/head_base.png",
      bounds: [220, 66, 530, 386],
      cols: 16,
      rows: 16,
      explodeOffset: [55, -36],
      supportsBlush: true,
    },
    {
      id: "pupil_left",
      label: "Left Iris",
      file: "assets/layers/pupil_left.png",
      maskFile: "assets/layers/eye_mask_left.png",
      bounds: [300, 232, 355, 276],
      cols: 8,
      rows: 8,
      explodeOffset: [165, -96],
    },
    {
      id: "pupil_right",
      label: "Right Iris",
      file: "assets/layers/pupil_right.png",
      maskFile: "assets/layers/eye_mask_right.png",
      bounds: [386, 220, 441, 264],
      cols: 8,
      rows: 8,
      explodeOffset: [230, -96],
    },
    {
      id: "eyes_closed",
      label: "Closed Eyelids",
      file: "assets/layers/eyes_closed.png",
      bounds: [286, 202, 452, 278],
      cols: 10,
      rows: 8,
      explodeOffset: [195, -26],
    },
    {
      id: "eyes_happy",
      label: "Smile Eyes",
      file: "assets/layers/eyes_happy.png",
      bounds: [286, 202, 452, 278],
      cols: 10,
      rows: 8,
      explodeOffset: [215, -52],
    },
    {
      id: "eyes_sleepy",
      label: "Sleepy Eyes",
      file: "assets/layers/eyes_sleepy.png",
      bounds: [286, 202, 452, 278],
      cols: 10,
      rows: 8,
      explodeOffset: [215, -2],
    },
    {
      id: "mouth_open",
      label: "Open Mouth",
      file: "assets/layers/mouth_open.png",
      bounds: [348, 288, 408, 338],
      cols: 8,
      rows: 8,
      explodeOffset: [195, 42],
    },
    {
      id: "earring_left",
      label: "Left Earring",
      file: "assets/layers/earring_left.png",
      bounds: [298, 286, 328, 332],
      cols: 6,
      rows: 8,
      explodeOffset: [148, 96],
    },
    {
      id: "earring_right",
      label: "Right Earring",
      file: "assets/layers/earring_right.png",
      bounds: [452, 276, 478, 318],
      cols: 6,
      rows: 8,
      explodeOffset: [248, 96],
    },
    {
      id: "front_hair_left",
      label: "Front Hair Left",
      file: "assets/layers/front_hair_left.png",
      bounds: [200, 175, 345, 535],
      cols: 12,
      rows: 18,
      explodeOffset: [-155, -18],
    },
    {
      id: "front_hair_right",
      label: "Front Hair Right",
      file: "assets/layers/front_hair_right.png",
      bounds: [420, 175, 515, 435],
      cols: 10,
      rows: 16,
      explodeOffset: [265, -8],
    },
  ];

  function createGridTemplate(def) {
    const [x0, y0, x1, y1] = def.bounds;
    const cols = def.cols;
    const rows = def.rows;
    const vertCount = (cols + 1) * (rows + 1);
    const restPos = new Float32Array(vertCount * 2);
    const uv = new Float32Array(vertCount * 2);
    const positions = new Float32Array(vertCount * 2);
    const maskUv = new Float32Array(vertCount * 2);

    let idx = 0;
    for (let r = 0; r <= rows; r++) {
      const ty = r / rows;
      const py = y0 + (y1 - y0) * ty;
      for (let c = 0; c <= cols; c++) {
        const tx = c / cols;
        const px = x0 + (x1 - x0) * tx;
        restPos[idx * 2] = px;
        restPos[idx * 2 + 1] = py;
        positions[idx * 2] = px;
        positions[idx * 2 + 1] = py;
        uv[idx * 2] = px / IMG_W;
        uv[idx * 2 + 1] = py / IMG_H;
        maskUv[idx * 2] = px / IMG_W;
        maskUv[idx * 2 + 1] = py / IMG_H;
        idx++;
      }
    }

    const indices = new Uint16Array(cols * rows * 6);
    let ptr = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const b = a + 1;
        const d = (r + 1) * (cols + 1) + c;
        const e = d + 1;
        indices[ptr++] = a;
        indices[ptr++] = d;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = d;
        indices[ptr++] = e;
      }
    }

    const lineIndices = new Uint16Array((cols * (rows + 1) + rows * (cols + 1)) * 2);
    let lptr = 0;
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        lineIndices[lptr++] = a;
        lineIndices[lptr++] = a + 1;
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const a = r * (cols + 1) + c;
        lineIndices[lptr++] = a;
        lineIndices[lptr++] = a + cols + 1;
      }
    }

    return {
      def,
      vertCount,
      restPos,
      uv,
      positions,
      maskUv,
      indices,
      lineIndices,
      alpha: 1.0,
      blush: 0.0,
    };
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  function rotateAround(x, y, px, py, rad) {
    if (Math.abs(rad) < 1e-6) return [x, y];
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const dx = x - px;
    const dy = y - py;
    return [px + dx * c - dy * s, py + dx * s + dy * c];
  }

  class CharacterRig {
    constructor() {
      this.time = 0;
      this.expression = "neutral";
      this.expressionState = { ...EXPRESSIONS.neutral };

      this.params = {
        angleX: 0,
        angleY: 0,
        angleZ: 0,
        eyeBallX: 0,
        eyeBallY: 0,
        eyeLOpen: 1,
        eyeROpen: 1,
        mouthOpen: 0,
        mouthSmile: 0,
        breath: 0.5,
        bodyAngleX: 0,
        bodyAngleZ: 0,
        blush: 0.08,
        explode: 0,
      };

      this.layers = {};
      this.layerOrder = LAYER_DEFS.map((d) => d.id);
      for (const def of LAYER_DEFS) {
        this.layers[def.id] = createGridTemplate(def);
      }

      this.visibility = {};
      for (const def of LAYER_DEFS) {
        this.visibility[def.id] = true;
      }
    }

    setExpression(name) {
      if (EXPRESSIONS[name]) {
        this.expression = name;
      }
    }

    update(dt, trackingOutput, physics, settings) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.033);
      this.time += safeDt;

      const targetExp = EXPRESSIONS[this.expression] || EXPRESSIONS.neutral;
      const expLerp = 1.0 - Math.exp(-8.0 * safeDt);
      for (const key of ["happyEyes", "sleepyEyes", "mouthSmile", "mouthOpenBase", "blush", "headBiasY"]) {
        this.expressionState[key] = lerp(this.expressionState[key], targetExp[key], expLerp);
      }

      const depth = settings.trackingDepth ?? 1.0;
      const breathAmt = settings.breathing ?? 1.0;
      const targetExplode = settings.explode ?? 0.0;

      const breathWave = 0.5 + 0.5 * Math.sin(this.time * 1.65);
      this.params.breath = breathWave * breathAmt;

      const smooth = 1.0 - Math.exp(-14.0 * safeDt);
      const tAngleX = clamp(trackingOutput.angleX * depth, -30, 30);
      const tAngleY = clamp(trackingOutput.angleY * depth + this.expressionState.headBiasY, -30, 30);
      const tAngleZ = clamp(trackingOutput.angleZ * depth, -25, 25);

      this.params.angleX = lerp(this.params.angleX, tAngleX, smooth);
      this.params.angleY = lerp(this.params.angleY, tAngleY, smooth);
      this.params.angleZ = lerp(this.params.angleZ, tAngleZ, smooth);

      this.params.eyeBallX = lerp(this.params.eyeBallX, clamp(trackingOutput.eyeBallX, -1, 1), smooth);
      this.params.eyeBallY = lerp(this.params.eyeBallY, clamp(trackingOutput.eyeBallY, -1, 1), smooth);

      this.params.eyeLOpen = lerp(
        this.params.eyeLOpen,
        clamp(trackingOutput.eyeLOpen, 0, 1),
        1.0 - Math.exp(-24.0 * safeDt)
      );
      this.params.eyeROpen = lerp(
        this.params.eyeROpen,
        clamp(trackingOutput.eyeROpen, 0, 1),
        1.0 - Math.exp(-24.0 * safeDt)
      );

      const talkWave =
        this.expression === "talk"
          ? 0.45 + 0.45 * Math.sin(this.time * 10.5) * Math.cos(this.time * 4.3)
          : this.expressionState.mouthOpenBase;
      const tMouth = clamp(Math.max(trackingOutput.mouthOpen, talkWave), 0, 1);
      this.params.mouthOpen = lerp(this.params.mouthOpen, tMouth, 1.0 - Math.exp(-20.0 * safeDt));
      this.params.mouthSmile = lerp(
        this.params.mouthSmile,
        Math.max(trackingOutput.mouthSmile ?? 0, this.expressionState.mouthSmile),
        smooth
      );
      this.params.blush = this.expressionState.blush;
      this.params.explode = lerp(this.params.explode, targetExplode, 1.0 - Math.exp(-10.0 * safeDt));

      this.params.bodyAngleX = physics.bodyLag.x.value * 0.6;
      this.params.bodyAngleZ = this.params.angleZ * 0.22 + this.params.angleX * 0.08;

      physics.step(safeDt, this.params, settings);
      this._deformAll(physics);
    }

    _bodyTransform(x, y) {
      const p = this.params;
      const breathLift = (p.breath - 0.5) * 3.8 * smoothstep(920, 420, y);
      const dxC = x - 384;
      const dyC = y - 520;
      const chestDist = Math.sqrt((dxC / 135) ** 2 + (dyC / 145) ** 2);
      const chestExpand = Math.exp(-chestDist * chestDist * 1.1) * (p.breath - 0.5) * 4.2;

      const hipWeight = smoothstep(980, 340, y);
      let nx = x + (dxC / 135) * chestExpand + p.bodyAngleX * 0.45 * hipWeight;
      let ny = y - breathLift + (dyC / 145) * chestExpand * 0.65;

      const rad = (p.bodyAngleZ * Math.PI) / 180;
      [nx, ny] = rotateAround(nx, ny, 384, 980, rad * 0.55);

      const fringeZone = smoothstep(420, 560, x) * smoothstep(520, 680, y) * smoothstep(820, 680, y);
      nx += Math.sin(this.time * 1.9 + y * 0.025) * 1.4 * fringeZone;
      return [nx, ny];
    }

    _neckAnchorOffset() {
      const [tx, ty] = this._bodyTransform(384, 348);
      return [tx - 384, ty - 348];
    }

    _warpHeadPoint(x, y, neckOff, extraX = 0, extraY = 0) {
      const p = this.params;
      const cx = 376;
      const cy = 246;
      const dx = x - cx;
      const dy = y - cy;

      const r2 = (dx / 138) ** 2 + (dy / 148) ** 2;
      const centerFactor = 0.36 + 0.56 * Math.exp(-r2 * 0.85);

      const yawShift = p.angleX * 0.78 * centerFactor;
      const pitchShift = p.angleY * 0.56 * centerFactor;

      const yawNorm = p.angleX / 30;
      const scaleX = 1.0 - Math.abs(yawNorm) * 0.045;
      const pitchNorm = p.angleY / 30;
      const scaleY = 1.0 - Math.abs(pitchNorm) * 0.03;

      let hx = cx + dx * scaleX + yawShift + extraX;
      let hy = cy + dy * scaleY + pitchShift + extraY;

      const headRoll = (p.angleZ * Math.PI) / 180;
      [hx, hy] = rotateAround(hx, hy, 384, 348, headRoll);

      return [hx + neckOff[0], hy + neckOff[1]];
    }

    _deformAll(physics) {
      const p = this.params;
      const neckOff = this._neckAnchorOffset();
      const exp = p.explode;

      // 1. BACK_HAIR (100% head-locked at crown/ears y<=200, transitioning smoothly to spring-sway & body below)
      {
        const layer = this.layers.back_hair;
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        for (let i = 0; i < layer.vertCount; i++) {
          const rx = rest[i * 2];
          const ry = rest[i * 2 + 1];
          const headFollow = 1.0 - smoothstep(200, 560, ry);
          const t = smoothstep(215, 760, ry);
          const flex = Math.pow(t, 1.65);

          const sideMix = smoothstep(260, 500, rx);
          const sx = lerp(physics.backHairLeft.x.value, physics.backHairRight.x.value, sideMix);
          const sy = lerp(physics.backHairLeft.y.value, physics.backHairRight.y.value, sideMix);

          const parallaxX = -p.angleX * 0.42 * smoothstep(225, 620, ry);
          const wave = Math.sin(this.time * 2.1 + ry * 0.015 + rx * 0.01) * 2.4 * flex;

          const [hx, hy] = this._warpHeadPoint(rx, ry, neckOff);
          const [bx, by] = this._bodyTransform(rx, ry);
          out[i * 2] = lerp(bx, hx, headFollow) + (sx + wave) * flex + parallaxX + ex * exp;
          out[i * 2 + 1] = lerp(by, hy, headFollow) + sy * flex + ey * exp;
        }
        layer.alpha = 1.0;
      }

      // 2. BODY
      {
        const layer = this.layers.body;
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        for (let i = 0; i < layer.vertCount; i++) {
          const [bx, by] = this._bodyTransform(rest[i * 2], rest[i * 2 + 1]);
          out[i * 2] = bx + ex * exp;
          out[i * 2 + 1] = by + ey * exp;
        }
        layer.alpha = 1.0;
      }

      // 3. HEAD_BASE (with subtle bangs secondary physics)
      {
        const layer = this.layers.head_base;
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        for (let i = 0; i < layer.vertCount; i++) {
          const rx = rest[i * 2];
          const ry = rest[i * 2 + 1];
          const bangMask =
            smoothstep(275, 310, rx) *
            smoothstep(475, 440, rx) *
            smoothstep(145, 200, ry) *
            smoothstep(265, 225, ry);
          const bx = physics.bangs.x.value * 0.35 * bangMask;
          const by = physics.bangs.y.value * 0.25 * bangMask;
          const [wx, wy] = this._warpHeadPoint(rx, ry, neckOff, bx, by);
          out[i * 2] = wx + ex * exp;
          out[i * 2 + 1] = wy + ey * exp;
        }
        layer.alpha = 1.0;
        layer.blush = p.blush;
      }

      const avgOpen = 0.5 * (p.eyeLOpen + p.eyeROpen);
      const blinkAlpha = smoothstep(0.45, 0.12, avgOpen);
      const happyAlpha = smoothstep(0.2, 0.8, this.expressionState.happyEyes) * (1.0 - blinkAlpha);
      const sleepyAlpha = smoothstep(0.2, 0.8, this.expressionState.sleepyEyes) * (1.0 - blinkAlpha);
      const eyeOverlayAlpha = Math.max(blinkAlpha, happyAlpha, sleepyAlpha);

      // 4. PUPILS (shifted inside head space and clipped by stationary eye-socket mask)
      for (const [id, eyeOpen] of [
        ["pupil_left", p.eyeLOpen],
        ["pupil_right", p.eyeROpen],
      ]) {
        const layer = this.layers[id];
        const rest = layer.restPos;
        const out = layer.positions;
        const muv = layer.maskUv;
        const [ex, ey] = layer.def.explodeOffset;

        const shiftX = p.eyeBallX * 6.8;
        const shiftY = -p.eyeBallY * 4.8 + (1.0 - eyeOpen) * 1.5;

        for (let i = 0; i < layer.vertCount; i++) {
          const localX = rest[i * 2] + shiftX;
          const localY = rest[i * 2 + 1] + shiftY;
          const [wx, wy] = this._warpHeadPoint(localX, localY, neckOff);
          out[i * 2] = wx + ex * exp;
          out[i * 2 + 1] = wy + ey * exp;
          muv[i * 2] = localX / IMG_W;
          muv[i * 2 + 1] = localY / IMG_H;
        }
        layer.alpha = exp > 0.15 ? 1.0 : Math.max(0.0, 1.0 - eyeOverlayAlpha * 1.4);
      }

      // 5. EYE OVERLAYS (blink, happy smile eyes, dreamy half-lid sleepy eyes)
      for (const [id, overlayAlpha, showInExplode] of [
        ["eyes_closed", blinkAlpha, true],
        ["eyes_happy", happyAlpha, false],
        ["eyes_sleepy", sleepyAlpha, false],
      ]) {
        const layer = this.layers[id];
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        for (let i = 0; i < layer.vertCount; i++) {
          const [wx, wy] = this._warpHeadPoint(rest[i * 2], rest[i * 2 + 1], neckOff);
          out[i * 2] = wx + ex * exp;
          out[i * 2 + 1] = wy + ey * exp;
        }
        layer.alpha = showInExplode ? Math.max(overlayAlpha, smoothstep(0.15, 0.45, exp) * 0.95) : overlayAlpha;
      }

      // 6. MOUTH_OPEN (lipsync / talk / smile swap, zero ghosting at rest)
      {
        const layer = this.layers.mouth_open;
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        const my = 312;
        const mx = 377;
        const openScaleY = 0.84 + p.mouthOpen * 0.22;
        const smileScaleX = 0.98 + p.mouthSmile * 0.06;
        for (let i = 0; i < layer.vertCount; i++) {
          const lx = mx + (rest[i * 2] - mx) * smileScaleX;
          const ly = my + (rest[i * 2 + 1] - my) * openScaleY;
          const [wx, wy] = this._warpHeadPoint(lx, ly, neckOff);
          out[i * 2] = wx + ex * exp;
          out[i * 2 + 1] = wy + ey * exp;
        }
        const mouthAlpha = smoothstep(0.16, 0.42, p.mouthOpen);
        layer.alpha = Math.max(mouthAlpha, smoothstep(0.15, 0.45, exp) * 0.95);
      }

      // 7. EARRINGS (Left & Right swinging pendulums attached to earlobes)
      for (const [id, pivot, swingDeg] of [
        ["earring_left", [313, 294], physics.earringLeft.value],
        ["earring_right", [464, 282], physics.earringRight.value],
      ]) {
        const layer = this.layers[id];
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        const rad = (clamp(swingDeg, -24, 24) * Math.PI) / 180;
        for (let i = 0; i < layer.vertCount; i++) {
          const [rx, ry] = rotateAround(rest[i * 2], rest[i * 2 + 1], pivot[0], pivot[1], rad);
          const [wx, wy] = this._warpHeadPoint(rx, ry, neckOff);
          out[i * 2] = wx + ex * exp;
          out[i * 2 + 1] = wy + ey * exp;
        }
        layer.alpha = 1.0;
      }

      // 8. FRONT_HAIR_LEFT & FRONT_HAIR_RIGHT
      for (const [id, spring, anchorY, tipY] of [
        ["front_hair_left", physics.frontHairLeft, 215, 520],
        ["front_hair_right", physics.frontHairRight, 215, 420],
      ]) {
        const layer = this.layers[id];
        const rest = layer.restPos;
        const out = layer.positions;
        const [ex, ey] = layer.def.explodeOffset;
        for (let i = 0; i < layer.vertCount; i++) {
          const rx = rest[i * 2];
          const ry = rest[i * 2 + 1];
          const t = smoothstep(anchorY, tipY, ry);
          const bend = Math.pow(t, 1.6);
          const wave = Math.sin(this.time * 2.5 + ry * 0.02) * 1.6 * bend;
          const [hx, hy] = this._warpHeadPoint(rx, ry, neckOff);
          const [bx, by] = this._bodyTransform(rx, ry);
          const headWeight = 1.0 - smoothstep(250, tipY, ry) * 0.35;
          out[i * 2] = lerp(bx, hx, headWeight) + (spring.x.value + wave) * bend + ex * exp;
          out[i * 2 + 1] = lerp(by, hy, headWeight) + spring.y.value * bend + ey * exp;
        }
        layer.alpha = 1.0;
      }
    }
  }

  NS.IMG_W = IMG_W;
  NS.IMG_H = IMG_H;
  NS.EXPRESSIONS = EXPRESSIONS;
  NS.LAYER_DEFS = LAYER_DEFS;
  NS.CharacterRig = CharacterRig;
})(window);
