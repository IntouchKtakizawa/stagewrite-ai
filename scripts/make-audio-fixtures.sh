#!/bin/sh
# Makes the short beat that import is tested with, in every format. It is synthesised, so nobody else has rights to it.
# Two bars at 120 BPM: a low hit (90 Hz) on each beat and a high one (2400 Hz) between them. Needs ffmpeg.
set -e
out="$(dirname "$0")/../tests/e2e/fixtures"
beat="0.8*cos(2*PI*90*mod(t,0.5))*exp(-18*mod(t,0.5))+0.25*sin(2*PI*2400*mod(t+0.25,0.5))*exp(-60*mod(t+0.25,0.5))"
make() { ffmpeg -hide_banner -loglevel error -y -bitexact -f lavfi -i "aevalsrc='$beat':s=44100:d=4" -ac 1 "$@"; }
make -c:a libmp3lame -b:a 64k "$out/beat.mp3"
make -c:a aac -b:a 64k "$out/beat.m4a"
make -c:a aac -b:a 64k -f adts "$out/beat.aac"
make -c:a flac -sample_fmt s16 "$out/beat.flac"
make -c:a libvorbis -q:a 2 "$out/beat.ogg"
make -c:a pcm_s16be -ar 22050 "$out/beat.aiff"
