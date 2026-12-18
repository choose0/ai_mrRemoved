"""Optimized YouTube audio downloader using yt-dlp without redundant MP3 transcoding."""

from pathlib import Path
import yt_dlp


def probe_youtube(url: str) -> dict:
    """Fetch video metadata (id, title, duration) without downloading."""
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)
    return {
        "video_id": info.get("id", ""),
        "title": info.get("title") or "YouTube 곡",
        "duration": float(info.get("duration") or 0.0),
    }


def download_youtube(
    url: str,
    output_dir: Path,
    file_id: str,
    progress_cb=None,
) -> tuple[Path, str, str, float]:
    """Download best audio stream directly (no mp3 re-encode) and return (path, title, video_id, duration)."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(output_dir / f"{file_id}.%(ext)s")

    last_pct = [-1]

    def _hook(d):
        if not progress_cb:
            return
        if d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes") or 0
            if total > 0:
                pct = 10 + int((downloaded / total) * 22)  # 10% ~ 32%
                if pct != last_pct[0]:
                    last_pct[0] = pct
                    progress_cb(pct)

    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": output_template,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "progress_hooks": [_hook],
    }

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)
        downloaded = Path(ydl.prepare_filename(info))

    if not downloaded.exists():
        matches = list(output_dir.glob(f"{file_id}.*"))
        if not matches:
            raise FileNotFoundError("유튜브 오디오 다운로드 파일을 찾을 수 없습니다.")
        downloaded = matches[0]

    return (
        downloaded,
        info.get("title") or "YouTube 곡",
        info.get("id", ""),
        float(info.get("duration") or 0.0),
    )
