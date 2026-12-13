# Lanna Live Studio

Interactive Live2D-style WebGL2 character studio featuring a traditional Northern Thai dress character split into movable RGBA PNG layers and animated in real time with 2nd-order spring-damper physics.

## Features

- **14 Separated RGBA Layers**: Back hair, body & sabai dress, head & face, left/right front hair locks, swinging gold earrings, eye-socket masks, independent irises, and expression overlays (`eyes_closed`, `eyes_happy`, `eyes_sleepy`, `mouth_open`).
- **Real-Time WebGL2 Mesh Rig**: Pseudo-3D head yaw/pitch/roll perspective warp, chest breathing expansion, quadratic hair pendulum physics, and live wireframe mesh & `Explode layers` inspection.
- **Desktop & Mobile Auto-Swap**: `js/viewport-router.js` detects mobile devices or narrow viewports (`<= 820px`) and automatically routes between the desktop studio (`index.html`) and the touch-first mobile studio (`mobile.html`).
- **Offline `file://` Ready**: Double-clicking `index.html` or `mobile.html` directly from disk loads the bundled PNG atlas (`js/assets-inline.js`) without CORS issues.
- **Multi-Modal Tracking**: Pointer/touch gaze, mobile gyroscope tilt (`DeviceOrientationEvent`), autonomous idle motion, webcam face tracking (MediaPipe FaceLandmarker over HTTPS/localhost), and microphone lip-sync.

## Running Locally

- **Offline (Zero Server)**: Double-click `index.html` (or `mobile.html`). Note that webcam and microphone permissions require HTTPS or `localhost`.
- **Local HTTP Server (All Features)**:
  ```bash
  python -m http.server 8765
  ```
  Then open `http://localhost:8765/`.

## Publishing to GitHub Pages

This folder is configured with `.nojekyll` and `.github/workflows/deploy.yml`:

1. Commit and push this folder to a GitHub repository on the `main` branch:
   ```bash
   git add .
   git commit -m "Initial Lanna Live Studio release"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. In your GitHub repository go to **Settings -> Pages**, set **Source** to **GitHub Actions**, and your site will deploy automatically.
