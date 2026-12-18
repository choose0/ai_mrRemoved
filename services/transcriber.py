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


def transcribe(audio_path: str, language: Optional[str] = None) -> list[dict]:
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

    segments_iter, _ = model.transcribe(str(audio_path), **kwargs)

    results = []
    for seg in segments_iter:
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
