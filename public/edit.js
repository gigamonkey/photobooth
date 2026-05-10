(function () {
  const stage = document.getElementById("crop-stage");
  if (!stage) return;

  const img = document.getElementById("crop-image");
  const viewport = document.getElementById("crop-viewport");
  const errorBox = document.getElementById("crop-error");
  const zoomInBtn = document.getElementById("crop-zoom-in");
  const zoomOutBtn = document.getElementById("crop-zoom-out");
  const resetBtn = document.getElementById("crop-reset");
  const saveBtn = document.getElementById("crop-save");

  const VIEW_W = Number(stage.dataset.viewW) || 172;
  const VIEW_H = Number(stage.dataset.viewH) || 288;
  const PHOTO_ID = stage.dataset.photoId;
  const PHOTO_SRC = stage.dataset.photoSrc;

  // State
  let imgW = 0, imgH = 0;
  let stageW = 0, stageH = 0;
  let scale = 1, minScale = 1, maxScale = 8;
  // (tx, ty) is the top-left of the (already-scaled) image relative to stage top-left.
  let tx = 0, ty = 0;

  function showError(msg) {
    errorBox.hidden = false;
    errorBox.textContent = msg;
  }
  function clearError() { errorBox.hidden = true; errorBox.textContent = ""; }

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
    const dispW = imgW * scale;
    const dispH = imgH * scale;
    // image left ≤ viewport left, image right ≥ viewport right
    const minTx = vp.x + vp.w - dispW;
    const maxTx = vp.x;
    const minTy = vp.y + vp.h - dispH;
    const maxTy = vp.y;
    if (minTx > maxTx) tx = vp.x + (vp.w - dispW) / 2; // shouldn't happen if scale ≥ minScale
    else tx = Math.min(maxTx, Math.max(minTx, tx));
    if (minTy > maxTy) ty = vp.y + (vp.h - dispH) / 2;
    else ty = Math.min(maxTy, Math.max(minTy, ty));
  }

  function applyTransform() {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  function recomputeMinScale() {
    minScale = Math.max(VIEW_W / imgW, VIEW_H / imgH);
  }

  function reset() {
    recomputeMinScale();
    scale = minScale;
    tx = (stageW - imgW * scale) / 2;
    ty = (stageH - imgH * scale) / 2;
    applyTransform();
  }

  function setScalePivot(newScale, pivotX, pivotY) {
    newScale = Math.min(maxScale, Math.max(minScale, newScale));
    if (newScale === scale) return;
    // image-pixel under pivot before scale change
    const ix = (pivotX - tx) / scale;
    const iy = (pivotY - ty) / scale;
    scale = newScale;
    tx = pivotX - ix * scale;
    ty = pivotY - iy * scale;
    clamp();
    applyTransform();
  }

  // Pan with mouse drag or single-finger touch
  let drag = null;
  function startDrag(x, y, pid) {
    drag = { x, y, startTx: tx, startTy: ty, pid };
    if (pid != null && stage.setPointerCapture) {
      try { stage.setPointerCapture(pid); } catch {}
    }
  }
  function moveDrag(x, y) {
    if (!drag) return;
    tx = drag.startTx + (x - drag.x);
    ty = drag.startTy + (y - drag.y);
    clamp();
    applyTransform();
  }
  function endDrag() { drag = null; }

  // Pinch zoom (two-pointer)
  const activePointers = new Map();
  let pinch = null;

  function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  stage.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    activePointers.set(e.pointerId, p);

    if (activePointers.size === 1) {
      startDrag(p.x, p.y, e.pointerId);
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
    const rect = stage.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    activePointers.set(e.pointerId, p);

    if (activePointers.size === 1 && drag) {
      moveDrag(p.x, p.y);
    } else if (activePointers.size === 2 && pinch) {
      const [a, b] = [...activePointers.values()];
      const d = distance(a, b);
      if (pinch.startDist <= 0) return;
      const newScale = Math.min(
        maxScale,
        Math.max(minScale, pinch.startScale * (d / pinch.startDist))
      );
      // Pivot the zoom around the original midpoint, holding that point fixed.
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
    if (activePointers.size === 0) endDrag();
  }
  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);
  stage.addEventListener("pointerleave", endPointer);

  // Mouse wheel zoom
  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0015);
      setScalePivot(scale * factor, px, py);
    },
    { passive: false }
  );

  // Buttons
  zoomInBtn.addEventListener("click", () => {
    setScalePivot(scale * 1.2, stageW / 2, stageH / 2);
  });
  zoomOutBtn.addEventListener("click", () => {
    setScalePivot(scale / 1.2, stageW / 2, stageH / 2);
  });
  resetBtn.addEventListener("click", reset);

  async function save() {
    saveBtn.disabled = true;
    clearError();
    try {
      const vp = viewportRect();
      const srcX = (vp.x - tx) / scale;
      const srcY = (vp.y - ty) / scale;
      const srcW = vp.w / scale;
      const srcH = vp.h / scale;

      const canvas = document.createElement("canvas");
      canvas.width = VIEW_W;
      canvas.height = VIEW_H;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, VIEW_W, VIEW_H);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );
      if (!blob) throw new Error("toBlob failed");
      const fd = new FormData();
      fd.append("photo", blob, "cropped.jpg");
      const resp = await fetch(`/photos/${PHOTO_ID}/crop`, {
        method: "POST",
        body: fd,
      });
      if (!resp.ok) {
        showError("Save failed: " + resp.status + " " + (await resp.text()));
        return;
      }
      window.location.assign("/");
    } catch (err) {
      showError("Save failed: " + (err && err.message ? err.message : err));
    } finally {
      saveBtn.disabled = false;
    }
  }
  saveBtn.addEventListener("click", save);

  function init() {
    const r = stage.getBoundingClientRect();
    stageW = r.width;
    stageH = r.height;
    imgW = img.naturalWidth;
    imgH = img.naturalHeight;
    if (!imgW || !imgH) {
      showError("Image failed to load.");
      return;
    }
    reset();
  }

  // Recompute on window resize so the layout stays sensible.
  window.addEventListener("resize", () => {
    const r = stage.getBoundingClientRect();
    stageW = r.width;
    stageH = r.height;
    clamp();
    applyTransform();
  });

  img.addEventListener("load", init);
  img.addEventListener("error", () => showError("Image failed to load."));
  img.src = PHOTO_SRC;
})();
