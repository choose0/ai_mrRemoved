"""FFmpeg-based key shifter with per-key disk cache and parallel MR/vocals processing."""

import os
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

_locks_guard = threading.Lock()
_key_locks: dict[tuple[str, int, str], threading.Lock] = {}


def _get_lock(song_id: str, semitones: int, quality: str) -> threading.Lock:
    key = (song_id, semitones, quality)
    with _locks_guard:
        if key not in _key_locks:
            _key_locks[key] = threading.Lock()
        return _key_locks[key]


def _build_filter(semitones: int, quality: str, is_vocals: bool) -> str:
    ratio = 2.0 ** (semitones / 12.0)
    if quality == "hq":
        if is_vocals:
            return f"rubberband=pitch={ratio:.6f}:pitchq=quality:formant=preserved"
        return f"rubberband=pitch={ratio:.6f}:pitchq=quality:transients=crisp"

    # Fast mode: asetrate + atempo (~0.7s per track, zero tempo drift)
    inv_ratio = 1.0 / ratio  # guaranteed in [0.5, 2.0] for semitones in [-12, 12]
    return f"aresample=44100,asetrate={44100.0 * ratio:.4f},aresample=44100,atempo={inv_ratio:.6f}"


def _run_ffmpeg(src: Path, dst: Path, audio_filter: str) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.wav")
    try:
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-i", str(src),
                "-af", audio_filter,
                "-c:a", "pcm_s16le",
                str(tmp),
            ],
            check=True,
        )
        os.replace(tmp, dst)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def get_shifted_stems(
    song_dir: Path,
    mr_path: Path,
    vocals_path: Path,
    semitones: int,
    quality: str = "fast",
) -> tuple[Path, Path]:
    """Return (shifted_mr_path, shifted_vocals_path), generating and caching if needed."""
    semitones = max(-12, min(12, int(semitones)))
    quality = "hq" if quality == "hq" else "fast"

    if semitones == 0:
        return mr_path, vocals_path

    cache_dir = song_dir / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    mr_out = cache_dir / f"mr_k{semitones}_{quality}.wav"
    voc_out = cache_dir / f"vocals_k{semitones}_{quality}.wav"

    lock = _get_lock(song_dir.name, semitones, quality)
    with lock:
        if mr_out.exists() and voc_out.exists():
            return mr_out, voc_out

        tasks = []
        with ThreadPoolExecutor(max_workers=2) as pool:
            if not mr_out.exists():
                mr_filter = _build_filter(semitones, quality, is_vocals=False)
                tasks.append(pool.submit(_run_ffmpeg, mr_path, mr_out, mr_filter))
            if not voc_out.exists() and vocals_path.exists():
                voc_filter = _build_filter(semitones, quality, is_vocals=True)
                tasks.append(pool.submit(_run_ffmpeg, vocals_path, voc_out, voc_filter))

            for t in tasks:
                t.result()

    return mr_out, voc_out
