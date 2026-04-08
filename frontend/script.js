"use strict";
/* ============================================================
   AR-CAMPUS_NAVIGATOR  |  script.js
   
   Responsibilities:
   1. Boot — fetch campus data from Flask API
   2. Leaflet map — show real OpenStreetMap tiles
   3. GPS — track device location in real time
   4. Navigation — calculate & display route
   5. AR — camera overlay with directional arrows
   6. Compass — device orientation sensor
============================================================ */

/* ── Config ──────────────────────────────────────────────────── */
const API  = window.location.origin + "/api";
const WALK = 1.4;   /* average walking speed in metres per second */

/* Each campus block gets a unique colour and emoji */
const COLOR = {
  ABLK: "#6366f1",   /* indigo  — A Block  */
  BBLK: "#3b82f6",   /* blue    — B Block  */
  CBLK: "#06b6d4",   /* cyan    — C Block  */
  DBLK: "#10b981",   /* green   — D Block  */
  KBLK: "#f59e0b",   /* amber   — K Block  */
  CANT: "#ef4444"    /* red     — Canteen  */
};
const ICON = {
  ABLK: "🏛️", BBLK: "🏛️", CBLK: "🏛️",
  DBLK: "🔬",  KBLK: "🏅",  CANT: "🍽️"
};

/* Convert compass bearing (degrees) to an arrow character */
function bearingArrow(d) {
  return ["↑","↗","→","↘","↓","↙","←","↖"][Math.round(d / 45) % 8];
}

/* ── App state (single source of truth) ──────────────────────── */
const S = {
  buildings:   [],       /* all campus locations from API       */
  edges:       [],       /* all walkable paths from API         */
  route:       null,     /* current route object                */
  algo:        "astar",  /* pathfinding algorithm               */
  step:        0,        /* index of current navigation step    */
  dest:        null,     /* selected destination short_code     */
  lat:         null,     /* user's GPS latitude                 */
  lon:         null,     /* user's GPS longitude                */
  heading:     0,        /* compass heading in degrees          */
  accuracy:    null,     /* GPS accuracy in metres              */
  map:         null,     /* Leaflet map instance                */
  userMarker:  null,     /* pulsing blue dot on map             */
  userCircle:  null,     /* GPS accuracy circle on map          */
  routeLayer:  null,     /* route polyline layer group          */
  bldMarkers:  {},       /* {code: leaflet_marker}              */
  arRunning:   false,    /* is AR animation loop running?       */
  arAnimId:    null,     /* requestAnimationFrame id            */
};

/* Shorthand DOM accessor */
const D = id => document.getElementById(id);

/* ============================================================
   BOOT  —  called once when page loads
============================================================ */
async function boot() {
  showLoader("Loading campus map…");
  try {
    await fetchCampusData();    /* load buildings + paths from API  */
    initLeafletMap();            /* draw OpenStreetMap               */
    startGPS();                  /* begin real-time GPS tracking     */
    startCompass();              /* listen to device orientation     */
    hideLoader();
    toast("Campus map loaded — select a destination", "info");
  } catch (e) {
    hideLoader();
    toast("Failed to load: " + e.message, "err");
  }
}

/* ============================================================
   API CALLS  —  talk to Flask backend
============================================================ */
async function apiFetch(path) {
  const r = await fetch(API + path);
  if (!r.ok) throw new Error("HTTP " + r.status + " on " + path);
  return r.json();
}

async function fetchCampusData() {
  const data    = await apiFetch("/graph");
  S.buildings   = data.nodes;
  S.edges       = data.edges;
  buildDestGrid();   /* build the destination picker cards */
}

