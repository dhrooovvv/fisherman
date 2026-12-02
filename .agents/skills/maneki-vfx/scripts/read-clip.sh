#!/bin/sh
usage="usage: read-clip.sh <clip> [--out <report.json>] [--strip <strip.png>] [--crop x,y,w,h] [--hit <seconds>] [--shot <n>] [--start <s>] [--duration <s>] [--project <dir>]
  default --out: <project>/.maneki-vfx/clips/<clip name>.clip.json; default --strip: the same name, .strip.png
  ffmpeg and ffprobe come from FFMPEG_BIN / FFPROBE_BIN, else PATH."
about="Reads a reference clip's timing: the effect's window, its holds and frame_step, flash and inverted frames,
the hit, the peak and the dominant motion, as a JSON report, plus a strip PNG of the effect's frames, each
marked (hit, flash, inverted, new drawing, held). It runs headless and needs ffmpeg and ffprobe.
It prints a summary, WARNING lines (a camera pan, a busy background, an unsolved hit, several shots), the
MVFX_CLIP line, then the strip's path and, last, the report's absolute path.
Exit: 0 read, 1 the clip could not be read as asked (no shot where the effect enters and leaves), 2 could not run."
. "$(dirname "$0")/lib.sh"

project=""
clip=""
out=""
strip=""
n=$#
while [ $n -gt 0 ]; do
	a=$1; shift; n=$((n - 1))
	case $a in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project | --out | --strip | --crop | --hit | --shot | --start | --duration)
			[ $n -gt 0 ] || mvfx_die "read-clip.sh: $a needs a value
$usage"
			v=$1; shift; n=$((n - 1))
			case $a in
				--project) project=$v ;;
				--out) out=$(mvfx_abs "$v") ;;
				--strip) strip=$(mvfx_abs "$v") ;;
				*) set -- "$@" "$a" "$v" ;;
			esac ;;
		-*) mvfx_die "read-clip.sh: unknown option $a
$usage" ;;
		*)
			[ -z "$clip" ] || mvfx_die "read-clip.sh: one clip at a time
$usage"
			clip=$(mvfx_abs "$a") ;;
	esac
done
[ -n "$clip" ] || mvfx_die "read-clip.sh: no clip given
$usage"
[ -f "$clip" ] || mvfx_die "read-clip.sh: no such clip: $clip"

ffmpeg=${FFMPEG_BIN:-$(command -v ffmpeg 2>/dev/null)}
ffprobe=${FFPROBE_BIN:-$(command -v ffprobe 2>/dev/null)}
if [ -z "$ffmpeg" ] || [ -z "$ffprobe" ]; then
	mvfx_die "read-clip.sh: reading a clip needs ffmpeg and ffprobe, and $( [ -z "$ffmpeg" ] && echo ffmpeg || echo ffprobe ) was not found. Install ffmpeg (https://ffmpeg.org/download.html; on macOS: brew install ffmpeg), then put it on PATH or set FFMPEG_BIN and FFPROBE_BIN."
fi

mvfx_godot
mvfx_project "$project" "$clip"
mvfx_addon
[ -f "$PROJECT/addons/maneki_vfx/tools/read_clip.gd" ] || mvfx_die "read-clip.sh: this addon version has no tools/read_clip.gd"

name=$(basename "$clip")
name=${name%.*}
if [ -z "$out" ] || [ -z "$strip" ]; then
	mvfx_outdir clips
	[ -n "$out" ] || out="$PROJECT/.maneki-vfx/clips/$name.clip.json"
	[ -n "$strip" ] || strip="$PROJECT/.maneki-vfx/clips/$name.strip.png"
fi
mkdir -p "$(dirname "$out")" "$(dirname "$strip")" || mvfx_die "read-clip.sh: cannot create the output folders"
rm -f "$out" "$strip"

log=$(mktemp "${TMPDIR:-/tmp}/mvfx-clip.XXXXXX") || mvfx_die "read-clip.sh: cannot make a temp file"
trap 'rm -f "$log"' EXIT
mvfx_run "$log" "$GODOT" --headless --path "$PROJECT" --script res://addons/maneki_vfx/tools/read_clip.gd -- \
	--clip "$clip" --out "$out" --strip "$strip" --ffmpeg "$ffmpeg" --ffprobe "$ffprobe" "$@"
if [ $code -eq 124 ]; then
	echo "read-clip.sh: stopped Godot after ${MVFX_TIMEOUT:-300} s (set MVFX_TIMEOUT to wait longer; a long clip reads faster with --start and --duration)." >&2
fi
report=$(grep '^MVFX_CLIP ' "$log" | tail -n 1)
if [ -z "$report" ]; then
	mvfx_quiet <"$log" | tail -n 30 >&2
	echo "read-clip.sh: the reader did not finish (Godot exit $code); the lines above are Godot's." >&2
	exit 2
fi
grep -v -E '^MVFX_CLIP |^wrote ' "$log" | mvfx_quiet | grep -v -E '^(ERROR|WARNING): .*(leaked|still in use|RID allocations)'
printf '%s\n' "$report"
case $code in
	0) ;;
	1) echo "read-clip.sh: the clip could not be read as asked; see the ERROR lines above." >&2; exit 1 ;;
	*) echo "read-clip.sh: could not read the clip; see the ERROR lines above." >&2; exit 2 ;;
esac
[ -s "$strip" ] && mvfx_real "$strip"
mvfx_real "$out"
