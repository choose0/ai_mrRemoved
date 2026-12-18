/**
 * Dual-stem HTML5 <audio> engine.
 * - Uses native HTML5 <audio>.volume directly for reliable playback (no MediaElementSource mute issues).
 * - Tempo uses native preservesPitch=true (no pitch drift, timeline stays locked).
 * - Key uses server-side FFmpeg pitch-shifting with debounced seamless track swap.
 * - Optional live mic monitoring + AnalyserNode for pitch visualization (no recording).
 */
window.AudioEngine = (function () {
  const mrAudio = new Audio();
  const vocAudio = new Audio();
  mrAudio.preload = "auto";
  vocAudio.preload = "auto";

  let mrVol = 1.0;
  let vocVol = 0.0;
  mrAudio.volume = mrVol;
  vocAudio.volume = vocVol;

  // Web Audio Context used strictly for optional live mic
  let ctx = null;
  let micStream = null;
  let micSource = null;
  let micAnalyser = null;
  let micMonitorGain = null;
  let micDelay = null;
  let micEchoFeedback = null;
  let micEchoWet = null;
  let micEnabled = false;

  // State
  let currentSongId = null;
  let semitones = 0;
  let quality = "fast";
  let tempo = 1.0;
  let micMonitorVol = 0.0;
  let echoWet = 0.15;

  let keyDebounceTimer = null;
  let keyRequestSeq = 0;
  let onKeyLoading = null;
  let onTimeUpdateCb = null;
  let onPlayStateCb = null;
  let onEndedCb = null;
  let rafId = null;

  function applyPreservesPitch(el, rate) {
    el.preservesPitch = true;
    el.webkitPreservesPitch = true;
    el.mozPreservesPitch = true;
    el.playbackRate = rate;
  }

  function startTick() {
    cancelAnimationFrame(rafId);
    const tick = () => {
      if (!mrAudio.paused) {
        if (vocAudio.readyState >= 2 && Math.abs(vocAudio.currentTime - mrAudio.currentTime) > 0.06) {
          vocAudio.currentTime = mrAudio.currentTime;
        }
        onTimeUpdateCb?.(mrAudio.currentTime, mrAudio.duration || 0);
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  mrAudio.addEventListener("ended", () => {
    cancelAnimationFrame(rafId);
    vocAudio.pause();
    onPlayStateCb?.(false);
    onEndedCb?.();
  });

  function waitReady(el) {
    return new Promise((resolve) => {
      if (el.readyState >= 1) {
        resolve();
        return;
      }
      const onDone = () => {
        el.removeEventListener("loadedmetadata", onDone);
        el.removeEventListener("error", onDone);
        resolve();
      };
      el.addEventListener("loadedmetadata", onDone);
      el.addEventListener("error", onDone);
    });
  }

  async function loadSong(songId) {
    pause();
    currentSongId = songId;
    semitones = 0;
    keyRequestSeq++;
    clearTimeout(keyDebounceTimer);

    mrAudio.src = `/api/songs/${songId}/audio/mr?semitones=0`;
    vocAudio.src = `/api/songs/${songId}/audio/vocals?semitones=0`;
    mrAudio.volume = mrVol;
    vocAudio.volume = vocVol;
    mrAudio.load();
    vocAudio.load();

    await Promise.all([waitReady(mrAudio), waitReady(vocAudio)]);
    applyPreservesPitch(mrAudio, tempo);
    applyPreservesPitch(vocAudio, tempo);
    mrAudio.currentTime = 0;
    vocAudio.currentTime = 0;
    onTimeUpdateCb?.(0, mrAudio.duration || 0);
    onPlayStateCb?.(false);
  }

  async function play() {
    if (!currentSongId) return;
    applyPreservesPitch(mrAudio, tempo);
    applyPreservesPitch(vocAudio, tempo);
    mrAudio.volume = mrVol;
    vocAudio.volume = vocVol;

    if (vocAudio.readyState >= 1 && Math.abs(vocAudio.currentTime - mrAudio.currentTime) > 0.05) {
      vocAudio.currentTime = mrAudio.currentTime;
    }

    try {
      await mrAudio.play();
    } catch (err) {
      console.error("MR audio playback error:", err);
      onPlayStateCb?.(false);
      return;
    }

    vocAudio.play().catch((err) => {
      console.warn("Vocals audio playback warning:", err);
    });

    onPlayStateCb?.(true);
    startTick();
  }

  function pause() {
    cancelAnimationFrame(rafId);
    mrAudio.pause();
    vocAudio.pause();
    onPlayStateCb?.(false);
  }

  function togglePlay() {
    if (mrAudio.paused) {
      play();
    } else {
      pause();
    }
  }

  function seek(time) {
    if (!currentSongId) return;
    const dur = mrAudio.duration || 0;
    const clamped = Math.max(0, Math.min(time, dur || time));
    mrAudio.currentTime = clamped;
    if (vocAudio.readyState >= 1) {
      vocAudio.currentTime = clamped;
    }
    onTimeUpdateCb?.(clamped, dur);
  }

  function setTempo(newTempo) {
    tempo = Math.max(0.7, Math.min(1.3, newTempo));
    applyPreservesPitch(mrAudio, tempo);
    applyPreservesPitch(vocAudio, tempo);
  }

  function setMrVolume(v) {
    mrVol = Math.max(0, Math.min(1, v));
    mrAudio.volume = mrVol;
  }

  function setVocalsVolume(v) {
    vocVol = Math.max(0, Math.min(1, v));
    vocAudio.volume = vocVol;
  }

  function setKey(newSemitones, newQuality) {
    if (!currentSongId) return;
    semitones = Math.max(-12, Math.min(12, newSemitones));
    quality = newQuality === "hq" ? "hq" : "fast";

    clearTimeout(keyDebounceTimer);
    const seq = ++keyRequestSeq;
    onKeyLoading?.(true);

    keyDebounceTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/songs/${currentSongId}/pitch-shift`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ semitones, quality }),
        });
        if (!res.ok) throw new Error("키 변환 실패");
        const data = await res.json();
        if (seq !== keyRequestSeq) return;

        const wasPlaying = !mrAudio.paused;
        const savedTime = mrAudio.currentTime || 0;
        mrAudio.pause();
        vocAudio.pause();

        mrAudio.src = data.mr_url;
        vocAudio.src = data.vocals_url;
        mrAudio.volume = mrVol;
        vocAudio.volume = vocVol;
        mrAudio.load();
        vocAudio.load();

        await Promise.all([waitReady(mrAudio), waitReady(vocAudio)]);
        if (seq !== keyRequestSeq) return;

        applyPreservesPitch(mrAudio, tempo);
        applyPreservesPitch(vocAudio, tempo);
        mrAudio.currentTime = savedTime;
        vocAudio.currentTime = savedTime;

        if (wasPlaying) {
          await play();
        } else {
          onTimeUpdateCb?.(savedTime, mrAudio.duration || 0);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (seq === keyRequestSeq) {
          onKeyLoading?.(false);
        }
      }
    }, 240);
  }

  async function enableMic() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
    }
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (micEnabled) return true;

    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
      },
    });
    micSource = ctx.createMediaStreamSource(micStream);
    micAnalyser = ctx.createAnalyser();
    micAnalyser.fftSize = 2048;

    micMonitorGain = ctx.createGain();
    micMonitorGain.gain.value = micMonitorVol;

    micDelay = ctx.createDelay(1.0);
    micDelay.delayTime.value = 0.22;
    micEchoFeedback = ctx.createGain();
    micEchoFeedback.gain.value = 0.3;
    micEchoWet = ctx.createGain();
    micEchoWet.gain.value = echoWet;

    micSource.connect(micAnalyser);
    micSource.connect(micMonitorGain);
    micMonitorGain.connect(ctx.destination);

    micMonitorGain.connect(micDelay);
    micDelay.connect(micEchoFeedback);
    micEchoFeedback.connect(micDelay);
    micDelay.connect(micEchoWet);
    micEchoWet.connect(ctx.destination);

    micEnabled = true;
    return true;
  }

  function disableMic() {
    micEnabled = false;
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    try { micSource?.disconnect(); } catch (_) {}
    try { micMonitorGain?.disconnect(); } catch (_) {}
    try { micDelay?.disconnect(); } catch (_) {}
    try { micEchoFeedback?.disconnect(); } catch (_) {}
    try { micEchoWet?.disconnect(); } catch (_) {}
    micSource = null;
    micAnalyser = null;
  }

  function setMicMonitorVolume(v) {
    micMonitorVol = Math.max(0, Math.min(1, v));
    if (micMonitorGain) micMonitorGain.gain.value = micMonitorVol;
  }

  function setEchoWet(v) {
    echoWet = Math.max(0, Math.min(0.6, v));
    if (micEchoWet) micEchoWet.gain.value = echoWet;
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
    enableMic,
    disableMic,
    setMicMonitorVolume,
    setEchoWet,
    getCurrentTime: () => mrAudio.currentTime || 0,
    getDuration: () => mrAudio.duration || 0,
    isPlaying: () => !mrAudio.paused,
    getSemitones: () => semitones,
    getQuality: () => quality,
    getMicAnalyser: () => (micEnabled ? micAnalyser : null),
    getSampleRate: () => (ctx ? ctx.sampleRate : 44100),
    isMicEnabled: () => micEnabled,
    onTimeUpdate: (cb) => { onTimeUpdateCb = cb; },
    onPlayState: (cb) => { onPlayStateCb = cb; },
    onEnded: (cb) => { onEndedCb = cb; },
    onKeyLoading: (cb) => { onKeyLoading = cb; },
  };
})();