/* ============================================================
   LEAFLET MAP  —  real OpenStreetMap tiles (free, no API key)
============================================================ */
function initLeafletMap() {
  /* Centre the map on campus */
  S.map = L.map("lmap", {
    center: [17.59670, 78.48690],
    zoom: 19,
    zoomControl: true,
  });

  /* Load OpenStreetMap tiles */
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© <a href='https://openstreetmap.org'>OpenStreetMap</a> contributors",
    maxZoom: 21,
    maxNativeZoom: 19,
  }).addTo(S.map);

  /* Draw faint dashed lines for walkable paths */
  S.edges.forEach(e => {
    const from = S.buildings.find(b => b.id === e.from);
    const to   = S.buildings.find(b => b.id === e.to);
    if (from && to) {
      L.polyline(
        [[from.lat, from.lon], [to.lat, to.lon]],
        { color: "#94a3b8", weight: 2, opacity: 0.4, dashArray: "6 5" }
      ).addTo(S.map);
    }
  });

  /* Place a coloured label marker for each building */
  S.buildings.forEach(b => addBuildingMarker(b));
}

function addBuildingMarker(b) {
  const color = COLOR[b.id] || "#2563eb";
  const icon  = ICON[b.id]  || "🏢";

  const marker = L.marker([b.lat, b.lon], {
    icon: L.divIcon({
      className: "",
      html: '<div class="map-label" style="--c:' + color + '">' + icon + " " + b.label + '</div>',
      iconAnchor: [0, 0],
    }),
    title: b.label,
  }).addTo(S.map);

  /* Clicking a marker selects it as destination */
  marker.on("click", () => {
    pickDest(b.id);
    marker.openPopup();
  });

  marker.bindPopup(
    "<b>" + b.label + "</b><br>" +
    "<small style='color:#64748b'>" + b.lat.toFixed(5) + ", " + b.lon.toFixed(5) + "</small>"
  );

  S.bldMarkers[b.id] = marker;
}

function highlightMarker(id) {
  /* Add / remove the 'selected-dest' outline on map labels */
  Object.entries(S.bldMarkers).forEach(([bid, m]) => {
    const el  = m.getElement();
    const lbl = el && el.querySelector(".map-label");
    if (lbl) lbl.classList.toggle("selected-dest", bid === id);
  });
}

/* ============================================================
   GPS  —  real device location, updates every second
   Uses the browser's Geolocation API with high accuracy
   (device GPS chip, not IP address approximation)
============================================================ */
function startGPS() {
  if (!("geolocation" in navigator)) {
    D("gpsLabel").textContent = "GPS not available on this device";
    return;
  }
  D("gpsLabel").textContent = "Acquiring GPS signal…";

  navigator.geolocation.watchPosition(
    onGPSSuccess,
    onGPSError,
    {
      enableHighAccuracy: true,   /* use GPS chip, not Wi-Fi/IP  */
      timeout:            15000,  /* wait up to 15 seconds       */
      maximumAge:         0,      /* never use cached position   */
    }
  );
}

function onGPSSuccess(pos) {
  /* This function is called every time GPS updates */
  S.lat      = pos.coords.latitude;
  S.lon      = pos.coords.longitude;
  S.accuracy = pos.coords.accuracy;

  /* Update top bar status */
  D("gpsDot").classList.add("ok");
  D("gpsLabel").textContent = "GPS Active";
  D("accChip").style.display = "flex";
  D("accVal").textContent = Math.round(S.accuracy);

  /* Update distances on destination cards */
  refreshDistances();

  /* Move the blue pulsing dot on the map */
  updateUserDot(S.lat, S.lon, S.accuracy);

  /* Check if we reached the next waypoint */
  if (S.route) checkWaypointArrival();
}

function onGPSError(err) {
  D("gpsLabel").textContent = "GPS signal limited";
  D("gpsDot").style.background = "#d97706";
  /* Use campus centre as fallback so the app still works */
  if (S.lat === null) { S.lat = 17.59670; S.lon = 78.48690; }
  toast("GPS limited — using approximate location", "warn");
}

