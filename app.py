"""Unified Flask AI Karaoke application."""

import hashlib
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from flask import Flask, jsonify, render_template, request, send_file

from services import downloader, key_detector, lyrics_search, pitch_shifter, separator, store, transcriber

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_TMP_DIR = BASE_DIR / "data" / "tmp_uploads"
UPLOAD_TMP_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTS = {".mp3", ".wav", ".flac", ".ogg", ".m4a", ".webm", ".aac"}
LRC_TIME_RE = re.compile(r"\[(\d{2}):(\d{2})\.(\d{2,3})\]")

app = Flask(__name__, template_folder="templates", static_folder="static")
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024  # 200 MB
app.config["TEMPLATES_AUTO_RELOAD"] = True
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

_sep_executor = ThreadPoolExecutor(max_workers=1)
_aux_executor = ThreadPoolExecutor(max_workers=2)
_active_aux: set[str] = set()
_active_aux_lock = threading.Lock()

_hb_lock = threading.Lock()
_server_start_ts = time.monotonic()
_last_heartbeat = _server_start_ts
_ever_connected = False


def parse_lrc_text(text: str) -> list[dict]:
    """Parse LRC formatted text into timestamped lyric lines."""
    entries = []
    for raw_line in text.splitlines():
        matches = list(LRC_TIME_RE.finditer(raw_line))
        if not matches:
            continue
        body = LRC_TIME_RE.sub("", raw_line).strip()
        if not body:
            continue
        for m in matches:
            ms_str = m.group(3).ljust(3, "0")[:3]
            start = int(m.group(1)) * 60 + int(m.group(2)) + int(ms_str) / 1000.0
            entries.append({"start": round(start, 2), "text": body, "words": []})

    entries.sort(key=lambda e: e["start"])
    for i, item in enumerate(entries):
        item["end"] = entries[i + 1]["start"] if i < len(entries) - 1 else round(item["start"] + 5.0, 2)
    return entries


def _run_lyrics_job(
    song_id: str,
    vocals_path: Path,
    language: str = None,
    skip_lrclib: bool = False,
) -> None:
    try:
        store.update_song(song_id, lyrics_status="processing", lyrics_progress=0)
        if not skip_lrclib:
            meta = store.get_song(song_id) or {}
            lrc_text = lyrics_search.auto_find_synced_lrc(
                meta.get("title", ""),
                float(meta.get("duration") or 0.0),
                artist=meta.get("artist", ""),
                track_name=meta.get("track_name", ""),
            )
            if lrc_text:
                parsed = parse_lrc_text(lrc_text)
                if parsed:
                    store.save_lyrics(song_id, parsed)
                    store.update_song(song_id, lyrics_status="done", lyrics_progress=100)
                    return

        lyrics = transcriber.transcribe(
            str(vocals_path),
            language=language,
            progress_cb=lambda p: store.update_song(song_id, lyrics_progress=p),
        )
        store.save_lyrics(song_id, lyrics)
        store.update_song(song_id, lyrics_status="done", lyrics_progress=100)
    except Exception:
        store.update_song(song_id, lyrics_status="error")


def _schedule_aux_analysis(song_id: str) -> None:
    """Run lyrics extraction in background if pending."""
    meta = store.get_song(song_id)
    if not meta or meta.get("status") != "ready":
        return

    _, vocals_path = store.get_stem_paths(song_id)
    if not vocals_path.exists():
        return

    with _active_aux_lock:
        if song_id in _active_aux:
            return
        if meta.get("lyrics_status") != "pending":
            return
        _active_aux.add(song_id)

    def _run():
        try:
            _aux_executor.submit(_run_lyrics_job, song_id, vocals_path).result()
        finally:
            with _active_aux_lock:
                _active_aux.discard(song_id)

    threading.Thread(target=_run, daemon=True).start()


def _run_file_pipeline(song_id: str, input_path: Path) -> None:
    try:
        store.update_song(song_id, status="separating", progress=35, stage_label="보컬과 반주(MR)를 분리하는 중...")
        sdir = store.song_dir(song_id)
        mr_path, _, duration = separator.separate(
            input_path,
            sdir,
            progress_cb=lambda p: store.update_song(song_id, progress=p),
        )
        orig_key = key_detector.detect_key(mr_path)
        store.update_song(
            song_id,
            status="ready",
            progress=100,
            stage_label="준비 완료",
            duration=round(duration, 2),
            original_key=orig_key,
        )
        if input_path.exists():
            try:
                input_path.unlink()
            except OSError:
                pass
        _schedule_aux_analysis(song_id)
    except Exception as e:
        store.update_song(song_id, status="error", error=str(e), stage_label="처리 실패")


