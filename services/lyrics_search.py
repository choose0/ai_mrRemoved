"""Online synced lyrics lookup via LRCLIB (lrclib.net)."""

import json
import re
import urllib.parse
import urllib.request
from typing import Optional

_NOISE_RE = re.compile(
    r"(\[[^\]]*\]|\([^)]*(official|mv|m/v|lyrics|가사|audio|live|hd|4k|ver\.?)[^)]*\)|"
    r"\b(official\s*(mv|video|audio)|m/v|mv|lyrics|audio)\b)",
    re.IGNORECASE,
)


def clean_title_for_search(title: str) -> str:
    """Strip common YouTube/filename noise from song titles for better search hits."""
    cleaned = re.sub(r"\.[a-z0-9]{2,4}$", "", title.strip(), flags=re.IGNORECASE)
    cleaned = _NOISE_RE.sub(" ", cleaned)
    cleaned = re.sub(r"[_|]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" -")
    return cleaned or title.strip()


def search_lrclib(query: str) -> list[dict]:
    """Search LRCLIB for synced/plain lyrics matching query."""
    q = (query or "").strip()
    if not q:
        return []
    url = f"https://lrclib.net/api/search?q={urllib.parse.quote(q)}"
    req = urllib.request.Request(url, headers={"User-Agent": "MRStudio/1.0"})
    with urllib.request.urlopen(req, timeout=8) as resp:
        items = json.loads(resp.read().decode("utf-8"))

    results = []
    for it in items:
        results.append({
            "id": it.get("id"),
            "trackName": it.get("trackName") or "",
            "artistName": it.get("artistName") or "",
            "albumName": it.get("albumName") or "",
            "duration": float(it.get("duration") or 0.0),
            "syncedLyrics": it.get("syncedLyrics") or "",
            "plainLyrics": it.get("plainLyrics") or "",
        })

    # Prefer entries with synced LRC lyrics first
    results.sort(key=lambda x: (0 if x["syncedLyrics"] else 1))
    return results


def auto_find_synced_lrc(title: str, duration: float = 0.0) -> Optional[str]:
    """Automatically find best synced LRC for a song title & duration, or None."""
    if not title or title.startswith("기존 곡 #"):
        return None
    query = clean_title_for_search(title)
    if not query:
        return None

    try:
        items = search_lrclib(query)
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
