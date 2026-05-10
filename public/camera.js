(function () {
  const stage = document.getElementById("camera-stage");
  if (!stage) return;

  const video = document.getElementById("preview");
  const canvas = document.getElementById("canvas");
  const countdown = document.getElementById("countdown");
  const status = document.getElementById("camera-status");
  const viewport = document.getElementById("camera-viewport");
  const captureBtn = document.getElementById("capture-btn");
  const retryBtn = document.getElementById("retry-btn");
  const zoomInBtn = document.getElementById("zoom-in-btn");
  const zoomOutBtn = document.getElementById("zoom-out-btn");
  const errorBox = document.getElementById("camera-error");

  const VIEW_W = 172;
  const VIEW_H = 288;

  let stream = null;
  let videoW = 0, videoH = 0;
  let stageW = 0, stageH = 0;
  let scale = 1, minScale = 1;
  const maxScale = 8;
  let tx = 0, ty = 0;

  // States: "loading" | "live" | "countdown" | "error"
  function setState(state) {
    stage.dataset.state = state;
    const isFraming = state === "live" || state === "countdown";
    video.hidden = !isFraming;
    viewport.hidden = !isFraming;
    countdown.hidden = state !== "countdown";
    status.hidden = state !== "loading";
    captureBtn.hidden = state !== "live";
    zoomInBtn.hidden = state !== "live";
    zoomOutBtn.hidden = state !== "live";
    retryBtn.hidden = state !== "error";
  }

  function showError(msg) {
    errorBox.hidden = false;
    errorBox.textContent = msg;
    setState("error");
  }
  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }

  function viewportRect() {
    return {
      x: (stageW - VIEW_W) / 2,
      y: (stageH - VIEW_H) / 2,
      w: VIEW_W,
      h: VIEW_H,
    };
  }

  function clamp() {
    const vp = viewportRect();
    const dispW = videoW * scale;
    const dispH = videoH * scale;
    const minTx = vp.x + vp.w - dispW;
    const maxTx = vp.x;
    const minTy = vp.y + vp.h - dispH;
    const maxTy = vp.y;
    tx = Math.min(maxTx, Math.max(minTx, tx));
    ty = Math.min(maxTy, Math.max(minTy, ty));
  }

  function applyTransform() {
    video.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  function recomputeStageSize() {
    const r = stage.getBoundingClientRect();
    stageW = r.width;
    stageH = r.height;
  }

  function recomputeMinScale() {
    minScale = Math.max(VIEW_W / videoW, VIEW_H / videoH);
  }

  function fitInitial() {
    recomputeStageSize();
    recomputeMinScale();
    scale = minScale;
    tx = (stageW - videoW * scale) / 2;
    ty = (stageH - videoH * scale) / 2;
    applyTransform();
  }

  function setScalePivot(newScale, pivotX, pivotY) {
    newScale = Math.min(maxScale, Math.max(minScale, newScale));
    if (newScale === scale) return;
    const ix = (pivotX - tx) / scale;
    const iy = (pivotY - ty) / scale;
    scale = newScale;
    tx = pivotX - ix * scale;
    ty = pivotY - iy * scale;
    clamp();
    applyTransform();
  }

  // Pointer events: drag to pan, two-pointer pinch to zoom
  let drag = null;
  const activePointers = new Map();
  let pinch = null;

  function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function midpoint(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  stage.addEventListener("pointerdown", (e) => {
    if (stage.dataset.state !== "live") return;
    if (e.target.closest("button, a")) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    activePointers.set(e.pointerId, p);
    if (activePointers.size === 1) {
      drag = { x: p.x, y: p.y, startTx: tx, startTy: ty };
      try { stage.setPointerCapture(e.pointerId); } catch {}
    } else if (activePointers.size === 2) {
      drag = null;
      const [a, b] = [...activePointers.values()];
      pinch = {
        startDist: distance(a, b),
        startScale: scale,
        startMid: midpoint(a, b),
        startTx: tx,
        startTy: ty,
      };
    }
  });

  stage.addEventListener("pointermove", (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const r = stage.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    activePointers.set(e.pointerId, p);
    if (activePointers.size === 1 && drag) {
      tx = drag.startTx + (p.x - drag.x);
      ty = drag.startTy + (p.y - drag.y);
      clamp();
      applyTransform();
    } else if (activePointers.size === 2 && pinch) {
      const [a, b] = [...activePointers.values()];
      const d = distance(a, b);
      if (pinch.startDist <= 0) return;
      const newScale = Math.min(
        maxScale,
        Math.max(minScale, pinch.startScale * (d / pinch.startDist))
      );
      const ix = (pinch.startMid.x - pinch.startTx) / pinch.startScale;
      const iy = (pinch.startMid.y - pinch.startTy) / pinch.startScale;
      scale = newScale;
      tx = pinch.startMid.x - ix * scale;
      ty = pinch.startMid.y - iy * scale;
      clamp();
      applyTransform();
    }
  });

  function endPointer(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinch = null;
    if (activePointers.size === 0) drag = null;
  }
  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);
  stage.addEventListener("pointerleave", endPointer);

  stage.addEventListener("wheel", (e) => {
    if (stage.dataset.state !== "live") return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const factor = Math.exp(-e.deltaY * 0.0015);
    setScalePivot(scale * factor, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  zoomInBtn.addEventListener("click", () => {
    setScalePivot(scale * 1.2, stageW / 2, stageH / 2);
  });
  zoomOutBtn.addEventListener("click", () => {
    setScalePivot(scale / 1.2, stageW / 2, stageH / 2);
  });

  async function startCamera() {
    clearError();
    setState("loading");
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      video.srcObject = stream;
      // Wait for video metadata so we know the natural dimensions.
      if (!video.videoWidth) {
        await new Promise((resolve) =>
          video.addEventListener("loadedmetadata", resolve, { once: true })
        );
      }
      await video.play();
      videoW = video.videoWidth;
      videoH = video.videoHeight;
      if (!videoW || !videoH) throw new Error("no video dimensions");
      // Size the video element to its natural size; CSS transform scales it.
      video.style.width = videoW + "px";
      video.style.height = videoH + "px";
      fitInitial();
      setState("live");
    } catch (err) {
      const msg =
        err && err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access in your browser, then tap Try again."
          : "Could not start camera: " +
            (err && err.message ? err.message : err);
      showError(msg);
    }
  }

  async function runCountdown() {
    setState("countdown");
    for (const n of [3, 2, 1]) {
      countdown.textContent = String(n);
      await new Promise((r) => setTimeout(r, 800));
    }
    countdown.textContent = "";
  }

  function ensurePhotoGrid() {
    let grid = document.getElementById("user-photos");
    if (grid) return grid;
    const heading = document.createElement("h2");
    heading.textContent = "Your photos";
    grid = document.createElement("ul");
    grid.id = "user-photos";
    grid.className = "photo-grid";
    const section = document.getElementById("capture-section");
    const signOut = section.querySelector("form.inline");
    section.insertBefore(heading, signOut);
    section.insertBefore(grid, signOut);
    return grid;
  }

  async function takeAndSave() {
    if (!stream) return;
    captureBtn.disabled = true;
    try {
      await runCountdown();

      // Source rect in video native pixels = the visible viewport region.
      const vp = viewportRect();
      const srcX = (vp.x - tx) / scale;
      const srcY = (vp.y - ty) / scale;
      const srcW = vp.w / scale;
      const srcH = vp.h / scale;

      canvas.width = VIEW_W;
      canvas.height = VIEW_H;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, VIEW_W, VIEW_H);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );
      if (!blob) {
        showError("Capture failed.");
        return;
      }

      // Back to live preview immediately; upload happens in the background.
      setState("live");

      const fd = new FormData();
      fd.append("photo", blob, "photo.jpg");
      const resp = await fetch("/photo", {
        method: "POST",
        body: fd,
        headers: { "HX-Request": "true" },
      });
      if (!resp.ok) {
        showError("Save failed: " + resp.status + " " + (await resp.text()));
        return;
      }
      const html = await resp.text();
      const grid = ensurePhotoGrid();
      grid.insertAdjacentHTML("afterbegin", html);
      if (window.htmx) {
        window.htmx.process(grid.firstElementChild);
      }
    } finally {
      captureBtn.disabled = false;
    }
  }

  captureBtn.addEventListener("click", takeAndSave);
  retryBtn.addEventListener("click", startCamera);

  window.addEventListener("resize", () => {
    if (!videoW) return;
    recomputeStageSize();
    clamp();
    applyTransform();
  });

  startCamera();
})();