def _run_youtube_pipeline(song_id: str, url: str) -> None:
    downloaded = None
    try:
        store.update_song(song_id, status="downloading", progress=10, stage_label="유튜브 오디오 다운로드 중...")
        downloaded, title, _, duration = downloader.download_youtube(
            url,
            UPLOAD_TMP_DIR,
            song_id,
            progress_cb=lambda p: store.update_song(song_id, progress=p),
        )
        store.update_song(
            song_id,
            title=title,
            duration=round(duration, 2),
            status="separating",
            progress=35,
            stage_label="보컬과 반주(MR)를 분리하는 중...",
        )
        sdir = store.song_dir(song_id)
        mr_path, _, sep_duration = separator.separate(
            downloaded,
            sdir,
            progress_cb=lambda p: store.update_song(song_id, progress=p),
        )
        orig_key = key_detector.detect_key(mr_path)
        store.update_song(
            song_id,
            status="ready",
            progress=100,
            stage_label="준비 완료",
            duration=round(sep_duration or duration, 2),
            original_key=orig_key,
        )
        _schedule_aux_analysis(song_id)
    except Exception as e:
        store.update_song(song_id, status="error", error=str(e), stage_label="처리 실패")
    finally:
        if downloaded and downloaded.exists():
            try:
                downloaded.unlink()
            except OSError:
                pass


# Import existing separated tracks & recover any jobs interrupted by server shutdown
store.import_legacy_songs()
store.recover_interrupted_jobs(UPLOAD_TMP_DIR)


def _enrich_song(meta: dict) -> dict:
    item = dict(meta)
    item["can_retry"] = store.get_retry_info(item)[0] if item.get("status") == "error" else False
    return item


@app.route("/api/health", methods=["GET"])
def api_health():
    return jsonify({"ok": True})


@app.route("/api/heartbeat", methods=["POST"])
def api_heartbeat():
    global _last_heartbeat, _ever_connected
    with _hb_lock:
        _last_heartbeat = time.monotonic()
        _ever_connected = True
    return jsonify({"ok": True})


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/songs", methods=["GET"])
def api_list_songs():
    return jsonify({"songs": [_enrich_song(s) for s in store.list_songs()]})


@app.route("/api/songs/upload", methods=["POST"])
def api_upload_song():
    audio = request.files.get("file")
    if not audio or not audio.filename:
        return jsonify({"error": "오디오 파일이 필요합니다."}), 400

    ext = Path(audio.filename).suffix.lower()
    if ext not in ALLOWED_EXTS:
        return jsonify({"error": f"지원하지 않는 형식입니다: {ext}"}), 400

    raw_bytes = audio.read()
    digest = hashlib.sha256(raw_bytes).hexdigest()
    source_key = f"sha256:{digest}"

    lrc_file = request.files.get("lrc")
    lrc_entries = None
    if lrc_file and lrc_file.filename:
        try:
            lrc_text = lrc_file.read().decode("utf-8", errors="replace")
            parsed = parse_lrc_text(lrc_text)
            if parsed:
                lrc_entries = parsed
        except Exception:
            pass

    existing = store.find_by_source_key(source_key)
    if existing:
        if lrc_entries is not None:
            store.save_lyrics(existing["id"], lrc_entries)
            store.update_song(existing["id"], lyrics_status="done")
        return jsonify({"song": store.get_song(existing["id"]), "cached": True})

    meta = store.create_song(
        title=Path(audio.filename).stem,
        source_type="file",
        source_key=source_key,
        status="separating",
        stage_label="대기 중...",
    )
    song_id = meta["id"]

    src_path = store.song_dir(song_id) / f"source{ext}"
    src_path.write_bytes(raw_bytes)

    tags = lyrics_search.probe_audio_tags(src_path)
    if tags["artist"] and tags["title"]:
        display_title = f"{tags['artist']} - {tags['title']}"
    elif tags["title"]:
        display_title = tags["title"]
    else:
        display_title = Path(audio.filename).stem

    store.update_song(
        song_id,
        title=display_title,
        artist=tags["artist"],
        track_name=tags["title"],
        duration=round(tags["duration"], 2) if tags["duration"] > 0 else 0.0,
    )

    if lrc_entries is not None:
        store.save_lyrics(song_id, lrc_entries)
        store.update_song(song_id, lyrics_status="done")

    _sep_executor.submit(_run_file_pipeline, song_id, src_path)

    return jsonify({"song": _enrich_song(store.get_song(song_id)), "cached": False})


