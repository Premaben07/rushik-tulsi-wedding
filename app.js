(() => {
  "use strict";

  const CFG = window.WEDDING_CONFIG || {};
  const R2 = (CFG.R2_PUBLIC_URL || "").replace(/\/+$/, "");
  const AI_API = (CFG.AI_API_URL || "").replace(/\/+$/, "");
  const PAGE_SIZE = 60;
  const isPlaceholderUrl = (u) => !u || u.includes("REPLACE_ME");
  const isR2Ready = !isPlaceholderUrl(R2);
  const isAiReady = !isPlaceholderUrl(AI_API);

  const state = {
    allMedia: [],
    filteredBrowse: [],
    albums: [],
    currentAlbum: "all",
    searchQuery: "",
    items: [],
    offset: 0,
    hasMore: false,

    selectMode: false,
    selectedIds: new Set(),

    matchMode: false,
    matchToken: null,
    matchFaces: [],
    selectedFaceIdx: 0,
    matchThreshold: 0.40,
    matchItems: [],
    matchDayGroups: [],
    matchDayFilter: "all",

    lbIndex: -1,
    stream: null,
    facingMode: "user",
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    eventTitle: $("eventTitle"),
    topStatsText: $("topStatsText"),
    homeView: $("homeView"),
    galleryView: $("galleryView"),
    navHomeTab: $("navHomeTab"),
    navGalleryTab: $("navGalleryTab"),
    secondTileCount: $("secondTileCount"),
    albumPills: $("albumPills"),
    filenameSearch: $("filenameSearch"),
    toggleSelectModeBtn: $("toggleSelectModeBtn"),
    gallerySection: $("gallerySection"),
    galleryCountInfo: $("galleryCountInfo"),
    selectVisibleBtn: $("selectVisibleBtn"),
    photoGrid: $("photoGrid"),
    groupedDaysContainer: $("groupedDaysContainer"),
    emptyState: $("emptyState"),
    emptyTitle: $("emptyTitle"),
    emptyMessage: $("emptyMessage"),
    loadMoreWrap: $("loadMoreWrap"),
    loadMoreBtn: $("loadMoreBtn"),

    matchBanner: $("matchBanner"),
    matchAvatar: $("matchAvatar"),
    matchCountText: $("matchCountText"),
    matchSubText: $("matchSubText"),
    matchDayTabs: $("matchDayTabs"),
    facePicker: $("facePicker"),
    facePickerList: $("facePickerList"),
    browseToolbar: $("browseToolbar"),

    floatingBar: $("floatingBar"),
    floatingCount: $("floatingCount"),
    floatingSelectAllBtn: $("floatingSelectAllBtn"),
    floatingClearBtn: $("floatingClearBtn"),
    floatingDownloadBtn: $("floatingDownloadBtn"),

    selfieModal: $("selfieModal"),
    cameraStage: $("cameraStage"),
    cameraVideo: $("cameraVideo"),
    selfieChoices: $("selfieChoices"),
    scanningState: $("scanningState"),
    selfieError: $("selfieError"),
    nativeCameraInput: $("nativeCameraInput"),
    uploadSelfieInput: $("uploadSelfieInput"),

    zipProgressModal: $("zipProgressModal"),
    zipProgressText: $("zipProgressText"),
    zipProgressFill: $("zipProgressFill"),
    zipProgressMeta: $("zipProgressMeta"),

    shareModal: $("shareModal"),
    shareQrImg: $("shareQrImg"),
    shareUrlInput: $("shareUrlInput"),

    lightbox: $("lightbox"),
    lbFilename: $("lbFilename"),
    lbMeta: $("lbMeta"),
    lbImage: $("lbImage"),
    lbSelectBtn: $("lbSelectBtn"),
    lbDownloadOrig: $("lbDownloadOrig"),
    lbPrevBtn: $("lbPrevBtn"),
    lbNextBtn: $("lbNextBtn"),

    toast: $("toast"),
  };

  let toastTimer = null;
  function showToast(msg, ms = 2800) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add("hidden"), ms);
  }

  function thumbUrl(it) { return `${R2}/${it.thumb_key}`; }
  function hdUrl(it) { return `${R2}/${it.hd_key}`; }

  // ---- Pure JS zero-dependency ZIP_STORED builder (fast for already-compressed JPEGs!) ----
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildStoredZipBlob(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const dosTime = 0;
    const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 4;

    for (const f of files) {
      const nameBytes = encoder.encode(f.name);
      const data = f.bytes;
      const crc = crc32(data);
      const size = data.length;

      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true);
      lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, size, true);
      lh.setUint32(22, size, true);
      lh.setUint16(26, nameBytes.length, true);
      lh.setUint16(28, 0, true);

      parts.push(lh.buffer, nameBytes, data);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true);
      ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, size, true);
      ch.setUint32(24, size, true);
      ch.setUint16(28, nameBytes.length, true);
      ch.setUint32(42, offset, true);
      central.push(ch.buffer, nameBytes);

      offset += 30 + nameBytes.length + size;
    }

    const cdOffset = offset;
    let cdSize = 0;
    for (const c of central) { parts.push(c); cdSize += c.byteLength; }

    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true);
    eocd.setUint16(8, files.length, true);
    eocd.setUint16(10, files.length, true);
    eocd.setUint32(12, cdSize, true);
    eocd.setUint32(16, cdOffset, true);
    parts.push(eocd.buffer);

    return new Blob(parts, { type: "application/zip" });
  }

  async function downloadItemsAsZip(targetItems, zipName) {
    if (!targetItems.length) return;
    if (targetItems.length === 1) {
      const a = document.createElement("a");
      a.href = hdUrl(targetItems[0]);
      a.download = targetItems[0].filename;
      a.target = "_blank";
      a.click();
      return;
    }

    el.zipProgressModal.classList.remove("hidden");
    el.zipProgressFill.style.width = "0%";
    el.zipProgressText.textContent = `Downloading 0 / ${targetItems.length} photos…`;

    const used = new Set();
    const uniqueName = (base) => {
      const clean = base.replace(/\.JPG$/i, ".jpg");
      if (!used.has(clean)) { used.add(clean); return clean; }
      const dot = clean.lastIndexOf(".");
      const stem = dot >= 0 ? clean.slice(0, dot) : clean;
      const ext = dot >= 0 ? clean.slice(dot) : "";
      let n = 2;
      while (used.has(`${stem}_${n}${ext}`)) n++;
      const out = `${stem}_${n}${ext}`;
      used.add(out);
      return out;
    };

    const results = new Array(targetItems.length);
    let done = 0;
    let failed = 0;
    let cursor = 0;
    const CONCURRENCY = 6;

    async function worker() {
      while (cursor < targetItems.length) {
        const i = cursor++;
        const it = targetItems[i];
        try {
          const resp = await fetch(hdUrl(it), { mode: "cors" });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const buf = await resp.arrayBuffer();
          results[i] = { name: uniqueName(`${it.day_key}_${it.filename}`), bytes: new Uint8Array(buf) };
        } catch (_) {
          failed++;
        }
        done++;
        const pct = Math.round((done * 100) / targetItems.length);
        el.zipProgressFill.style.width = `${pct}%`;
        el.zipProgressText.textContent = `Downloading ${done} / ${targetItems.length} photos…`;
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targetItems.length) }, worker));
    const files = results.filter(Boolean);
    if (!files.length) {
      el.zipProgressModal.classList.add("hidden");
      showToast("Download failed — please check R2 CORS settings.");
      return;
    }

    el.zipProgressText.textContent = "Building ZIP file…";
    const zipBlob = buildStoredZipBlob(files);
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = zipName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    el.zipProgressModal.classList.add("hidden");
    showToast(failed ? `Downloaded ${files.length} photos (${failed} skipped).` : `Downloaded ${files.length} photos!`);
  }

  // ---- Load Media Index ----
  async function initGallery() {
    if (CFG.EVENT_TITLE) {
      el.eventTitle.textContent = CFG.EVENT_TITLE;
      document.title = `${CFG.EVENT_TITLE} · Photos & AI Face Finder`;
    }
    try {
      let res = await fetch("./data/media.json");
      if (!res.ok) res = await fetch("./media.json");
      if (!res.ok) throw new Error("media.json missing");
      state.allMedia = await res.json();
      if (!isR2Ready) {
        el.topStatsText.textContent = `${state.allMedia.length.toLocaleString()} photos · awaiting R2 URL`;
      } else {
        el.topStatsText.textContent = `${state.allMedia.length.toLocaleString()} wedding photos`;
      }
      if (el.secondTileCount) {
        el.secondTileCount.textContent = `Browse all ${state.allMedia.length.toLocaleString()} photos across Day 1, Day 2 & Day 3 · Candid & Regular`;
      }

      const albMap = new Map();
      for (const it of state.allMedia) {
        if (!albMap.has(it.album_key)) {
          albMap.set(it.album_key, { key: it.album_key, label: it.album_label, day_key: it.day_key, count: 0 });
        }
        albMap.get(it.album_key).count++;
      }
      state.albums = Array.from(albMap.values()).sort((a, b) => a.label.localeCompare(b.label));
      renderAlbumPills();
      applyBrowseFilter();
    } catch (e) {
      el.topStatsText.textContent = "Gallery data not ready yet";
      el.galleryCountInfo.textContent = "Run prepare_cloud_data.py to generate data/media.json.";
    }
  }

  function renderAlbumPills() {
    const frag = document.createDocumentFragment();
    const makePill = (key, label, count) => {
      const btn = document.createElement("button");
      btn.className = "album-pill" + (state.currentAlbum === key ? " active" : "");
      btn.innerHTML = `${label}<span class="pill-count">${count.toLocaleString()}</span>`;
      btn.addEventListener("click", () => {
        state.currentAlbum = key;
        renderAlbumPills();
        applyBrowseFilter();
      });
      return btn;
    };
    frag.appendChild(makePill("all", "All Photos", state.allMedia.length));
    for (const a of state.albums) frag.appendChild(makePill(a.key, a.label, a.count));
    el.albumPills.innerHTML = "";
    el.albumPills.appendChild(frag);
  }

  function applyBrowseFilter() {
    if (state.matchMode) return;
    const q = state.searchQuery.trim().toLowerCase();
    state.filteredBrowse = state.allMedia.filter((it) => {
      if (state.currentAlbum !== "all" && it.album_key !== state.currentAlbum) return false;
      if (q && !it.filename.toLowerCase().includes(q) && !it.album_label.toLowerCase().includes(q)) return false;
      return true;
    });
    state.offset = 0;
    state.items = [];
    el.photoGrid.innerHTML = "";
    loadMoreBrowse();
  }

  function loadMoreBrowse() {
    if (state.matchMode) return;
    const slice = state.filteredBrowse.slice(state.offset, state.offset + PAGE_SIZE);
    const startIdx = state.items.length;
    state.items.push(...slice);
    state.offset += slice.length;
    state.hasMore = state.offset < state.filteredBrowse.length;
    appendCards(slice, startIdx);
    updateGalleryMeta();
  }

  function buildPhotoCard(item, idx) {
    const card = document.createElement("div");
    card.className = "photo-card" + (state.selectedIds.has(item.id) ? " selected" : "");
    card.dataset.id = item.id;

    const img = document.createElement("img");
    img.src = thumbUrl(item);
    img.alt = item.filename;
    img.loading = "lazy";
    img.decoding = "async";
    card.appendChild(img);

    const chk = document.createElement("button");
    chk.type = "button";
    chk.className = "card-check";
    chk.innerHTML = "✓";
    chk.addEventListener("click", (ev) => { ev.stopPropagation(); toggleSelect(item.id, card); });
    card.appendChild(chk);

    if (state.matchMode && item.match_pct !== undefined) {
      const badge = document.createElement("span");
      badge.className = "card-badge match";
      badge.textContent = `${item.match_pct}% match`;
      card.appendChild(badge);
    }

    const ov = document.createElement("div");
    ov.className = "card-overlay";
    const cap = document.createElement("span");
    cap.className = "card-caption";
    cap.textContent = `${item.album_label} · ${item.filename}`;
    const dl = document.createElement("a");
    dl.className = "card-dl-btn";
    dl.href = hdUrl(item);
    dl.setAttribute("download", item.filename);
    dl.target = "_blank";
    dl.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
    dl.addEventListener("click", (ev) => ev.stopPropagation());
    ov.appendChild(cap);
    ov.appendChild(dl);
    card.appendChild(ov);

    card.addEventListener("click", () => {
      if (state.selectMode) toggleSelect(item.id, card);
      else openLightbox(idx);
    });
    return card;
  }

  function appendCards(items, startIdx) {
    const frag = document.createDocumentFragment();
    items.forEach((it, i) => frag.appendChild(buildPhotoCard(it, startIdx + i)));
    el.photoGrid.appendChild(frag);
  }

  function toggleSelect(id, cardEl = null) {
    if (state.selectedIds.has(id)) state.selectedIds.delete(id);
    else state.selectedIds.add(id);
    if (cardEl) cardEl.classList.toggle("selected", state.selectedIds.has(id));
    else document.querySelectorAll(`.photo-card[data-id="${id}"]`).forEach((c) => c.classList.toggle("selected", state.selectedIds.has(id)));
    updateFloatingBar();
    if (state.lbIndex >= 0) updateLightboxSelectBtn();
  }

  function setSelectMode(on) {
    state.selectMode = on;
    el.photoGrid.classList.toggle("select-mode", on);
    el.groupedDaysContainer.classList.toggle("select-mode", on);
    el.toggleSelectModeBtn.classList.toggle("active", on);
    el.toggleSelectModeBtn.textContent = on ? "Done Selecting" : "Select";
  }

  function updateGalleryMeta() {
    if (state.matchMode) {
      el.galleryCountInfo.textContent = `Showing ${state.items.length} matching photo${state.items.length === 1 ? "" : "s"}`;
      el.loadMoreWrap.classList.add("hidden");
    } else {
      el.galleryCountInfo.textContent = `Showing ${state.items.length.toLocaleString()} of ${state.filteredBrowse.length.toLocaleString()} photos`;
      el.loadMoreWrap.classList.toggle("hidden", !state.hasMore);
    }
    el.emptyState.classList.toggle("hidden", state.items.length > 0);
    el.selectVisibleBtn.classList.toggle("hidden", state.items.length === 0);
    updateFloatingBar();
  }

  function updateFloatingBar() {
    const sel = state.selectedIds.size;
    const show = sel > 0 || (state.matchMode && state.items.length > 0);
    el.floatingBar.classList.toggle("hidden", !show);
    if (sel > 0) {
      el.floatingCount.textContent = `${sel} selected`;
      el.floatingDownloadBtn.textContent = `Download ${sel} Photo${sel === 1 ? "" : "s"} (.zip)`;
      el.floatingClearBtn.classList.remove("hidden");
    } else if (state.matchMode && state.items.length > 0) {
      el.floatingCount.textContent = `${state.items.length} matched photo${state.items.length === 1 ? "" : "s"}`;
      el.floatingDownloadBtn.textContent = `Download All ${state.items.length} (.zip)`;
      el.floatingClearBtn.classList.add("hidden");
    }
  }

  // ---- Selfie Search ----
  function openSelfieModal() {
    el.selfieModal.classList.remove("hidden");
    el.selfieError.classList.add("hidden");
    el.scanningState.classList.add("hidden");
    el.selfieChoices.classList.remove("hidden");
    el.cameraStage.classList.add("hidden");
  }

  function closeSelfieModal() {
    stopCamera();
    el.selfieModal.classList.add("hidden");
  }

  async function startLiveCamera() {
    el.selfieError.classList.add("hidden");
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      el.nativeCameraInput.click();
      return;
    }
    try {
      stopCamera();
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: state.facingMode, width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      el.cameraVideo.srcObject = state.stream;
      el.cameraVideo.style.transform = state.facingMode === "user" ? "scaleX(-1)" : "none";
      el.selfieChoices.classList.add("hidden");
      el.cameraStage.classList.remove("hidden");
    } catch (_) {
      el.selfieError.classList.remove("hidden");
      el.selfieError.textContent = "Camera access denied. Use 'Phone Camera' or 'Upload a Photo' instead!";
    }
  }

  function stopCamera() {
    if (state.stream) { state.stream.getTracks().forEach((t) => t.stop()); state.stream = null; }
    el.cameraVideo.srcObject = null;
  }

  function captureSelfieBlob() {
    return new Promise((resolve) => {
      const v = el.cameraVideo;
      const c = document.createElement("canvas");
      c.width = v.videoWidth || 640;
      c.height = v.videoHeight || 480;
      const ctx = c.getContext("2d");
      if (state.facingMode === "user") { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => resolve(b), "image/jpeg", 0.92);
    });
  }

  async function runFaceSearch(blobOrFile) {
    if (!isAiReady) {
      el.selfieError.classList.remove("hidden");
      el.selfieError.textContent = "Cloud AI Face Search isn't connected yet. Paste your Hugging Face Space URL (AI_API_URL) into config.js to turn on selfie search here.";
      return;
    }

    stopCamera();
    el.cameraStage.classList.add("hidden");
    el.selfieChoices.classList.add("hidden");
    el.selfieError.classList.add("hidden");
    el.scanningState.classList.remove("hidden");

    const fd = new FormData();
    fd.append("file", blobOrFile, blobOrFile.name || "selfie.jpg");
    fd.append("threshold", String(state.matchThreshold));
    fd.append("face_index", "0");

    try {
      const res = await fetch(`${AI_API}/api/face-search`, { method: "POST", body: fd });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error("The AI face-search server isn't returning JSON yet. Check AI_API_URL in config.js (it may still be starting up).");
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Search failed.");
      if (data.error) {
        el.scanningState.classList.add("hidden");
        el.selfieChoices.classList.remove("hidden");
        el.selfieError.classList.remove("hidden");
        el.selfieError.textContent = data.error;
        return;
      }
      applyMatchResults(data);
      closeSelfieModal();
      showGalleryView(true);
      el.matchBanner.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast(`Found ${data.count} matching photo${data.count === 1 ? "" : "s"}!`);
    } catch (e) {
      el.scanningState.classList.add("hidden");
      el.selfieChoices.classList.remove("hidden");
      el.selfieError.classList.remove("hidden");
      el.selfieError.textContent = e.message || "Could not reach the AI face search server.";
    }
  }

  async function refilterMatches(newThresh = state.matchThreshold, faceIdx = state.selectedFaceIdx) {
    if (!state.matchToken) return;
    state.matchThreshold = newThresh;
    state.selectedFaceIdx = faceIdx;
    document.querySelectorAll(".sensitivity-group .seg-btn").forEach((b) => {
      b.classList.toggle("active", Math.abs(parseFloat(b.dataset.thresh) - newThresh) < 0.001);
    });
    try {
      const params = new URLSearchParams({ token: state.matchToken, threshold: String(newThresh), face_index: String(faceIdx) });
      const res = await fetch(`${AI_API}/api/face-search/filter?${params}`);
      if (!res.ok) { showToast("Session expired — please take your selfie again."); return; }
      applyMatchResults(await res.json());
    } catch (_) { showToast("Could not refresh matches."); }
  }

  function applyMatchResults(data) {
    state.matchMode = true;
    state.matchToken = data.search_token;
    state.matchFaces = data.detected_faces || [];
    state.selectedFaceIdx = data.selected_face_index || 0;
    state.matchThreshold = data.threshold;
    state.matchItems = data.items || [];
    state.matchDayGroups = data.day_groups || [];
    if (state.matchDayFilter !== "all" && !state.matchDayGroups.some((g) => g.day_key === state.matchDayFilter)) {
      state.matchDayFilter = "all";
    }
    state.selectedIds.clear();

    el.browseToolbar.classList.add("hidden");
    el.matchBanner.classList.remove("hidden");
    const af = state.matchFaces[state.selectedFaceIdx];
    if (af && af.crop_b64) el.matchAvatar.src = af.crop_b64;

    el.matchCountText.textContent = data.count === 1 ? "Found 1 photo of you" : `Found ${data.count} photos of you`;
    el.matchSubText.textContent = `Searched all ${(data.total_photos || state.allMedia.length).toLocaleString()} wedding photos · organized by Day 1, Day 2 & Day 3`;

    if (state.matchFaces.length > 1) {
      el.facePicker.classList.remove("hidden");
      el.facePickerList.innerHTML = "";
      state.matchFaces.forEach((f) => {
        const btn = document.createElement("button");
        btn.className = "face-chip" + (f.index === state.selectedFaceIdx ? " active" : "");
        btn.innerHTML = `<img src="${f.crop_b64}" alt="Face ${f.index + 1}" />`;
        btn.addEventListener("click", () => refilterMatches(state.matchThreshold, f.index));
        el.facePickerList.appendChild(btn);
      });
    } else el.facePicker.classList.add("hidden");

    renderMatchDayTabs();
    renderMatchedPhotos();
  }

  function renderMatchDayTabs() {
    el.matchDayTabs.innerHTML = "";
    if (!state.matchItems.length) { el.matchDayTabs.classList.add("hidden"); return; }
    el.matchDayTabs.classList.remove("hidden");
    const makeTab = (dk, label, count) => {
      const btn = document.createElement("button");
      btn.className = "day-tab" + (state.matchDayFilter === dk ? " active" : "");
      btn.innerHTML = `${label} <span class="pill-count">${count}</span>`;
      btn.addEventListener("click", () => {
        state.matchDayFilter = dk;
        state.selectedIds.clear();
        renderMatchDayTabs();
        renderMatchedPhotos();
      });
      return btn;
    };
    el.matchDayTabs.appendChild(makeTab("all", "All My Photos", state.matchItems.length));
    for (const g of state.matchDayGroups) el.matchDayTabs.appendChild(makeTab(g.day_key, g.day_label, g.count));
  }

  function renderMatchedPhotos() {
    el.photoGrid.innerHTML = "";
    el.groupedDaysContainer.innerHTML = "";
    if (state.matchDayFilter !== "all") {
      state.items = state.matchItems.filter((it) => it.day_key === state.matchDayFilter);
      el.groupedDaysContainer.classList.add("hidden");
      el.photoGrid.classList.remove("hidden");
      appendCards(state.items, 0);
      updateGalleryMeta();
      return;
    }

    el.photoGrid.classList.add("hidden");
    el.groupedDaysContainer.classList.remove("hidden");
    const ordered = [];
    const gMap = new Map();
    for (const g of state.matchDayGroups) gMap.set(g.day_key, { label: g.day_label, items: [] });
    for (const it of state.matchItems) {
      if (!gMap.has(it.day_key)) gMap.set(it.day_key, { label: it.day_label, items: [] });
      gMap.get(it.day_key).items.push(it);
    }

    for (const [dk, group] of gMap.entries()) {
      if (!group.items.length) continue;
      const section = document.createElement("div");
      section.className = "day-group-block";
      const header = document.createElement("div");
      header.className = "day-group-header";
      header.innerHTML = `<div class="day-group-title"><h3>${group.label}</h3><span>${group.items.length} photo${group.items.length === 1 ? "" : "s"}</span></div>`;
      const actions = document.createElement("div");
      actions.className = "day-group-actions";
      const selBtn = document.createElement("button");
      selBtn.className = "btn-outline btn-sm";
      selBtn.textContent = "Select Day";
      selBtn.addEventListener("click", () => {
        group.items.forEach((it) => {
          state.selectedIds.add(it.id);
          document.querySelectorAll(`.photo-card[data-id="${it.id}"]`).forEach((c) => c.classList.add("selected"));
        });
        updateFloatingBar();
      });
      const dlBtn = document.createElement("button");
      dlBtn.className = "btn-gold btn-sm";
      dlBtn.textContent = `Download ${dk.replace("-", " ").replace(/\b\w/g, (m) => m.toUpperCase())} (.zip)`;
      dlBtn.addEventListener("click", () => downloadItemsAsZip(group.items, `My_${dk}_Wedding_Photos.zip`));
      actions.appendChild(selBtn);
      actions.appendChild(dlBtn);
      header.appendChild(actions);
      section.appendChild(header);

      const grid = document.createElement("div");
      grid.className = "photo-grid";
      group.items.forEach((it) => {
        const gIdx = ordered.length;
        ordered.push(it);
        grid.appendChild(buildPhotoCard(it, gIdx));
      });
      section.appendChild(grid);
      el.groupedDaysContainer.appendChild(section);
    }
    state.items = ordered;
    updateGalleryMeta();
  }

  function clearMatchMode() {
    state.matchMode = false;
    state.matchToken = null;
    state.matchItems = [];
    state.matchDayGroups = [];
    state.matchDayFilter = "all";
    state.selectedIds.clear();
    el.matchBanner.classList.add("hidden");
    el.groupedDaysContainer.classList.add("hidden");
    el.groupedDaysContainer.innerHTML = "";
    el.photoGrid.classList.remove("hidden");
    el.browseToolbar.classList.remove("hidden");
    applyBrowseFilter();
  }

  // ---- Lightbox ----
  function openLightbox(idx) {
    if (idx < 0 || idx >= state.items.length) return;
    state.lbIndex = idx;
    const it = state.items[idx];
    el.lbFilename.textContent = it.filename;
    el.lbMeta.textContent = [it.album_label, it.match_pct !== undefined ? `${it.match_pct}% match` : ""].filter(Boolean).join(" · ");
    el.lbImage.src = hdUrl(it);
    el.lbDownloadOrig.href = hdUrl(it);
    el.lbDownloadOrig.setAttribute("download", it.filename);
    updateLightboxSelectBtn();
    el.lbPrevBtn.style.visibility = idx > 0 ? "visible" : "hidden";
    el.lbNextBtn.style.visibility = idx < state.items.length - 1 ? "visible" : "hidden";
    el.lightbox.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function updateLightboxSelectBtn() {
    const it = state.items[state.lbIndex];
    if (!it) return;
    const sel = state.selectedIds.has(it.id);
    el.lbSelectBtn.classList.toggle("active", sel);
    el.lbSelectBtn.textContent = sel ? "✓ Selected" : "Select";
  }

  function closeLightbox() {
    el.lightbox.classList.add("hidden");
    state.lbIndex = -1;
    document.body.style.overflow = "";
  }

  function showHomeView() {
    el.homeView.classList.remove("hidden");
    el.galleryView.classList.add("hidden");
    el.navHomeTab.classList.add("active");
    el.navGalleryTab.classList.remove("active");
    el.floatingBar.classList.add("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showGalleryView(keepMatch = false) {
    el.homeView.classList.add("hidden");
    el.galleryView.classList.remove("hidden");
    el.navHomeTab.classList.remove("active");
    el.navGalleryTab.classList.add("active");
    if (!keepMatch && !state.matchMode && state.items.length === 0) applyBrowseFilter();
    updateFloatingBar();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---- Events ----
  $("brandHomeBtn").addEventListener("click", (e) => { e.preventDefault(); showHomeView(); });
  el.navHomeTab.addEventListener("click", showHomeView);
  el.navGalleryTab.addEventListener("click", () => { if (state.matchMode) clearMatchMode(); showGalleryView(false); });
  $("backHomeBtn").addEventListener("click", showHomeView);
  $("galleryScanBtn").addEventListener("click", openSelfieModal);
  $("heroSelfieBtn").addEventListener("click", openSelfieModal);
  $("openSelfieFromBarBtn").addEventListener("click", openSelfieModal);
  $("heroBrowseBtn").addEventListener("click", () => { if (state.matchMode) clearMatchMode(); showGalleryView(false); });
  $("closeSelfieModal").addEventListener("click", closeSelfieModal);
  $("startLiveCameraBtn").addEventListener("click", startLiveCamera);
  $("stopCameraBtn").addEventListener("click", () => { stopCamera(); el.cameraStage.classList.add("hidden"); el.selfieChoices.classList.remove("hidden"); });
  $("switchCameraBtn").addEventListener("click", () => { state.facingMode = state.facingMode === "user" ? "environment" : "user"; startLiveCamera(); });
  $("captureSelfieBtn").addEventListener("click", async () => { const b = await captureSelfieBlob(); if (b) runFaceSearch(b); });
  el.nativeCameraInput.addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) runFaceSearch(f); e.target.value = ""; });
  el.uploadSelfieInput.addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) runFaceSearch(f); e.target.value = ""; });

  document.querySelectorAll(".sensitivity-group .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => refilterMatches(parseFloat(btn.dataset.thresh), state.selectedFaceIdx));
  });
  $("clearMatchBtn").addEventListener("click", clearMatchMode);
  $("matchDownloadAllBtn").addEventListener("click", () => {
    const targets = state.selectedIds.size > 0
      ? state.matchItems.filter((x) => state.selectedIds.has(x.id))
      : state.items;
    downloadItemsAsZip(targets, state.matchDayFilter === "all" ? "My_Wedding_Photos.zip" : `My_${state.matchDayFilter}_Wedding_Photos.zip`);
  });

  let sTimer = null;
  el.filenameSearch.addEventListener("input", () => {
    clearTimeout(sTimer);
    sTimer = setTimeout(() => { state.searchQuery = el.filenameSearch.value; applyBrowseFilter(); }, 250);
  });
  el.toggleSelectModeBtn.addEventListener("click", () => setSelectMode(!state.selectMode));
  el.selectVisibleBtn.addEventListener("click", () => {
    state.items.forEach((it) => state.selectedIds.add(it.id));
    document.querySelectorAll(".photo-card").forEach((c) => c.classList.add("selected"));
    setSelectMode(true);
    updateFloatingBar();
  });
  $("emptyResetBtn").addEventListener("click", () => {
    if (state.matchMode) clearMatchMode();
    else { state.currentAlbum = "all"; state.searchQuery = ""; el.filenameSearch.value = ""; renderAlbumPills(); applyBrowseFilter(); }
  });
  el.loadMoreBtn.addEventListener("click", loadMoreBrowse);

  el.floatingSelectAllBtn.addEventListener("click", () => {
    state.items.forEach((it) => state.selectedIds.add(it.id));
    document.querySelectorAll(".photo-card").forEach((c) => c.classList.add("selected"));
    updateFloatingBar();
  });
  el.floatingClearBtn.addEventListener("click", () => {
    state.selectedIds.clear();
    document.querySelectorAll(".photo-card").forEach((c) => c.classList.remove("selected"));
    updateFloatingBar();
  });
  el.floatingDownloadBtn.addEventListener("click", () => {
    const targets = state.selectedIds.size > 0
      ? (state.matchMode ? state.matchItems : state.allMedia).filter((x) => state.selectedIds.has(x.id))
      : state.items;
    downloadItemsAsZip(targets, "Rushik_Wedding_Photos.zip");
  });

  $("openShareBtn").addEventListener("click", () => {
    const url = window.location.origin;
    el.shareUrlInput.value = url;
    el.shareQrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}`;
    el.shareModal.classList.remove("hidden");
  });
  $("closeShareModal").addEventListener("click", () => el.shareModal.classList.add("hidden"));
  $("copyShareUrlBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(el.shareUrlInput.value); showToast("Link copied!"); }
    catch (_) { el.shareUrlInput.select(); document.execCommand("copy"); showToast("Link copied!"); }
  });

  $("lbCloseBtn").addEventListener("click", closeLightbox);
  el.lbPrevBtn.addEventListener("click", () => openLightbox(state.lbIndex - 1));
  el.lbNextBtn.addEventListener("click", () => openLightbox(state.lbIndex + 1));
  el.lbSelectBtn.addEventListener("click", () => { const it = state.items[state.lbIndex]; if (it) toggleSelect(it.id); });

  [el.selfieModal, el.shareModal].forEach((m) => m.addEventListener("click", (e) => {
    if (e.target === m) { if (m === el.selfieModal) closeSelfieModal(); else m.classList.add("hidden"); }
  }));

  document.addEventListener("keydown", (e) => {
    if (el.lightbox.classList.contains("hidden")) return;
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "ArrowLeft" && state.lbIndex > 0) openLightbox(state.lbIndex - 1);
    else if (e.key === "ArrowRight" && state.lbIndex < state.items.length - 1) openLightbox(state.lbIndex + 1);
  });

  let tx = 0;
  $("lbStage").addEventListener("touchstart", (e) => { tx = e.changedTouches[0].screenX; }, { passive: true });
  $("lbStage").addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].screenX - tx;
    if (Math.abs(dx) > 55) {
      if (dx < 0 && state.lbIndex < state.items.length - 1) openLightbox(state.lbIndex + 1);
      else if (dx > 0 && state.lbIndex > 0) openLightbox(state.lbIndex - 1);
    }
  }, { passive: true });

  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && state.hasMore && !state.matchMode) loadMoreBrowse();
    }, { rootMargin: "400px" }).observe(el.loadMoreWrap);
  }

  initGallery();
})();
