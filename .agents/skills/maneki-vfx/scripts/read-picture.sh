#!/bin/sh
usage="usage: read-picture.sh <picture> [--crop x,y,w,h] [--frame WxH] [--style <style.json>] [--name <style name>] [--out <report.json>] [--zoom <zoom.png>] [--project <dir>]
  default --out: <project>/.maneki-vfx/pictures/<picture name>.picture.json; default --zoom: the same name, .zoom.png
  with --crop the names gain the region, as <picture name>.<x>_<y>_<w>_<h>."
about="Reads a still of a game the way you would describe it: the background colors effects are drawn over, the
accents ranked by how much they stand out (a few percent of the pixels is enough), a color for each role
(core, primary, secondary, accent, outline, shadow, background) with where it came from, the pixel grid
(how many screen pixels one art pixel is), outlines (color and width), edge hardness on the accents, glow
round small bright shapes, and how many colors a small shape uses. It runs headless, in about a second.
--crop reads one region (the spirits, a weapon) against the whole picture's background; --zoom writes that
region magnified so you can look at its pixels; --style writes a draft house style from the reading, every
field marked measured or guessed. --frame gives the whole game view's size when the picture is itself a crop.
It prints the summary, the MVFX_PICTURE line, then the zoom's path, the style's path and, last, the report's
absolute path.
Exit: 0 read, 1 the picture could not be read as asked, 2 could not run."
. "$(dirname "$0")/lib.sh"

project=""
picture=""
out=""
zoom=""
style=""
crop=""
n=$#
while [ $n -gt 0 ]; do
	a=$1; shift; n=$((n - 1))
	case $a in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project | --out | --zoom | --style | --crop | --frame | --name)
			[ $n -gt 0 ] || mvfx_die "read-picture.sh: $a needs a value
$usage"
			v=$1; shift; n=$((n - 1))
			case $a in
				--project) project=$v ;;
				--out) out=$(mvfx_abs "$v") ;;
				--zoom) zoom=$(mvfx_abs "$v") ;;
				--style) style=$(mvfx_abs "$v") ;;
				--crop) crop=$v; set -- "$@" "$a" "$v" ;;
				*) set -- "$@" "$a" "$v" ;;
			esac ;;
		-*) mvfx_die "read-picture.sh: unknown option $a
$usage" ;;
		*)
			[ -z "$picture" ] || mvfx_die "read-picture.sh: one picture at a time
$usage"
			picture=$(mvfx_abs "$a") ;;
	esac
done
[ -n "$picture" ] || mvfx_die "read-picture.sh: no picture given
$usage"
[ -f "$picture" ] || mvfx_die "read-picture.sh: no such picture: $picture"

mvfx_godot
mvfx_project "$project" "$picture"
mvfx_addon
[ -f "$PROJECT/addons/maneki_vfx/tools/read_picture.gd" ] || mvfx_die "read-picture.sh: this addon version has no tools/read_picture.gd"

name=$(basename "$picture")
name=${name%.*}
if [ -n "$crop" ]; then
	name="$name.$(printf '%s' "$crop" | tr ',' '_')"
fi
if [ -z "$out" ] || [ -z "$zoom" ]; then
	mvfx_outdir pictures
	[ -n "$out" ] || out="$PROJECT/.maneki-vfx/pictures/$name.picture.json"
	[ -n "$zoom" ] || zoom="$PROJECT/.maneki-vfx/pictures/$name.zoom.png"
fi
mkdir -p "$(dirname "$out")" "$(dirname "$zoom")" || mvfx_die "read-picture.sh: cannot create the output folders"
rm -f "$out" "$zoom"
if [ -n "$style" ]; then
	mkdir -p "$(dirname "$style")" || mvfx_die "read-picture.sh: cannot create $(dirname "$style")"
	set -- "$@" --style "$style"
fi

log=$(mktemp "${TMPDIR:-/tmp}/mvfx-picture.XXXXXX") || mvfx_die "read-picture.sh: cannot make a temp file"
trap 'rm -f "$log"' EXIT
mvfx_run "$log" "$GODOT" --headless --path "$PROJECT" --script res://addons/maneki_vfx/tools/read_picture.gd -- \
	--image "$picture" --out "$out" --zoom "$zoom" "$@"
if [ $code -eq 124 ]; then
	echo "read-picture.sh: stopped Godot after ${MVFX_TIMEOUT:-300} s (set MVFX_TIMEOUT to wait longer)." >&2
fi
report=$(grep '^MVFX_PICTURE ' "$log" | tail -n 1)
if [ -z "$report" ]; then
	mvfx_quiet <"$log" | tail -n 30 >&2
	echo "read-picture.sh: the reader did not finish (Godot exit $code); the lines above are Godot's." >&2
	exit 2
fi
grep -v -E '^MVFX_PICTURE |^wrote ' "$log" | mvfx_quiet | grep -v -E '^(ERROR|WARNING): .*(leaked|still in use|RID allocations)'
printf '%s\n' "$report"
case $code in
	0) ;;
	1) echo "read-picture.sh: the picture could not be read as asked; see the ERROR lines above." >&2; exit 1 ;;
	*) echo "read-picture.sh: could not read the picture; see the ERROR lines above." >&2; exit 2 ;;
esac
[ -s "$zoom" ] && mvfx_real "$zoom"
[ -n "$style" ] && [ -s "$style" ] && mvfx_real "$style"
mvfx_real "$out"
