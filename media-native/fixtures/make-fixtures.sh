#!/usr/bin/env bash
# Writes the clip fixtures in this directory with the local ffmpeg (9.0 on
# the workstation): a few seconds at 96x54 so each stays a few KB. The
# Rust tests (media-native/core/tests) and the unit tests
# (tests/unit/server/media) read them; trailing garbage is appended in the
# tests themselves.
#
#   bash media-native/fixtures/make-fixtures.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }

picture="testsrc2=size=96x54:rate=10"
tone="sine=frequency=440:sample_rate=48000"

# Accepted: what the browser encoder makes, and its fallback.
ff -f lavfi -i "${picture}:duration=3" -f lavfi -i "${tone}:duration=3" \
  -c:v libvpx-vp9 -crf 55 -b:v 0 -g 10 -threads 1 -row-mt 0 -c:a libopus -b:a 8k -ac 1 \
  vp9-opus.webm
ff -f lavfi -i "${picture}:duration=3" \
  -c:v libvpx-vp9 -crf 55 -b:v 0 -g 10 -threads 1 -row-mt 0 vp9-silent.webm
ff -f lavfi -i "${picture}:duration=3" -f lavfi -i "${tone}:duration=3" \
  -c:v libx264 -profile:v high -preset veryfast -crf 40 -g 10 -bf 2 -pix_fmt yuv420p \
  -c:a aac -b:a 16k -ac 1 -movflags +faststart h264-aac.mp4
# A phone records its place: the location (and the device) ride along in
# udta, which the sanitized copy must not keep.
ff -f lavfi -i "${picture}:duration=3" -f lavfi -i "${tone}:duration=3" \
  -c:v libx264 -profile:v high -preset veryfast -crf 40 -g 10 -pix_fmt yuv420p \
  -c:a aac -b:a 16k -ac 1 -metadata location="+37.7749-122.4194/" \
  -metadata make="PhoneMaker" -metadata model="Phone 15" -metadata title="Private title" \
  -movflags +faststart h264-gps.mp4
# Held sideways: a 90 degree display matrix in tkhd.
ff -display_rotation 90 -i h264-aac.mp4 -c copy -movflags +faststart h264-rotated.mp4
# One track starting after the other: an empty edit in front of it (the
# audio's, 100 ms less the AAC priming, as Mediabunny writes when audio
# starts late; the video's, 200 ms).
ff -f lavfi -i "${picture}:duration=3" -itsoffset 0.1 -f lavfi -i "${tone}:duration=2.9" \
  -c:v libx264 -profile:v high -preset veryfast -crf 40 -g 10 -bf 2 -pix_fmt yuv420p \
  -c:a aac -b:a 16k -ac 1 -movflags +faststart h264-late-audio.mp4
ff -itsoffset 0.2 -f lavfi -i "${picture}:duration=2.8" -f lavfi -i "${tone}:duration=3" \
  -c:v libx264 -profile:v high -preset veryfast -crf 40 -g 10 -bf 2 -pix_fmt yuv420p \
  -c:a aac -b:a 16k -ac 1 -movflags +faststart h264-late-video.mp4

# Refused.
ff -f lavfi -i "${picture}:duration=3" -f lavfi -i "testsrc=size=96x54:rate=10:duration=3" \
  -map 0 -map 1 -c:v libvpx-vp9 -crf 55 -b:v 0 -g 10 -threads 1 two-video.webm
ff -f lavfi -i "${picture}:duration=3" \
  -c:v libx265 -preset ultrafast -x265-params log-level=none:keyint=10 -crf 45 -pix_fmt yuv420p \
  -tag:v hvc1 hevc.mp4
ff -f lavfi -i "${picture}:duration=3" -c:v libaom-av1 -cpu-used 8 -crf 60 -g 10 av1.webm
ff -f lavfi -i "${picture}:duration=3" -c:v libvpx-vp9 -profile:v 2 -pix_fmt yuv420p10le \
  -crf 55 -b:v 0 -g 10 vp9-10bit.webm
ff -f lavfi -i "testsrc2=size=16x16:rate=1:duration=70" \
  -c:v libvpx-vp9 -crf 60 -b:v 0 -g 2 -threads 1 long-70s.webm
ff -f lavfi -i "testsrc2=size=16x16:rate=2:duration=12" \
  -c:v libvpx-vp9 -crf 60 -b:v 0 -g 10 -keyint_min 10 -threads 1 keyframes-5s.webm

ls -l ./*.webm ./*.mp4
