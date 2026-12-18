---
title: MR STUDIO
emoji: 🎵
colorFrom: blue
colorTo: gray
sdk: docker
app_port: 7860
---

# MR STUDIO — AI 음원 분리 기반 Flask 웹 노래방

로컬 음원 파일 또는 유튜브 링크를 입력하면 AI(Demucs v4)로 반주(MR)와 보컬을 분리하고, 실시간 키·템포 조절과 싱크 가사를 제공하는 단일 Flask 웹 노래방 애플리케이션입니다.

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
- **영구 보관함**
  - `data/songs/`에 곡별 메타데이터, 분리 트랙, 가사 데이터를 저장하여 재실행 후에도 바로 재생 가능

## 기술 스택

- **Backend**: Python 3.11, Flask, Demucs v4, FFmpeg, faster-whisper, yt-dlp, soundfile
- **Frontend**: Vanilla JS, HTML5 `<audio>`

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

## Docker / 클라우드 배포 (Hugging Face Spaces 등)

- 프로젝트 루트에 `Dockerfile`이 포함되어 있어 Docker 기반 호스팅(예: Hugging Face Spaces 무료 16GB RAM)에 그대로 배포할 수 있습니다.
- 컨테이너 실행 시 기본 포트는 `7860`(`PORT` 환경변수로 자동 조정)이며, Gunicorn 1워커 + 8스레드로 동작합니다.
- 로컬 Docker 빌드/실행 예시:
  ```bash
  docker build -t mr-studio .
  docker run -p 7860:7860 mr-studio
  ```