@app.route("/api/songs/youtube", methods=["POST"])
def api_youtube_song():
    data = request.get_json(silent=True) or {}
    url = (data.get("url") or "").strip()
    if not url or ("youtube.com" not in url and "youtu.be" not in url):
        return jsonify({"error": "유효한 유튜브 URL이 아닙니다."}), 400

    try:
        info = downloader.probe_youtube(url)
    except Exception as e:
        return jsonify({"error": f"유튜브 정보를 가져올 수 없습니다: {e}"}), 400

    video_id = info.get("video_id")
    source_key = f"yt:{video_id}" if video_id else f"yturl:{url}"
    existing = store.find_by_source_key(source_key)
    if existing:
        return jsonify({"song": existing, "cached": True})

    meta = store.create_song(
        title=info.get("title") or "YouTube 곡",
        source_type="youtube",
        source_key=source_key,
        status="downloading",
        stage_label="다운로드 대기 중...",
        duration=info.get("duration") or 0.0,
    )
    store.update_song(meta["id"], source_url=url)
    _sep_executor.submit(_run_youtube_pipeline, meta["id"], url)
    return jsonify({"song": _enrich_song(store.get_song(meta["id"])), "cached": False})


@app.route("/api/songs/<song_id>", methods=["GET"])
def api_get_song(song_id: str):
    meta = store.get_song(song_id)
    if not meta:
        return jsonify({"error": "곡을 찾을 수 없습니다."}), 404
    if meta.get("status") == "ready":
        if not meta.get("original_key"):
            mr_path, _ = store.get_stem_paths(song_id)
            if mr_path.exists():
                orig_key = key_detector.detect_key(mr_path)
                if orig_key:
                    meta = store.update_song(song_id, original_key=orig_key)
        if meta.get("lyrics_status") == "pending":
            _schedule_aux_analysis(song_id)
            meta = store.get_song(song_id)
    return jsonify({"song": _enrich_song(meta)})


@app.route("/api/songs/<song_id>/retry", methods=["POST"])
def api_retry_song(song_id: str):
    meta = store.get_song(song_id)
    if not meta:
        return jsonify({"error": "곡을 찾을 수 없습니다."}), 404
    if meta.get("status") != "error":
        return jsonify({"error": "오류 상태의 곡만 재시도할 수 있습니다."}), 400

    can_retry, yt_url, src_path = store.get_retry_info(meta)
    if not can_retry:
        return jsonify({"error": "원본 정보가 없어 재시도할 수 없습니다. 삭제 후 다시 추가해주세요."}), 400

    if yt_url:
        store.update_song(
            song_id,
            status="downloading",
            progress=5,
            stage_label="재시도 준비 중...",
            error=None,
        )
        _sep_executor.submit(_run_youtube_pipeline, song_id, yt_url)
    elif src_path:
        store.update_song(
            song_id,
            status="separating",
            progress=10,
            stage_label="재시도 준비 중...",
            error=None,
        )
        _sep_executor.submit(_run_file_pipeline, song_id, src_path)

    return jsonify({"song": _enrich_song(store.get_song(song_id))})


@app.route("/api/songs/<song_id>", methods=["PATCH"])
def api_update_song(song_id: str):
    meta = store.get_song(song_id)
    if not meta:
        return jsonify({"error": "곡을 찾을 수 없습니다."}), 404
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    if not title:
        return jsonify({"error": "유효한 제목이 필요합니다."}), 400
    updated = store.update_song(song_id, title=title)
    return jsonify({"song": updated})


@app.route("/api/songs/<song_id>", methods=["DELETE"])
def api_delete_song(song_id: str):
    if not store.delete_song(song_id):
        return jsonify({"error": "곡을 찾을 수 없습니다."}), 404
    return jsonify({"ok": True})


@app.route("/api/songs/<song_id>/audio/<stem>", methods=["GET"])
def api_get_audio(song_id: str, stem: str):
    if stem not in {"mr", "vocals"}:
        return jsonify({"error": "잘못된 트랙입니다."}), 400

    meta = store.get_song(song_id)
    if not meta or meta.get("status") != "ready":
        return jsonify({"error": "오디오가 아직 준비되지 않았습니다."}), 404

    semitones = max(-12, min(12, request.args.get("semitones", default=0, type=int)))
    tempo = max(0.7, min(1.3, round(request.args.get("tempo", default=1.0, type=float), 2)))
    quality = "hq" if request.args.get("quality", default="fast") == "hq" else "fast"

    mr_path, vocals_path = store.get_stem_paths(song_id)
    if semitones == 0 and int(round(tempo * 100)) == 100:
        target = mr_path if stem == "mr" else vocals_path
    else:
        shifted_mr, shifted_voc = pitch_shifter.get_shifted_stems(
            store.song_dir(song_id), mr_path, vocals_path, semitones, quality, tempo
        )
        target = shifted_mr if stem == "mr" else shifted_voc

    if not target.exists():
        return jsonify({"error": "오디오 파일이 없습니다."}), 404

    return send_file(target, mimetype="audio/wav", conditional=True)


