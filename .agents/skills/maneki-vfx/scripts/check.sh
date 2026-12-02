#!/bin/sh
usage="usage: check.sh [--project <dir>]"
about="The install self-test. It checks that Godot is found, the addon is in the project and enabled, and every
example validates, then renders one example (slash_3d) to a contact sheet in a small Godot window.
It prints PASS, WARN or FAIL per step and, last, the sheet's path.
The render needs a display and a GPU, so run this outside any sandbox that blocks windows.
Exit: 0 when every required step passes (a WARN does not fail it), 1 otherwise."
. "$(dirname "$0")/lib.sh"

project=""
while [ $# -gt 0 ]; do
	case $1 in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project) [ $# -ge 2 ] || mvfx_die "$usage"; project=$2; shift ;;
		*) mvfx_die "check.sh: unknown argument $1
$usage" ;;
	esac
	shift
done

failed=0
pass() { printf 'PASS  %s\n' "$1"; }
warn() { printf 'WARN  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; failed=$((failed + 1)); }
indent() { sed 's/^/      /'; }
finish() {
	if [ $failed -eq 0 ]; then
		echo "check: all required steps passed"
	else
		echo "check: $failed step(s) failed"
	fi
	[ -n "${sheet:-}" ] && printf '%s\n' "$sheet"
	[ $failed -eq 0 ] && exit 0
	exit 1
}

if GODOT=$("$MVFX_SCRIPTS/godot.sh" 2>&1); then
	version=$("$GODOT" --version 2>/dev/null | tail -n 1)
	pass "Godot $version at $GODOT"
	case $version in
		4.[0-6].* | 4.[0-6]-*) warn "maneki-vfx needs Godot 4.7 or later; $version is untested" ;;
	esac
else
	fail "Godot: $GODOT"
	finish
fi

if PROJECT=$("$MVFX_SCRIPTS/project.sh" ${project:+--project "$project"} 2>&1); then
	pass "project at $PROJECT"
else
	fail "project: $PROJECT"
	finish
fi

addon="$PROJECT/addons/maneki_vfx"
if [ -f "$addon/maneki_vfx.gd" ] && [ -f "$addon/catalog/catalog.json" ]; then
	v=$(sed -n 's/^const VERSION := "\(.*\)".*/\1/p' "$addon/maneki_vfx.gd")
	pass "addon at addons/maneki_vfx (version ${v:-unknown})"
	if mvfx_drift; then
		if [ "$mvfx_pinned" = "$v" ] && [ "$(mvfx_vercmp "$v" "$mvfx_s")" -lt 0 ]; then
			pass "addon pinned to $v in addons/maneki_vfx.pin (this skill is $mvfx_s)"
		else
			warn "$mvfx_drift_text"
		fi
	fi
	mvfx_migrate_text && warn "$mvfx_migrate_line"
else
	fail "no addon at $addon. Install it: $MVFX_SCRIPTS/install-addon.sh --project $PROJECT"
	finish
fi

if grep -q 'res://addons/maneki_vfx/plugin.cfg' "$PROJECT/project.godot"; then
	pass "plugin enabled in project.godot"
elif [ -f "$addon/plugin.cfg" ]; then
	warn "the plugin is not enabled in project.godot. Enable maneki-vfx in Project > Project Settings > Plugins, or run $MVFX_SCRIPTS/install-addon.sh again"
else
	warn "this addon has no plugin.cfg, so there is no plugin to enable"
fi

set --
examples=$(find "$addon/examples" -type f -name '*.vfx.json' 2>/dev/null | LC_ALL=C sort)
set -f
old_ifs=$IFS
IFS='
'
for f in $examples; do
	set -- "$@" "$f"
done
IFS=$old_ifs
set +f
if [ $# -eq 0 ]; then
	fail "no examples in addons/maneki_vfx/examples"
else
	count=$#
	if out=$("$MVFX_SCRIPTS/validate.sh" --project "$PROJECT" "$@" 2>&1); then
		warned=$(printf '%s\n' "$out" | grep -c ': WARNING: ')
		if [ "$warned" -eq 0 ]; then
			pass "$count examples validate"
		else
			pass "$count examples validate ($warned polish warnings: run validate.sh on the files under addons/maneki_vfx/examples to read them)"
		fi
	else
		fail "the examples do not all validate:"
		printf '%s\n' "$out" | grep -v '^MVFX_REPORT ' | grep -v ': ok$' | indent
	fi
fi

example="$addon/examples/slash_3d.vfx.json"
if [ ! -f "$example" ]; then
	fail "addons/maneki_vfx/examples/slash_3d.vfx.json is missing, so nothing was rendered"
elif out=$("$MVFX_SCRIPTS/render.sh" --project "$PROJECT" "$example" 2>&1); then
	sheet=$(printf '%s\n' "$out" | tail -n 1)
	printf '%s\n' "$out" | grep '^hint: ' | indent
	pass "slash_3d rendered to a contact sheet"
else
	fail "slash_3d did not render:"
	printf '%s\n' "$out" | grep -v '^MVFX_REPORT ' | indent
fi

finish
