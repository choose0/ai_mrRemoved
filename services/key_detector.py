"""Fast pure-NumPy musical key detector using Krumhansl-Schmuckler pitch-class profiles."""

from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf

NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

# Krumhansl-Schmuckler key profiles (C=0 .. B=11)
_MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], dtype=np.float64)
_MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], dtype=np.float64)

_MAJOR_NORM = (_MAJOR_PROFILE - _MAJOR_PROFILE.mean()) / (_MAJOR_PROFILE.std() + 1e-12)
_MINOR_NORM = (_MINOR_PROFILE - _MINOR_PROFILE.mean()) / (_MINOR_PROFILE.std() + 1e-12)


def detect_key(audio_path: Path) -> Optional[dict]:
    """Detect the musical key of an audio file and return {root, mode, label}."""
    try:
        data, sr = sf.read(str(audio_path), dtype="float32", always_2d=True)
        if data.size == 0 or sr <= 0:
            return None

        mono = data.mean(axis=1)
        # Focus on middle 70% if track is >= 20s to skip silent intros/outros
        if len(mono) > sr * 20:
            start = int(len(mono) * 0.15)
            end = int(len(mono) * 0.85)
            mono = mono[start:end]

        # Downsample ~4x for fast FFT (~11,025 Hz)
        step = max(1, int(sr // 11025))
        y = mono[::step]
        eff_sr = float(sr) / step

        win_size = 4096
        hop = 2048
        if len(y) < win_size:
            return None

        hann = np.hanning(win_size).astype(np.float32)
        freqs = np.fft.rfftfreq(win_size, d=1.0 / eff_sr)
        valid = (freqs >= 65.0) & (freqs <= 2000.0)
        valid_freqs = freqs[valid]
        midi_bins = np.round(12.0 * np.log2(valid_freqs / 440.0) + 69.0).astype(np.int32)
        pitch_classes = np.mod(midi_bins, 12)

        chroma = np.zeros(12, dtype=np.float64)
        for pos in range(0, len(y) - win_size + 1, hop):
            frame = y[pos:pos + win_size] * hann
            mag = np.abs(np.fft.rfft(frame))[valid]
            chroma += np.bincount(pitch_classes, weights=mag, minlength=12)

        if chroma.sum() <= 0:
            return None

        c_norm = (chroma - chroma.mean()) / (chroma.std() + 1e-12)

        best_score = -1e9
        best_root = 0
        best_mode = "major"

        for root in range(12):
            maj_score = float(np.dot(c_norm, np.roll(_MAJOR_NORM, root)))
            if maj_score > best_score:
                best_score = maj_score
                best_root = root
                best_mode = "major"

            min_score = float(np.dot(c_norm, np.roll(_MINOR_NORM, root)))
            if min_score > best_score:
                best_score = min_score
                best_root = root
                best_mode = "minor"

        label = NOTE_NAMES[best_root] + ("m" if best_mode == "minor" else "")
        return {"root": best_root, "mode": best_mode, "label": label}
    except Exception:
        return None
