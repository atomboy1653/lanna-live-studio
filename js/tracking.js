/**
 * Multi-modal tracking controller: Cursor/Touch, Gyroscope Tilt, Webcam (MediaPipe FaceLandmarker),
 * Autonomous Idle, Blink generator, and Web Audio Microphone Lip-Sync.
 */
(function (global) {
  "use strict";

  const NS = (global.LannaStudio = global.LannaStudio || {});

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  class TrackingController {
    constructor(onStatusChange, onModeFallback) {
      this.mode = "cursor"; // "cursor" | "tilt" | "webcam" | "idle"
      this.onStatusChange = onStatusChange || (() => {});
      this.onModeFallback = onModeFallback || (() => {});

      this.time = 0;
      this.pointerX = 0;
      this.pointerY = 0;
      this.lastPointerMoveTime = 0;

      // Gyroscope tilt state
      this.tiltEnabled = false;
      this.tiltBaseBeta = null;
      this.tiltBaseGamma = null;
      this.tiltX = 0;
      this.tiltY = 0;
      this._onDeviceOrientation = this._handleOrientation.bind(this);

      // Blink scheduler
      this.nextBlinkAt = 2.6;
      this.blinkPhase = -1;
      this.blinkDuration = 0.16;
      this.doubleBlinkQueued = false;

      // Idle saccade target
      this.saccadeX = 0;
      this.saccadeY = 0;
      this.nextSaccadeAt = 1.8;

      // Webcam state
      this.videoEl = null;
      this.webcamStream = null;
      this.faceLandmarker = null;
      this.webcamLoading = false;
      this.lastVideoTime = -1;
      this.webcamPose = {
        angleX: 0,
        angleY: 0,
        angleZ: 0,
        eyeBallX: 0,
        eyeBallY: 0,
        eyeLOpen: 1,
        eyeROpen: 1,
        mouthOpen: 0,
        mouthSmile: 0,
      };

      // Mic lip-sync state
      this.micEnabled = false;
      this.micStream = null;
      this.audioCtx = null;
      this.analyser = null;
      this.audioData = null;
      this.micLevel = 0;
    }

    attachPointerListeners(stageEl, onClickImpulse) {
      const updateFromClient = (clientX, clientY) => {
        const rect = stageEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
        this.pointerX = clamp(nx, -1.15, 1.15);
        this.pointerY = clamp(ny, -1.15, 1.15);
        this.lastPointerMoveTime = this.time;
      };

      global.addEventListener("pointermove", (e) => {
        updateFromClient(e.clientX, e.clientY);
      });

      stageEl.addEventListener("pointerdown", (e) => {
        updateFromClient(e.clientX, e.clientY);
        this.triggerBlink();
        if (onClickImpulse) onClickImpulse();
      });
    }

    triggerBlink() {
      if (this.blinkPhase < 0) {
        this.blinkPhase = 0;
      }
    }

    _handleOrientation(e) {
      if (typeof e.beta !== "number" || typeof e.gamma !== "number") return;
      if (this.tiltBaseBeta === null) {
        this.tiltBaseBeta = e.beta;
        this.tiltBaseGamma = e.gamma;
      }
      const dGamma = clamp((e.gamma - this.tiltBaseGamma) / 28, -1, 1);
      const dBeta = clamp((e.beta - this.tiltBaseBeta) / 24, -1, 1);
      this.tiltX = dGamma;
      this.tiltY = dBeta;
    }

    async _startTilt() {
      if (!("DeviceOrientationEvent" in global)) {
        throw new Error("Motion sensors unavailable");
      }
      if (typeof DeviceOrientationEvent.requestPermission === "function") {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== "granted") {
          throw new Error("Motion sensor permission denied");
        }
      }
      this.tiltBaseBeta = null;
      this.tiltBaseGamma = null;
      this.tiltX = 0;
      this.tiltY = 0;
      global.addEventListener("deviceorientation", this._onDeviceOrientation);
      this.tiltEnabled = true;
    }

    stopTilt() {
      if (this.tiltEnabled) {
        global.removeEventListener("deviceorientation", this._onDeviceOrientation);
        this.tiltEnabled = false;
      }
    }

    async setMode(newMode) {
      if (newMode === this.mode && newMode !== "webcam" && newMode !== "tilt") return;

      if (newMode !== "webcam") this.stopWebcam();
      if (newMode !== "tilt") this.stopTilt();

      if (newMode === "cursor" || newMode === "idle") {
        this.mode = newMode;
        this.onStatusChange(
          newMode === "cursor" ? "Pointer tracking active" : "Autonomous idle motion"
        );
        return;
      }

      if (newMode === "tilt") {
        this.mode = "tilt";
        try {
          await this._startTilt();
          this.onStatusChange("Gyroscope tilt tracking active");
        } catch (err) {
          this.stopTilt();
          this.mode = "cursor";
          const msg = err && err.message ? err.message : "Sensor unavailable";
          this.onStatusChange(`Tilt unavailable (${msg}), using Touch`);
          this.onModeFallback("cursor");
        }
        return;
      }

      if (global.location.protocol === "file:") {
        this.mode = "cursor";
        this.onStatusChange("Webcam requires HTTPS or localhost, using Cursor");
        this.onModeFallback("cursor");
        return;
      }

      this.mode = "webcam";
      this.onStatusChange("Loading camera & face tracker...");
      try {
        await this._startWebcam();
        this.onStatusChange("Webcam face tracking active");
      } catch (err) {
        this.stopWebcam();
        this.mode = "cursor";
        const msg = err && err.message ? err.message : "Camera unavailable";
        this.onStatusChange(`Webcam unavailable (${msg}), using Cursor`);
        this.onModeFallback("cursor");
      }
    }

    async _startWebcam() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Browser mediaDevices API unavailable");
      }

      this.webcamLoading = true;
      try {
        this.webcamStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
          audio: false,
        });

        if (!this.videoEl) {
          this.videoEl = document.createElement("video");
          this.videoEl.playsInline = true;
          this.videoEl.muted = true;
        }
        this.videoEl.srcObject = this.webcamStream;
        await this.videoEl.play();

        if (!this.faceLandmarker) {
          const vision = await import(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs"
          );
          const fileset = await vision.FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm"
          );
          this.faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
              delegate: "GPU",
            },
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
            runningMode: "VIDEO",
            numFaces: 1,
          });
        }
      } finally {
        this.webcamLoading = false;
      }
    }

    stopWebcam() {
      if (this.webcamStream) {
        for (const track of this.webcamStream.getTracks()) {
          track.stop();
        }
        this.webcamStream = null;
      }
      if (this.videoEl) {
        this.videoEl.srcObject = null;
      }
    }

    async toggleMic() {
      if (this.micEnabled) {
        this.stopMic();
        return false;
      }
      if (global.location.protocol === "file:") {
        this.onStatusChange("Mic requires HTTPS or localhost");
        return false;
      }
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("Microphone API unavailable");
        }
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        this.audioCtx = new AudioCtx();
        const src = this.audioCtx.createMediaStreamSource(this.micStream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 512;
        this.analyser.smoothingTimeConstant = 0.55;
        src.connect(this.analyser);
        this.audioData = new Uint8Array(this.analyser.fftSize);
        this.micEnabled = true;
        this.onStatusChange("Microphone lip-sync active");
        return true;
      } catch (err) {
        this.stopMic();
        const msg = err && err.message ? err.message : "Permission denied";
        this.onStatusChange(`Microphone unavailable (${msg})`);
        return false;
      }
    }

    stopMic() {
      this.micEnabled = false;
      this.micLevel = 0;
      if (this.micStream) {
        for (const track of this.micStream.getTracks()) {
          track.stop();
        }
        this.micStream = null;
      }
      if (this.audioCtx) {
        this.audioCtx.close().catch(() => {});
        this.audioCtx = null;
      }
      this.analyser = null;
      this.audioData = null;
    }

    _updateMic() {
      if (!this.micEnabled || !this.analyser || !this.audioData) {
        this.micLevel = 0;
        return 0;
      }
      this.analyser.getByteTimeDomainData(this.audioData);
      let sumSq = 0;
      for (let i = 0; i < this.audioData.length; i++) {
        const n = (this.audioData[i] - 128) / 128;
        sumSq += n * n;
      }
      const rms = Math.sqrt(sumSq / this.audioData.length);
      const level = clamp((rms - 0.015) * 7.5, 0, 1);
      this.micLevel = this.micLevel * 0.45 + level * 0.55;
      return this.micLevel;
    }

    _updateWebcam() {
      if (
        this.mode !== "webcam" ||
        !this.faceLandmarker ||
        !this.videoEl ||
        this.videoEl.readyState < 2
      ) {
        return;
      }
      if (this.videoEl.currentTime === this.lastVideoTime) return;
      this.lastVideoTime = this.videoEl.currentTime;

      const result = this.faceLandmarker.detectForVideo(this.videoEl, performance.now());
      if (result.facialTransformationMatrixes && result.facialTransformationMatrixes.length > 0) {
        const m = result.facialTransformationMatrixes[0].data;
        const yaw = Math.atan2(m[8], m[10]) * (180 / Math.PI);
        const pitch = Math.asin(clamp(-m[9], -1, 1)) * (180 / Math.PI);
        const roll = Math.atan2(m[1], m[5]) * (180 / Math.PI);
        this.webcamPose.angleX = clamp(-yaw * 1.15, -30, 30);
        this.webcamPose.angleY = clamp(pitch * 1.15, -30, 30);
        this.webcamPose.angleZ = clamp(-roll * 0.95, -25, 25);
      }

      if (result.faceBlendshapes && result.faceBlendshapes.length > 0) {
        const map = new Map();
        for (const cat of result.faceBlendshapes[0].categories) {
          map.set(cat.categoryName, cat.score);
        }
        const blinkL = map.get("eyeBlinkLeft") || 0;
        const blinkR = map.get("eyeBlinkRight") || 0;
        this.webcamPose.eyeLOpen = clamp(1.0 - blinkL * 1.35, 0, 1);
        this.webcamPose.eyeROpen = clamp(1.0 - blinkR * 1.35, 0, 1);

        const lookX =
          ((map.get("eyeLookOutLeft") || 0) - (map.get("eyeLookInLeft") || 0)) * 0.5 +
          ((map.get("eyeLookInRight") || 0) - (map.get("eyeLookOutRight") || 0)) * 0.5;
        const lookY =
          ((map.get("eyeLookUpLeft") || 0) + (map.get("eyeLookUpRight") || 0)) * 0.5 -
          ((map.get("eyeLookDownLeft") || 0) + (map.get("eyeLookDownRight") || 0)) * 0.5;
        this.webcamPose.eyeBallX = clamp(-lookX * 2.2, -1, 1);
        this.webcamPose.eyeBallY = clamp(lookY * 2.2, -1, 1);

        const jawOpen = map.get("jawOpen") || 0;
        this.webcamPose.mouthOpen = clamp((jawOpen - 0.06) * 2.1, 0, 1);
        const smile =
          ((map.get("mouthSmileLeft") || 0) + (map.get("mouthSmileRight") || 0)) * 0.5;
        this.webcamPose.mouthSmile = clamp(smile * 1.4, 0, 1);
      }
    }

    _stepAutoBlink(dt) {
      if (this.blinkPhase >= 0) {
        this.blinkPhase += dt / this.blinkDuration;
        if (this.blinkPhase >= 1.0) {
          this.blinkPhase = -1;
          if (this.doubleBlinkQueued) {
            this.doubleBlinkQueued = false;
            this.nextBlinkAt = this.time + 0.14;
          } else {
            this.nextBlinkAt = this.time + 2.4 + Math.random() * 3.1;
            if (Math.random() < 0.18) this.doubleBlinkQueued = true;
          }
        }
      } else if (this.time >= this.nextBlinkAt) {
        this.blinkPhase = 0;
      }

      if (this.blinkPhase < 0) return 1.0;
      const p = this.blinkPhase;
      if (p < 0.4) {
        return clamp(1.0 - p / 0.4, 0, 1);
      }
      return clamp((p - 0.4) / 0.6, 0, 1);
    }

    sample(dt) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      this.time += safeDt;

      const micMouth = this._updateMic();
      const autoBlink = this._stepAutoBlink(safeDt);

      if (this.mode === "webcam" && this.faceLandmarker && !this.webcamLoading) {
        this._updateWebcam();
        return {
          angleX: this.webcamPose.angleX,
          angleY: this.webcamPose.angleY,
          angleZ: this.webcamPose.angleZ,
          eyeBallX: this.webcamPose.eyeBallX,
          eyeBallY: this.webcamPose.eyeBallY,
          eyeLOpen: this.webcamPose.eyeLOpen,
          eyeROpen: this.webcamPose.eyeROpen,
          mouthOpen: Math.max(this.webcamPose.mouthOpen, micMouth),
          mouthSmile: this.webcamPose.mouthSmile,
        };
      }

      const idleX = Math.sin(this.time * 0.72) * 3.2 + Math.sin(this.time * 1.27) * 1.4;
      const idleY = Math.sin(this.time * 0.95 + 0.8) * 2.1;
      const idleZ = Math.sin(this.time * 0.61 + 0.4) * 2.4;

      if (this.time >= this.nextSaccadeAt) {
        this.nextSaccadeAt = this.time + 1.4 + Math.random() * 2.6;
        this.saccadeX = (Math.random() - 0.5) * 0.48;
        this.saccadeY = (Math.random() - 0.5) * 0.34;
      }

      if (this.mode === "idle") {
        return {
          angleX: idleX * 1.6,
          angleY: idleY * 1.4,
          angleZ: idleZ * 1.5,
          eyeBallX: this.saccadeX,
          eyeBallY: this.saccadeY,
          eyeLOpen: autoBlink,
          eyeROpen: autoBlink,
          mouthOpen: micMouth,
          mouthSmile: 0,
        };
      }

      if (this.mode === "tilt") {
        return {
          angleX: this.tiltX * 24.0 + idleX * 0.35,
          angleY: this.tiltY * 16.0 + idleY * 0.35,
          angleZ: this.tiltX * -11.0 + idleZ * 0.35,
          eyeBallX: clamp(this.tiltX * 0.9 + this.saccadeX * 0.25, -1, 1),
          eyeBallY: clamp(-this.tiltY * 0.8 + this.saccadeY * 0.25, -1, 1),
          eyeLOpen: autoBlink,
          eyeROpen: autoBlink,
          mouthOpen: micMouth,
          mouthSmile: 0,
        };
      }

      const sinceMove = this.time - this.lastPointerMoveTime;
      const idleMix = clamp((sinceMove - 2.0) / 3.0, 0.15, 0.75);

      const px = this.pointerX;
      const py = this.pointerY;

      return {
        angleX: px * 21.0 + idleX * idleMix,
        angleY: py * 14.0 + idleY * idleMix,
        angleZ: px * -8.5 + idleZ * idleMix,
        eyeBallX: clamp(px * 0.85 + this.saccadeX * idleMix * 0.4, -1, 1),
        eyeBallY: clamp(-py * 0.75 + this.saccadeY * idleMix * 0.4, -1, 1),
        eyeLOpen: autoBlink,
        eyeROpen: autoBlink,
        mouthOpen: micMouth,
        mouthSmile: 0,
      };
    }
  }

  NS.TrackingController = TrackingController;
})(window);