@app.route("/api/songs/<song_id>/pitch-shift", methods=["POST"])
def api_pitch_shift(song_id: str):
    meta = store.get_song(song_id)
    if not meta or meta.get("status") != "ready":
        return jsonify({"error": "곡이 아직 준비되지 않았습니다."}), 404

    data = request.get_json(silent=True) or {}
    semitones = max(-12, min(12, int(data.get("semitones", 0))))
    tempo = max(0.7, min(1.3, round(float(data.get("tempo", 1.0)), 2)))
    quality = "hq" if data.get("quality") == "hq" else "fast"

    mr_path, vocals_path = store.get_stem_paths(song_id)
    pitch_shifter.get_shifted_stems(
        store.song_dir(song_id), mr_path, vocals_path, semitones, quality, tempo
    )

    return jsonify({
        "semitones": semitones,
        "tempo": tempo,
        "quality": quality,
        "mr_url": f"/api/songs/{song_id}/audio/mr?semitones={semitones}&tempo={tempo}&quality={quality}",
        "vocals_url": f"/api/songs/{song_id}/audio/vocals?semitones={semitones}&tempo={tempo}&quality={quality}",
    })


@app.route("/api/songs/<song_id>/lyrics", methods=["GET"])
def api_get_lyrics(song_id: str):
    meta = store.get_song(song_id)
    if not meta:
        return jsonify({"error": "곡을 찾을 수 없습니다."}), 404
    return jsonify({
        "status": meta.get("lyrics_status", "pending"),
        "progress": meta.get("lyrics_progress", 0),
        "lyrics": store.load_lyrics(song_id),
    })


@app.route("/api/songs/<song_id>/lyrics", methods=["PUT"])
def api_update_lyrics(song_id: str):
    meta = store.get_song(song_id)
    if not meta:
        return jsonify({"error": "곡을 찾을 수 없습니다."}), 404

    data = request.get_json(silent=True) or {}
    if "lrc_text" in data:
        lyrics = parse_lrc_text(data["lrc_text"] or "")
    elif isinstance(data.get("lyrics"), list):
        lyrics = data["lyrics"]
    else:
        return jsonify({"error": "유효한 가사 데이터가 아닙니다."}), 400

    store.save_lyrics(song_id, lyrics)
    store.update_song(song_id, lyrics_status="done")
    return jsonify({"status": "done", "lyrics": lyrics})


@app.route("/api/lyrics/search", methods=["GET"])
def api_search_lyrics():
    q = (request.args.get("q") or "").strip()
    artist = (request.args.get("artist") or "").strip()
    track = (request.args.get("track") or "").strip()
    if not (q or artist or track):
        return jsonify({"results": []})
    try:
        results = lyrics_search.search_lrclib(query=q, artist=artist, track=track)
        return jsonify({"results": results})
    except Exception as e:
        return jsonify({"error": f"가사 검색 실패: {e}"}), 502


@app.route("/api/songs/<song_id>/retranscribe", methods=["POST"])
def api_retranscribe_lyrics(song_id: str):
    meta = store.get_song(song_id)
    if not meta or meta.get("status") != "ready":
        return jsonify({"error": "곡이 아직 준비되지 않았습니다."}), 404
    _, vocals_path = store.get_stem_paths(song_id)
    if not vocals_path.exists():
        return jsonify({"error": "보컬 트랙이 없습니다."}), 404

    data = request.get_json(silent=True) or {}
    language = data.get("language") or None
    store.update_song(song_id, lyrics_status="processing", lyrics_progress=0)
    _aux_executor.submit(_run_lyrics_job, song_id, vocals_path, language, True)
    return jsonify({"status": "processing", "progress": 0})



def _start_auto_shutdown_watchdog() -> None:
    """Exit the background server once the desktop app window closes and stops pinging."""
    def _watch():
        while True:
            time.sleep(3.0)
            now = time.monotonic()
            with _hb_lock:
                connected = _ever_connected
                idle_sec = now - _last_heartbeat
                boot_sec = now - _server_start_ts

            if connected and idle_sec > 18.0:
                busy = any(s.get("status") in ("downloading", "separating") for s in store.list_songs())
                if not busy:
                    os._exit(0)
            elif not connected and boot_sec > 60.0:
                os._exit(0)

    threading.Thread(target=_watch, daemon=True).start()


if __name__ == "__main__":
    os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
    if os.environ.get("AUTO_SHUTDOWN") == "1":
        _start_auto_shutdown_watchdog()
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    app.run(host=host, port=port, debug=False, threaded=True)
