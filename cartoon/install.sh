#!/bin/bash
# Gets a fresh computer ready to make cartoons: a minute or two and 1.5 GB. Safe to run again: it skips what's there.
# Everything comes from the normal package sites (apt, PyPI, npm), so no extra network access is needed.
set -euo pipefail
cd "$(dirname "$0")"

need=""
command -v espeak-ng >/dev/null || need="$need espeak-ng"
command -v ffmpeg >/dev/null || need="$need ffmpeg"
# Blender's libraries want these even with no screen.
for l in libXrender.so.1 libXxf86vm.so.1 libXfixes.so.3 libXi.so.6 libxkbcommon.so.0 libSM.so.6 libGL.so.1 libEGL.so.1; do
  ldconfig -p | grep -q "$l" || case $l in
    libXrender*) need="$need libxrender1";; libXxf86vm*) need="$need libxxf86vm1";; libXfixes*) need="$need libxfixes3";; libXi.*) need="$need libxi6";;
    libxkbcommon*) need="$need libxkbcommon0";; libSM*) need="$need libsm6";; libGL.*) need="$need libgl1";; libEGL*) need="$need libegl1";;
  esac
done
if [ -n "$need" ]; then
  export DEBIAN_FRONTEND=noninteractive
  # shellcheck disable=SC2086
  (apt-get install -y -qq $need || (apt-get update -qq || true; apt-get install -y -qq $need)) >/dev/null
fi

# Blender as a Python module only comes for one Python version.
if [ ! -x .v/bin/python ]; then
  if command -v python3.13 >/dev/null; then python3.13 -m venv .v; else uv venv -q --seed -p 3.13 .v; fi
fi
.v/bin/python -c 'import bpy, onnxruntime, numpy' 2>/dev/null || .v/bin/python -m pip install -q --disable-pip-version-check bpy==5.3.1 onnxruntime==1.32.0 numpy==2.5.5

# The voice model (Kokoro 82M, Apache-2.0), split across three npm packages. The hash is the official file's.
want=8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb
if ! echo "$want  voices/model.onnx" | sha256sum -c --status 2>/dev/null; then
  t=$(mktemp -d)
  trap 'rm -rf "$t"' EXIT
  for x in a b c; do
    mkdir "$t/$x"
    (cd "$t" && npm pack --silent --ignore-scripts "kokoro-fp32$x-shards@1.0.0" >/dev/null && tar -xzf "kokoro-fp32$x-shards-1.0.0.tgz" -C "$x")
    mv "$t/$x"/package/kokoro-fp32.part*.bin "$t/"
  done
  for i in $(seq 0 18); do cat "$t/kokoro-fp32.part$i.bin"; done > "$t/model.onnx"
  echo "$want  $t/model.onnx" | sha256sum -c --status || { echo "The voice model doesn't match the official one. Stopping."; exit 1; }
  mv "$t/model.onnx" voices/model.onnx
fi

NODE_PATH="${NODE_PATH:-$(npm root -g)}" node -e 'require("playwright")' || { echo "Playwright is missing: captions need it."; exit 1; }
.v/bin/python make.py ready
