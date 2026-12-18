"""Persistent JSON song library, deduplication cache, and legacy track importer."""

import json
import os
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Optional

import soundfile as sf

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data" / "songs"
LEGACY_HTDEMUCS_DIR = BASE_DIR / "backend" / "outputs" / "htdemucs"

_lock = threading.RLock()


def ensure_data_dir() -> Path:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    return DATA_DIR


def song_dir(song_id: str) -> Path:
    return ensure_data_dir() / song_id


def _meta_path(song_id: str) -> Path:
    return song_dir(song_id) / "meta.json"


def _read_json(path: Path, default):
    if not path.exists():
        return default
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _write_json_atomic(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def create_song(
    title: str,
    source_type: str,
    source_key: str,
    song_id: Optional[str] = None,
    status: str = "separating",
    stage_label: str = "대기 중...",
    duration: float = 0.0,
) -> dict:
    """Create and persist a new song entry."""
    with _lock:
        sid = song_id or str(uuid.uuid4())
        sdir = song_dir(sid)
        sdir.mkdir(parents=True, exist_ok=True)
        (sdir / "cache").mkdir(exist_ok=True)
        meta = {
            "id": sid,
            "title": title,
            "source_type": source_type,
            "source_key": source_key,
            "duration": round(float(duration), 2),
            "status": status,
            "progress": 0 if status != "ready" else 100,
            "stage_label": stage_label,
            "lyrics_status": "pending",
            "error": None,
            "created_at": time.time(),
        }
        _write_json_atomic(_meta_path(sid), meta)
        return meta


def get_song(song_id: str) -> Optional[dict]:
    with _lock:
        return _read_json(_meta_path(song_id), None)


def update_song(song_id: str, **fields) -> Optional[dict]:
    with _lock:
        meta = get_song(song_id)
        if not meta:
            return None
        meta.update(fields)
        _write_json_atomic(_meta_path(song_id), meta)
        return meta


def list_songs() -> list[dict]:
    with _lock:
        ensure_data_dir()
        items = []
        for entry in DATA_DIR.iterdir():
            if not entry.is_dir():
                continue
            meta = _read_json(entry / "meta.json", None)
            if meta:
                items.append(meta)
        items.sort(key=lambda x: x.get("created_at", 0), reverse=True)
        return items


def find_by_source_key(source_key: str) -> Optional[dict]:
    """Return existing ready/processing song matching source_key."""
    if not source_key:
        return None
    with _lock:
        for meta in list_songs():
            if meta.get("source_key") == source_key and meta.get("status") != "error":
                return meta
        return None


def delete_song(song_id: str) -> bool:
    with _lock:
        sdir = song_dir(song_id)
        if not sdir.exists():
            return False
        shutil.rmtree(sdir, ignore_errors=True)
        return True


def get_stem_paths(song_id: str) -> tuple[Path, Path]:
    sdir = song_dir(song_id)
    return sdir / "mr.wav", sdir / "vocals.wav"


def save_lyrics(song_id: str, lyrics: list[dict]) -> None:
    with _lock:
        _write_json_atomic(song_dir(song_id) / "lyrics.json", lyrics)


def load_lyrics(song_id: str) -> list[dict]:
    with _lock:
        return _read_json(song_dir(song_id) / "lyrics.json", [])


def _link_or_copy(src: Path, dst: Path) -> None:
    if dst.exists():
        return
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def import_legacy_songs() -> int:
    """Import already-separated tracks from backend/outputs/htdemucs/ if not yet imported."""
    if not LEGACY_HTDEMUCS_DIR.exists():
        return 0

    imported = 0
    with _lock:
        existing_keys = {m.get("source_key") for m in list_songs()}
        folders = sorted([p for p in LEGACY_HTDEMUCS_DIR.iterdir() if p.is_dir()], key=lambda p: p.stat().st_mtime)
        idx = sum(1 for m in list_songs() if m.get("source_type") == "imported")

        for folder in folders:
            no_vocals = folder / "no_vocals.wav"
            vocals = folder / "vocals.wav"
            if not (no_vocals.exists() and vocals.exists()):
                continue

            source_key = f"legacy:{folder.name}"
            if source_key in existing_keys:
                continue

            sid = folder.name
            if _meta_path(sid).exists():
                continue

            try:
                info = sf.info(str(no_vocals))
                duration = float(info.duration)
            except Exception:
                duration = 0.0

            idx += 1
            sdir = song_dir(sid)
            sdir.mkdir(parents=True, exist_ok=True)
            (sdir / "cache").mkdir(exist_ok=True)
            _link_or_copy(no_vocals, sdir / "mr.wav")
            _link_or_copy(vocals, sdir / "vocals.wav")

            meta = {
                "id": sid,
                "title": f"기존 곡 #{idx}",
                "source_type": "imported",
                "source_key": source_key,
                "duration": round(duration, 2),
                "status": "ready",
                "progress": 100,
                "stage_label": "준비 완료",
                "lyrics_status": "pending",
                "error": None,
                "created_at": folder.stat().st_mtime,
            }
            _write_json_atomic(_meta_path(sid), meta)
            imported += 1

    return imported


def get_retry_info(meta: dict) -> tuple[bool, Optional[str], Optional[Path]]:
    """Return (can_retry, youtube_url, local_source_path) for an interrupted/failed song."""
    stype = meta.get("source_type")
    if stype == "youtube":
        url = (meta.get("source_url") or "").strip()
        if not url:
            skey = meta.get("source_key") or ""
            if skey.startswith("yt:") and len(skey) > 3:
                url = f"https://www.youtube.com/watch?v={skey[3:]}"
        return (bool(url), url or None, None)

    if stype == "file":
        sdir = song_dir(meta["id"])
        for match in sdir.glob("source.*"):
            if match.is_file():
                return (True, None, match)
        return (False, None, None)

    return (False, None, None)


def recover_interrupted_jobs(tmp_upload_dir: Optional[Path] = None) -> int:
    """Mark in-flight jobs as interrupted after a server restart and clean orphaned temp uploads."""
    recovered = 0
    with _lock:
        for meta in list_songs():
            sid = meta["id"]
            st = meta.get("status")
            if st in ("downloading", "separating"):
                update_song(
                    sid,
                    status="error",
                    stage_label="중단됨",
                    error="서버가 종료되어 처리가 중단되었습니다. 재시도 버튼을 눌러 이어서 처리할 수 있습니다.",
                )
                recovered += 1
            elif st == "ready" and meta.get("lyrics_status") == "processing":
                update_song(sid, lyrics_status="pending")

    if tmp_upload_dir and Path(tmp_upload_dir).exists():
        for p in Path(tmp_upload_dir).iterdir():
            if p.is_file():
                try:
                    p.unlink()
                except OSError:
                    pass
    return recovered
