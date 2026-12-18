"""Lyrics transcription using faster-whisper small (int8 CPU) with word-level timestamps."""

import threading
from typing import Optional

from faster_whisper import WhisperModel

_model = None
_model_lock = threading.Lock()


def _get_model(size: str = "small") -> WhisperModel:
    global _model
    with _model_lock:
        if _model is None:
            _model = WhisperModel(size, device="cpu", compute_type="int8")
        return _model


def transcribe(audio_path: str, language: Optional[str] = None, progress_cb=None) -> list[dict]:
    """Transcribe vocal track into timestamped segments with word-level timings."""
    model = _get_model("small")
    kwargs = {
        "word_timestamps": True,
        "vad_filter": True,
        "vad_parameters": {"min_silence_duration_ms": 500},
        "beam_size": 5,
        "condition_on_previous_text": False,
    }
    if language:
        kwargs["language"] = language

    if progress_cb:
        progress_cb(5)

    segments_iter, info = model.transcribe(str(audio_path), **kwargs)
    total_dur = float(getattr(info, "duration", 0.0) or 0.0)
    last_pct = 5

    results = []
    for seg in segments_iter:
        if progress_cb and total_dur > 0:
            pct = min(99, max(5, int((float(seg.end) / total_dur) * 100)))
            if pct > last_pct:
                last_pct = pct
                progress_cb(pct)

        text = (seg.text or "").strip()
        if not text:
            continue
        words = [
            {
                "start": round(float(w.start), 2),
                "end": round(float(w.end), 2),
                "word": w.word,
            }
            for w in (seg.words or [])
            if (w.word or "").strip()
        ]
        results.append({
            "start": round(float(seg.start), 2),
            "end": round(float(seg.end), 2),
            "text": text,
            "words": words,
        })
    return results
