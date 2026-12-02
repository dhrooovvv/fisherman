#!/bin/sh
usage="usage: gallery.sh <folder> [--styles own|all|<name or style.json>,...] [--out <dir>] [--only <substring>] [--force] [--project <dir>]
  --styles  own (default): each spec as written; all: own plus every built-in style; or a comma list of
            own, built-in names and style files
  --out     where the gallery goes (default: <project>/.maneki-vfx/gallery): index.html, overview.png,
            sheets/ (each sheet with its render log), thumbs/, gallery.json
  --only    only the specs whose path under <folder> contains this text
  --force   render every sheet again, changed or not
  MVFX_TIMEOUT (seconds, default 300) stops one render that hangs; the gallery goes on with the next."
about="Renders every effect spec in a folder (subfolders included) under one or more styles into contact sheets,
one sheet at a time, and writes one index: an HTML page and an overview PNG, grouped by folder, with each
effect's warnings. A sheet whose spec, style (its kit textures too), assets and addon have not changed since
the last run is reused, so a second run takes seconds; the sheets of a spec deleted, renamed or moved since
the last run into the same --out are removed. A spec that fails (a validation error, a crash, a timeout) is
logged and shown as FAILED; the rest still render. When Godot cannot open a window at all (a sandbox that
blocks windows, no display), the gallery stops at once and says what to ask for.
Rendering opens a small Godot window per sheet, and the index one more: it needs a display and a GPU.
It prints one line per sheet (reused / rendered / FAILED), a summary, and ends with the index's absolute path
on its own line.
Exit: 0 every sheet ok, 1 the index was written but some sheets failed, 2 could not run."
. "$(dirname "$0")/lib.sh"

project=""
folder=""
styles="own"
out=""
only=""
force=""
while [ $# -gt 0 ]; do
	a=$1
	shift
	case $a in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--force) force=1 ;;
		--project | --styles | --out | --only)
			[ $# -gt 0 ] || mvfx_die "gallery.sh: $a needs a value
$usage"
			v=$1
			shift
			case $a in
				--project) project=$v ;;
				--styles) styles=$v ;;
				--out) out=$(mvfx_abs "$v") ;;
				--only) only=$v ;;
			esac ;;
		-*) mvfx_die "gallery.sh: unknown option $a
$usage" ;;
		*)
			[ -z "$folder" ] || mvfx_die "gallery.sh: one folder at a time ($folder, then $a)
$usage"
			folder=$a ;;
	esac
done
[ -n "$folder" ] || mvfx_die "gallery.sh: no folder given
$usage"
[ -d "$folder" ] || mvfx_die "gallery.sh: no such folder: $folder"
folder=$(cd "$folder" && pwd -P) || mvfx_die "gallery.sh: cannot open $folder"

abs_styles=""
set -f
old_ifs=$IFS
IFS=,
for s in $styles; do
	case $s in *.json) s=$(mvfx_abs "$s") ;; esac
	abs_styles="${abs_styles:+$abs_styles,}$s"
done
IFS=$old_ifs
set +f
[ -n "$abs_styles" ] || mvfx_die "gallery.sh: --styles is empty
$usage"

mvfx_godot
if [ -z "$project" ] && ! "$MVFX_SCRIPTS/project.sh" >/dev/null 2>&1; then
	project=$(cd "$folder" && "$MVFX_SCRIPTS/project.sh" 2>/dev/null) || project=""
fi
mvfx_project "$project" ""
mvfx_addon
[ -f "$PROJECT/addons/maneki_vfx/tools/gallery.gd" ] ||
	mvfx_die "gallery.sh: the addon in $PROJECT has no tools/gallery.gd; update it with $MVFX_SCRIPTS/install-addon.sh --project $PROJECT"
if [ -z "$out" ]; then
	mvfx_outdir gallery
	out="$PROJECT/.maneki-vfx/gallery"
fi
mkdir -p "$out" || mvfx_die "gallery.sh: cannot create $out"
out=$(cd "$out" && pwd -P)

tmp=$(mktemp -d "${TMPDIR:-/tmp}/mvfx-gallery.XXXXXX") || mvfx_die "gallery.sh: cannot make a temp folder"
trap 'rm -rf "$tmp"' EXIT
tab=$(printf '\t')
started=$(date +%s)

set -- plan --dir "$folder" --styles "$abs_styles" --out "$out"
if [ -n "$only" ]; then set -- "$@" --only "$only"; fi
if [ -n "$force" ]; then set -- "$@" --force; fi
mvfx_run "$tmp/plan.log" "$GODOT" --headless --path "$PROJECT" --script res://addons/maneki_vfx/tools/gallery.gd -- "$@"
if ! grep -q '^MVFX_PLAN ' "$tmp/plan.log"; then
	mvfx_quiet <"$tmp/plan.log" >&2
	echo "gallery.sh: the planner did not finish (Godot exit $code); the lines above say why." >&2
	exit 2
