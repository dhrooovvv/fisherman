#!/bin/sh
usage="usage: validate.sh <spec.vfx.json> [<spec> ...] [--style <name|file.json>] [--manifest <assets.json>] [--project <dir>]
       validate.sh --style <name|file.json> [--project <dir>]   (prints the style's brief)"
about="Checks effect specs (and style files) against the catalog, with Godot headless, so it runs inside a
sandbox. It prints one line per problem (\"<file>: ERROR: ...\", \"<file>: WARNING: ...\"), \"<file>: godot-only: ...\"
for parts only Godot can play, \"<file>: roles: ...\" for each layer's role, \"<file>: ok\" for a file with no
errors, and a last line \"MVFX_REPORT {json}\". With --style and no file it prints the style's brief.
Exit: 0 every file ok (warnings allowed), 1 some file has errors, 2 could not run."
. "$(dirname "$0")/lib.sh"

project=""
first=""
style=""
n=$#
while [ $n -gt 0 ]; do
	a=$1; shift; n=$((n - 1))
	case $a in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project | --style | --manifest)
			[ $n -gt 0 ] || mvfx_die "validate.sh: $a needs a value
$usage"
			v=$1; shift; n=$((n - 1))
			case $a in
				--project) project=$v ;;
				--style) case $v in *.json) v=$(mvfx_abs "$v") ;; esac; style=$v; set -- "$@" "$a" "$v" ;;
				--manifest) set -- "$@" "$a" "$(mvfx_abs "$v")" ;;
				*) case $v in *.json) v=$(mvfx_abs "$v") ;; esac; set -- "$@" "$a" "$v" ;;
			esac ;;
		-*) mvfx_die "validate.sh: unknown option $a
$usage" ;;
		*)
			f=$(mvfx_abs "$a")
			[ -n "$first" ] || first=$f
			set -- "$@" "$f" ;;
	esac
done
[ -n "$first" ] || [ -n "$style" ] || mvfx_die "validate.sh: no spec given
$usage"

mvfx_godot
mvfx_project "$project" "${first:-$PWD/.}"
mvfx_addon
[ -f "$PROJECT/addons/maneki_vfx/tools/validate.gd" ] || mvfx_die "validate.sh: this addon version has no tools/validate.gd"

log=$(mktemp "${TMPDIR:-/tmp}/mvfx-validate.XXXXXX") || mvfx_die "validate.sh: cannot make a temp file"
"$GODOT" --headless --path "$PROJECT" --script res://addons/maneki_vfx/tools/validate.gd -- "$@" >"$log" 2>&1
code=$?
if [ -z "$first" ]; then
	mvfx_quiet <"$log"
elif grep -q '^MVFX_REPORT ' "$log"; then
	grep -E ': (ERROR|WARNING|godot-only|roles): |: ok$|^MVFX_REPORT ' "$log"
else
	mvfx_quiet <"$log" >&2
	echo "validate.sh: the validator did not finish (Godot exit $code); the lines above are Godot's." >&2
	[ $code -eq 0 ] && code=2
fi
rm -f "$log"
if [ $code -eq 1 ]; then mvfx_drift_notice always; else mvfx_drift_notice; fi
mvfx_migrate_text && printf 'notice: %s\n' "$mvfx_migrate_line" >&2
exit $code
