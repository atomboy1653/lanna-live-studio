/**
 * Lanna Live Studio desktop bootstrap and UI wiring (works over http/https and file://).
 */
(function (global) {
  "use strict";

  const { PhysicsRig, CharacterRig, LAYER_DEFS, WebGLMeshRenderer, TrackingController, ensureOfflineAssets } =
    global.LannaStudio;

  const canvas = document.getElementById("stageCanvas");
  const stageWrap = document.getElementById("stageWrap");
  const stageStatus = document.getElementById("stageStatus");
  const controlDrawer = document.getElementById("controlDrawer");
  const drawerToggle = document.getElementById("drawerToggle");
  const micToggle = document.getElementById("micToggle");

  const telX = document.getElementById("telX");
  const telY = document.getElementById("telY");
  const telZ = document.getElementById("telZ");
  const telFps = document.getElementById("telFps");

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
    renderer = new WebGLMeshRenderer(canvas);
  } catch (err) {
    stageStatus.textContent = err.message || "WebGL2 unavailable";
  }

  function setStatus(text) {
    stageStatus.textContent = text;
  }

  const modeButtons = Array.from(document.querySelectorAll(".seg-btn[data-mode]"));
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

  drawerToggle.addEventListener("click", () => {
    const collapsed = controlDrawer.classList.toggle("is-collapsed");
    drawerToggle.setAttribute("aria-expanded", String(!collapsed));
  });

  const expButtons = Array.from(document.querySelectorAll("#expressionGrid .choice-btn"));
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

  const backdropButtons = Array.from(document.querySelectorAll("#backdropGrid .choice-btn"));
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

  bindSlider("ctrlHairPhysics", "valHairPhysics", "hairPhysics", (v) => v.toFixed(2));
  bindSlider("ctrlBreathing", "valBreathing", "breathing", (v) => v.toFixed(2));
  bindSlider("ctrlDepth", "valDepth", "trackingDepth", (v) => v.toFixed(2));
  bindSlider("ctrlBreeze", "valBreeze", "breeze", (v) => v.toFixed(2));
  bindSlider("ctrlExplode", "valExplode", "explode", (v) => `${Math.round(v * 100)}%`);

  const showMeshEl = document.getElementById("ctrlShowMesh");
  showMeshEl.addEventListener("change", () => {
    settings.showMesh = showMeshEl.checked;
  });

  const layerToggles = document.getElementById("layerToggles");
  const layerCheckboxes = [];
  for (const def of LAYER_DEFS) {
    const label = document.createElement("label");
    label.className = "layer-item";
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

  const resetSettingsBtn = document.getElementById("resetSettings");
  resetSettingsBtn.addEventListener("click", () => {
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
  });

  if (global.innerWidth <= 820) {
    controlDrawer.classList.add("is-collapsed");
    drawerToggle.setAttribute("aria-expanded", "false");
  }

  async function start() {
    if (!renderer) return;

    try {
      await ensureOfflineAssets();
      await renderer.initRig(rig);
      setStatus("Pointer tracking active");
    } catch (err) {
      setStatus(err.message || "Failed to load layer PNGs");
      return;
    }

    const ro = new ResizeObserver(() => renderer.resize());
    ro.observe(stageWrap);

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