/* Google Maps-style pulsing blue dot */
function updateUserDot(lat, lon, acc) {
  if (!S.map) return;
  const pos = [lat, lon];

  /* Accuracy circle (shows how precise the GPS reading is) */
  if (S.userCircle) {
    S.userCircle.setLatLng(pos).setRadius(acc || 5);
  } else {
    S.userCircle = L.circle(pos, {
      radius: acc || 5,
      color: "#2563eb", fillColor: "#2563eb", fillOpacity: 0.08, weight: 1,
    }).addTo(S.map);
  }

  /* Pulsing blue dot */
  if (S.userMarker) {
    S.userMarker.setLatLng(pos);
  } else {
    S.userMarker = L.marker(pos, {
      icon: L.divIcon({
        className: "",
        html: '<div class="user-dot"></div>',
        iconSize: [20, 20], iconAnchor: [10, 10],
      }),
      zIndexOffset: 1000,
    }).addTo(S.map);
    S.userMarker.bindPopup("📍 You are here");
  }
}

/* ============================================================
   COMPASS  —  device orientation sensor
   Rotates the AR compass needle as you turn your phone
============================================================ */
function startCompass() {
  const handler = e => {
    /* webkitCompassHeading = iOS, alpha = Android */
    const h = e.webkitCompassHeading != null
      ? e.webkitCompassHeading
      : (e.alpha != null ? 360 - e.alpha : null);
    if (h === null) return;
    S.heading = h;
    D("arNeedle").style.transform = "rotate(" + (-h) + "deg)";
  };

  /* iOS 13+ requires explicit permission */
  if (typeof DeviceOrientationEvent !== "undefined" &&
      typeof DeviceOrientationEvent.requestPermission === "function") {
    document.addEventListener("click", () => {
      DeviceOrientationEvent.requestPermission()
        .then(state => { if (state === "granted") window.addEventListener("deviceorientation", handler); })
        .catch(() => {});
    }, { once: true });
  } else {
    window.addEventListener("deviceorientation", handler);
  }
}

/* ============================================================
   DESTINATION GRID  —  the 3-column card picker
============================================================ */
function buildDestGrid() {
  const grid = D("destGrid");
  grid.innerHTML = "";

  S.buildings.forEach(b => {
    const color = COLOR[b.id] || "#2563eb";
    const icon  = ICON[b.id]  || "🏢";
    const dist  = S.lat !== null ? fmtDist(hav(S.lat, S.lon, b.lat, b.lon)) : "—";

    const card = document.createElement("div");
    card.className = "dc";
    card.dataset.id = b.id;
    card.style.setProperty("--dc-color", color);
    card.innerHTML =
      '<div class="dc-tick">✓</div>' +
      '<div class="dc-icon">' + icon + '</div>' +
      '<div class="dc-name">' + b.label + '</div>' +
      '<div class="dc-dist" data-did="' + b.id + '">' + dist + '</div>';

    card.addEventListener("click", () => pickDest(b.id));
    grid.appendChild(card);
  });
}

function pickDest(id) {
  /* Tap same card again = deselect */
  if (S.dest === id) {
    S.dest = null;
    document.querySelectorAll(".dc").forEach(c => c.classList.remove("sel"));
    D("goBtn").disabled = true;
    D("searchText").textContent = "Where do you want to go?";
    D("clearBtn").classList.add("hidden");
    highlightMarker(null);
    return;
  }

  S.dest = id;
  document.querySelectorAll(".dc").forEach(c =>
    c.classList.toggle("sel", c.dataset.id === id)
  );
  D("goBtn").disabled = false;

  const b = S.buildings.find(x => x.id === id);
  if (b) {
    D("searchText").textContent = b.label;
    D("clearBtn").classList.remove("hidden");
    /* Smoothly pan the map to the selected destination */
    S.map.setView([b.lat, b.lon], 19, { animate: true, duration: 0.8 });
    highlightMarker(id);
    const m = S.bldMarkers[id];
    if (m) m.openPopup();
  }
  toast((b ? b.label : id) + " selected", "info");
}

function refreshDistances() {
  /* Update distance text on every card when GPS moves */
  S.buildings.forEach(b => {
    if (S.lat === null) return;
    const d = hav(S.lat, S.lon, b.lat, b.lon);
    document.querySelectorAll('[data-did="' + b.id + '"]').forEach(el => {
      el.textContent = fmtDist(d);
    });
  });
}

