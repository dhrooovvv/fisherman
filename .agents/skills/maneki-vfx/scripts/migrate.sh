#!/bin/sh
usage="usage: migrate.sh <file or folder> [...] [--check | --write] [--from <version>] [--project <dir>]"
about="Brings effects (*.vfx.json), style files and assets.json up to the project's addon: it renames what the
addon's catalog lists as renamed, deletes what it lists as removed, and moves the format tag forward when the
addon writes a newer format. It keeps each file's own formatting and key order, prints every change, and is safe
to run twice. A folder is searched for .json files, skipping hidden folders, folders with a .gdignore and the
addon itself.
Without --write it changes nothing. --check exits 1 when a file would change, for CI. --from <version> also
writes into each file, explicitly, every default that changed after that release, so files written for it build
as they did (use the version the project's addon had before an update). Without --from it takes the version that
install-addon.sh --update recorded in addons/maneki_vfx.updated-from, and deletes that file once --write has run
on the whole project. With neither, --write refuses when the addon records a changed default.
Exit: 0 nothing to change, or all written; 1 --check found a change, or a file needs a hand edit; 2 could not run."
. "$(dirname "$0")/lib.sh"

project=""
first=""
n=$#
while [ $n -gt 0 ]; do
	a=$1; shift; n=$((n - 1))
	case $a in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--check | --write) set -- "$@" "$a" ;;
		--project | --from)
			[ $n -gt 0 ] || mvfx_die "migrate.sh: $a needs a value
$usage"
			v=$1; shift; n=$((n - 1))
			if [ "$a" = --project ]; then project=$v; else set -- "$@" --from "$v"; fi ;;
		-*) mvfx_die "migrate.sh: unknown option $a
$usage" ;;
		*)
			f=$(mvfx_abs "$a")
			[ -e "$f" ] || mvfx_die "migrate.sh: no such file or folder: $a"
			[ -n "$first" ] || first=$f
			set -- "$@" "$f" ;;
	esac
done
[ -n "$first" ] || mvfx_die "migrate.sh: no file or folder given
$usage"

mvfx_godot
if [ -d "$first" ]; then
	mvfx_project "$project" "$first/."
else
	mvfx_project "$project" "$first"
fi
mvfx_addon
[ -f "$PROJECT/addons/maneki_vfx/tools/migrate.gd" ] || mvfx_die "migrate.sh: the project's addon (version $(mvfx_addon_version "$PROJECT")) has no tools/migrate.gd; it came before migrate.sh. Update it: $MVFX_SCRIPTS/install-addon.sh --project $PROJECT --update"

log=$(mktemp "${TMPDIR:-/tmp}/mvfx-migrate.XXXXXX") || mvfx_die "migrate.sh: cannot make a temp file"
"$GODOT" --headless --path "$PROJECT" --script res://addons/maneki_vfx/tools/migrate.gd -- "$@" >"$log" 2>&1
code=$?
if grep -q '^migrate: ' "$log"; then
	grep -v -E '^Godot Engine v|^$' "$log" | mvfx_quiet
else
	mvfx_quiet <"$log" >&2
	echo "migrate.sh: the migration did not finish (Godot exit $code); the lines above are Godot's." >&2
	[ $code -eq 0 ] && code=2
fi
rm -f "$log"
exit $code
