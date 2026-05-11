(function () {
  const dataEl = document.getElementById("photos-data");
  if (!dataEl) return;
  let photos;
  try {
    photos = JSON.parse(dataEl.textContent);
  } catch {
    return;
  }
  if (!Array.isArray(photos) || photos.length === 0) return;

  const img = document.getElementById("carousel-image");
  const prevBtn = document.getElementById("prev-btn");
  const nextBtn = document.getElementById("next-btn");
  const positionEl = document.getElementById("position");
  const frame = document.getElementById("frame");
  if (!img || !frame) return;

  let index = 0;

  function render() {
    const p = photos[index];
    const targetSrc = `/photos/${p.filename}`;
    if (img.getAttribute("src") !== targetSrc) img.src = targetSrc;
    if (positionEl) positionEl.textContent = String(index + 1);
    if (p.is_current) frame.classList.add("is-current");
    else frame.classList.remove("is-current");
    const showNav = photos.length > 1;
    if (prevBtn) prevBtn.hidden = !showNav;
    if (nextBtn) nextBtn.hidden = !showNav;
  }

  function nav(delta) {
    index = (index + delta + photos.length) % photos.length;
    render();
  }

  prevBtn?.addEventListener("click", () => nav(-1));
  nextBtn?.addEventListener("click", () => nav(1));

  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.key === "ArrowLeft") { e.preventDefault(); nav(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); nav(1); }
  });

  // Touch swipe
  let swipeStart = null;
  img.addEventListener("pointerdown", (e) => {
    swipeStart = { x: e.clientX, y: e.clientY, pid: e.pointerId };
    try { img.setPointerCapture(e.pointerId); } catch {}
  });
  img.addEventListener("pointerup", (e) => {
    if (!swipeStart || swipeStart.pid !== e.pointerId) return;
    const dx = e.clientX - swipeStart.x;
    const dy = e.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      nav(dx < 0 ? 1 : -1);
    }
  });
  img.addEventListener("pointercancel", () => { swipeStart = null; });

  render();
})();