/* ============================================================
   NAVIGATION  —  calculate & start the route
============================================================ */
async function startNav() {
  if (!S.dest) { toast("Please select a destination first", "warn"); return; }

  /* Auto-detect nearest building as the starting point */
  const src = nearestBuilding();
  if (!src)          { toast("GPS signal needed to navigate", "warn"); return; }
  if (src.id === S.dest) { toast("You are already at that location!", "warn"); return; }

  showLoader("Calculating shortest route…");
  try {
    const data = await apiFetch(
      "/get-route?source=" + src.id +
      "&destination=" + S.dest +
      "&algorithm=" + S.algo + "&log=1"
    );
    if (data.status !== "ok") throw new Error(data.message);

    S.route = data;
    S.step  = 0;

    /* Fill navigation panel */
    D("navDist").textContent = data.total_dist + " m";
    D("navTime").textContent = Math.ceil(data.total_dist / WALK / 60) + " min walk";
    buildStepsList(data.steps);
    showStep(0);
    drawRouteOnMap(data.ar_data);

    /* Switch UI: hide destination sheet, show nav panel */
    D("destSheet").classList.add("hidden");
    D("navPanel").classList.remove("hidden");

    /* Fit map to show the entire route */
    const lls = data.ar_data.map(n => [n.latitude, n.longitude]);
    if (S.lat !== null) lls.push([S.lat, S.lon]);
    S.map.fitBounds(lls, { padding: [50, 50], animate: true });

    hideLoader();
    toast("Route ready — " + data.total_dist + "m", "ok");
  } catch (e) {
    hideLoader();
    toast("Route error: " + e.message, "err");
  }
}

function drawRouteOnMap(nodes) {
  if (S.routeLayer) S.map.removeLayer(S.routeLayer);

  const lls       = nodes.map(n => [n.latitude, n.longitude]);
  S.routeLayer    = L.layerGroup().addTo(S.map);

  /* White outline (gives depth effect) */
  L.polyline(lls, { color: "#fff", weight: 10, opacity: 0.4 }).addTo(S.routeLayer);

  /* Blue dashed route line */
  L.polyline(lls, {
    color: "#2563eb", weight: 6, opacity: 0.9,
    dashArray: "12 7", lineCap: "round", lineJoin: "round",
  }).addTo(S.routeLayer);

  /* Waypoint circles at each stop */
  nodes.forEach((n, i) => {
    const isLast = i === nodes.length - 1;
    L.circleMarker([n.latitude, n.longitude], {
      radius: isLast ? 10 : 6,
      color: "#fff", fillColor: "#2563eb", fillOpacity: 1, weight: 2,
    }).addTo(S.routeLayer)
      .bindTooltip(n.name, { permanent: isLast, direction: "top" });
  });
}

function buildStepsList(steps) {
  const ol = D("stepsList");
  ol.innerHTML = "";
  steps.forEach((s, i) => {
    const li = document.createElement("li");
    li.className = "step-row" + (i === 0 ? " active" : "");
    li.innerHTML =
      '<span class="step-n">'   + s.step        + '</span>' +
      '<span class="step-ins">' + s.instruction + '</span>' +
      '<span class="step-d">'   + s.direction   + '</span>';
    li.addEventListener("click", () => { S.step = i; showStep(i); });
    ol.appendChild(li);
  });
}

function showStep(idx) {
  const step = S.route.steps[idx];
  if (!step) return;
  S.step = idx;

  /* Highlight in list */
  document.querySelectorAll(".step-row").forEach((el, i) =>
    el.classList.toggle("active", i === idx)
  );

  /* Update instruction panel */
  D("stepArrow").textContent  = bearingArrow(step.bearing_deg);
  D("stepAction").textContent = "Head " + step.direction;
  D("stepToward").textContent = "→ " + step.to_name;
  D("stepMeters").textContent = step.distance_m + " m";

  /* Update AR HUD */
  D("arDir").textContent  = bearingArrow(step.bearing_deg) + "  Head " + step.direction;
  D("arDist").textContent = step.distance_m + " m";
  D("arDest").textContent = "→ " + step.to_name;
  D("arNeedle").textContent = step.direction;
}

