/**
 * Real-time pitch roll canvas + autocorrelation mic pitch detector.
 * Target vocal pitch curve is automatically shifted by +semitones.
 */
window.PitchCanvas = (function () {
  const canvas = document.getElementById("pitch-canvas");
  const ctx = canvas.getContext("2d");
  const noteLabel = document.getElementById("user-note-label");
  const scoreValue = document.getElementById("score-value");

  const MIN_MIDI = 36; // C2
  const MAX_MIDI = 84; // C6
  const WINDOW_SEC = 5.0;
  const HIT_THRESHOLD = 1.5; // semitones
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  let pitchData = [];
  let semitones = 0;
  let visible = false;
  let frameCounter = 0;
  let hits = 0;
  let total = 0;

  function freqToMidi(freq) {
    return 12 * Math.log2(freq / 440) + 69;
  }

  function midiToName(midi) {
    const n = Math.round(midi);
    const name = NOTE_NAMES[((n % 12) + 12) % 12];
    return `${name}${Math.floor(n / 12) - 1}`;
  }

  function detectMicPitch(analyser, sampleRate) {
    if (!analyser) return -1;
    const buf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);

    let rms = 0;
    for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / buf.length);
    if (rms < 0.012) return -1;

    const half = Math.floor(buf.length / 2);
    const c = new Float32Array(half);
    for (let lag = 0; lag < half; lag++) {
      let sum = 0;
      for (let i = 0; i < half; i++) sum += buf[i] * buf[i + lag];
      c[lag] = sum;
    }

    let d = 0;
    while (d < half - 1 && c[d] > c[d + 1]) d++;

    let maxVal = -Infinity;
    let maxIdx = -1;
    for (let i = d; i < half; i++) {
      if (c[i] > maxVal) {
        maxVal = c[i];
        maxIdx = i;
      }
    }
    if (maxIdx < 4 || maxVal < 0.01) return -1;

    const y1 = c[maxIdx - 1];
    const y2 = c[maxIdx];
    const y3 = maxIdx + 1 < half ? c[maxIdx + 1] : y2;
    const denom = 2 * y2 - y1 - y3;
    const offset = denom !== 0 ? (y3 - y1) / (2 * denom) : 0;
    const freq = sampleRate / (maxIdx + offset);
    if (freq < 65 || freq > 1050) return -1;
    return freq;
  }

  function draw(currentTime, analyser, sampleRate) {
    const W = canvas.width;
    const H = canvas.height;

    const midiToY = (m) => H - ((m - MIN_MIDI) / (MAX_MIDI - MIN_MIDI)) * H;
    const timeToX = (t) => ((t - (currentTime - WINDOW_SEC * 0.5)) / WINDOW_SEC) * W;

    let userFreq = -1;
    if (analyser) {
      userFreq = detectMicPitch(analyser, sampleRate);
      if (userFreq > 0) {
        noteLabel.textContent = midiToName(freqToMidi(userFreq));
      } else {
        noteLabel.textContent = "--";
      }
    }

    if (!visible && !analyser) return;

    // Score tick every 6 frames when mic is on & playing
    frameCounter++;
    let isHit = false;
    let closestTarget = null;
    const winStart = currentTime - WINDOW_SEC * 0.5;
    const winEnd = currentTime + WINDOW_SEC * 0.5;
    const slice = pitchData.filter((p) => p.time >= winStart && p.time <= winEnd);

    if (userFreq > 0 && slice.length > 0) {
      let bestDiff = Infinity;
      for (const p of slice) {
        const d = Math.abs(p.time - currentTime);
        if (d < bestDiff) {
          bestDiff = d;
          closestTarget = p;
        }
      }
      if (closestTarget && bestDiff < 0.25) {
        const targetMidi = freqToMidi(closestTarget.freq) + semitones;
        const userMidi = freqToMidi(userFreq);
        isHit = Math.abs(targetMidi - userMidi) <= HIT_THRESHOLD;
        if (frameCounter % 6 === 0 && currentTime > 0) {
          total++;
          if (isHit) hits++;
          scoreValue.textContent = `${Math.round((hits / total) * 100)}%`;
        }
      }
    }

    if (!visible) return;

    ctx.clearRect(0, 0, W, H);

    // Subtle octave grid
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let m = MIN_MIDI; m <= MAX_MIDI; m += 12) {
      const y = midiToY(m);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Playhead line
    const nowX = timeToX(currentTime);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.beginPath();
    ctx.moveTo(nowX, 0);
    ctx.lineTo(nowX, H);
    ctx.stroke();

    // Target melody curve (shifted by semitones)
    if (slice.length > 1) {
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i < slice.length; i++) {
        const p = slice[i];
        const prev = i > 0 ? slice[i - 1] : null;
        const x = timeToX(p.time);
        const y = midiToY(freqToMidi(p.freq) + semitones);
        if (!drawing || (prev && p.time - prev.time > 0.2)) {
          ctx.moveTo(x, y);
          drawing = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // User pitch indicator
    if (userFreq > 0) {
      const userMidi = freqToMidi(userFreq);
      ctx.fillStyle = isHit ? "#22c55e" : "#ef4444";
      ctx.beginPath();
      ctx.arc(nowX, midiToY(userMidi), 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return {
    setPitchData: (data) => { pitchData = Array.isArray(data) ? data : []; },
    setSemitones: (s) => { semitones = s; },
    setVisible: (v) => { visible = v; },
    resetScore: () => {
      hits = 0;
      total = 0;
      scoreValue.textContent = "0%";
    },
    draw,
  };
})();
