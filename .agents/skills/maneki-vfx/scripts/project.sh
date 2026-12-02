#!/bin/sh
usage="usage: project.sh [--project <dir>]   prints the Godot project root (default: the nearest project.godot at or above the current folder)"
about="Prints the Godot project root: the folder given with --project, or the nearest folder at or above the
current one that holds a project.godot. Exits 1 when there is none."

dir=""
while [ $# -gt 0 ]; do
	case $1 in
		-h|--help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project)
			[ $# -ge 2 ] || { echo "project.sh: --project needs a folder" >&2; echo "$usage" >&2; exit 2; }
			dir=$2; shift ;;
		*) echo "project.sh: unknown argument $1" >&2; echo "$usage" >&2; exit 2 ;;
	esac
	shift
done

if [ -n "$dir" ]; then
	[ -d "$dir" ] || { echo "project.sh: no such folder: $dir" >&2; exit 1; }
	abs=$(cd "$dir" && pwd -P) || exit 1
	[ -f "$abs/project.godot" ] || { echo "project.sh: $abs has no project.godot, so it is not a Godot project" >&2; exit 1; }
	printf '%s\n' "$abs"
	exit 0
fi

d=$(pwd -P)
while :; do
	if [ -f "$d/project.godot" ]; then
		printf '%s\n' "$d"
		exit 0
	fi
	[ "$d" = "/" ] && break
	d=$(dirname "$d")
done
echo "project.sh: no project.godot in $(pwd) or any folder above it. Run from inside the Godot project, or pass --project <dir>." >&2
exit 1
