/**
 * Word-level karaoke lyrics renderer, LRC helper, and inline editor support.
 */
window.LyricsView = (function () {
  const container = document.getElementById("lyrics-container");
  let lyrics = [];
  let syncOffset = 0.0;
  let activeLineIdx = -1;
  let lineEls = [];
  let onSeekCb = null;

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const r = (s % 60).toFixed(2).padStart(5, "0");
    return `${String(m).padStart(2, "0")}:${r}`;
  }

  function setLyrics(newLyrics, status = "done") {
    lyrics = Array.isArray(newLyrics) ? newLyrics : [];
    activeLineIdx = -1;
    renderAll(status);
  }

  function renderAll(status) {
    container.innerHTML = "";
    lineEls = [];

    if (lyrics.length === 0) {
      const p = document.createElement("p");
      p.className = "lyrics-placeholder";
      if (status === "processing" || status === "pending") {
        p.textContent = "가사를 분석하는 중입니다... 잠시만 기다려주세요.";
      } else {
        p.textContent = "가사가 없습니다. 상단의 [LRC 불러오기] 또는 [가사 편집]으로 추가할 수 있습니다.";
      }
      container.appendChild(p);
      return;
    }

    lyrics.forEach((line, idx) => {
      const p = document.createElement("p");
      p.className = "lyric-line";
      p.dataset.index = idx;

      if (Array.isArray(line.words) && line.words.length > 0) {
        line.words.forEach((w) => {
          const span = document.createElement("span");
          span.className = "lyric-word";
          span.textContent = w.word;
          span.dataset.start = w.start;
          span.dataset.end = w.end;
          p.appendChild(span);
        });
      } else {
        p.textContent = line.text;
      }

      p.addEventListener("click", () => {
        onSeekCb?.(Math.max(0, line.start + syncOffset));
      });

      container.appendChild(p);
      lineEls.push(p);
    });
  }

  function updateTime(currentTime) {
    if (lyrics.length === 0) return;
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
      lineEls.forEach((el, i) => {
        el.classList.toggle("active", i === activeLineIdx);
        el.classList.toggle("past", i < activeLineIdx);
        if (i !== activeLineIdx) {
          el.querySelectorAll(".lyric-word").forEach((w) => {
            w.classList.remove("word-active", "word-past");
          });
        }
      });
      if (activeLineIdx >= 0 && lineEls[activeLineIdx]) {
        lineEls[activeLineIdx].scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    // Word-level highlight inside active line
    if (activeLineIdx >= 0 && lineEls[activeLineIdx]) {
      const wordEls = lineEls[activeLineIdx].querySelectorAll(".lyric-word");
      wordEls.forEach((el) => {
        const ws = parseFloat(el.dataset.start);
        const we = parseFloat(el.dataset.end);
        el.classList.toggle("word-past", t >= we);
        el.classList.toggle("word-active", t >= ws && t < we);
      });
    }
  }

  function toLrcText() {
    return lyrics
      .map((l) => `[${formatTime(l.start)}] ${l.text}`)
      .join("\n");
  }

  return {
    setLyrics,
    updateTime,
    setSyncOffset: (v) => { syncOffset = v; },
    getLyrics: () => lyrics,
    toLrcText,
    onSeek: (cb) => { onSeekCb = cb; },
  };
})();
