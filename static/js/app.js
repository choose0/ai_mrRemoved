/**
 * Main application controller for MR STUDIO.
 * Manages library, reservation queue, 2-tab side panel, unified lyrics management modal,
 * upload/YouTube processing, steppers, and keyboard shortcuts.
 */
(function () {
  const el = (id) => document.getElementById(id);

  // Topbar
  const activeSongNum = el("active-song-num");
  const singSongTitle = el("sing-song-title");
  const nextQueuePill = el("next-queue-pill");
  const nextQueueTitle = el("next-queue-title");
  const btnLyricsModal = el("btn-lyrics-modal");
  const btnTogglePitch = el("btn-toggle-pitch");
  const btnToggleMic = el("btn-toggle-mic");
  const scorePill = el("score-pill");

  // Monitor HUD & Pitch
  const btnModeStage = el("btn-mode-stage");
  const btnModeFull = el("btn-mode-full");
  const auxStatusPill = el("aux-status-pill");
  const hudKeyBadge = el("hud-key-badge");
  const hudTempoBadge = el("hud-tempo-badge");
  const pitchPanel = el("pitch-panel");

  // Seek & Transport
  const timeCurrent = el("time-current");
  const timeDuration = el("time-duration");
  const seekbar = el("seekbar");
  const btnPlay = el("btn-play");
  const iconPlay = el("icon-play");
  const iconPause = el("icon-pause");
  const playLabel = el("play-label");
  const btnRestart = el("btn-restart");
  const btnBack5 = el("btn-back5");
  const btnFwd5 = el("btn-fwd5");
  const btnNextSong = el("btn-next-song");

  // Key
  const btnKeyDown = el("btn-key-down");
  const btnKeyUp = el("btn-key-up");
  const btnKeyReset = el("btn-key-reset");
  const btnKeyQuality = el("btn-key-quality");
  const keyValueEl = el("key-value");
  const keySpinner = el("key-spinner");

  // Steppers & Mixer
  const btnTempoDown = el("btn-tempo-down");
  const btnTempoUp = el("btn-tempo-up");
  const btnTempoReset = el("btn-tempo-reset");
  const valTempo = el("val-tempo");
  const btnSyncDown = el("btn-sync-down");
  const btnSyncUp = el("btn-sync-up");
  const btnSyncReset = el("btn-sync-reset");
  const valSync = el("val-sync");

  const sliderMrVol = el("slider-mr-vol");
  const valMrVol = el("val-mr-vol");
  const sliderVocVol = el("slider-voc-vol");
  const valVocVol = el("val-voc-vol");
  const micMixerRows = el("mic-mixer-rows");
  const sliderMicVol = el("slider-mic-vol");
  const valMicVol = el("val-mic-vol");
  const sliderEcho = el("slider-echo");
  const valEcho = el("val-echo");

  // Right Side Panel (2 tabs: library, add)
  const sideTabs = document.querySelectorAll(".side-tab");
  const sidePanels = {
    library: el("side-tab-library"),
    add: el("side-tab-add"),
  };
  const libraryCountEl = el("library-count");
  const libraryFilterInput = el("library-filter");
  const songListEl = el("song-list");
  const queueCountEl = el("queue-count");
  const queueListEl = el("queue-list");

  // Add Song Tab
  const addModeTabs = document.querySelectorAll(".add-mode-tab");
  const panelFile = el("panel-file");
  const panelYoutube = el("panel-youtube");
  const dropZone = el("drop-zone");
  const audioInput = el("audio-input");
  const uploadLrcInput = el("upload-lrc-input");
  const btnPickUploadLrc = el("btn-pick-upload-lrc");
  const uploadLrcName = el("upload-lrc-name");
  const btnClearUploadLrc = el("btn-clear-upload-lrc");
  const ytUrlInput = el("yt-url-input");
  const btnYtSubmit = el("btn-yt-submit");
  const uploadProgressBox = el("upload-progress-box");
  const uploadStageLabel = el("upload-stage-label");
  const uploadProgressPct = el("upload-progress-pct");
  const uploadProgressFill = el("upload-progress-fill");
  const uploadErrorBox = el("upload-error-box");

  // Unified Lyrics Management Modal
  const lyricsModal = el("lyrics-modal");
  const btnCloseLyricsModal = el("btn-close-lyrics-modal");
  const modalTabs = document.querySelectorAll(".modal-tab");
  const modalTabBodies = {
    db: el("lyrics-tab-db"),
    file: el("lyrics-tab-file"),
    edit: el("lyrics-tab-edit"),
  };
  const lyricsSearchInput = el("lyrics-search-input");
  const lyricsArtistInput = el("lyrics-artist-input");
  const btnRunLyricsSearch = el("btn-run-lyrics-search");
  const lyricsSearchStatus = el("lyrics-search-status");
  const lyricsSearchResults = el("lyrics-search-results");
  const modalLrcDrop = el("modal-lrc-drop");
  const singLrcInput = el("sing-lrc-input");
  const lyricsTextarea = el("lyrics-editor-textarea");
  const btnSaveLyrics = el("btn-save-lyrics");

  let songs = [];
  let songNumberMap = new Map();
  let queue = [];
  let activeSongId = null;
  let pendingLrcFile = null;
  let pollTimer = null;
  let auxPollTimer = null;
  let isSeeking = false;
  let currentSemitones = 0;
  let currentQuality = "fast";
  let currentTempo = 1.0;
  let currentSync = 0.0;

  function fmtTime(sec) {
    if (!sec || isNaN(sec)) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatKeyLabel(s) {
    if (s === 0) return "원키";
    return s > 0 ? `+${s}` : `${s}`;
  }

  function padNum(n) {
    return String(n).padStart(3, "0");
  }

  function switchSideTab(tabName) {
    sideTabs.forEach((t) => t.classList.toggle("active", t.dataset.sideTab === tabName));
    Object.entries(sidePanels).forEach(([k, panel]) => {
      panel.classList.toggle("hidden", k !== tabName);
    });
  }

  function switchLyricsModalTab(tabName) {
    modalTabs.forEach((t) => t.classList.toggle("active", t.dataset.lyricsTab === tabName));
    Object.entries(modalTabBodies).forEach(([k, body]) => {
      body.classList.toggle("hidden", k !== tabName);
    });
    if (tabName === "edit") {
      lyricsTextarea.value = LyricsView.toLrcText();
    } else if (tabName === "db" && activeSongId && !lyricsSearchInput.value.trim()) {
      const t = singSongTitle.textContent || "";
      if (!t.startsWith("기존 곡 #")) lyricsSearchInput.value = t;
    }
  }

  function renderQueue() {
    queueCountEl.textContent = queue.length;
    queueListEl.innerHTML = "";

    if (queue.length === 0) {
      const li = document.createElement("li");
      li.className = "queue-empty";
      li.textContent = "예약된 곡이 없습니다";
      queueListEl.appendChild(li);
      nextQueuePill.classList.add("hidden");
      return;
    }

    nextQueueTitle.textContent = queue[0].title || "곡";
    nextQueuePill.classList.remove("hidden");

    queue.forEach((item, idx) => {
      const li = document.createElement("li");
      li.className = "queue-item";

      const order = document.createElement("span");
      order.className = "queue-order mono";
      order.textContent = `#${idx + 1}`;

      const title = document.createElement("span");
      title.className = "queue-item-title";
      title.textContent = item.title || "곡";

      const rm = document.createElement("button");
      rm.className = "song-del-btn";
      rm.textContent = "✕";
      rm.title = "예약 취소";
      rm.addEventListener("click", () => {
        queue.splice(idx, 1);
        renderQueue();
      });

      li.appendChild(order);
      li.appendChild(title);
      li.appendChild(rm);
      queueListEl.appendChild(li);
    });
  }

  function addToQueue(song) {
    queue.push(song);
    renderQueue();
  }

  function playNextInQueue() {
    if (queue.length === 0) return;
    const next = queue.shift();
    renderQueue();
    openSong(next.id, true);
  }

  async function refreshLibrary() {
    try {
      const res = await fetch("/api/songs");
      const data = await res.json();
      songs = data.songs || [];
      songNumberMap = new Map();
      songs.forEach((s, idx) => songNumberMap.set(s.id, padNum(idx + 1)));
      renderSongList();
    } catch (e) {
      console.error("Failed to load library", e);
    }
  }

  function renderSongList() {
    libraryCountEl.textContent = songs.length;
    const q = (libraryFilterInput.value || "").trim().toLowerCase();
    songListEl.innerHTML = "";

    const filtered = q
      ? songs.filter((s) => (s.title || "").toLowerCase().includes(q) || (songNumberMap.get(s.id) || "").includes(q))
      : songs;

    filtered.forEach((song) => {
      const li = document.createElement("li");
      li.className = `song-item ${song.id === activeSongId ? "active" : ""}`;

      const num = document.createElement("span");
      num.className = "song-num mono";
      num.textContent = songNumberMap.get(song.id) || "---";

      const info = document.createElement("div");
      info.className = "song-item-info";

      const title = document.createElement("div");
      title.className = "song-item-title";
      title.textContent = song.title || "제목 없음";

      const dur = document.createElement("div");
      dur.className = "song-item-dur mono";
      dur.textContent = song.status === "ready" ? fmtTime(song.duration) : (song.stage_label || song.status);

      info.appendChild(title);
      info.appendChild(dur);

      const actions = document.createElement("div");
      actions.className = "song-actions";

      if (song.status === "ready") {
        const resBtn = document.createElement("button");
        resBtn.className = "btn-reserve";
        resBtn.textContent = "예약";
        resBtn.title = "예약 목록에 추가";
        resBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          addToQueue(song);
        });
        actions.appendChild(resBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.className = "song-del-btn";
      delBtn.title = "삭제";
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await fetch(`/api/songs/${song.id}`, { method: "DELETE" });
        queue = queue.filter((qItem) => qItem.id !== song.id);
        renderQueue();
        if (activeSongId === song.id) {
          AudioEngine.pause();
          activeSongId = null;
          activeSongNum.textContent = "---";
          singSongTitle.textContent = "곡을 선택하거나 오른쪽에서 추가하세요";
          btnLyricsModal.disabled = true;
          LyricsView.setHasSong(false);
        }
        refreshLibrary();
      });
      actions.appendChild(delBtn);

      li.appendChild(num);
      li.appendChild(info);
      li.appendChild(actions);

      li.addEventListener("click", () => {
        if (song.status === "ready") {
          openSong(song.id, false);
        } else if (song.status !== "error") {
          switchSideTab("add");
          watchSongProgress(song.id);
        }
      });

      songListEl.appendChild(li);
    });
  }

  async function openSong(songId, autoPlay = false) {
    clearInterval(auxPollTimer);
    activeSongId = songId;
    btnLyricsModal.disabled = false;
    LyricsView.setHasSong(true);
    renderSongList();

    currentSemitones = 0;
    updateKeyDisplay();
    PitchCanvas.setSemitones(0);
    PitchCanvas.resetScore();

    const res = await fetch(`/api/songs/${songId}`);
    const { song } = await res.json();
    activeSongNum.textContent = songNumberMap.get(songId) || "001";
    singSongTitle.textContent = song.title || "곡";

    await AudioEngine.loadSong(songId);
    timeDuration.textContent = fmtTime(AudioEngine.getDuration() || song.duration);
    seekbar.max = AudioEngine.getDuration() || song.duration || 100;

    await loadAuxData(songId);
    if (song.lyrics_status !== "done" || song.pitch_status !== "done") {
      startAuxPolling(songId);
    }
    if (autoPlay) {
      AudioEngine.play();
    }
  }

  async function loadAuxData(songId) {
    const [lyrRes, pitRes] = await Promise.all([
      fetch(`/api/songs/${songId}/lyrics`),
      fetch(`/api/songs/${songId}/pitch`),
    ]);
    const lyrData = await lyrRes.json();
    const pitData = await pitRes.json();

    LyricsView.setLyrics(lyrData.lyrics || [], lyrData.status);
    PitchCanvas.setPitchData(pitData.pitch || []);

    const busy =
      lyrData.status === "processing" ||
      lyrData.status === "pending" ||
      pitData.status === "processing" ||
      pitData.status === "pending";
    auxStatusPill.classList.toggle("hidden", !busy);
  }

  function startAuxPolling(songId) {
    clearInterval(auxPollTimer);
    auxPollTimer = setInterval(async () => {
      if (activeSongId !== songId) {
        clearInterval(auxPollTimer);
        return;
      }
      const res = await fetch(`/api/songs/${songId}`);
      if (!res.ok) return;
      const { song } = await res.json();
      await loadAuxData(songId);

      if (
        (song.lyrics_status === "done" || song.lyrics_status === "error") &&
        (song.pitch_status === "done" || song.pitch_status === "error")
      ) {
        clearInterval(auxPollTimer);
        auxStatusPill.classList.add("hidden");
      }
    }, 2000);
  }

  function watchSongProgress(songId) {
    clearInterval(pollTimer);
    uploadErrorBox.classList.add("hidden");
    uploadProgressBox.classList.remove("hidden");

    const check = async () => {
      try {
        const res = await fetch(`/api/songs/${songId}`);
        const { song } = await res.json();
        uploadStageLabel.textContent = song.stage_label || "처리 중...";
        uploadProgressPct.textContent = `${song.progress ?? 0}%`;
        uploadProgressFill.style.width = `${song.progress ?? 0}%`;

        if (song.status === "ready") {
          clearInterval(pollTimer);
          uploadProgressBox.classList.add("hidden");
          await refreshLibrary();
          switchSideTab("library");
          openSong(songId, false);
        } else if (song.status === "error") {
          clearInterval(pollTimer);
          uploadProgressBox.classList.add("hidden");
          uploadErrorBox.textContent = song.error || "처리 중 오류가 발생했습니다.";
          uploadErrorBox.classList.remove("hidden");
          refreshLibrary();
        }
      } catch (e) {
        clearInterval(pollTimer);
        uploadProgressBox.classList.add("hidden");
        uploadErrorBox.textContent = e.message;
        uploadErrorBox.classList.remove("hidden");
      }
    };

    check();
    pollTimer = setInterval(check, 1500);
  }

  async function submitFiles(audioFile, lrcFile) {
    uploadErrorBox.classList.add("hidden");
    uploadProgressBox.classList.remove("hidden");
    uploadStageLabel.textContent = "파일 업로드 중...";
    uploadProgressPct.textContent = "5%";
    uploadProgressFill.style.width = "5%";

    const form = new FormData();
    form.append("file", audioFile);
    if (lrcFile) form.append("lrc", lrcFile);

    try {
      const res = await fetch("/api/songs/upload", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "업로드 실패");
      await refreshLibrary();
      if (data.cached && data.song.status === "ready") {
        uploadProgressBox.classList.add("hidden");
        switchSideTab("library");
        openSong(data.song.id, false);
      } else {
        watchSongProgress(data.song.id);
      }
    } catch (e) {
      uploadProgressBox.classList.add("hidden");
      uploadErrorBox.textContent = e.message;
      uploadErrorBox.classList.remove("hidden");
    }
  }

  async function submitYoutube() {
    const url = ytUrlInput.value.trim();
    if (!url) return;
    uploadErrorBox.classList.add("hidden");
    uploadProgressBox.classList.remove("hidden");
    uploadStageLabel.textContent = "유튜브 정보 확인 중...";
    uploadProgressPct.textContent = "5%";
    uploadProgressFill.style.width = "5%";

    try {
      const res = await fetch("/api/songs/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "유튜브 요청 실패");
      await refreshLibrary();
      if (data.cached && data.song.status === "ready") {
        uploadProgressBox.classList.add("hidden");
        switchSideTab("library");
        openSong(data.song.id, false);
      } else {
        watchSongProgress(data.song.id);
      }
    } catch (e) {
      uploadProgressBox.classList.add("hidden");
      uploadErrorBox.textContent = e.message;
      uploadErrorBox.classList.remove("hidden");
    }
  }

  function updateKeyDisplay() {
    const label = formatKeyLabel(currentSemitones);
    keyValueEl.textContent = label;
    hudKeyBadge.textContent = currentSemitones === 0 ? "원키" : `키 ${label}`;
    hudKeyBadge.classList.toggle("shifted", currentSemitones !== 0);
  }

  function changeKey(nextSemitones) {
    if (!activeSongId) return;
    const clamped = Math.max(-12, Math.min(12, nextSemitones));
    if (clamped === currentSemitones) return;
    currentSemitones = clamped;
    updateKeyDisplay();
    PitchCanvas.setSemitones(currentSemitones);
    AudioEngine.setKey(currentSemitones, currentQuality);
  }

  function setTempoVal(next) {
    currentTempo = Math.max(0.7, Math.min(1.3, Math.round(next * 100) / 100));
    const pct = `${Math.round(currentTempo * 100)}%`;
    valTempo.textContent = pct;
    hudTempoBadge.textContent = pct;
    AudioEngine.setTempo(currentTempo);
  }

  function setSyncVal(next) {
    currentSync = Math.max(-2.0, Math.min(2.0, Math.round(next * 10) / 10));
    valSync.textContent = `${currentSync > 0 ? "+" : ""}${currentSync.toFixed(1)}s`;
    LyricsView.setSyncOffset(currentSync);
  }

  // ── Side Tabs & Add Mode ──────────────────────────────────────────────────
  sideTabs.forEach((tab) => {
    tab.addEventListener("click", () => switchSideTab(tab.dataset.sideTab));
  });

  libraryFilterInput.addEventListener("input", renderSongList);

  addModeTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      addModeTabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const mode = tab.dataset.addMode;
      panelFile.classList.toggle("hidden", mode !== "file");
      panelYoutube.classList.toggle("hidden", mode !== "youtube");
    });
  });

  dropZone.addEventListener("click", () => audioInput.click());
  dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("dragging"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragging");
    const files = Array.from(e.dataTransfer.files || []);
    const audio = files.find((f) => /\.(mp3|wav|flac|ogg|m4a|webm|aac)$/i.test(f.name));
    const lrc = files.find((f) => /\.lrc$/i.test(f.name));
    if (lrc) {
      pendingLrcFile = lrc;
      uploadLrcName.textContent = lrc.name;
      btnClearUploadLrc.classList.remove("hidden");
    }
    if (audio) submitFiles(audio, lrc || pendingLrcFile);
  });

  audioInput.addEventListener("change", () => {
    const f = audioInput.files[0];
    if (f) submitFiles(f, pendingLrcFile);
    audioInput.value = "";
  });

  btnPickUploadLrc.addEventListener("click", () => uploadLrcInput.click());
  uploadLrcInput.addEventListener("change", () => {
    const f = uploadLrcInput.files[0] || null;
    pendingLrcFile = f;
    uploadLrcName.textContent = f ? f.name : "없음";
    btnClearUploadLrc.classList.toggle("hidden", !f);
  });
  btnClearUploadLrc.addEventListener("click", () => {
    pendingLrcFile = null;
    uploadLrcInput.value = "";
    uploadLrcName.textContent = "없음";
    btnClearUploadLrc.classList.add("hidden");
  });

  btnYtSubmit.addEventListener("click", submitYoutube);
  ytUrlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitYoutube();
  });

  // ── AudioEngine Callbacks ─────────────────────────────────────────────────
  AudioEngine.onTimeUpdate((t, dur) => {
    if (!isSeeking) {
      seekbar.value = t;
      timeCurrent.textContent = fmtTime(t);
    }
    if (dur > 0) {
      seekbar.max = dur;
      timeDuration.textContent = fmtTime(dur);
    }
    LyricsView.updateTime(t);
    PitchCanvas.draw(t, AudioEngine.getMicAnalyser(), AudioEngine.getSampleRate());
  });

  AudioEngine.onPlayState((playing) => {
    iconPlay.classList.toggle("hidden", playing);
    iconPause.classList.toggle("hidden", !playing);
    playLabel.textContent = playing ? "일시정지" : "재생";
  });

  AudioEngine.onEnded(() => {
    if (queue.length > 0) {
      playNextInQueue();
    }
  });

  AudioEngine.onKeyLoading((loading) => {
    keySpinner.classList.toggle("hidden", !loading);
  });

  LyricsView.onSeek((sec) => AudioEngine.seek(sec));

  // ── Monitor Mode & Console Controls ───────────────────────────────────────
  btnModeStage.addEventListener("click", () => {
    btnModeStage.classList.add("active");
    btnModeFull.classList.remove("active");
    LyricsView.setMode("stage");
  });

  btnModeFull.addEventListener("click", () => {
    btnModeFull.classList.add("active");
    btnModeStage.classList.remove("active");
    LyricsView.setMode("full");
  });

  btnPlay.addEventListener("click", () => AudioEngine.togglePlay());
  btnRestart.addEventListener("click", () => {
    AudioEngine.seek(0);
    PitchCanvas.resetScore();
    AudioEngine.play();
  });
  btnBack5.addEventListener("click", () => AudioEngine.seek(AudioEngine.getCurrentTime() - 5));
  btnFwd5.addEventListener("click", () => AudioEngine.seek(AudioEngine.getCurrentTime() + 5));
  btnNextSong.addEventListener("click", playNextInQueue);

  seekbar.addEventListener("mousedown", () => { isSeeking = true; });
  seekbar.addEventListener("touchstart", () => { isSeeking = true; });
  seekbar.addEventListener("input", () => {
    timeCurrent.textContent = fmtTime(parseFloat(seekbar.value));
  });
  seekbar.addEventListener("change", () => {
    isSeeking = false;
    AudioEngine.seek(parseFloat(seekbar.value));
  });

  btnKeyDown.addEventListener("click", () => changeKey(currentSemitones - 1));
  btnKeyUp.addEventListener("click", () => changeKey(currentSemitones + 1));
  btnKeyReset.addEventListener("click", () => changeKey(0));
  btnKeyQuality.addEventListener("click", () => {
    currentQuality = currentQuality === "fast" ? "hq" : "fast";
    btnKeyQuality.textContent = currentQuality === "hq" ? "고음질" : "빠름";
    btnKeyQuality.classList.toggle("hq", currentQuality === "hq");
    if (currentSemitones !== 0 && activeSongId) {
      AudioEngine.setKey(currentSemitones, currentQuality);
    }
  });

  btnTempoDown.addEventListener("click", () => setTempoVal(currentTempo - 0.05));
  btnTempoUp.addEventListener("click", () => setTempoVal(currentTempo + 0.05));
  btnTempoReset.addEventListener("click", () => setTempoVal(1.0));

  btnSyncDown.addEventListener("click", () => setSyncVal(currentSync - 0.1));
  btnSyncUp.addEventListener("click", () => setSyncVal(currentSync + 0.1));
  btnSyncReset.addEventListener("click", () => setSyncVal(0.0));

  sliderMrVol.addEventListener("input", () => {
    const v = parseFloat(sliderMrVol.value);
    valMrVol.textContent = `${Math.round(v * 100)}%`;
    AudioEngine.setMrVolume(v);
  });

  sliderVocVol.addEventListener("input", () => {
    const v = parseFloat(sliderVocVol.value);
    valVocVol.textContent = `${Math.round(v * 100)}%`;
    AudioEngine.setVocalsVolume(v);
  });

  sliderMicVol.addEventListener("input", () => {
    const v = parseFloat(sliderMicVol.value);
    valMicVol.textContent = `${Math.round(v * 100)}%`;
    AudioEngine.setMicMonitorVolume(v);
  });

  sliderEcho.addEventListener("input", () => {
    const v = parseFloat(sliderEcho.value);
    valEcho.textContent = `${Math.round(v * 100)}%`;
    AudioEngine.setEchoWet(v);
  });

  btnTogglePitch.addEventListener("click", () => {
    const open = pitchPanel.classList.toggle("hidden") === false;
    btnTogglePitch.classList.toggle("active", open);
    PitchCanvas.setVisible(open);
    PitchCanvas.draw(AudioEngine.getCurrentTime(), AudioEngine.getMicAnalyser(), AudioEngine.getSampleRate());
  });

  btnToggleMic.addEventListener("click", async () => {
    if (AudioEngine.isMicEnabled()) {
      AudioEngine.disableMic();
      btnToggleMic.textContent = "마이크 꺼짐";
      btnToggleMic.classList.remove("active");
      scorePill.classList.add("hidden");
      micMixerRows.classList.add("hidden");
    } else {
      try {
        await AudioEngine.enableMic();
        btnToggleMic.textContent = "마이크 켜짐";
        btnToggleMic.classList.add("active");
        scorePill.classList.remove("hidden");
        micMixerRows.classList.remove("hidden");
      } catch (e) {
        alert(`마이크를 열 수 없습니다: ${e.message}`);
      }
    }
  });

  // ── Unified Lyrics Management Modal ───────────────────────────────────────
  btnLyricsModal.addEventListener("click", () => {
    if (!activeSongId) return;
    lyricsModal.classList.remove("hidden");
    switchLyricsModalTab("db");
    lyricsSearchInput.focus();
  });

  btnCloseLyricsModal.addEventListener("click", () => lyricsModal.classList.add("hidden"));
  modalTabs.forEach((tab) => {
    tab.addEventListener("click", () => switchLyricsModalTab(tab.dataset.lyricsTab));
  });

  function downloadLyricsFile(item) {
    const isSynced = Boolean(item.syncedLyrics);
    const content = isSynced ? item.syncedLyrics : (item.plainLyrics || "");
    if (!content) return;
    const ext = isSynced ? "lrc" : "txt";
    const safeName = `${item.artistName || "Unknown"} - ${item.trackName || "Lyrics"}`.replace(/[\\/:*?"<>|]/g, "_");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function runLyricsSearch() {
    const q = lyricsSearchInput.value.trim();
    const artist = lyricsArtistInput.value.trim();
    if (!q && !artist) return;
    lyricsSearchStatus.textContent = "검색 중...";
    lyricsSearchResults.innerHTML = "";
    try {
      const params = new URLSearchParams();
      if (q && artist) {
        params.set("track", q);
        params.set("artist", artist);
      } else if (q) {
        params.set("q", q);
      } else {
        params.set("artist", artist);
      }

      const res = await fetch(`/api/lyrics/search?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "검색 실패");
      const items = data.results || [];
      if (items.length === 0) {
        lyricsSearchStatus.textContent = "검색 결과가 없습니다.";
        return;
      }
      lyricsSearchStatus.textContent = `${items.length}개의 가사를 찾았습니다.`;
      items.forEach((it) => {
        const li = document.createElement("li");
        li.className = "search-result-item";

        const topRow = document.createElement("div");
        topRow.className = "search-result-top";

        const info = document.createElement("div");
        const title = document.createElement("div");
        title.className = "search-result-title";
        title.textContent = `${it.artistName} - ${it.trackName}`;

        const meta = document.createElement("div");
        meta.className = "search-result-meta";
        const badge = document.createElement("span");
        badge.className = it.syncedLyrics ? "badge-sync" : "badge-plain";
        badge.textContent = it.syncedLyrics ? "싱크 LRC" : "일반 가사";
        const dur = document.createElement("span");
        dur.className = "mono";
        dur.textContent = it.duration ? fmtTime(it.duration) : "--:--";
        meta.appendChild(badge);
        meta.appendChild(dur);

        info.appendChild(title);
        info.appendChild(meta);

        const actions = document.createElement("div");
        actions.className = "search-result-actions";

        const previewBox = document.createElement("pre");
        previewBox.className = "lyrics-preview-box hidden";
        previewBox.textContent = it.syncedLyrics || it.plainLyrics || "(내용 없음)";

        const previewBtn = document.createElement("button");
        previewBtn.className = "btn-console btn-xs";
        previewBtn.textContent = "미리보기";
        previewBtn.addEventListener("click", () => {
          const open = previewBox.classList.toggle("hidden") === false;
          previewBtn.textContent = open ? "접기" : "미리보기";
        });

        const dlBtn = document.createElement("button");
        dlBtn.className = "btn-console btn-xs";
        dlBtn.textContent = it.syncedLyrics ? ".lrc 저장" : ".txt 저장";
        dlBtn.addEventListener("click", () => downloadLyricsFile(it));

        const applyBtn = document.createElement("button");
        applyBtn.className = "btn-primary btn-xs";
        applyBtn.textContent = "곡에 적용";
        applyBtn.addEventListener("click", async () => {
          if (!activeSongId) return;
          let payload;
          if (it.syncedLyrics) {
            payload = { lrc_text: it.syncedLyrics };
          } else {
            const lines = (it.plainLyrics || "").split("\n").map((t) => t.trim()).filter(Boolean);
            const durSec = AudioEngine.getDuration() || it.duration || lines.length * 4;
            const step = lines.length > 0 ? durSec / lines.length : 4;
            payload = {
              lyrics: lines.map((text, idx) => ({
                start: Number((idx * step).toFixed(2)),
                end: Number(((idx + 1) * step).toFixed(2)),
                text,
                words: [],
              })),
            };
          }
          const putRes = await fetch(`/api/songs/${activeSongId}/lyrics`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          if (putRes.ok) {
            const putData = await putRes.json();
            LyricsView.setLyrics(putData.lyrics || [], "done");

            if ((singSongTitle.textContent || "").startsWith("기존 곡 #") && it.trackName) {
              const newTitle = it.artistName ? `${it.artistName} - ${it.trackName}` : it.trackName;
              const patchRes = await fetch(`/api/songs/${activeSongId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: newTitle }),
              });
              if (patchRes.ok) {
                singSongTitle.textContent = newTitle;
                refreshLibrary();
              }
            }
            lyricsModal.classList.add("hidden");
          }
        });

        actions.appendChild(previewBtn);
        actions.appendChild(dlBtn);
        actions.appendChild(applyBtn);

        topRow.appendChild(info);
        topRow.appendChild(actions);
        li.appendChild(topRow);
        li.appendChild(previewBox);
        lyricsSearchResults.appendChild(li);
      });
    } catch (e) {
      lyricsSearchStatus.textContent = e.message;
    }
  }

  btnRunLyricsSearch.addEventListener("click", runLyricsSearch);
  lyricsSearchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") runLyricsSearch(); });
  lyricsArtistInput.addEventListener("keydown", (e) => { if (e.key === "Enter") runLyricsSearch(); });

  async function applyLrcFile(file) {
    if (!file || !activeSongId) return;
    const text = await file.text();
    const res = await fetch(`/api/songs/${activeSongId}/lyrics`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lrc_text: text }),
    });
    if (res.ok) {
      const data = await res.json();
      LyricsView.setLyrics(data.lyrics || [], "done");
      lyricsModal.classList.add("hidden");
    }
  }

  modalLrcDrop.addEventListener("click", () => singLrcInput.click());
  modalLrcDrop.addEventListener("dragover", (e) => { e.preventDefault(); modalLrcDrop.classList.add("dragging"); });
  modalLrcDrop.addEventListener("dragleave", () => modalLrcDrop.classList.remove("dragging"));
  modalLrcDrop.addEventListener("drop", (e) => {
    e.preventDefault();
    modalLrcDrop.classList.remove("dragging");
    const f = Array.from(e.dataTransfer.files || []).find((x) => /\.lrc$/i.test(x.name));
    if (f) applyLrcFile(f);
  });
  singLrcInput.addEventListener("change", () => {
    const f = singLrcInput.files[0];
    singLrcInput.value = "";
    if (f) applyLrcFile(f);
  });

  btnSaveLyrics.addEventListener("click", async () => {
    if (!activeSongId) return;
    const res = await fetch(`/api/songs/${activeSongId}/lyrics`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lrc_text: lyricsTextarea.value }),
    });
    if (res.ok) {
      const data = await res.json();
      LyricsView.setLyrics(data.lyrics || [], "done");
      lyricsModal.classList.add("hidden");
    }
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (!activeSongId) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" && e.target.type !== "range") return;
    if (tag === "textarea") return;

    if (e.code === "Space") {
      e.preventDefault();
      AudioEngine.togglePlay();
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      AudioEngine.seek(AudioEngine.getCurrentTime() - 5);
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      AudioEngine.seek(AudioEngine.getCurrentTime() + 5);
    } else if (e.code === "ArrowUp") {
      e.preventDefault();
      changeKey(currentSemitones + 1);
    } else if (e.code === "ArrowDown") {
      e.preventDefault();
      changeKey(currentSemitones - 1);
    } else if (e.code === "KeyR" && !e.ctrlKey && !e.metaKey) {
      AudioEngine.seek(0);
      PitchCanvas.resetScore();
      AudioEngine.play();
    }
  });

  // Init
  renderQueue();
  refreshLibrary();
})();