fi
grep "^MVFX_FRESH$tab" "$tmp/plan.log" >"$tmp/fresh"
grep "^MVFX_JOB$tab" "$tmp/plan.log" >"$tmp/jobs"
nfresh=$(wc -l <"$tmp/fresh" | tr -d ' ')
njobs=$(wc -l <"$tmp/jobs" | tr -d ' ')
npruned=$(grep -c "^MVFX_PRUNED$tab" "$tmp/plan.log")
[ "$npruned" -gt 0 ] && echo "gallery: removed $npruned files of specs no longer in $folder (sheets, logs, keys, thumbnails)"
echo "gallery: $((nfresh + njobs)) sheets: $nfresh unchanged, $njobs to render"

while IFS=$tab read -r tag spec style sheet log key label; do
	echo "reused    $label"
done <"$tmp/fresh"

i=0
nfailed=0
while IFS=$tab read -r tag spec style sheet log key label <&3; do
	i=$((i + 1))
	mkdir -p "$(dirname "$sheet")" || mvfx_die "gallery.sh: cannot create $(dirname "$sheet")"
	rm -f "$sheet" "$sheet.key"
	t0=$(date +%s)
	if [ "$style" = own ]; then
		"$MVFX_SCRIPTS/render.sh" "$spec" --out "$sheet" --project "$PROJECT" >"$log" 2>&1 </dev/null
	else
		"$MVFX_SCRIPTS/render.sh" "$spec" --out "$sheet" --project "$PROJECT" --style "$style" >"$log" 2>&1 </dev/null
	fi
	rc=$?
	dt=$(($(date +%s) - t0))
	if [ $rc -eq 2 ] && grep -q '^render\.sh: Godot .* open its window' "$log"; then
		sed -n '/^render\.sh: Godot .* open its window/,$p' "$log" | sed 's/^render\.sh:/gallery.sh:/' >&2
		exit 2
	fi
	if [ $rc -eq 0 ] && [ -s "$sheet" ]; then
		printf '%s\n' "$key" >"$sheet.key"
		echo "[$i/$njobs] rendered  $label  (${dt} s)"
	else
		nfailed=$((nfailed + 1))
		why=$(grep -m 1 -E ': ERROR: |^ERROR: |^render\.sh: ' "$log" | sed -e 's/^.*: ERROR: //' -e 's/^ERROR: //' -e 's/^render\.sh: //' | cut -c 1-240)
		echo "[$i/$njobs] FAILED    $label  (${dt} s): ${why:-render.sh exited $rc}  (log: $log)"
	fi
done 3<"$tmp/jobs"

mvfx_run_window "$tmp/index.log" "$GODOT" --path "$PROJECT" --resolution 480x270 --script res://addons/maneki_vfx/tools/gallery.gd -- index --out "$out"
if [ $code -eq 125 ]; then
	mvfx_quiet <"$tmp/index.log" | tail -n 8 >&2
	mvfx_no_window gallery.sh
	exit 2
fi
counts=$(grep "^MVFX_COUNTS$tab" "$tmp/index.log" | tail -n 1)
index=$(grep '^index: ' "$tmp/index.log" | tail -n 1)
index=${index#index: }
if [ -z "$counts" ] || [ -z "$index" ] || [ ! -f "$index" ]; then
	mvfx_quiet <"$tmp/index.log" | tail -n 30 >&2
	[ $code -eq 124 ] && echo "gallery.sh: stopped the index after ${MVFX_TIMEOUT:-300} s." >&2
	echo "gallery.sh: the index was not written (Godot exit $code); the lines above are Godot's. It draws in a window: it needs a display and a GPU." >&2
	exit 2
fi
grep '^gallery: ' "$tmp/index.log"
IFS=$tab read -r tag nok nbad nmissing ntotal <<EOF
$counts
EOF
grep '^overview: ' "$tmp/index.log"
missing_note=""
[ "$nmissing" -gt 0 ] && missing_note=", $nmissing not rendered"
echo "gallery: $nok of $ntotal sheets ok, $nbad failed$missing_note; rendered $njobs, reused $nfresh, in $(($(date +%s) - started)) s"
mvfx_real "$index"
if [ "$nbad" -gt 0 ] || [ "$nmissing" -gt 0 ]; then
	exit 1
fi
exit 0
