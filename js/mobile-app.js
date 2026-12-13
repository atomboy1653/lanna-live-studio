/**
 * Lanna Live Studio mobile bootstrap and touch-first sheet UI.
 */
(function (global) {
  "use strict";

  const { PhysicsRig, CharacterRig, LAYER_DEFS, WebGLMeshRenderer, TrackingController, ensureOfflineAssets } =
    global.LannaStudio;

  const canvas = document.getElementById("mStageCanvas");
  const stageWrap = document.getElementById("mStageWrap");
  const statusEl = document.getElementById("mStatus");
  const dockEl = document.getElementById("mDock");

  const sheetEl = document.getElementById("mSheet");
  const sheetScrim = document.getElementById("mSheetScrim");
  const sheetOpenBtn = document.getElementById("mSheetOpen");
  const sheetCloseBtn = document.getElementById("mSheetClose");
  const micToggle = document.getElementById("mMicToggle");
  const showMeshEl = document.getElementById("mShowMesh");

  const telX = document.getElementById("mTelX");
  const telY = document.getElementById("mTelY");
  const telZ = document.getElementById("mTelZ");
  const telFps = document.getElementById("mTelFps");

  const DEFAULT_SETTINGS = {
    hairPhysics: 1.0,
    breathing: 1.0,
    trackingDepth: 1.0,
    breeze: 0.35,
    explode: 0.0,
    showMesh: false,
  };

  const settings = { ...DEFAULT_SETTINGS };
  const physics = new PhysicsRig();
  const rig = new CharacterRig();

  let renderer = null;
  try {
    renderer = new WebGLMeshRenderer(canvas, { bottomPadPx: 108 });
  } catch (err) {
    statusEl.textContent = err.message || "WebGL2 unavailable";
  }

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function updateBottomPad() {
    if (!renderer || !dockEl) return;
    const dockRect = dockEl.getBoundingClientRect();
    const stageRect = stageWrap.getBoundingClientRect();
    const overlap = Math.max(0, stageRect.bottom - dockRect.top + 8);
    renderer.setBottomPad(overlap);
  }

  function setSheetOpen(open) {
    sheetEl.classList.toggle("is-open", open);
    sheetEl.setAttribute("aria-hidden", String(!open));
    sheetScrim.hidden = !open;
    sheetOpenBtn.setAttribute("aria-expanded", String(open));
  }

  sheetOpenBtn.addEventListener("click", () => setSheetOpen(true));
  sheetCloseBtn.addEventListener("click", () => setSheetOpen(false));
  sheetScrim.addEventListener("click", () => setSheetOpen(false));

  const modeButtons = Array.from(document.querySelectorAll(".m-seg-btn[data-mode]"));
  function setActiveModeButton(mode) {
    for (const btn of modeButtons) {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  const tracker = new TrackingController(setStatus, (fallbackMode) => {
    setActiveModeButton(fallbackMode);
  });

  tracker.attachPointerListeners(stageWrap, () => {
    physics.impulseAll(1.0);
  });

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode;
      setActiveModeButton(mode);
      tracker.setMode(mode);
    });
  }

  micToggle.addEventListener("click", async () => {
    const on = await tracker.toggleMic();
    micToggle.setAttribute("aria-pressed", String(on));
  });

  const expButtons = Array.from(document.querySelectorAll("#mExpGrid .m-chip"));
  function setExpressionUI(expName) {
    rig.setExpression(expName);
    for (const b of expButtons) {
      const active = b.dataset.exp === expName;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    }
  }
  for (const btn of expButtons) {
    btn.addEventListener("click", () => setExpressionUI(btn.dataset.exp));
  }

  const backdropButtons = Array.from(document.querySelectorAll("#mBackdropGrid .m-chip"));
  function setBackdropUI(backdropName) {
    document.body.dataset.backdrop = backdropName;
    for (const b of backdropButtons) {
      const active = b.dataset.backdrop === backdropName;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    }
  }
  for (const btn of backdropButtons) {
    btn.addEventListener("click", () => setBackdropUI(btn.dataset.backdrop));
  }

  const sliderResetters = [];
  function bindSlider(inputId, valId, key, formatFn) {
    const input = document.getElementById(inputId);
    const label = document.getElementById(valId);
    const update = () => {
      const v = parseFloat(input.value);
      settings[key] = v;
      label.textContent = formatFn(v);
    };
    input.addEventListener("input", update);
    update();
    sliderResetters.push(() => {
      input.value = String(DEFAULT_SETTINGS[key]);
      update();
    });
  }

  bindSlider("mCtrlHairPhysics", "mValHairPhysics", "hairPhysics", (v) => v.toFixed(2));
  bindSlider("mCtrlBreathing", "mValBreathing", "breathing", (v) => v.toFixed(2));
  bindSlider("mCtrlDepth", "mValDepth", "trackingDepth", (v) => v.toFixed(2));
  bindSlider("mCtrlBreeze", "mValBreeze", "breeze", (v) => v.toFixed(2));
  bindSlider("mCtrlExplode", "mValExplode", "explode", (v) => `${Math.round(v * 100)}%`);

  showMeshEl.addEventListener("change", () => {
    settings.showMesh = showMeshEl.checked;
  });

  const layerToggles = document.getElementById("mLayerToggles");
  const layerCheckboxes = [];
  for (const def of LAYER_DEFS) {
    const label = document.createElement("label");
    label.className = "m-layer-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = true;
    cb.addEventListener("change", () => {
      rig.visibility[def.id] = cb.checked;
    });
    const span = document.createElement("span");
    span.textContent = def.label;
    label.append(cb, span);
    layerToggles.appendChild(label);
    layerCheckboxes.push({ id: def.id, cb });
  }

  function resetAll() {
    setExpressionUI("neutral");
    setBackdropUI("teak");
    for (const resetSlider of sliderResetters) {
      resetSlider();
    }
    settings.showMesh = DEFAULT_SETTINGS.showMesh;
    showMeshEl.checked = DEFAULT_SETTINGS.showMesh;
    for (const { id, cb } of layerCheckboxes) {
      cb.checked = true;
      rig.visibility[id] = true;
    }
    setStatus("Settings reset to defaults");
  }

  document.getElementById("mResetQuick").addEventListener("click", resetAll);
  document.getElementById("mResetSheet").addEventListener("click", resetAll);

  async function start() {
    if (!renderer) return;

    try {
      await ensureOfflineAssets();
      await renderer.initRig(rig);
      setStatus("Touch tracking active");
    } catch (err) {
      setStatus(err.message || "Failed to load layer PNGs");
      return;
    }

    updateBottomPad();
    const ro = new ResizeObserver(() => {
      renderer.resize();
      updateBottomPad();
    });
    ro.observe(stageWrap);
    ro.observe(dockEl);

    let lastTs = performance.now();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let telTimer = 0;

    function frame(now) {
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      const trackingOut = tracker.sample(dt);
      rig.update(dt, trackingOut, physics, settings);
      renderer.render(rig, settings.showMesh);

      fpsAccum += dt;
      fpsFrames++;
      telTimer += dt;
      if (telTimer >= 0.12) {
        telX.textContent = rig.params.angleX.toFixed(1);
        telY.textContent = rig.params.angleY.toFixed(1);
        telZ.textContent = rig.params.angleZ.toFixed(1);
        if (fpsAccum >= 0.4) {
          telFps.textContent = String(Math.round(fpsFrames / fpsAccum));
          fpsAccum = 0;
          fpsFrames = 0;
        }
        telTimer = 0;
      }

      global.requestAnimationFrame(frame);
    }

    global.requestAnimationFrame(frame);
  }

  start();
})(window);
