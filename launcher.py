"""Silent desktop launcher for MR PROJECT.

Starts Flask (app.py) in the background without a console window if not already running,
waits for /api/health, and opens a standalone Chrome/Edge app window.
"""

import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
URL = "http://127.0.0.1:5000"
HEALTH_URL = f"{URL}/api/health"


def is_server_up() -> bool:
    try:
        with urllib.request.urlopen(HEALTH_URL, timeout=1.2) as r:
            return r.status == 200
    except Exception:
        return False


def start_server() -> None:
    python_exe = Path(sys.executable)
    if python_exe.name.lower() == "pythonw.exe":
        py = python_exe.with_name("python.exe")
        if py.exists():
            python_exe = py

    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    env = {**os.environ, "AUTO_SHUTDOWN": "1"}
    subprocess.Popen(
        [str(python_exe), str(BASE_DIR / "app.py")],
        cwd=str(BASE_DIR),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=flags,
    )

    for _ in range(30):
        if is_server_up():
            return
        time.sleep(0.5)


def find_app_browser() -> str | None:
    candidates = [
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return None


def main() -> None:
    if not is_server_up():
        start_server()

    browser = find_app_browser()
    if browser:
        subprocess.Popen([browser, f"--app={URL}", "--window-size=1360,860"])
    else:
        webbrowser.open(URL)


if __name__ == "__main__":
    main()
