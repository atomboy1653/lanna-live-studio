/**
 * WebGL2 2D textured mesh renderer with premultiplied-alpha compositing,
 * eye-socket alpha masking, blush tinting, wireframe mesh overlay,
 * and automatic file:// inline PNG bundle support.
 */
(function (global) {
  "use strict";

  const NS = (global.LannaStudio = global.LannaStudio || {});

  const VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec2 aMaskUv;

uniform vec2 uCanvasSize;
uniform vec4 uViewRect;

out vec2 vUv;
out vec2 vMaskUv;

void main() {
  vec2 screenPx = uViewRect.xy + aPos * uViewRect.zw;
  vec2 clip = (screenPx / uCanvasSize) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUv = aUv;
  vMaskUv = aMaskUv;
}
`;

  const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec2 vMaskUv;

uniform sampler2D uTex;
uniform sampler2D uMaskTex;
uniform float uUseMask;
uniform float uAlpha;
uniform float uBlush;

out vec4 outColor;

void main() {
  vec4 tex = texture(uTex, vUv);
  if (tex.a < 0.002) discard;

  float m = 1.0;
  if (uUseMask > 0.5) {
    m = texture(uMaskTex, vMaskUv).a;
  }

  float a = tex.a * m * uAlpha;
  if (a < 0.002) discard;

  vec3 rgb = tex.rgb / max(tex.a, 0.001);

  if (uBlush > 0.01) {
    vec2 px = vUv * vec2(768.0, 1024.0);
    float dL = length((px - vec2(326.0, 282.0)) / vec2(26.0, 14.0));
    float dR = length((px - vec2(428.0, 272.0)) / vec2(26.0, 14.0));
    float blushField = exp(-dL * dL * 1.4) + exp(-dR * dR * 1.4);
    vec3 blushTint = vec3(0.96, 0.48, 0.46);
    rgb = mix(rgb, blushTint, clamp(blushField * uBlush * 0.28, 0.0, 0.35));
  }

  outColor = vec4(rgb * a, a);
}
`;

  const WIRE_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
uniform vec2 uCanvasSize;
uniform vec4 uViewRect;

void main() {
  vec2 screenPx = uViewRect.xy + aPos * uViewRect.zw;
  vec2 clip = (screenPx / uCanvasSize) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

  const WIRE_FRAG_SRC = `#version 300 es
precision highp float;
uniform vec4 uWireColor;
out vec4 outColor;
void main() {
  outColor = uWireColor;
}
`;

  function compileShader(gl, type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader compile error: ${info}`);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      throw new Error(`Program link error: ${info}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  function ensureOfflineAssets() {
    if (global.location.protocol !== "file:" || global.LANNA_INLINE_ASSETS) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "js/assets-inline.js";
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new Error("Could not load offline bundle js/assets-inline.js"));
      document.head.appendChild(script);
    });
  }

  function loadImage(url) {
    const inlineMap = global.LANNA_INLINE_ASSETS;
    const src = inlineMap && inlineMap[url] ? inlineMap[url] : url;
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
      img.src = src;
    });
  }

  class WebGLMeshRenderer {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.bottomPadPx = options.bottomPadPx || 0;
      const gl = canvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      if (!gl) {
        throw new Error("WebGL2 is not supported in this browser.");
      }
      this.gl = gl;

      this.prog = createProgram(gl, VERT_SRC, FRAG_SRC);
      this.wireProg = createProgram(gl, WIRE_VERT_SRC, WIRE_FRAG_SRC);

      this.loc = {
        canvasSize: gl.getUniformLocation(this.prog, "uCanvasSize"),
        viewRect: gl.getUniformLocation(this.prog, "uViewRect"),
        tex: gl.getUniformLocation(this.prog, "uTex"),
        maskTex: gl.getUniformLocation(this.prog, "uMaskTex"),
        useMask: gl.getUniformLocation(this.prog, "uUseMask"),
        alpha: gl.getUniformLocation(this.prog, "uAlpha"),
        blush: gl.getUniformLocation(this.prog, "uBlush"),
      };

      this.wireLoc = {
        canvasSize: gl.getUniformLocation(this.wireProg, "uCanvasSize"),
        viewRect: gl.getUniformLocation(this.wireProg, "uViewRect"),
        wireColor: gl.getUniformLocation(this.wireProg, "uWireColor"),
      };

      this.gpuLayers = new Map();
      this.whiteFallbackTex = this._create1x1Texture(255, 255, 255, 255);
      this.viewRect = [0, 0, NS.IMG_W, NS.IMG_H];
      this.dpr = Math.min(global.devicePixelRatio || 1, 2);
    }

    _create1x1Texture(r, g, b, a) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([r, g, b, a])
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    }

    _uploadTexture(img) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    }

    async initRig(rig) {
      const gl = this.gl;
      const loads = rig.layerOrder.map(async (id) => {
        const layer = rig.layers[id];
        const img = await loadImage(layer.def.file);
        const tex = this._uploadTexture(img);
        let maskTex = this.whiteFallbackTex;
        let hasMask = false;
        if (layer.def.maskFile) {
          const mImg = await loadImage(layer.def.maskFile);
          maskTex = this._uploadTexture(mImg);
          hasMask = true;
        }

        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        const posBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferData(gl.ARRAY_BUFFER, layer.positions, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        const uvBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
        gl.bufferData(gl.ARRAY_BUFFER, layer.uv, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);

        const maskUvBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, maskUvBuf);
        gl.bufferData(gl.ARRAY_BUFFER, layer.maskUv, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

        const ibo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, layer.indices, gl.STATIC_DRAW);

        const wireVao = gl.createVertexArray();
        gl.bindVertexArray(wireVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const wireIbo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIbo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, layer.lineIndices, gl.STATIC_DRAW);

        gl.bindVertexArray(null);

        this.gpuLayers.set(id, {
          tex,
          maskTex,
          hasMask,
          vao,
          posBuf,
          maskUvBuf,
          indexCount: layer.indices.length,
          wireVao,
          wireCount: layer.lineIndices.length,
        });
      });

      await Promise.all(loads);
    }

    setBottomPad(px) {
      this.bottomPadPx = px;
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.dpr = Math.min(global.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * this.dpr));
      const h = Math.max(1, Math.round(rect.height * this.dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    computeViewRect(explode = 0) {
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      const usableH = Math.max(200, ch - this.bottomPadPx * this.dpr);
      const zoom = 1.0 - explode * 0.28;
      const padFactor = 0.98 * zoom;
      const scale = Math.min((cw * padFactor) / NS.IMG_W, (usableH * padFactor) / NS.IMG_H);
      const drawW = NS.IMG_W * scale;
      const drawH = NS.IMG_H * scale;
      const offX = (cw - drawW) * 0.5 - explode * 28 * scale;
      const offY = usableH - drawH - (usableH - drawH) * 0.45 * explode;
      this.viewRect = [offX, offY, scale, scale];
      return this.viewRect;
    }

    render(rig, showMesh = false) {
      const gl = this.gl;
      this.resize();
      const view = this.computeViewRect(rig.params.explode);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(this.prog);
      gl.uniform2f(this.loc.canvasSize, this.canvas.width, this.canvas.height);
      gl.uniform4fv(this.loc.viewRect, view);
      gl.uniform1i(this.loc.tex, 0);
      gl.uniform1i(this.loc.maskTex, 1);

      for (const id of rig.layerOrder) {
        if (!rig.visibility[id]) continue;
        const layer = rig.layers[id];
        if (layer.alpha < 0.005) continue;

        const gpu = this.gpuLayers.get(id);
        if (!gpu) continue;

        gl.bindBuffer(gl.ARRAY_BUFFER, gpu.posBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, layer.positions);

        if (gpu.hasMask) {
          gl.bindBuffer(gl.ARRAY_BUFFER, gpu.maskUvBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, layer.maskUv);
        }

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, gpu.tex);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, gpu.maskTex);

        gl.uniform1f(this.loc.useMask, gpu.hasMask ? 1.0 : 0.0);
        gl.uniform1f(this.loc.alpha, layer.alpha);
        gl.uniform1f(this.loc.blush, layer.def.supportsBlush ? layer.blush : 0.0);

        gl.bindVertexArray(gpu.vao);
        gl.drawElements(gl.TRIANGLES, gpu.indexCount, gl.UNSIGNED_SHORT, 0);
      }

      if (showMesh) {
        gl.useProgram(this.wireProg);
        gl.uniform2f(this.wireLoc.canvasSize, this.canvas.width, this.canvas.height);
        gl.uniform4fv(this.wireLoc.viewRect, view);
        gl.uniform4f(this.wireLoc.wireColor, 0.85, 0.69, 0.36, 0.38);

        for (const id of rig.layerOrder) {
          if (!rig.visibility[id]) continue;
          const layer = rig.layers[id];
          if (layer.alpha < 0.02) continue;
          const gpu = this.gpuLayers.get(id);
          if (!gpu) continue;
          gl.bindVertexArray(gpu.wireVao);
          gl.drawElements(gl.LINES, gpu.wireCount, gl.UNSIGNED_SHORT, 0);
        }
      }

      gl.bindVertexArray(null);
    }
  }

  NS.ensureOfflineAssets = ensureOfflineAssets;
  NS.WebGLMeshRenderer = WebGLMeshRenderer;
})(window);
