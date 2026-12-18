/**
 * Karaoke Lyrics View supporting:
 * - "stage" mode: 2-line subtitle display with clean text countdown
 * - "full" mode: full scrollable lyrics with click-to-seek
 */
window.LyricsView = (function () {
  const monitorEmpty = document.getElementById("monitor-empty");
  const stageSubtitles = document.getElementById("stage-subtitles");
  const interludeBar = document.getElementById("interlude-bar");
  const interludeLabel = document.getElementById("interlude-label");
  const stageLineCurrent = document.getElementById("stage-line-current");
  const stageLineNext = document.getElementById("stage-line-next");
  const emptyLyricsCta = document.getElementById("btn-empty-lyrics-cta");
  const fullContainer = document.getElementById("lyrics-container");

  let lyrics = [];
  let lyricsStatus = "pending";
  let lyricsProgress = 0;
  let mode = "stage";
  let hasSong = false;
  let syncOffset = 0.0;
  let activeLineIdx = -1;
  let fullLineEls = [];
  let onSeekCb = null;

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const r = (s % 60).toFixed(2).padStart(5, "0");
    return `${String(m).padStart(2, "0")}:${r}`;
  }

  function applyVisibility() {
    if (!hasSong) {
      monitorEmpty.classList.remove("hidden");
      stageSubtitles.classList.add("hidden");
      fullContainer.classList.add("hidden");
      return;
    }
    monitorEmpty.classList.add("hidden");
    stageSubtitles.classList.toggle("hidden", mode !== "stage");
    fullContainer.classList.toggle("hidden", mode !== "full");
  }

  function setHasSong(flag) {
    hasSong = Boolean(flag);
    applyVisibility();
  }

  function setMode(nextMode) {
    mode = nextMode === "full" ? "full" : "stage";
    applyVisibility();
    if (mode === "full" && activeLineIdx >= 0 && fullLineEls[activeLineIdx]) {
      fullLineEls[activeLineIdx].scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function renderLineContent(targetEl, line) {
    targetEl.innerHTML = "";
    if (!line) return;
    if (Array.isArray(line.words) && line.words.length > 0) {
      line.words.forEach((w) => {
        const span = document.createElement("span");
        span.className = "lyric-word";
        span.textContent = w.word;
        span.dataset.start = w.start;
        span.dataset.end = w.end;
        targetEl.appendChild(span);
      });
    } else {
      targetEl.textContent = line.text;
    }
  }

  function renderFullList() {
    fullContainer.innerHTML = "";
    fullLineEls = [];

    if (lyrics.length === 0) {
      const p = document.createElement("p");
      p.className = "lyrics-placeholder";
      const pctText = lyricsProgress > 0 ? ` (${lyricsProgress}%)` : "";
      p.textContent =
        lyricsStatus === "processing" || lyricsStatus === "pending"
          ? `가사를 분석하는 중입니다${pctText}. 잠시만 기다려주세요.`
          : "가사가 없습니다. 상단 [가사 관리]에서 DB 검색, Whisper AI 추출, LRC 파일, 직접 편집을 이용하세요.";
      fullContainer.appendChild(p);
      return;
    }

    lyrics.forEach((line, idx) => {
      const p = document.createElement("p");
      p.className = "lyric-line";
      p.dataset.index = idx;
      renderLineContent(p, line);
      p.addEventListener("click", () => {
        onSeekCb?.(Math.max(0, line.start + syncOffset));
      });
      fullContainer.appendChild(p);
      fullLineEls.push(p);
    });
  }

  function renderStageIdle() {
    interludeBar.classList.add("hidden");
    if (lyrics.length === 0) {
      const analyzing = lyricsStatus === "processing" || lyricsStatus === "pending";
      const pctText = lyricsProgress > 0 ? ` (${lyricsProgress}%)` : "";
      stageLineCurrent.textContent = analyzing
        ? `가사를 분석하고 있습니다${pctText}`
        : "가사가 등록되지 않았습니다";
      stageLineNext.textContent = analyzing
        ? "반주는 바로 재생할 수 있습니다"
        : "아래 버튼이나 상단 가사 관리에서 DB 검색 또는 Whisper AI 추출을 실행하세요";
      emptyLyricsCta?.classList.toggle("hidden", analyzing);
      return;
    }
    emptyLyricsCta?.classList.add("hidden");
    renderLineContent(stageLineCurrent, lyrics[0]);
    stageLineNext.textContent = lyrics[1] ? lyrics[1].text : "";
  }

  function setLyrics(newLyrics, status = "done", progress = 0) {
    lyrics = Array.isArray(newLyrics) ? newLyrics : [];
    lyricsStatus = status;
    lyricsProgress = progress;
    activeLineIdx = -1;
    renderFullList();
    renderStageIdle();
    applyVisibility();
  }

  function updateStage(t) {
    if (lyrics.length === 0) return;

    const currentLine = activeLineIdx >= 0 ? lyrics[activeLineIdx] : null;
    const nextLine = lyrics[activeLineIdx + 1] || null;

    if (nextLine && t < nextLine.start && (!currentLine || t > currentLine.end + 0.6)) {
      const remaining = nextLine.start - t;
      if (remaining > 1.0) {
        interludeBar.classList.remove("hidden");
        if (remaining <= 4.0) {
          interludeLabel.textContent = `곧 시작 (${Math.ceil(remaining)}초)`;
        } else {
          interludeLabel.textContent = `${activeLineIdx < 0 ? "전주 중" : "간주 중"} (${Math.ceil(remaining)}초)`;
        }
      } else {
        interludeBar.classList.add("hidden");
      }
    } else {
      interludeBar.classList.add("hidden");
    }

    if (activeLineIdx < 0) {
      renderLineContent(stageLineCurrent, lyrics[0]);
      stageLineNext.textContent = lyrics[1] ? lyrics[1].text : "";
    } else {
      const wordEls = stageLineCurrent.querySelectorAll(".lyric-word");
      wordEls.forEach((el) => {
        const ws = parseFloat(el.dataset.start);
        const we = parseFloat(el.dataset.end);
        el.classList.toggle("word-past", t >= we);
        el.classList.toggle("word-active", t >= ws && t < we);
      });
    }
  }

  function updateTime(currentTime) {
    if (!hasSong || lyrics.length === 0) return;
    const t = Math.max(0, currentTime - syncOffset);

    let newIdx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].start <= t) {
        newIdx = i;
      } else {
        break;
      }
    }

    if (newIdx !== activeLineIdx) {
      activeLineIdx = newIdx;

      if (activeLineIdx >= 0) {
        renderLineContent(stageLineCurrent, lyrics[activeLineIdx]);
        stageLineNext.textContent = lyrics[activeLineIdx + 1] ? lyrics[activeLineIdx + 1].text : "";
      }

      fullLineEls.forEach((el, i) => {
        el.classList.toggle("active", i === activeLineIdx);
        el.classList.toggle("past", i < activeLineIdx);
        if (i !== activeLineIdx) {
          el.querySelectorAll(".lyric-word").forEach((w) => {
            w.classList.remove("word-active", "word-past");
          });
        }
      });

      if (mode === "full" && activeLineIdx >= 0 && fullLineEls[activeLineIdx]) {
        fullLineEls[activeLineIdx].scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    if (mode === "full" && activeLineIdx >= 0 && fullLineEls[activeLineIdx]) {
      const wordEls = fullLineEls[activeLineIdx].querySelectorAll(".lyric-word");
      wordEls.forEach((el) => {
        const ws = parseFloat(el.dataset.start);
        const we = parseFloat(el.dataset.end);
        el.classList.toggle("word-past", t >= we);
        el.classList.toggle("word-active", t >= ws && t < we);
      });
    }

    updateStage(t);
  }

  function toLrcText() {
    return lyrics.map((l) => `[${formatTime(l.start)}] ${l.text}`).join("\n");
  }

  return {
    setHasSong,
    setMode,
    setLyrics,
    updateTime,
    setSyncOffset: (v) => { syncOffset = v; },
    getLyrics: () => lyrics,
    toLrcText,
    onSeek: (cb) => { onSeekCb = cb; },
  };
})();