/* Auto-advance step when user walks within 15 metres of a waypoint */
function checkWaypointArrival() {
  if (!S.route || S.lat === null) return;
  const steps = S.route.steps;
  if (S.step >= steps.length) return;

  const step = steps[S.step];
  const dest = S.buildings.find(b => b.id === step.to_code);
  if (!dest) return;

  const dist = hav(S.lat, S.lon, dest.lat, dest.lon);

  if (dist < 15) {
    if (S.step === steps.length - 1) {
      /* Reached FINAL destination */
      D("arrivalText").textContent = "You arrived at " + dest.label + "! 🎉";
      D("arrivalBanner").classList.remove("hidden");
      stopNav();
    } else {
      /* Move to NEXT waypoint */
      S.step++;
      toast("✓ Passed " + dest.label + " — continuing…", "ok");
      showStep(S.step);
      document.querySelectorAll(".step-row").forEach((el, i) =>
        el.classList.toggle("active", i === S.step)
      );
    }
  }

  /* Keep map centred on user while navigating */
  S.map.panTo([S.lat, S.lon], { animate: true, duration: 0.5 });
}

function stopNav() {
  S.route = null; S.step = 0; S.dest = null;
  if (S.routeLayer) { S.map.removeLayer(S.routeLayer); S.routeLayer = null; }
  D("navPanel").classList.add("hidden");
  D("destSheet").classList.remove("hidden");
  document.querySelectorAll(".dc").forEach(c => c.classList.remove("sel"));
  D("goBtn").disabled = true;
  D("searchText").textContent = "Where do you want to go?";
  D("clearBtn").classList.add("hidden");
  highlightMarker(null);
}

/* ============================================================
   AR VIEW  —  camera + canvas overlay with navigation arrows
============================================================ */
function openAR() {
  D("arScreen").classList.remove("hidden");
  D("camAsk").classList.remove("hidden");
}

async function startCamera() {
  try {
    /* Request rear camera with HD resolution */
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1280 } }
    });
    D("camFeed").srcObject = stream;
    D("camFeed").play();
    D("camAsk").classList.add("hidden");
    runARLoop(false);      /* false = real camera, not simulated */
    toast("AR camera active", "ok");
  } catch (e) {
    toast("Camera denied — switching to simulation", "warn");
    startSimAR();
  }
}

function startSimAR() {
  /* No camera? Simulate a perspective grid background */
  D("camFeed").style.display = "none";
  D("camAsk").classList.add("hidden");
  runARLoop(true);          /* true = draw simulated background */
  toast("Simulation mode active", "info");
}

function closeAR() {
  D("arScreen").classList.add("hidden");
  if (S.arAnimId) cancelAnimationFrame(S.arAnimId);
  S.arRunning = false;
  const feed = D("camFeed");
  if (feed.srcObject) {
    feed.srcObject.getTracks().forEach(t => t.stop());   /* turn off camera */
    feed.srcObject = null;
  }
  feed.style.display = "";
}

function runARLoop(sim) {
  if (S.arRunning) return;
  S.arRunning = true;
  const canvas = D("arCanvas");
  const ctx    = canvas.getContext("2d");
  let t = 0;

  function frame() {
    canvas.width  = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    t += 0.022;

    if (sim) drawSimBackground(ctx, t, canvas.width, canvas.height);

    if (S.route) {
      drawNavigationArrow(ctx, t, canvas.width, canvas.height);
    } else {
      drawIdleAR(ctx, t, canvas.width, canvas.height);
    }

    drawARBuildingLabels();
    S.arAnimId = requestAnimationFrame(frame);
  }
  frame();
}

