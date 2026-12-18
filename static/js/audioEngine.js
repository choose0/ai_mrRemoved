/**
 * Sample-accurate Web Audio API AudioBufferSourceNode engine.
 * - Both MR and Vocals buffers start on the exact same hardware audio sample (0.000ms phase offset),
 *   completely eliminating comb-filtering ("선풍기 소리") and sync drift.
 * - Key and Tempo are both processed cleanly server-side and cached, keeping timeline aligned.
 */
window.AudioEngine = (function () {
  let ctx = null;
  let mrGain = null;
  let vocGain = null;

  let mrBuffer = null;
  let vocBuffer = null;
  let mrSrc = null;
  let vocSrc = null;

  let currentSongId = null;
  let semitones = 0;
  let quality = "fast";
  let tempo = 1.0;
  let mrVol = 0.1;
  let vocVol = 0.0;

  let isPlayingState = false;
  let startCtxTime = 0;
  let offsetBufferSec = 0; // current position inside the active (possibly tempo-scaled) buffer
  let loadSeq = 0;
  let shiftSeq = 0;
  let shiftTimer = null;
  let rafId = null;

  let onKeyLoading = null;
  let onTimeUpdateCb = null;
  let onPlayStateCb = null;
  let onEndedCb = null;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      mrGain = ctx.createGain();
      vocGain = ctx.createGain();
      mrGain.gain.value = mrVol;
      vocGain.gain.value = vocVol;
      mrGain.connect(ctx.destination);
      vocGain.connect(ctx.destination);
    }
    return ctx;
  }

  function getOriginalDuration() {
    if (!mrBuffer) return 0;
    return mrBuffer.duration * tempo;
  }

  function getCurrentSongTime() {
    if (!mrBuffer) return 0;
    const bufPos = isPlayingState
      ? offsetBufferSec + (ctx.currentTime - startCtxTime)
      : offsetBufferSec;
    const songTime = bufPos * tempo;
    return Math.max(0, Math.min(songTime, getOriginalDuration()));
  }

  function stopSources() {
    cancelAnimationFrame(rafId);
    if (mrSrc) {
      mrSrc.onended = null;
      try { mrSrc.stop(); } catch (_) {}
      try { mrSrc.disconnect(); } catch (_) {}
      mrSrc = null;
    }
    if (vocSrc) {
      try { vocSrc.stop(); } catch (_) {}
      try { vocSrc.disconnect(); } catch (_) {}
      vocSrc = null;
    }
  }

  function startTick() {
    cancelAnimationFrame(rafId);
    const tick = () => {
      if (!isPlayingState) return;
      onTimeUpdateCb?.(getCurrentSongTime(), getOriginalDuration());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  async function fetchAndDecode(url) {
    const c = ensureContext();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`오디오 로드 실패 (${res.status})`);
    const arr = await res.arrayBuffer();
    return await c.decodeAudioData(arr);
  }

  async function loadSong(songId) {
    pause();
    currentSongId = songId;
    semitones = 0;
    tempo = 1.0;
    offsetBufferSec = 0;
    clearTimeout(shiftTimer);
    const seq = ++loadSeq;
    shiftSeq++;

    const mrUrl = `/api/songs/${songId}/audio/mr?semitones=0&tempo=1.0`;
    const vocUrl = `/api/songs/${songId}/audio/vocals?semitones=0&tempo=1.0`;

    onKeyLoading?.(true);
    try {
      const [mb, vb] = await Promise.all([
        fetchAndDecode(mrUrl),
        fetchAndDecode(vocUrl).catch(() => null),
      ]);
      if (seq !== loadSeq) return;
      mrBuffer = mb;
      vocBuffer = vb;
      offsetBufferSec = 0;
      onTimeUpdateCb?.(0, getOriginalDuration());
      onPlayStateCb?.(false);
    } finally {
      if (seq === loadSeq) onKeyLoading?.(false);
    }
  }

  async function play() {
    if (!currentSongId || !mrBuffer) return;
    const c = ensureContext();
    if (c.state === "suspended") {
      await c.resume();
    }

    stopSources();

    const clampedOffset = Math.max(0, Math.min(offsetBufferSec, Math.max(0, mrBuffer.duration - 0.01)));
    offsetBufferSec = clampedOffset;

    mrSrc = c.createBufferSource();
    mrSrc.buffer = mrBuffer;
    mrSrc.connect(mrGain);

    if (vocBuffer) {
      vocSrc = c.createBufferSource();
      vocSrc.buffer = vocBuffer;
      vocSrc.connect(vocGain);
    }

    const t0 = c.currentTime + 0.02;
    startCtxTime = t0;
    isPlayingState = true;

    const capturedMrSrc = mrSrc;
    mrSrc.onended = () => {
      if (mrSrc !== capturedMrSrc || !isPlayingState) return;
      isPlayingState = false;
      cancelAnimationFrame(rafId);
      offsetBufferSec = 0;
      stopSources();
      onPlayStateCb?.(false);
      onTimeUpdateCb?.(0, getOriginalDuration());
      onEndedCb?.();
    };

    mrSrc.start(t0, clampedOffset);
    if (vocSrc) {
      vocSrc.start(t0, clampedOffset);
    }

    onPlayStateCb?.(true);
    startTick();
  }

  function pause() {
    if (isPlayingState && ctx) {
      offsetBufferSec = Math.max(0, offsetBufferSec + (ctx.currentTime - startCtxTime));
    }
    isPlayingState = false;
    stopSources();
    onPlayStateCb?.(false);
  }

  function togglePlay() {
    if (isPlayingState) {
      pause();
    } else {
      play();
    }
  }

  function seek(songSec) {
    if (!currentSongId || !mrBuffer) return;
    const dur = getOriginalDuration();
    const clampedSong = Math.max(0, Math.min(songSec, dur || songSec));
    offsetBufferSec = clampedSong / tempo;

    if (isPlayingState) {
      play();
    } else {
      onTimeUpdateCb?.(clampedSong, dur);
    }
  }

  function scheduleTransform(nextSemitones, nextQuality, nextTempo) {
    if (!currentSongId) return;
    semitones = Math.max(-12, Math.min(12, nextSemitones));
    quality = nextQuality === "hq" ? "hq" : "fast";
    tempo = Math.max(0.7, Math.min(1.3, Math.round(nextTempo * 100) / 100));

    clearTimeout(shiftTimer);
    const seq = ++shiftSeq;
    onKeyLoading?.(true);

    shiftTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/songs/${currentSongId}/pitch-shift`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ semitones, quality, tempo }),
        });
        if (!res.ok) throw new Error("키/템포 변환 실패");
        const data = await res.json();
        if (seq !== shiftSeq) return;

        const [mb, vb] = await Promise.all([
          fetchAndDecode(data.mr_url),
          fetchAndDecode(data.vocals_url).catch(() => null),
        ]);
        if (seq !== shiftSeq) return;

        const wasPlaying = isPlayingState;
        const savedSongTime = getCurrentSongTime();

        stopSources();
        isPlayingState = false;
        mrBuffer = mb;
        vocBuffer = vb;
        offsetBufferSec = savedSongTime / tempo;

        if (wasPlaying) {
          await play();
        } else {
          onTimeUpdateCb?.(savedSongTime, getOriginalDuration());
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (seq === shiftSeq) {
          onKeyLoading?.(false);
        }
      }
    }, 240);
  }

  function setKey(newSemitones, newQuality) {
    scheduleTransform(newSemitones, newQuality, tempo);
  }

  function setTempo(newTempo) {
    scheduleTransform(semitones, quality, newTempo);
  }

  function setMrVolume(v) {
    mrVol = Math.max(0, Math.min(1, v));
    if (mrGain && ctx) {
      mrGain.gain.setTargetAtTime(mrVol, ctx.currentTime, 0.015);
    }
  }

  function setVocalsVolume(v) {
    vocVol = Math.max(0, Math.min(1, v));
    if (vocGain && ctx) {
      vocGain.gain.setTargetAtTime(vocVol, ctx.currentTime, 0.015);
    }
  }

  return {
    loadSong,
    play,
    pause,
    togglePlay,
    seek,
    setTempo,
    setMrVolume,
    setVocalsVolume,
    setKey,
    getCurrentTime: getCurrentSongTime,
    getDuration: getOriginalDuration,
    isPlaying: () => isPlayingState,
    getSemitones: () => semitones,
    getQuality: () => quality,
    onTimeUpdate: (cb) => { onTimeUpdateCb = cb; },
    onPlayState: (cb) => { onPlayStateCb = cb; },
    onEnded: (cb) => { onEndedCb = cb; },
    onKeyLoading: (cb) => { onKeyLoading = cb; },
  };
})();
