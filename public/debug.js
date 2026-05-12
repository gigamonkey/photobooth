(function () {
  // Log diagnostic info once per browser session so the table doesn't blow
  // up under normal use, but we still capture each visitor's environment.
  try {
    if (sessionStorage.getItem("debugLogged") === "1") return;
  } catch {
    // sessionStorage can throw in private modes; just send anyway.
  }

  const vv = window.visualViewport;
  const info = {
    ts: new Date().toISOString(),
    path: location.pathname + location.search,
    userAgent: navigator.userAgent,
    languages: navigator.languages,
    platform: navigator.platform,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    screenWidth: screen.width,
    screenHeight: screen.height,
    docClientWidth: document.documentElement.clientWidth,
    docClientHeight: document.documentElement.clientHeight,
    visualViewport: vv ? { width: vv.width, height: vv.height, scale: vv.scale } : null,
    orientation: (screen.orientation && screen.orientation.type) || null,
    supports: {
      svh: typeof CSS !== "undefined" && CSS.supports && CSS.supports("height: 100svh"),
      dvh: typeof CSS !== "undefined" && CSS.supports && CSS.supports("height: 100dvh"),
      getUserMedia: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      pointerEvents: "onpointerdown" in window,
    },
  };

  // keepalive so the request survives a navigation away mid-flight.
  fetch("/debug", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(info),
    keepalive: true,
  })
    .then(() => {
      try { sessionStorage.setItem("debugLogged", "1"); } catch {}
    })
    .catch(() => {});
})();
