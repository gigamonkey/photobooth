(function () {
  const stage = document.getElementById("camera-stage");
  if (!stage) return;

  const video = document.getElementById("preview");
  const canvas = document.getElementById("canvas");
  const captured = document.getElementById("captured");
  const countdown = document.getElementById("countdown");
  const startBtn = document.getElementById("start-btn");
  const captureBtn = document.getElementById("capture-btn");
  const retakeBtn = document.getElementById("retake-btn");
  const saveBtn = document.getElementById("save-btn");
  const errorBox = document.getElementById("camera-error");

  let stream = null;
  let blob = null;

  function setState(state) {
    stage.dataset.state = state;
    video.hidden = !(state === "live" || state === "countdown");
    captured.hidden = state !== "preview";
    countdown.hidden = state !== "countdown";

    startBtn.hidden = state !== "idle" && state !== "error";
    captureBtn.hidden = state !== "live";
    retakeBtn.hidden = state !== "preview";
    saveBtn.hidden = state !== "preview";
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

  async function startCamera() {
    clearError();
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
      await video.play();
      setState("live");
    } catch (err) {
      const msg =
        err && err.name === "NotAllowedError"
          ? "Camera permission denied. Allow camera access and try again."
          : "Could not start camera: " + (err && err.message ? err.message : err);
      showError(msg);
    }
  }

  function stopCamera() {
    if (stream) {
      for (const t of stream.getTracks()) t.stop();
      stream = null;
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

  async function takePhoto() {
    if (!stream) return;
    captureBtn.disabled = true;
    try {
      await runCountdown();
      const w = video.videoWidth;
      const h = video.videoHeight;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, w, h);
      blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9)
      );
      captured.src = URL.createObjectURL(blob);
      setState("preview");
    } finally {
      captureBtn.disabled = false;
    }
  }

  function retake() {
    if (captured.src) URL.revokeObjectURL(captured.src);
    blob = null;
    setState("live");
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
    // Insert before the trailing "Sign out" form.
    const signOut = section.querySelector("form.inline");
    section.insertBefore(heading, signOut);
    section.insertBefore(grid, signOut);
    return grid;
  }

  async function save() {
    if (!blob) return;
    saveBtn.disabled = true;
    try {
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
      // Tell htmx about the newly inserted thumbnail so its hx-delete works.
      if (window.htmx) {
        window.htmx.process(grid.firstElementChild);
      }
      retake();
    } finally {
      saveBtn.disabled = false;
    }
  }

  startBtn.addEventListener("click", startCamera);
  captureBtn.addEventListener("click", takePhoto);
  retakeBtn.addEventListener("click", retake);
  saveBtn.addEventListener("click", save);

  setState("idle");
})();
