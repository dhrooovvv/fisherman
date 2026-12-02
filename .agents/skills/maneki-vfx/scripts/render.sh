#!/bin/sh
usage="usage: render.sh <spec.vfx.json> [--out <file.png>] [--style <name|file.json>] [--frame <seconds>] [--size WxH] [--cols <n>] [--tile WxH] [--strip-at <seconds>] [--frames-dir <dir>] [--manifest <assets.json>] [--anchors] [--live] [--project <dir>]
       render.sh <spec.vfx.json> --reference <clip|image|report.clip.json> [--reference-frames spread|consecutive] [--reference-crop x,y,w,h] [--reference-hit <s>] [--reference-shot <n>] [--reference-start <s>] [--reference-duration <s>] [--cols <n>] [--tile WxH] [...]
  default --out: <project>/.maneki-vfx/sheets/<spec name>.png (with --frame t: <spec name>@<t>.png; with --reference r: <spec name>.vs.<r's name>.png)
  --reference puts the effect beside a reference clip or still in one sheet (references/reference-matching.md)."
about="Renders an effect to a contact sheet PNG, one frame of it (--frame), or a sheet beside a reference (--reference).
It validates first and stops on errors. It prints the validator's lines, the render's ERROR, WARNING and wrote
lines and its MVFX_REPORT line, and ends with the PNG's absolute path on its own line.
It opens a small Godot window for a few seconds, so it needs a display and a GPU, and it cannot run inside a
sandbox that blocks windows. When no window opens within MVFX_START_TIMEOUT seconds (default 20) it stops and
says what to ask for. MVFX_TIMEOUT (default 300) stops a render that never ends.
Exit: 0 the PNG was written, 1 the spec has errors or the render failed, 2 could not run (no Godot, no window)."
. "$(dirname "$0")/lib.sh"

project=""
spec=""
out=""
style=""
manifest=""
frame=""
reference=""
n=$#
while [ $n -gt 0 ]; do
	a=$1; shift; n=$((n - 1))
	case $a in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--*)
			v=""
			case $a in
				--anchors | --live) ;;
				--project | --out | --style | --manifest | --frame | --frames-dir | --size | --cols | --tile | --strip-at | --reference)
					[ $n -gt 0 ] || mvfx_die "render.sh: $a needs a value
$usage"
					v=$1; shift; n=$((n - 1)) ;;
				*)
					if [ $n -gt 0 ]; then case $1 in --*) ;; *) v=$1; shift; n=$((n - 1)) ;; esac; fi ;;
			esac
			case $a in
				--project) project=$v ;;
				--out) out=$(mvfx_abs "$v") ;;
				--manifest) manifest=$(mvfx_abs "$v") ;;
				--style) style=$v; case $v in *.json) style=$(mvfx_abs "$v") ;; esac ;;
				--frames-dir) set -- "$@" "$a" "$(mvfx_abs "$v")" ;;
				--reference) reference=$(mvfx_abs "$v"); set -- "$@" "$a" "$reference" ;;
				--frame) frame=$v; set -- "$@" "$a" "$v" ;;
				*) if [ -n "$v" ]; then set -- "$@" "$a" "$v"; else set -- "$@" "$a"; fi ;;
			esac ;;
		*)
			[ -z "$spec" ] || mvfx_die "render.sh: one spec at a time ($spec, then $a)
$usage"
			spec=$(mvfx_abs "$a") ;;
	esac
done
[ -n "$spec" ] || mvfx_die "render.sh: no spec given
$usage"

mvfx_godot
mvfx_project "$project" "$spec"
mvfx_addon

vlog=$(mktemp "${TMPDIR:-/tmp}/mvfx-render.XXXXXX") || mvfx_die "render.sh: cannot make a temp file"
log="$vlog.render"
trap 'rm -f "$vlog" "$log"' EXIT
set -- --spec "$spec" "$@"
if [ -n "$style" ]; then set -- "$@" --style "$style"; fi
if [ -n "$manifest" ]; then set -- "$@" --manifest "$manifest"; fi
"$MVFX_SCRIPTS/validate.sh" "$spec" --project "$PROJECT" ${style:+--style "$style"} ${manifest:+--manifest "$manifest"} >"$vlog"
vcode=$?
grep -v '^MVFX_REPORT ' "$vlog"
if [ $vcode -ne 0 ]; then
	echo "render.sh: not rendered; fix the errors above first." >&2
	[ $vcode -eq 1 ] && exit 1
	exit 2
fi

if [ -z "$out" ]; then
	name=$(mvfx_name "$spec")
	mvfx_outdir sheets
	if [ -n "$reference" ]; then
		ref_name=$(basename "$reference")
		ref_name=${ref_name%.*}
		out="$PROJECT/.maneki-vfx/sheets/$name.vs.${ref_name%.clip}.png"
	elif [ -n "$frame" ]; then
		out="$PROJECT/.maneki-vfx/sheets/$name@$frame.png"
	else
		out="$PROJECT/.maneki-vfx/sheets/$name.png"
	fi
fi
disk=$(mvfx_disk "$out")
mkdir -p "$(dirname "$disk")" || mvfx_die "render.sh: cannot create $(dirname "$disk")"
rm -f "$disk"

mvfx_run_window "$log" "$GODOT" --path "$PROJECT" res://addons/maneki_vfx/tools/render.tscn -- "$@" --out "$out"
if [ $code -eq 125 ]; then
	mvfx_quiet <"$log" | tail -n 8 >&2
	mvfx_no_window render.sh
	exit 2
fi
if [ $code -eq 124 ]; then
	echo "render.sh: stopped Godot after ${MVFX_TIMEOUT:-300} s without a result (set MVFX_TIMEOUT to wait longer). The render draws in a window: it needs a display and a GPU." >&2
fi
report=$(grep '^MVFX_REPORT ' "$log" | tail -n 1)
{
	grep '^wrote ' "$log"
	awk '/^(ERROR|WARNING): /{b = b $0 "\n"; next} /^MVFX_REPORT /{printf "%s", b; exit} {b = ""}' "$log"
} | awk '!seen[$0]++' | while IFS= read -r line; do
	case $line in
		WARNING:*) grep -qF -- "${line#WARNING: }" "$vlog" || printf '%s\n' "$line" ;;
		*) printf '%s\n' "$line" ;;
	esac
done
if [ -z "$report" ]; then
	mvfx_quiet <"$log" | tail -n 30 >&2
	[ $code -eq 124 ] || echo "render.sh: the render did not finish (Godot exit $code); the lines above are Godot's. It needs a display and a GPU." >&2
	exit 1
fi
printf '%s\n' "$report"
case $report in
	*'"ok":true'*) ;;
	*) echo "render.sh: the render failed; see the ERROR lines above." >&2; exit 1 ;;
esac
if [ ! -s "$disk" ]; then
	echo "render.sh: the render reported success but $disk was not written." >&2
	exit 1
fi
mvfx_real "$disk"
