(function () {
  const stage = document.getElementById("camera-stage");
  if (!stage) return;

  const video = document.getElementById("preview");
  const canvas = document.getElementById("canvas");
  const countdown = document.getElementById("countdown");
  const status = document.getElementById("camera-status");
  const captureBtn = document.getElementById("capture-btn");
  const retryBtn = document.getElementById("retry-btn");
  const errorBox = document.getElementById("camera-error");

  let stream = null;

  // States: "loading" | "live" | "countdown" | "error"
  function setState(state) {
    stage.dataset.state = state;
    video.hidden = !(state === "live" || state === "countdown");
    countdown.hidden = state !== "countdown";
    status.hidden = state !== "loading";
    captureBtn.hidden = state !== "live";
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
      await video.play();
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

      const w = video.videoWidth;
      const h = video.videoHeight;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, w, h);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9)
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

  startCamera();
})();
