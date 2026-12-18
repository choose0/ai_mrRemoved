"""Fast vocal f0 pitch extraction using librosa.yin at 16kHz with RMS gating."""

import librosa
import numpy as np


def _median_smooth_valid(freqs: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Apply 3-point median filter across contiguous valid frames to remove octave spikes."""
    smoothed = freqs.copy()
    n = len(freqs)
    for i in range(1, n - 1):
        if valid[i - 1] and valid[i] and valid[i + 1]:
            smoothed[i] = float(np.median([freqs[i - 1], freqs[i], freqs[i + 1]]))
    return smoothed


def extract_pitch(audio_path: str) -> list[dict]:
    """Extract [{time, freq}] from vocals.wav quickly on CPU."""
    y, sr = librosa.load(str(audio_path), sr=16000, mono=True)
    if y.size == 0:
        return []

    hop_length = 320     # 20 ms
    frame_length = 1024

    rms = librosa.feature.rms(y=y, frame_length=frame_length, hop_length=hop_length)[0]
    f0 = librosa.yin(
        y,
        fmin=65.4,    # C2
        fmax=1046.5,  # C6
        sr=sr,
        frame_length=frame_length,
        hop_length=hop_length,
    )
    times = librosa.times_like(f0, sr=sr, hop_length=hop_length)

    thresh = max(0.015, float(np.percentile(rms, 30)) * 1.5)
    valid = (rms >= thresh) & (f0 >= 65.4) & (f0 <= 1046.5) & np.isfinite(f0)
    f0_clean = _median_smooth_valid(f0, valid)

    result = []
    for i in range(0, len(times), 2):  # ~25 Hz resolution
        if valid[i]:
            result.append({
                "time": round(float(times[i]), 3),
                "freq": round(float(f0_clean[i]), 1),
            })
    return result
