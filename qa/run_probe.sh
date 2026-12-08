#!/usr/bin/env bash
#
# TerraCraft 10-round chunk-streaming / save-reload / memory probe runner.
#
# Usage:
#   bash qa/run_probe.sh all      # 10 in-process rounds (default)
#   bash qa/run_probe.sh parent   # 10 fresh worker processes (multi-launch)
#   bash qa/run_probe.sh worker --round 1 --workdir qa/.probe-home --out qa/results/worker-r01.json
#
# The runner prefers an existing virtualenv that already has pyglet, then
# creates qa/.venv and installs the pinned dependency if needed.
set -euo pipefail

QA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$QA_DIR/.." && pwd)"
RESULTS_DIR="$QA_DIR/results"
mkdir -p "$RESULTS_DIR"

MODE="${1:-all}"
shift || true

find_python() {
  if [ -n "${PYTHON:-}" ] && "$PYTHON" -c "import pyglet" 2>/dev/null; then
    echo "$PYTHON"; return 0
  fi
  local candidates=(
    "$QA_DIR/.venv/Scripts/python.exe"
    "$QA_DIR/.venv/bin/python"
    "$REPO_DIR/../run/venv/Scripts/python.exe"
    "$REPO_DIR/../run/venv/bin/python"
    "python"
    "python3"
    "py"
  )
  for cand in "${candidates[@]}"; do
    if command -v "$cand" >/dev/null 2>&1 || [ -x "$cand" ]; then
      if "$cand" -c "import pyglet" >/dev/null 2>&1; then
        echo "$cand"; return 0
      fi
    fi
  done
  return 1
}

PY="$(find_python || true)"
if [ -z "$PY" ]; then
  echo "[run_probe] no Python with pyglet found; creating $QA_DIR/.venv"
  if command -v python >/dev/null 2>&1; then BASE_PY=python
  elif command -v python3 >/dev/null 2>&1; then BASE_PY=python3
  else echo "[run_probe] ERROR: no Python interpreter available"; exit 3; fi
  "$BASE_PY" -m venv "$QA_DIR/.venv"
  if [ -x "$QA_DIR/.venv/Scripts/python.exe" ]; then PY="$QA_DIR/.venv/Scripts/python.exe"
  else PY="$QA_DIR/.venv/bin/python"; fi
  "$PY" -m pip install --upgrade pip
  "$PY" -m pip install "pyglet==2.1.19"
fi

echo "[run_probe] using Python: $PY"
"$PY" --version
export PYTHONIOENCODING=utf-8
export PYTHONUNBUFFERED=1

LOG="$RESULTS_DIR/console-${MODE}.log"
echo "[run_probe] mode=$MODE log=$LOG"
set +e
"$PY" "$QA_DIR/roundtrip_probe.py" "$MODE" "$@" 2>&1 | tee "$LOG"
RC=${PIPESTATUS[0]}
set -e
echo "[run_probe] probe exit code: $RC"
exit "$RC"
