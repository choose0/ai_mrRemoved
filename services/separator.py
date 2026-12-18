"""In-process cached Demucs v4 (htdemucs) vocal/MR separator using soundfile I/O."""

import subprocess
import threading
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

_model = None
_model_lock = threading.Lock()
_device = "cuda" if torch.cuda.is_available() else "cpu"


def _get_model():
    global _model
    with _model_lock:
        if _model is None:
            model = get_model("htdemucs")
            model.eval()
            model.to(_device)
            _model = model
        return _model


def separate(input_path: Path, output_dir: Path, progress_cb=None) -> tuple[Path, Path, float]:
    """Separate input audio into mr.wav and vocals.wav inside output_dir."""
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    model = _get_model()
    target_sr = model.samplerate  # 44100

    tmp_wav = output_dir / "_decoded_input.wav"
    stop_tick = threading.Event()
    try:
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-i", str(input_path),
                "-ar", str(target_sr),
                "-ac", "2",
                "-c:a", "pcm_f32le",
                str(tmp_wav),
            ],
            check=True,
        )

        data, sr = sf.read(str(tmp_wav), dtype="float32", always_2d=True)
        duration = float(data.shape[0]) / float(sr)

        # (samples, channels) -> (channels, samples)
        wav = torch.from_numpy(data.T)
        if wav.shape[0] == 1:
            wav = wav.repeat(2, 1)

        ref = wav.mean(0)
        ref_mean = ref.mean()
        ref_std = ref.std() + 1e-8
        wav_norm = (wav - ref_mean) / ref_std

        if progress_cb:
            est_sec = max(25.0, duration * (0.15 if _device == "cuda" else 0.45))
            start_ts = time.monotonic()

            def _ticker():
                while not stop_tick.wait(1.2):
                    elapsed = time.monotonic() - start_ts
                    pct = 35 + int(min(1.0, elapsed / est_sec) * 57)  # 35% ~ 92%
                    progress_cb(min(92, pct))

            threading.Thread(target=_ticker, daemon=True).start()

        with torch.no_grad():
            sources = apply_model(
                model,
                wav_norm[None],
                device=_device,
                shifts=1,
                split=True,
                overlap=0.1,
                progress=False,
            )[0]
        stop_tick.set()
        if progress_cb:
            progress_cb(95)

        sources = sources * ref_std + ref_mean
        sources = sources.cpu().numpy()

        v_idx = model.sources.index("vocals")
        vocals = sources[v_idx]
        no_vocals = np.sum(
            [sources[i] for i in range(len(model.sources)) if i != v_idx],
            axis=0,
        )

        mr_path = output_dir / "mr.wav"
        vocals_path = output_dir / "vocals.wav"

        sf.write(str(mr_path), np.clip(no_vocals.T, -1.0, 1.0), target_sr, subtype="PCM_16")
        sf.write(str(vocals_path), np.clip(vocals.T, -1.0, 1.0), target_sr, subtype="PCM_16")

        return mr_path, vocals_path, duration
    finally:
        stop_tick.set()
        if tmp_wav.exists():
            try:
                tmp_wav.unlink()
            except OSError:
                pass
