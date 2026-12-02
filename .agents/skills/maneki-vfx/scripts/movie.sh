#!/bin/sh
usage="usage: movie.sh <spec.vfx.json> [--out <file.avi|file.png>] [--style <name|file.json>] [--manifest <assets.json>] [--project <dir>]
  default --out: <project>/.maneki-vfx/movies/<spec name>.avi. The frame size is the project's window size."
about="Records an effect playing once (a looping one: two loops) with Godot's movie writer at a fixed 60 fps.
.avi output is an MJPEG clip; .png output is a numbered sequence (<name>00000000.png, ...). It validates first.
It opens a Godot window, like render.sh: it needs a display and a GPU, and cannot run inside a sandbox that
blocks windows (MVFX_START_TIMEOUT, default 20 s, stops it when no window opens). It ends with the output's
absolute path on its own line.
Exit: 0 written, 1 the spec has errors or nothing was written, 2 could not run (no Godot, no window)."
. "$(dirname "$0")/lib.sh"

project=""
spec=""
out=""
style=""
manifest=""
while [ $# -gt 0 ]; do
	case $1 in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project | --out | --style | --manifest)
			[ $# -ge 2 ] || mvfx_die "movie.sh: $1 needs a value
$usage"
			case $1 in
				--project) project=$2 ;;
				--out) out=$(mvfx_abs "$2") ;;
				--manifest) manifest=$(mvfx_abs "$2") ;;
				--style) style=$2; case $2 in *.json) style=$(mvfx_abs "$2") ;; esac ;;
			esac
			shift ;;
		-*) mvfx_die "movie.sh: unknown option $1
$usage" ;;
		*)
			[ -z "$spec" ] || mvfx_die "movie.sh: one spec at a time
$usage"
			spec=$(mvfx_abs "$1") ;;
	esac
	shift
done
[ -n "$spec" ] || mvfx_die "movie.sh: no spec given
$usage"

mvfx_godot
mvfx_project "$project" "$spec"
mvfx_addon

log=$(mktemp "${TMPDIR:-/tmp}/mvfx-movie.XXXXXX") || mvfx_die "movie.sh: cannot make a temp file"
trap 'rm -f "$log"' EXIT
"$MVFX_SCRIPTS/validate.sh" "$spec" --project "$PROJECT" ${style:+--style "$style"} ${manifest:+--manifest "$manifest"} >"$log"
vcode=$?
grep -v '^MVFX_REPORT ' "$log"
if [ $vcode -ne 0 ]; then
	echo "movie.sh: not recorded; fix the errors above first." >&2
	[ $vcode -eq 1 ] && exit 1
	exit 2
fi

if [ -z "$out" ]; then
	mvfx_outdir movies
	out="$PROJECT/.maneki-vfx/movies/$(mvfx_name "$spec").avi"
fi
case $out in
	*.avi | *.png) ;;
	*) mvfx_die "movie.sh: --out must end in .avi or .png" ;;
esac
mkdir -p "$(dirname "$out")" || mvfx_die "movie.sh: cannot create $(dirname "$out")"
first=$out
case $out in *.png) first="${out%.png}00000000.png" ;; esac
rm -f "$out" "$first" "${out%.png}"[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9].png

set -- --path "$PROJECT" --write-movie "$out" --fixed-fps 60
set -- "$@" res://addons/maneki_vfx/tools/render.tscn -- --spec "$spec"
if [ -n "$style" ]; then set -- "$@" --style "$style"; fi
if [ -n "$manifest" ]; then set -- "$@" --manifest "$manifest"; fi
mvfx_run_window "$log" "$GODOT" "$@"
if [ $code -eq 125 ]; then
	mvfx_quiet <"$log" | tail -n 8 >&2
	mvfx_no_window movie.sh
	exit 2
fi
if [ $code -eq 124 ]; then
	echo "movie.sh: stopped Godot after ${MVFX_TIMEOUT:-300} s (set MVFX_TIMEOUT to wait longer). It records a window: it needs a display and a GPU." >&2
fi
awk '/^(ERROR|WARNING): /{b = b $0 "\n"; next} /^MVFX_REPORT /{printf "%s", b; print; exit} {b = ""}' "$log"
case $(grep '^MVFX_REPORT ' "$log" | tail -n 1) in
	*'"ok":true'*) ;;
	*) code=${code:-1}; [ $code -eq 0 ] && code=1 ;;
esac
if [ $code -ne 0 ] || [ ! -s "$first" ]; then
	mvfx_quiet <"$log" | tail -n 30 >&2
	echo "movie.sh: nothing was written to $first (Godot exit $code); the lines above are Godot's." >&2
	exit 1
fi
case $out in
	*.png) echo "wrote $(ls "${out%.png}"[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9].png 2>/dev/null | wc -l | tr -d ' ') frames: ${out%.png}00000000.png ..." ;;
esac
mvfx_real "$first"