/* Simulated perspective ground when no camera */
function drawSimBackground(ctx, t, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#c7d7f5"); g.addColorStop(1, "#e8f0fe");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  /* Perspective grid lines converging at horizon */
  const vx = w / 2, vy = h * 0.5;
  ctx.strokeStyle = "rgba(37,99,235,.1)"; ctx.lineWidth = 1;
  for (let i = 0; i <= 18; i++) {
    ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo((i / 18) * w, h); ctx.stroke();
  }
  for (let j = 1; j <= 8; j++) {
    const y = vy + (h - vy) * (j / 8);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
}

/* The main AR navigation arrow (animated, breathing, glowing) */
function drawNavigationArrow(ctx, t, w, h) {
  const step = S.route.steps[S.step] || S.route.steps[0];
  if (!step) return;

  const cx  = w / 2;
  const cy  = h * 0.46;
  const sz  = 40 + Math.sin(t) * 5;       /* breathing size animation */
  const ang = (step.bearing_deg * Math.PI / 180) - Math.PI / 2;  /* compass → canvas angle */

  /* Draw arrow shape */
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(ang);
  ctx.shadowColor = "#2563eb"; ctx.shadowBlur = 35;

  ctx.beginPath();
  ctx.moveTo(0,        -sz * 1.6);
  ctx.lineTo( sz * .6,  sz * .5);
  ctx.lineTo( sz * .22, sz * .5);
  ctx.lineTo( sz * .22, sz * 1.5);
  ctx.lineTo(-sz * .22, sz * 1.5);
  ctx.lineTo(-sz * .22, sz * .5);
  ctx.lineTo(-sz * .6,  sz * .5);
  ctx.closePath();

  /* Blue gradient fill */
  const grad = ctx.createLinearGradient(0, -sz * 1.6, 0, sz * 1.5);
  grad.addColorStop(0, "rgba(37,99,235," + (0.92 + Math.sin(t * 2) * .07) + ")");
  grad.addColorStop(1, "rgba(29,78,216,.78)");
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.shadowBlur = 0; ctx.restore();

  /* Range circle around centre */
  const ring = 88 + Math.sin(t) * 4;
  ctx.beginPath(); ctx.arc(cx, cy, ring, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(37,99,235,.15)"; ctx.lineWidth = 2; ctx.stroke();

  /* Distance text */
  ctx.textAlign = "center";
  ctx.font = "bold 34px Poppins,sans-serif"; ctx.fillStyle = "#1d4ed8";
  ctx.shadowColor = "rgba(37,99,235,.3)"; ctx.shadowBlur = 10;
  ctx.fillText(step.distance_m + "m", cx, cy + ring + 38);
  ctx.shadowBlur = 0;

  /* Destination name */
  ctx.font = "15px Inter,sans-serif"; ctx.fillStyle = "#334155";
  ctx.fillText("→ " + step.to_name, cx, cy + ring + 62);

  /* Step progress dots at bottom */
  const total = S.route.steps.length;
  const sx    = cx - (total - 1) * 15;
  for (let i = 0; i < total; i++) {
    ctx.beginPath(); ctx.arc(sx + i * 30, h - 36, i === S.step ? 8 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = i === S.step ? "#2563eb" : i < S.step ? "rgba(37,99,235,.45)" : "rgba(148,163,184,.4)";
    ctx.fill();
  }

  /* Radar sweep line effect */
  const sy = (t * 65) % h;
  const sw = ctx.createLinearGradient(0, sy - 16, 0, sy + 16);
  sw.addColorStop(0, "rgba(37,99,235,0)"); sw.addColorStop(.5, "rgba(37,99,235,.06)"); sw.addColorStop(1, "rgba(37,99,235,0)");
  ctx.fillStyle = sw; ctx.fillRect(0, sy - 16, w, 32);
}

/* Idle AR when no route is selected */
function drawIdleAR(ctx, t, w, h) {
  const cx = w / 2, cy = h / 2;
  for (let r = 38; r <= 130; r += 46) {
    ctx.beginPath(); ctx.arc(cx, cy, r + Math.sin(t + r / 18) * 4, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(37,99,235," + (0.09 + Math.sin(t) * .04) + ")";
    ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.strokeStyle = "rgba(37,99,235,.4)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx - 24, cy); ctx.lineTo(cx + 24, cy);
  ctx.moveTo(cx, cy - 24); ctx.lineTo(cx, cy + 24); ctx.stroke();
  ctx.font = "14px Inter,sans-serif"; ctx.fillStyle = "#2563eb"; ctx.textAlign = "center";
  ctx.fillText("Select a destination to begin AR navigation", cx, cy + 170);
}

/* Floating building name labels in AR view */
function drawARBuildingLabels() {
  const container = D("arLabels");
  container.innerHTML = "";
  if (!S.route) return;

  const canvas = D("arCanvas");
  const w = canvas.offsetWidth, h = canvas.offsetHeight;
  const steps = S.route.steps;

  /* Show labels for current + next 2 waypoints */
  for (let i = S.step; i < Math.min(S.step + 3, steps.length); i++) {
    const s    = steps[i];
    const prog = (i - S.step) / 3;     /* 0 = current, 1 = far */
    const lbl  = document.createElement("div");
    lbl.className            = "ar-label";
    lbl.style.left           = (w * (0.2 + prog * 0.6)) + "px";
    lbl.style.top            = (h * (0.15 + prog * 0.14)) + "px";
    lbl.style.opacity        = (1 - prog * 0.5).toString();
    lbl.style.background     = (COLOR[s.to_code] || "#2563eb") + "ee";
    lbl.style.borderTopColor = (COLOR[s.to_code] || "#2563eb") + "ee";
    lbl.textContent = s.to_name + " · " + s.distance_m + "m";
    container.appendChild(lbl);
  }
}

/* ============================================================
   UTILITY FUNCTIONS
============================================================ */

/* Haversine formula — real GPS distance between two coordinates */
function hav(lat1, lon1, lat2, lon2) {
  const R  = 6_371_000;
  const p1 = lat1 * Math.PI / 180;
  const p2 = lat2 * Math.PI / 180;
  const dp = (lat2 - lat1) * Math.PI / 180;
  const dl = (lon2 - lon1) * Math.PI / 180;
  const a  = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fmtDist(m) {
  return m < 1000 ? Math.round(m) + "m" : (m / 1000).toFixed(2) + "km";
}

function nearestBuilding() {
  if (!S.buildings.length || S.lat === null) return S.buildings[0] || null;
  return S.buildings.reduce((a, b) =>
    hav(S.lat, S.lon, a.lat, a.lon) < hav(S.lat, S.lon, b.lat, b.lon) ? a : b
  );
}

function showLoader(msg) { D("loaderMsg").textContent = msg; D("loaderScreen").classList.remove("gone"); }
function hideLoader()     { D("loaderScreen").classList.add("gone"); }

function toast(msg, type) {
  const box = D("toastBox");
  const el  = document.createElement("div");
  el.className  = "toast " + (type || "info");
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.animation = "fadeOut .3s ease forwards";
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

/* ============================================================
   EVENT LISTENERS
============================================================ */

/* Search bar opens the destination sheet */
D("searchBar").addEventListener("click", () => {
  D("destSheet").classList.remove("hidden");
  D("navPanel").classList.add("hidden");
});

/* Clear selected destination */
D("clearBtn").addEventListener("click", e => { e.stopPropagation(); pickDest(S.dest); });

/* Start navigation */
D("goBtn").addEventListener("click", startNav);

/* Stop navigation */
D("stopBtn").addEventListener("click", stopNav);

/* Locate me — pan map to user position */
D("locateBtn").addEventListener("click", () => {
  if (S.lat !== null) S.map.setView([S.lat, S.lon], 19, { animate: true });
  else toast("GPS not ready yet", "warn");
});

/* AR button */
D("arBtn").addEventListener("click", openAR);
D("arClose").addEventListener("click", closeAR);
D("camAllowBtn").addEventListener("click", startCamera);
D("camSimBtn").addEventListener("click", startSimAR);

/* Arrival banner dismiss */
D("arrivalClose").addEventListener("click", () => D("arrivalBanner").classList.add("hidden"));

/* Keyboard: left/right arrows to step through route on desktop */
document.addEventListener("keydown", e => {
  if (!S.route) return;
  if (e.key === "ArrowRight") showStep(Math.min(S.step + 1, S.route.steps.length - 1));
  if (e.key === "ArrowLeft")  showStep(Math.max(S.step - 1, 0));
});

/* Start everything */
boot();
