"""Audio metadata tag probing (ffprobe) and online synced lyrics lookup via LRCLIB."""

import json
import re
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Optional

_NOISE_RE = re.compile(
    r"(\[[^\]]*\]|\([^)]*(official|mv|m/v|lyrics|가사|audio|live|hd|4k|ver\.?)[^)]*\)|"
    r"\b(official\s*(mv|video|audio)|m/v|mv|lyrics|audio)\b)",
    re.IGNORECASE,
)


def probe_audio_tags(file_path: Path) -> dict:
    """Extract artist, title, album, and duration from an audio file via ffprobe."""
    empty = {"artist": "", "title": "", "album": "", "duration": 0.0}
    try:
        proc = subprocess.run(
            [
                "ffprobe", "-v", "quiet",
                "-print_format", "json",
                "-show_format",
                str(file_path),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=True,
        )
        info = json.loads(proc.stdout or "{}")
        fmt = info.get("format") or {}
        raw_tags = fmt.get("tags") or {}
        tags = {str(k).lower(): str(v).strip() for k, v in raw_tags.items() if v is not None}

        artist = tags.get("artist") or tags.get("album_artist") or ""
        title = tags.get("title") or ""
        album = tags.get("album") or ""
        duration = float(fmt.get("duration") or 0.0)
        return {"artist": artist, "title": title, "album": album, "duration": duration}
    except Exception:
        return empty


def clean_title_for_search(title: str) -> str:
    """Strip common YouTube/filename noise from song titles for better search hits."""
    cleaned = re.sub(r"\.[a-z0-9]{2,4}$", "", title.strip(), flags=re.IGNORECASE)
    cleaned = _NOISE_RE.sub(" ", cleaned)
    cleaned = re.sub(r"[_|]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" -")
    return cleaned or title.strip()


def _normalize_item(it: dict) -> dict:
    return {
        "id": it.get("id"),
        "trackName": it.get("trackName") or "",
        "artistName": it.get("artistName") or "",
        "albumName": it.get("albumName") or "",
        "duration": float(it.get("duration") or 0.0),
        "syncedLyrics": it.get("syncedLyrics") or "",
        "plainLyrics": it.get("plainLyrics") or "",
    }


def get_lrclib_exact(artist: str, track: str, duration: float = 0.0) -> Optional[dict]:
    """Fetch exact match from LRCLIB /api/get by artist_name, track_name, and optional duration."""
    artist = (artist or "").strip()
    track = (track or "").strip()
    if not (artist and track):
        return None

    params = {"artist_name": artist, "track_name": track}
    if duration > 0:
        params["duration"] = str(int(round(duration)))

    url = f"https://lrclib.net/api/get?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "MRStudio/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        if isinstance(data, dict) and (data.get("syncedLyrics") or data.get("plainLyrics")):
            return _normalize_item(data)
    except Exception:
        return None
    return None


def search_lrclib(query: str = "", artist: str = "", track: str = "") -> list[dict]:
    """Search LRCLIB by general query or structured artist_name / track_name."""
    q = (query or "").strip()
    a = (artist or "").strip()
    t = (track or "").strip()

    params = {}
    if q and not t:
        params["q"] = f"{a} {q}".strip() if a else q
    else:
        if t:
            params["track_name"] = t
        if a:
            params["artist_name"] = a
        if q and "q" not in params:
            params["q"] = q

    if not params:
        return []

    url = f"https://lrclib.net/api/search?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "MRStudio/1.0"})
    with urllib.request.urlopen(req, timeout=8) as resp:
        items = json.loads(resp.read().decode("utf-8"))

    results = [_normalize_item(it) for it in items]
    results.sort(key=lambda x: (0 if x["syncedLyrics"] else 1))
    return results


def auto_find_synced_lrc(
    title: str,
    duration: float = 0.0,
    artist: str = "",
    track_name: str = "",
) -> Optional[str]:
    """Automatically find best synced LRC using metadata tags or cleaned title."""
    if artist and track_name:
        exact = get_lrclib_exact(artist, track_name, duration)
        if exact and exact.get("syncedLyrics"):
            return exact["syncedLyrics"]
        try:
            items = search_lrclib(artist=artist, track=track_name)
            synced = [it for it in items if it.get("syncedLyrics")]
            if synced:
                if duration > 0:
                    close = [it for it in synced if abs(it["duration"] - duration) <= 15.0]
                    if close:
                        close.sort(key=lambda it: abs(it["duration"] - duration))
                        return close[0]["syncedLyrics"]
                return synced[0]["syncedLyrics"]
        except Exception:
            pass

    if not title or title.startswith("기존 곡 #"):
        return None

    query = clean_title_for_search(title)
    if not query:
        return None

    try:
        items = search_lrclib(query=query)
    except Exception:
        return None

    synced = [it for it in items if it.get("syncedLyrics")]
    if not synced:
        return None

    if duration > 0:
        close = [it for it in synced if abs(it["duration"] - duration) <= 15.0]
        if close:
            close.sort(key=lambda it: abs(it["duration"] - duration))
            return close[0]["syncedLyrics"]
        return None

    return synced[0]["syncedLyrics"]
