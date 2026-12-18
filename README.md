# MR STUDIO — AI 음원 분리 기반 Flask 웹 노래방

로컬 음원 파일 또는 유튜브 링크를 입력하면 AI(Demucs v4)로 반주(MR)와 보컬을 분리하고, 실시간 키·템포 조절과 싱크 가사·음정 그래프를 제공하는 단일 Flask 웹 노래방 애플리케이션입니다.

## 주요 기능

- **AI 음원 분리 (Demucs v4 `htdemucs`)**
  - 프로세스 내 모델 싱글톤 캐싱으로 반복 요청 시 콜드 스타트 제거
  - `soundfile` 직접 입출력 및 FFmpeg 디코딩으로 안정적인 반주(`mr.wav`) / 원곡 보컬(`vocals.wav`) 분리
  - 파일 SHA-256 해시 및 유튜브 `video_id` 기반 중복 곡 **0초 즉시 로드**
- **독립적인 키(Key) & 템포(Tempo) 조절**
  - **키 조절 (`-12 ~ +12` 반음)**: 서버 측 FFmpeg 피치 시프트(병렬 MR/보컬 처리 + 디스크 캐시)로 재생 속도·가사 싱크 밀림 없이 음정만 변환 (`빠름` / `고음질(rubberband)` 선택 가능)
  - **템포 조절 (`70% ~ 130%`)**: 브라우저 네이티브 `preservesPitch`를 사용해 음정 변화 없이 속도만 독립 조절
- **가사 싱크 & 검색/편집**
  - **LRCLIB(`lrclib.net`) 온라인 싱크 가사 자동 매칭 및 검색 모달**
  - 매칭 결과가 없을 경우 `faster-whisper (small, int8)` 단어 단위 타임스탬프 자동 생성
  - `.lrc` 파일 불러오기, 싱크 오프셋(`-2.0s ~ +2.0s`), 인라인 가사 편집 지원
- **음정 그래프 & 실시간 마이크 (선택)**
  - 변경된 키(`+semitones`)가 자동 반영되는 Canvas 피치 롤
  - 마이크 활성화 시 자기상관 기반 실시간 음정 표시 및 정확도 측정
- **영구 보관함**
  - `data/songs/`에 곡별 메타데이터, 분리 트랙, 가사, 음정 데이터를 저장하여 재실행 후에도 바로 재생 가능

## 기술 스택

- **Backend**: Python 3.11, Flask, Demucs v4, FFmpeg, faster-whisper, librosa, yt-dlp, soundfile
- **Frontend**: Vanilla JS, HTML5 `<audio>` + Web Audio API (`AnalyserNode`), Canvas

## 실행 방법

1. **사전 요구사항**: Python 3.10+, FFmpeg (`PATH` 등록 필요)
2. **의존성 설치**:
   ```bash
   pip install -r requirements.txt
   ```
3. **실행**:
   ```bash
   python app.py
   ```
   또는 Windows에서 `start.bat` 실행 후 브라우저에서 `http://127.0.0.1:5000` 접속
