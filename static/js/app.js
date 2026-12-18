/**
 * Main application controller for MR STUDIO.
 * Manages library, shuffle/repeat playback, 2-tab side panel,
 * unified lyrics management modal (LRCLIB DB, Whisper AI, LRC file, editor),
 * upload/YouTube processing, steppers, and keyboard shortcuts.
 */
(function () {
  const el = (id) => document.getElementById(id);

  // Topbar & Mobile Nav
  const appShell = el("app-shell");
  const mobileNavBtns = document.querySelectorAll(".mobile-nav-btn");
  const activeSongNum = el("active-song-num");
  const singSongTitle = el("sing-song-title");
  const btnRenameSong = el("btn-rename-song");

  // Monitor HUD
  const btnModeStage = el("btn-mode-stage");
  const btnModeFull = el("btn-mode-full");
  const btnLyricsModal = el("btn-lyrics-modal");
  const btnEmptyLyricsCta = el("btn-empty-lyrics-cta");
  const btnFontDown = el("btn-font-down");
  const btnFontUp = el("btn-font-up");
  const auxStatusPill = el("aux-status-pill");
  const hudKeyBadge = el("hud-key-badge");
  const hudTempoBadge = el("hud-tempo-badge");

  // Seek & Transport
  const timeCurrent = el("time-current");
  const timeDuration = el("time-duration");
  const seekbar = el("seekbar");
  const btnPrevSong = el("btn-prev-song");
  const btnPlay = el("btn-play");
  const iconPlay = el("icon-play");
  const iconPause = el("icon-pause");
  const playLabel = el("play-label");
  const btnNextSong = el("btn-next-song");
  const btnRestart = el("btn-restart");
  const btnBack5 = el("btn-back5");
  const btnFwd5 = el("btn-fwd5");
  const btnShuffle = el("btn-shuffle");
  const btnRepeat = el("btn-repeat");
  const repeatOneBadge = el("repeat-one-badge");

  // Key
  const btnKeyDown = el("btn-key-down");
  const btnKeyUp = el("btn-key-up");
  const btnKeyMale = el("btn-key-male");
  const btnKeyReset = el("btn-key-reset");
  const btnKeyFemale = el("btn-key-female");
  const btnKeyQuality = el("btn-key-quality");
  const keyValueEl = el("key-value");
  const keySpinner = el("key-spinner");
  const keySubLabel = el("key-sub-label");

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

  // Right Side Panel (2 tabs: library, add)
  const sideTabs = document.querySelectorAll(".side-tab");
  const sidePanels = {
    library: el("side-tab-library"),
    add: el("side-tab-add"),
  };
  const libraryCountEl = el("library-count");
  const libraryFilterInput = el("library-filter");
  const songListEl = el("song-list");

  // Add Song Tab
  const addModeTabs = document.querySelectorAll(".add-mode-tab");
  const panelFile = el("panel-file");
  const panelYoutube = el("panel-youtube");
  const dropZone = el("drop-zone");
  const audioInput = el("audio-input");
  const ytUrlInput = el("yt-url-input");
  const btnYtSubmit = el("btn-yt-submit");
  const uploadProgressBox = el("upload-progress-box");
  const uploadStageLabel = el("upload-stage-label");
  const uploadProgressPct = el("upload-progress-pct");
  const uploadProgressFill = el("upload-progress-fill");
  const uploadDoneBox = el("upload-done-box");
  const uploadDoneText = el("upload-done-text");
  const btnPlayUploaded = el("btn-play-uploaded");
  const uploadErrorBox = el("upload-error-box");

  // Unified Lyrics Management Modal
  const lyricsModal = el("lyrics-modal");
  const btnCloseLyricsModal = el("btn-close-lyrics-modal");
  const modalTabs = document.querySelectorAll(".modal-tab");
  const modalTabBodies = {
    db: el("lyrics-tab-db"),
    whisper: el("lyrics-tab-whisper"),
    file: el("lyrics-tab-file"),
    edit: el("lyrics-tab-edit"),
  };
  const lyricsSearchInput = el("lyrics-search-input");
  const lyricsArtistInput = el("lyrics-artist-input");
  const btnRunLyricsSearch = el("btn-run-lyrics-search");
  const lyricsSearchStatus = el("lyrics-search-status");
  const lyricsSearchResults = el("lyrics-search-results");
  const whisperLangSelect = el("whisper-lang-select");
  const btnRunWhisper = el("btn-run-whisper");
  const modalLrcDrop = el("modal-lrc-drop");
  const singLrcInput = el("sing-lrc-input");
  const lyricsTextarea = el("lyrics-editor-textarea");
  const btnSaveLyrics = el("btn-save-lyrics");

  // Rename Modal
  const renameModal = el("rename-modal");
  const btnCloseRenameModal = el("btn-close-rename-modal");
  const btnCancelRename = el("btn-cancel-rename");
  const renameInput = el("rename-input");
  const btnSaveRename = el("btn-save-rename");
  let renamingSongId = null;

  let songs = [];
  let songNumberMap = new Map();
  let activeSongId = null;
  let pollTimer = null;
  let auxPollTimer = null;
  let isSeeking = false;
  let currentSemitones = 0;
  let activeOriginalKey = null; // { root, mode, label }
  let currentQuality = "fast";
  let currentTempo = 1.0;
  let currentSync = 0.0;
  let isShuffle = false;
  let repeatMode = "off"; // "off" | "all" | "one"
  let lastCompletedSongId = null;

  const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

  function getTransposedKeyLabel(origKey, semitones) {
    if (!origKey || typeof origKey.root !== "number") return "";
    const nextRoot = ((origKey.root + semitones) % 12 + 12) % 12;
    return NOTE_NAMES[nextRoot] + (origKey.mode === "minor" ? "m" : "");
  }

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

  function setMobileView(view) {
    if (!appShell) return;
    appShell.dataset.mobileView = view;
    mobileNavBtns.forEach((b) => b.classList.toggle("active", b.dataset.mobileView === view));
    if (view === "library" || view === "add") {
      switchSideTab(view);
    }
  }

  mobileNavBtns.forEach((btn) => {
    btn.addEventListener("click", () => setMobileView(btn.dataset.mobileView));
  });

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

  function getReadySongs() {
    return songs.filter((s) => s.status === "ready");
  }

  function playPrevSong() {
    const ready = getReadySongs();
    if (ready.length === 0) return;
    if (activeSongId && AudioEngine.getCurrentTime() > 3) {
      AudioEngine.seek(0);
      return;
    }
    if (isShuffle && ready.length > 1) {
      const others = ready.filter((s) => s.id !== activeSongId);
      const pick = others[Math.floor(Math.random() * others.length)];
      openSong(pick.id, true);
      return;
    }
    const idx = ready.findIndex((s) => s.id === activeSongId);
    const prevIdx = idx <= 0 ? ready.length - 1 : idx - 1;
    openSong(ready[prevIdx].id, true);
  }

  function playNextSong(fromEnded = false) {
    const ready = getReadySongs();
    if (ready.length === 0) return;

    if (fromEnded && repeatMode === "one" && activeSongId) {
      AudioEngine.seek(0);
      AudioEngine.play();
      return;
    }

    if (isShuffle) {
      if (ready.length === 1) {
        if (!fromEnded || repeatMode === "all") {
          AudioEngine.seek(0);
          AudioEngine.play();
        }
        return;
      }
      const others = ready.filter((s) => s.id !== activeSongId);
      const pick = others[Math.floor(Math.random() * others.length)];
      openSong(pick.id, true);
      return;
    }

    const idx = ready.findIndex((s) => s.id === activeSongId);
    if (idx < 0) {
      openSong(ready[0].id, true);
      return;
    }
    if (idx + 1 < ready.length) {
      openSong(ready[idx + 1].id, true);
    } else if (repeatMode === "all" || !fromEnded) {
      openSong(ready[0].id, true);
    }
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
      dur.className = "song-item-dur mono" + (song.status === "error" ? " song-error" : "");
      dur.textContent = song.status === "ready" ? fmtTime(song.duration) : (song.stage_label || song.status);

      info.appendChild(title);
      info.appendChild(dur);

      const actions = document.createElement("div");
      actions.className = "song-actions";

      if (song.status === "error" && song.can_retry) {
        const retryBtn = document.createElement("button");
        retryBtn.className = "btn-reserve";
        retryBtn.textContent = "재시도";
        retryBtn.title = "기존 음원/링크로 다시 처리";
        retryBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          retrySong(song.id);
        });
        actions.appendChild(retryBtn);
      }

      const renameBtn = document.createElement("button");
      renameBtn.className = "btn-reserve";
      renameBtn.textContent = "이름";
      renameBtn.title = "곡 이름 변경";
      renameBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openRenameModal(song.id, song.title || "");
      });
      actions.appendChild(renameBtn);

      const delBtn = document.createElement("button");
      delBtn.className = "song-del-btn";
      delBtn.title = "삭제";
      delBtn.textContent = "✕";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await fetch(`/api/songs/${song.id}`, { method: "DELETE" });
        if (activeSongId === song.id) {
          AudioEngine.pause();
          activeSongId = null;
          activeSongNum.textContent = "---";
          singSongTitle.textContent = "곡을 선택하거나 오른쪽에서 추가하세요";
          btnLyricsModal.disabled = true;
          btnRenameSong.disabled = true;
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
          if (window.innerWidth <= 860) setMobileView("stage");
        } else if (song.status === "error") {
          switchSideTab("add");
          clearInterval(pollTimer);
          uploadProgressBox.classList.add("hidden");
          uploadErrorBox.textContent = song.error || "처리 중 중단된 곡입니다. 재시도하거나 삭제 후 다시 추가해주세요.";
          uploadErrorBox.classList.remove("hidden");
        } else {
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
    btnRenameSong.disabled = false;
    LyricsView.setHasSong(true);
    renderSongList();

    currentSemitones = 0;
    activeOriginalKey = null;
    updateKeyDisplay();

    const res = await fetch(`/api/songs/${songId}`);
    const { song } = await res.json();
    activeSongNum.textContent = songNumberMap.get(songId) || "001";
    singSongTitle.textContent = song.title || "곡";
    activeOriginalKey = song.original_key || null;
    updateKeyDisplay();

    await AudioEngine.loadSong(songId);
    timeDuration.textContent = fmtTime(AudioEngine.getDuration() || song.duration);
    seekbar.max = AudioEngine.getDuration() || song.duration || 100;

    await loadAuxData(songId);
    if (song.lyrics_status !== "done") {
      startAuxPolling(songId);
    }
    if (autoPlay) {
      AudioEngine.play();
    }
  }

  async function loadAuxData(songId) {
    const lyrRes = await fetch(`/api/songs/${songId}/lyrics`);
    const lyrData = await lyrRes.json();
    const pct = lyrData.progress ?? 0;

    LyricsView.setLyrics(lyrData.lyrics || [], lyrData.status, pct);

    const busy = lyrData.status === "processing" || lyrData.status === "pending";
    auxStatusPill.textContent = pct > 0 ? `가사 분석 중 (${pct}%)` : "가사 분석 중";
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

      if (song.lyrics_status === "done" || song.lyrics_status === "error") {
        clearInterval(auxPollTimer);
        auxStatusPill.classList.add("hidden");
      }
    }, 1200);
  }

  async function retrySong(songId) {
    uploadErrorBox.classList.add("hidden");
    try {
      const res = await fetch(`/api/songs/${songId}/retry`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "재시도 실패");
      switchSideTab("add");
      await refreshLibrary();
      watchSongProgress(songId);
    } catch (e) {
      switchSideTab("add");
      uploadProgressBox.classList.add("hidden");
      uploadErrorBox.textContent = e.message;
      uploadErrorBox.classList.remove("hidden");
    }
  }

  function showUploadDone(song) {
    lastCompletedSongId = song.id;
    uploadDoneText.textContent = `「${song.title || "새 곡"}」 준비 완료 — 보관함에 추가됨`;
    uploadDoneBox.classList.remove("hidden");
  }

  btnPlayUploaded?.addEventListener("click", () => {
    if (!lastCompletedSongId) return;
    uploadDoneBox.classList.add("hidden");
    switchSideTab("library");
    openSong(lastCompletedSongId, false);
  });

  function watchSongProgress(songId) {
    clearInterval(pollTimer);
    uploadErrorBox.classList.add("hidden");
    uploadDoneBox.classList.add("hidden");
    uploadProgressBox.classList.remove("hidden");
    let consecutiveErrors = 0;

    const check = async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`/api/songs/${songId}`, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (res.status === 404) {
          clearInterval(pollTimer);
          uploadProgressBox.classList.add("hidden");
          uploadErrorBox.textContent = "곡이 삭제되었거나 존재하지 않습니다.";
          uploadErrorBox.classList.remove("hidden");
          refreshLibrary();
          return;
        }
        if (!res.ok) throw new Error(`서버 오류 (${res.status})`);
        consecutiveErrors = 0;

        const { song } = await res.json();
        uploadStageLabel.textContent = song.stage_label || "처리 중...";
        uploadProgressPct.textContent = `${song.progress ?? 0}%`;
        uploadProgressFill.style.width = `${song.progress ?? 0}%`;

        if (song.status === "ready") {
          clearInterval(pollTimer);
          uploadProgressBox.classList.add("hidden");
          await refreshLibrary();
          if (activeSongId) {
            // Do not interrupt currently playing/loaded song
            showUploadDone(song);
          } else {
            switchSideTab("library");
            openSong(songId, false);
          }
        } else if (song.status === "error") {
          clearInterval(pollTimer);
          uploadProgressBox.classList.add("hidden");
          uploadErrorBox.textContent = song.error || "처리 중 오류가 발생했습니다.";
          uploadErrorBox.classList.remove("hidden");
          refreshLibrary();
        }
      } catch (e) {
        clearTimeout(timeoutId);
        consecutiveErrors += 1;
        if (consecutiveErrors < 3) {
          uploadStageLabel.textContent = "서버 응답 대기 중...";
          return;
        }
        clearInterval(pollTimer);
        uploadProgressBox.classList.add("hidden");
        uploadErrorBox.textContent = "서버와의 연결이 끊겼습니다. 서버 실행 상태를 확인한 뒤 다시 시도해주세요.";
        uploadErrorBox.classList.remove("hidden");
      }
    };

    check();
    pollTimer = setInterval(check, 1500);
  }

  async function submitFiles(audioFile) {
    uploadErrorBox.classList.add("hidden");
    uploadDoneBox.classList.add("hidden");
    uploadProgressBox.classList.remove("hidden");
    uploadStageLabel.textContent = "파일 업로드 중...";
    uploadProgressPct.textContent = "5%";
    uploadProgressFill.style.width = "5%";

    const form = new FormData();
    form.append("file", audioFile);

    try {
      const res = await fetch("/api/songs/upload", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "업로드 실패");
      await refreshLibrary();
      if (data.cached && data.song.status === "ready") {
        uploadProgressBox.classList.add("hidden");
        if (activeSongId) {
          showUploadDone(data.song);
        } else {
          switchSideTab("library");
          openSong(data.song.id, false);
        }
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
    uploadDoneBox.classList.add("hidden");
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
        if (activeSongId) {
          showUploadDone(data.song);
        } else {
          switchSideTab("library");
          openSong(data.song.id, false);
        }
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
    const offsetLabel = formatKeyLabel(currentSemitones);
    const origLabel = activeOriginalKey?.label || "";
    const curKeyName = getTransposedKeyLabel(activeOriginalKey, currentSemitones);

    if (currentSemitones === 0) {
      keyValueEl.textContent = origLabel ? `원키 (${origLabel})` : "원키";
      hudKeyBadge.textContent = origLabel ? `원키 (${origLabel})` : "원키";
      keySubLabel.classList.add("hidden");
    } else {
      keyValueEl.textContent = curKeyName ? `${offsetLabel} (${curKeyName})` : offsetLabel;
      hudKeyBadge.textContent = curKeyName ? `${offsetLabel} (${curKeyName})` : `키 ${offsetLabel}`;
      if (origLabel && curKeyName) {
        keySubLabel.textContent = `원키 ${origLabel} → ${curKeyName} (${offsetLabel} 반음)`;
        keySubLabel.classList.remove("hidden");
      } else {
        keySubLabel.textContent = `원키 기준 ${offsetLabel} 반음`;
        keySubLabel.classList.remove("hidden");
      }
    }
    btnKeyMale?.classList.toggle("active", currentSemitones === -4);
    btnKeyReset?.classList.toggle("active", currentSemitones === 0);
    btnKeyFemale?.classList.toggle("active", currentSemitones === 4);
    hudKeyBadge.classList.toggle("shifted", currentSemitones !== 0);
  }

  function changeKey(nextSemitones) {
    if (!activeSongId) return;
    const clamped = Math.max(-12, Math.min(12, nextSemitones));
    if (clamped === currentSemitones) return;
    currentSemitones = clamped;
    updateKeyDisplay();
    AudioEngine.setKey(currentSemitones, currentQuality);
  }

  function setTempoVal(next) {
    currentTempo = Math.max(0.7, Math.min(1.3, Math.round(next * 100) / 100));
    const pct = `${Math.round(currentTempo * 100)}%`;
    valTempo.textContent = pct;
    hudTempoBadge.textContent = `템포 ${pct}`;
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
    if (audio) submitFiles(audio);
  });

  audioInput.addEventListener("change", () => {
    const f = audioInput.files[0];
    if (f) submitFiles(f);
    audioInput.value = "";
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
  });

  AudioEngine.onPlayState((playing) => {
    iconPlay.classList.toggle("hidden", playing);
    iconPause.classList.toggle("hidden", !playing);
    playLabel.textContent = playing ? "일시정지" : "재생";
  });

  AudioEngine.onEnded(() => {
    playNextSong(true);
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

  btnPrevSong.addEventListener("click", playPrevSong);
  btnPlay.addEventListener("click", () => AudioEngine.togglePlay());
  btnNextSong.addEventListener("click", () => playNextSong(false));
  btnRestart.addEventListener("click", () => {
    AudioEngine.seek(0);
    AudioEngine.play();
  });
  btnBack5.addEventListener("click", () => AudioEngine.seek(AudioEngine.getCurrentTime() - 5));
  btnFwd5.addEventListener("click", () => AudioEngine.seek(AudioEngine.getCurrentTime() + 5));

  btnShuffle.addEventListener("click", () => {
    isShuffle = !isShuffle;
    btnShuffle.classList.toggle("active", isShuffle);
    btnShuffle.title = isShuffle ? "셔플 켜짐" : "셔플 꺼짐";
  });

  btnRepeat.addEventListener("click", () => {
    const order = ["off", "all", "one"];
    const labels = { off: "반복 꺼짐", all: "전체 반복", one: "한 곡 반복" };
    repeatMode = order[(order.indexOf(repeatMode) + 1) % order.length];
    btnRepeat.title = labels[repeatMode];
    btnRepeat.classList.toggle("active", repeatMode !== "off");
    repeatOneBadge.classList.toggle("hidden", repeatMode !== "one");
  });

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
  btnKeyMale?.addEventListener("click", () => changeKey(-4));
  btnKeyReset.addEventListener("click", () => changeKey(0));
  btnKeyFemale?.addEventListener("click", () => changeKey(4));
  btnKeyQuality.addEventListener("click", () => {
    currentQuality = currentQuality === "fast" ? "hq" : "fast";
    btnKeyQuality.textContent = currentQuality === "hq" ? "고음질 변환" : "빠른 변환";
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

  // ── Unified Lyrics Management Modal ───────────────────────────────────────
  function openLyricsModal() {
    if (!activeSongId) return;
    lyricsModal.classList.remove("hidden");
    switchLyricsModalTab("db");
    lyricsSearchInput.focus();
  }

  btnLyricsModal.addEventListener("click", openLyricsModal);
  btnEmptyLyricsCta?.addEventListener("click", openLyricsModal);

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

  btnRunWhisper.addEventListener("click", async () => {
    if (!activeSongId) return;
    const language = whisperLangSelect.value || null;
    const res = await fetch(`/api/songs/${activeSongId}/retranscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language }),
    });
    if (res.ok) {
      lyricsModal.classList.add("hidden");
      auxStatusPill.textContent = "가사 분석 중 (0%)";
      auxStatusPill.classList.remove("hidden");
      LyricsView.setLyrics([], "processing", 0);
      startAuxPolling(activeSongId);
    }
  });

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

  // ── Rename Song Modal ─────────────────────────────────────────────────────
  function openRenameModal(songId, currentTitle) {
    renamingSongId = songId;
    renameInput.value = currentTitle || "";
    renameModal.classList.remove("hidden");
    renameInput.focus();
    renameInput.select();
  }

  async function saveRename() {
    if (!renamingSongId) return;
    const newTitle = renameInput.value.trim();
    if (!newTitle) return;
    const res = await fetch(`/api/songs/${renamingSongId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle }),
    });
    if (res.ok) {
      if (renamingSongId === activeSongId) {
        singSongTitle.textContent = newTitle;
      }
      renameModal.classList.add("hidden");
      renamingSongId = null;
      refreshLibrary();
    }
  }

  btnRenameSong.addEventListener("click", () => {
    if (activeSongId) openRenameModal(activeSongId, singSongTitle.textContent || "");
  });
  btnCloseRenameModal.addEventListener("click", () => renameModal.classList.add("hidden"));
  btnCancelRename.addEventListener("click", () => renameModal.classList.add("hidden"));
  btnSaveRename.addEventListener("click", saveRename);
  renameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") saveRename();
    else if (e.key === "Escape") renameModal.classList.add("hidden");
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (!activeSongId) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" && e.target.type !== "range") return;
    if (tag === "textarea" || tag === "select") return;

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
      AudioEngine.play();
    }
  });

  // Init
  const sendHeartbeat = () => {
    fetch("/api/heartbeat", { method: "POST" }).catch(() => {});
  };
  sendHeartbeat();
  setInterval(sendHeartbeat, 5000);

  let lyricScale = parseFloat(localStorage.getItem("mr_lyric_scale") || "1.0");
  const applyLyricScale = (next) => {
    lyricScale = Math.max(0.7, Math.min(1.6, Math.round(next * 10) / 10));
    document.documentElement.style.setProperty("--lyric-scale", String(lyricScale));
    localStorage.setItem("mr_lyric_scale", String(lyricScale));
  };
  applyLyricScale(lyricScale);
  btnFontDown?.addEventListener("click", () => applyLyricScale(lyricScale - 0.1));
  btnFontUp?.addEventListener("click", () => applyLyricScale(lyricScale + 0.1));

  refreshLibrary();
})();
