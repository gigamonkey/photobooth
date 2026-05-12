(function () {
  // ── DOM ────────────────────────────────────────────────────────────────
  const frame = document.getElementById("frame");
  if (!frame) return;

  const carouselImage = document.getElementById("carousel-image");
  const starBtn = document.getElementById("star-btn");
  const starIcon = document.getElementById("star-icon");
  const deleteBtn = document.getElementById("delete-btn");

  const video = document.getElementById("preview");
  const canvas = document.getElementById("canvas");
  const cameraStatus = document.getElementById("camera-status");
  const viewport = document.getElementById("camera-viewport");
  const countdown = document.getElementById("countdown");

  const nameDisplay = document.getElementById("name-display");
  const editNameBtn = document.getElementById("edit-name-btn");
  const nameInput = document.getElementById("name-input");

  const prevBtn = document.getElementById("prev-btn");
  const nextBtn = document.getElementById("next-btn");
  const actionBtn = document.getElementById("action-btn");
  const actionIcon = document.getElementById("action-icon");
  const backBtn = document.getElementById("back-btn");
  const retryBtn = document.getElementById("retry-btn");
  const switchCameraBtn = document.getElementById("switch-camera-btn");
  const cameraHint = document.getElementById("camera-hint");
  const errorBox = document.getElementById("camera-error");

  // ── Constants ──────────────────────────────────────────────────────────
  const maxScale = 8;

  // ── State ──────────────────────────────────────────────────────────────
  // Initial photo list comes from the server, newest first.
  let photos = (() => {
    try {
      return JSON.parse(document.getElementById("initial-photos").textContent);
    } catch {
      return [];
    }
  })();

  // 'carousel' or 'camera'
  let mode = photos.length > 0 ? "carousel" : "camera";

  // Carousel state
  let carouselIndex = (() => {
    const i = photos.findIndex((p) => p.is_current);
    return i >= 0 ? i : 0;
  })();

  // Camera state: "idle" | "loading" | "live" | "countdown" | "error"
  let cameraState = "idle";

  // Camera transform / video metadata
  let stream = null;
  let videoW = 0, videoH = 0;
  let stageW = 0, stageH = 0;
  let viewW = 0, viewH = 0;
  let scale = 1, minScale = 1;
  let tx = 0, ty = 0;
  let currentFacing = "user";
  let hasMultipleCameras = false;

  // ── Error handling ─────────────────────────────────────────────────────
  function showError(msg) {
    errorBox.hidden = false;
    errorBox.textContent = msg;
  }
  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }

  // ── Render ─────────────────────────────────────────────────────────────
  function currentPhoto() {
    return photos[carouselIndex];
  }

  function render() {
    frame.dataset.mode = mode;
    frame.dataset.state = cameraState;

    const isCarousel = mode === "carousel";
    const inCameraLoad = mode === "camera" && cameraState === "loading";
    const inCameraLive = mode === "camera" && (cameraState === "live" || cameraState === "countdown");
    const inCameraError = mode === "camera" && cameraState === "error";
    // iOS WebKit (and therefore Chrome on iOS) refuses to play media on
    // display:none video elements. Keep the <video> in the layout during
    // the loading state too — the status overlay covers it visually.
    const videoNeedsLayout = inCameraLoad || inCameraLive;

    // Carousel pieces
    const p = isCarousel ? currentPhoto() : null;
    carouselImage.hidden = !p;
    starBtn.hidden = !p;
    deleteBtn.hidden = !p;
    if (p) {
      const targetSrc = `/photos/${p.filename}`;
      if (carouselImage.getAttribute("src") !== targetSrc) {
        carouselImage.src = targetSrc;
      }
      if (p.is_current) {
        starIcon.className = "bi bi-star-fill";
        starBtn.classList.add("active");
        frame.classList.add("is-current");
      } else {
        starIcon.className = "bi bi-star";
        starBtn.classList.remove("active");
        frame.classList.remove("is-current");
      }
    } else {
      frame.classList.remove("is-current");
    }

    // Navigation arrows: only when in carousel and more than one photo
    const showNav = isCarousel && photos.length > 1;
    prevBtn.hidden = !showNav;
    nextBtn.hidden = !showNav;

    // Camera pieces
    video.hidden = !videoNeedsLayout;
    viewport.hidden = !inCameraLive;
    cameraStatus.hidden = !inCameraLoad;
    countdown.hidden = !(mode === "camera" && cameraState === "countdown");

    // Action button: + in carousel mode, camera icon in camera/live mode.
    // In other camera states (loading/error) we don't show the capture button.
    if (isCarousel) {
      actionIcon.className = "bi bi-plus-lg";
      actionBtn.hidden = false;
      actionBtn.setAttribute("aria-label", "take a new photo");
    } else if (cameraState === "live") {
      actionIcon.className = "bi bi-camera-fill";
      actionBtn.hidden = false;
      actionBtn.setAttribute("aria-label", "take photo");
    } else {
      actionBtn.hidden = true;
    }

    // Back button: only in camera mode when there are photos to return to.
    backBtn.hidden = !(mode === "camera" && photos.length > 0 && cameraState !== "countdown");
    retryBtn.hidden = !inCameraError;
    cameraHint.hidden = !inCameraLive;

    // Switch-camera button: only in camera/live state on devices with
    // more than one camera.
    switchCameraBtn.hidden = !(inCameraLive && hasMultipleCameras);
  }

  // ── Carousel navigation ────────────────────────────────────────────────
  function nav(delta) {
    if (photos.length === 0) return;
    carouselIndex = (carouselIndex + delta + photos.length) % photos.length;
    render();
  }
  prevBtn.addEventListener("click", () => nav(-1));
  nextBtn.addEventListener("click", () => nav(1));

  // Keyboard arrows
  document.addEventListener("keydown", (e) => {
    if (mode !== "carousel") return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.key === "ArrowLeft") { e.preventDefault(); nav(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); nav(1); }
  });

  // Touch swipe on the carousel image
  let swipeStart = null;
  carouselImage.addEventListener("pointerdown", (e) => {
    if (mode !== "carousel") return;
    swipeStart = { x: e.clientX, y: e.clientY, pid: e.pointerId };
    try { carouselImage.setPointerCapture(e.pointerId); } catch {}
  });
  carouselImage.addEventListener("pointerup", (e) => {
    if (!swipeStart || swipeStart.pid !== e.pointerId) return;
    const dx = e.clientX - swipeStart.x;
    const dy = e.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      nav(dx < 0 ? 1 : -1);
    }
  });
  carouselImage.addEventListener("pointercancel", () => { swipeStart = null; });

  // ── Carousel actions ───────────────────────────────────────────────────
  starBtn.addEventListener("click", async () => {
    const p = currentPhoto();
    if (!p) return;
    starBtn.disabled = true;
    try {
      const resp = await fetch(`/photos/${p.id}/current`, { method: "POST" });
      if (!resp.ok) { showError("Could not update current photo."); return; }
      const data = await resp.json();
      const currentId = data.current_photo_id;
      for (const photo of photos) {
        photo.is_current = photo.id === currentId ? 1 : 0;
      }
      render();
    } finally {
      starBtn.disabled = false;
    }
  });

  deleteBtn.addEventListener("click", async () => {
    const p = currentPhoto();
    if (!p) return;
    if (!confirm("Delete this photo?")) return;
    deleteBtn.disabled = true;
    try {
      const resp = await fetch(`/photos/${p.id}`, { method: "DELETE" });
      if (!resp.ok) { showError("Could not delete photo."); return; }
      photos.splice(carouselIndex, 1);
      if (carouselIndex >= photos.length) carouselIndex = Math.max(0, photos.length - 1);
      if (photos.length === 0) {
        // Drop into camera mode automatically.
        mode = "camera";
        await startCamera();
      } else {
        render();
      }
    } finally {
      deleteBtn.disabled = false;
    }
  });

  // ── Mode switches ──────────────────────────────────────────────────────
  actionBtn.addEventListener("click", async () => {
    if (mode === "carousel") {
      mode = "camera";
      render();
      await startCamera();
    } else if (mode === "camera" && cameraState === "live") {
      await takeAndSave();
    }
  });

  backBtn.addEventListener("click", () => {
    stopCamera();
    mode = "carousel";
    cameraState = "idle";
    render();
  });

  retryBtn.addEventListener("click", () => { startCamera(); });

  switchCameraBtn.addEventListener("click", async () => {
    switchCameraBtn.disabled = true;
    try {
      stopCamera();
      currentFacing = currentFacing === "user" ? "environment" : "user";
      await startCamera();
    } finally {
      switchCameraBtn.disabled = false;
    }
  });

  // ── Camera: pan / zoom / capture ───────────────────────────────────────
  function viewportRect() {
    return {
      x: (stageW - viewW) / 2,
      y: (stageH - viewH) / 2,
      w: viewW,
      h: viewH,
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
    // Mirror the live preview only when the front camera is active (so a
    // selfie feels like a mirror). Capture draws from the un-mirrored video
    // element, so saved photos are not flipped.
    const mirror = currentFacing === "user";
    const base = `translate(${tx}px, ${ty}px) scale(${scale})`;
    video.style.transform = mirror
      ? `${base} translate(${videoW}px, 0) scaleX(-1)`
      : base;
  }

  function recomputeStageSize() {
    const sr = frame.getBoundingClientRect();
    stageW = sr.width;
    stageH = sr.height;
    const vr = viewport.getBoundingClientRect();
    viewW = vr.width;
    viewH = vr.height;
  }

  function recomputeMinScale() {
    minScale = Math.max(viewW / videoW, viewH / videoH);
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

  // Pointer events: drag to pan, two-pointer pinch to zoom.
  let drag = null;
  const activePointers = new Map();
  let pinch = null;
  function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  frame.addEventListener("pointerdown", (e) => {
    if (mode !== "camera" || cameraState !== "live") return;
    if (e.target.closest("button, a")) return;
    e.preventDefault();
    const r = frame.getBoundingClientRect();
    const p = { x: e.clientX - r.left, y: e.clientY - r.top };
    activePointers.set(e.pointerId, p);
    if (activePointers.size === 1) {
      drag = { x: p.x, y: p.y, startTx: tx, startTy: ty };
      try { frame.setPointerCapture(e.pointerId); } catch {}
    } else if (activePointers.size === 2) {
      drag = null;
      const [a, b] = [...activePointers.values()];
      pinch = { startDist: distance(a, b), startScale: scale };
    }
  });

  frame.addEventListener("pointermove", (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const r = frame.getBoundingClientRect();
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
      setScalePivot(
        pinch.startScale * (d / pinch.startDist),
        stageW / 2,
        stageH / 2
      );
    }
  });

  function endPointer(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinch = null;
    if (activePointers.size === 0) drag = null;
  }
  frame.addEventListener("pointerup", endPointer);
  frame.addEventListener("pointercancel", endPointer);
  frame.addEventListener("pointerleave", endPointer);

  frame.addEventListener("wheel", (e) => {
    if (mode !== "camera" || cameraState !== "live") return;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0015);
    setScalePivot(scale * factor, stageW / 2, stageH / 2);
  }, { passive: false });

  async function startCamera() {
    clearError();
    cameraState = "loading";
    render();
    try {
      if (!stream) {
        // Ask the camera for as many pixels as it'll give us. `ideal` is a
        // hint; cameras pick their closest native mode (often 1080p; some
        // phones expose 4K).
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: currentFacing,
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
          audio: false,
        });
      }
      video.srcObject = stream;
      if (!video.videoWidth) {
        await new Promise((resolve) =>
          video.addEventListener("loadedmetadata", resolve, { once: true })
        );
      }
      await video.play();
      videoW = video.videoWidth;
      videoH = video.videoHeight;
      if (!videoW || !videoH) throw new Error("no video dimensions");
      video.style.width = videoW + "px";
      video.style.height = videoH + "px";
      cameraState = "live";
      // Once permission is granted, enumerateDevices labels become available
      // and we can tell whether the device has more than one camera.
      if (!hasMultipleCameras) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const cams = devices.filter((d) => d.kind === "videoinput");
          hasMultipleCameras = cams.length > 1;
        } catch {}
      }
      render();
      fitInitial();
    } catch (err) {
      cameraState = "error";
      const msg =
        err && err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access in your browser, then tap Try again."
          : "Could not start camera: " +
            (err && err.message ? err.message : err);
      showError(msg);
      render();
    }
  }

  function stopCamera() {
    if (stream) {
      for (const t of stream.getTracks()) t.stop();
      stream = null;
    }
    video.srcObject = null;
  }

  async function runCountdown() {
    cameraState = "countdown";
    render();
    for (const n of [3, 2, 1]) {
      countdown.textContent = String(n);
      await new Promise((r) => setTimeout(r, 800));
    }
    countdown.textContent = "";
  }

  async function takeAndSave() {
    if (!stream) return;
    actionBtn.disabled = true;
    try {
      await runCountdown();

      const vp = viewportRect();
      // The live preview is mirrored when the front camera is active, but
      // the underlying video pixels are un-mirrored. Flip srcX around the
      // video width so we capture the source pixels visible in the
      // mirrored preview, then mirror the canvas so the saved jpeg matches
      // the preview's left/right too (WYSIWYG).
      const mirrored = currentFacing === "user";
      const srcX = mirrored
        ? videoW - (vp.x + vp.w - tx) / scale
        : (vp.x - tx) / scale;
      const srcY = (vp.y - ty) / scale;
      const srcW = vp.w / scale;
      const srcH = vp.h / scale;

      // Save at native source resolution — same 172:288 framing, no downscale.
      const outW = Math.round(srcW);
      const outH = Math.round(srcH);
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (mirrored) {
        ctx.translate(outW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );
      if (!blob) {
        cameraState = "live";
        render();
        showError("Capture failed.");
        return;
      }

      cameraState = "live";
      render();

      const fd = new FormData();
      fd.append("photo", blob, "photo.jpg");
      const resp = await fetch("/photo", { method: "POST", body: fd });
      if (!resp.ok) {
        showError("Save failed: " + resp.status + " " + (await resp.text()));
        return;
      }
      const newPhoto = await resp.json();
      photos.unshift(newPhoto);
      carouselIndex = 0;
      stopCamera();
      mode = "carousel";
      cameraState = "idle";
      render();
    } finally {
      actionBtn.disabled = false;
    }
  }

  window.addEventListener("resize", () => {
    if (mode !== "camera" || !videoW) return;
    recomputeStageSize();
    clamp();
    applyTransform();
  });

  // ── Name editing ───────────────────────────────────────────────────────
  function startEditName() {
    nameInput.value = nameDisplay.textContent.trim();
    nameDisplay.hidden = true;
    editNameBtn.hidden = true;
    nameInput.hidden = false;
    nameInput.focus();
    nameInput.select();
  }

  function endEditName() {
    nameDisplay.hidden = false;
    editNameBtn.hidden = false;
    nameInput.hidden = true;
  }

  async function saveName() {
    const newName = nameInput.value.trim();
    if (!newName || newName === nameDisplay.textContent.trim()) {
      endEditName();
      return;
    }
    const body = new URLSearchParams({ preferred_name: newName }).toString();
    try {
      const resp = await fetch("/profile", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Accept": "application/json",
        },
        body,
      });
      if (resp.ok) {
        const data = await resp.json();
        nameDisplay.textContent = data.preferred_name;
      } else {
        showError("Could not save name.");
      }
    } catch {
      showError("Could not save name.");
    } finally {
      endEditName();
    }
  }

  editNameBtn.addEventListener("click", startEditName);
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); saveName(); }
    else if (e.key === "Escape") { e.preventDefault(); endEditName(); }
  });
  // Clicking away cancels the edit (saves only on Enter).
  nameInput.addEventListener("blur", () => {
    if (!nameInput.hidden) endEditName();
  });

  // ── Boot ───────────────────────────────────────────────────────────────
  render();
  if (mode === "camera") startCamera();
})();
