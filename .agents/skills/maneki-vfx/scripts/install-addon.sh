#!/bin/sh
usage="usage: install-addon.sh [--project <dir>] [--from <dir>] [--update | --force] [--allow-downgrade] [--pin | --unpin] [--hdr-2d]"
about="Copies the maneki-vfx Godot addon into the project's addons/maneki_vfx, then runs the addon's own
tools/install.gd (headless), which enables the plugin and registers the ManekiVfx autoload. It touches nothing
else in the project and prints every change it makes to project.godot (keeping the file as it was in
project.godot.maneki-vfx.bak).
The addon comes from, in order: --from <dir> (a copy of the repository, or an addon folder such as a backup); the
repository this skill sits in (a plugin or extension install, or a clone, keeps it two folders up); or a git
clone of the repository and tag named in the skill's SOURCE file, which needs the network once.
An installed addon is replaced only with --update (when the source is newer) or --force (also the same
version). Replacing prints both versions and the changelog entries between them, moves the old addon to
.maneki-vfx/backup/maneki_vfx-<version>, keeps Godot's .import files so textures keep their UIDs, then checks
the project's effect files with migrate.sh and prints the one command that brings them up to date. An update
records the release it replaced in addons/maneki_vfx.updated-from, which migrate.sh takes as --from until it has
run on the whole project; validate.sh and check.sh remind you while it is there.
Going back to an older release needs --allow-downgrade, and pins the project to it. --pin writes the installed
version to addons/maneki_vfx.pin: check.sh and validate.sh stop suggesting updates, and --update refuses until
--unpin. --hdr-2d turns on HDR 2D, which 2D glow needs.
Exit: 0 installed or left as it is, 1 install.gd failed, 2 could not run (no project, no network, no Godot, a
refused downgrade or a pinned project)."
. "$(dirname "$0")/lib.sh"

project=""
from=""
update=0
force=0
downgrade=0
pin=0
unpin=0
hdr=0
while [ $# -gt 0 ]; do
	case $1 in
		-h | --help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project | --from)
			[ $# -ge 2 ] || mvfx_die "install-addon.sh: $1 needs a folder
$usage"
			if [ "$1" = --project ]; then project=$2; else from=$2; fi
			shift ;;
		--update) update=1 ;;
		--force) force=1 ;;
		--allow-downgrade) downgrade=1 ;;
		--pin) pin=1 ;;
		--unpin) unpin=1 ;;
		--hdr-2d) hdr=1 ;;
		--) ;;
		*) mvfx_die "install-addon.sh: unknown argument $1
$usage" ;;
	esac
	shift
done
[ $pin -eq 1 ] && [ $unpin -eq 1 ] && mvfx_die "install-addon.sh: --pin and --unpin do not go together"

is_addon() { [ -f "$1/maneki_vfx.gd" ] && [ -f "$1/catalog/catalog.json" ]; }
version_of() { sed -n 's/^const VERSION := "\(.*\)".*/\1/p' "$1/maneki_vfx.gd"; }

no_network() {
	printf '%s\n' "install-addon.sh: could not download the addon: git clone of $url at $tag failed." >&2
	[ -n "$1" ] && printf '%s\n' "git said: $1" >&2
	printf '%s\n' "This step needs the network once." >&2
	if [ -n "${CODEX_SANDBOX:-}" ] || [ -n "${CODEX_SANDBOX_NETWORK_DISABLED:-}" ]; then
		printf '%s\n' "You are in Codex's sandbox, which has no network. Run the same command again with escalated permissions" \
			"(sandbox_permissions \"require_escalated\"), with a reason such as \"download the maneki-vfx Godot addon from GitHub\"." >&2
	else
		printf '%s\n' "Ask the user to allow network access for this command, or to run it in their own terminal:" \
			"  $MVFX_RERUN" >&2
	fi
	printf '%s\n' "Or ask the user where their copy of the maneki-vfx repository is, and pass --from <folder>." \
		"Do not search the disk for a copy yourself." >&2
	exit 2
}

changelog_between() {
	awk -v lo="$2" -v hi="$3" '
		function cmp(a, b,   x, y, i, p, q) {
			split(a, x, "."); split(b, y, ".")
			for (i = 1; i <= 3; i++) { p = x[i] + 0; q = y[i] + 0; if (p < q) return -1; if (p > q) return 1 }
			return 0
		}
		/^## \[/ {
			v = $0; sub(/^## \[/, "", v); sub(/\].*/, "", v)
			keep = (v ~ /^[0-9]+\.[0-9]+\.[0-9]+$/ && cmp(v, lo) > 0 && cmp(v, hi) <= 0)
		}
		/^\[[^]]*\]: / { keep = 0 }
		keep { print "  " $0 }
	' "$1"
}

replace_addon() {
	mkdir -p "$PROJECT/.maneki-vfx/backup" || mvfx_die "install-addon.sh: cannot create $PROJECT/.maneki-vfx/backup"
	: >"$PROJECT/.maneki-vfx/backup/.gdignore"
	stage=$(mktemp -d "$PROJECT/.maneki-vfx/backup/new.XXXXXX") || mvfx_die "install-addon.sh: cannot make a folder in $PROJECT/.maneki-vfx/backup"
	cp -R "$src/." "$stage/" || { rm -rf "$stage"; mvfx_die "install-addon.sh: copy from $src failed"; }
	rm -f "$stage/.gdignore"
	kept=0
	list=$(cd "$dest" && find . -type f \( -name '*.import' -o -name '*.uid' \) 2>/dev/null)
	old_ifs=$IFS
	IFS='
'
	for f in $list; do
		f=${f#./}
		if [ -e "$stage/${f%.*}" ] && [ ! -e "$stage/$f" ]; then
			cp "$dest/$f" "$stage/$f" && kept=$((kept + 1))
		fi
	done
	IFS=$old_ifs
	backup="$PROJECT/.maneki-vfx/backup/maneki_vfx-$installed"
	n=2
	while [ -e "$backup" ]; do
		backup="$PROJECT/.maneki-vfx/backup/maneki_vfx-$installed-$n"
		n=$((n + 1))
	done
	mv "$dest" "$backup" || { rm -rf "$stage"; mvfx_die "install-addon.sh: cannot move $dest to $backup"; }
	: >"$backup/.gdignore"
	if ! mv "$stage" "$dest"; then
		mv "$backup" "$dest"
		rm -f "$dest/.gdignore"
		rm -rf "$stage"
		mvfx_die "install-addon.sh: cannot move the new addon into $dest; the old one is back in place"
	fi
	echo "backed up the old addon to .maneki-vfx/backup/$(basename "$backup"). To go back: $MVFX_SCRIPTS/install-addon.sh --project $PROJECT --from $backup --allow-downgrade"
	if [ $kept -gt 0 ]; then
		echo "kept $kept of Godot's .import and .uid files, so the addon's textures and scripts keep their UIDs"
	fi
}

mvfx_project "$project" ""
dest="$PROJECT/addons/maneki_vfx"
pinfile="$PROJECT/addons/maneki_vfx.pin"
recfile="$PROJECT/addons/maneki_vfx.updated-from"
skill=$(cd "$MVFX_SCRIPTS/.." && pwd -P)
installed=""
is_addon "$dest" && installed=$(version_of "$dest")
replace=0
if [ $update -eq 1 ] || [ $force -eq 1 ] || [ $downgrade -eq 1 ]; then replace=1; fi

if [ $unpin -eq 1 ] && [ -f "$pinfile" ]; then
	rm -f "$pinfile" && echo "unpinned: removed addons/maneki_vfx.pin"
fi
pinned=$(mvfx_pin "$PROJECT")
if [ $replace -eq 1 ] && [ -n "$installed" ] && [ -n "$pinned" ]; then
	mvfx_die "install-addon.sh: this project is pinned to maneki-vfx $pinned (addons/maneki_vfx.pin), so its addon stays as it is. To replace it, run the same command with --unpin."
fi

tmp=""
shown=""
trap '[ -n "$tmp" ] && rm -rf "$tmp"' EXIT
if [ -n "$from" ]; then
	[ -d "$from" ] || mvfx_die "install-addon.sh: no such folder: $from"
	from=$(cd "$from" && pwd -P)
	if is_addon "$from/addons/maneki_vfx"; then
		src="$from/addons/maneki_vfx"
	elif is_addon "$from"; then
		src=$from
	else
		mvfx_die "install-addon.sh: $from holds neither addons/maneki_vfx nor the addon itself (maneki_vfx.gd and catalog/catalog.json)"
	fi
elif is_addon "$skill/../../addons/maneki_vfx"; then
	src=$(cd "$skill/../../addons/maneki_vfx" && pwd -P)
elif [ -n "$installed" ] && [ $replace -eq 0 ]; then
	src=""
else
	[ -f "$skill/SOURCE" ] || mvfx_die "install-addon.sh: no addon next to this skill and no $skill/SOURCE. Ask the user where their copy of the maneki-vfx repository is, and pass --from <folder>."
	url=$(sed -n 1p "$skill/SOURCE")
	tag=$(sed -n 2p "$skill/SOURCE")
	command -v git >/dev/null 2>&1 || mvfx_die "install-addon.sh: git is needed to fetch $url. Install git, or pass --from <folder>."
	tmp=$(mktemp -d "${TMPDIR:-/tmp}/mvfx-addon.XXXXXX") || mvfx_die "install-addon.sh: cannot make a temp folder"
	echo "fetching $url at $tag"
	if ! git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$tag" "$url" "$tmp/repo" 2>"$tmp/git.err"; then
		no_network "$(grep -v '^ *$' "$tmp/git.err" | tail -n 1)"
	fi
	is_addon "$tmp/repo/addons/maneki_vfx" || mvfx_die "install-addon.sh: $url at $tag has no addons/maneki_vfx"
	src="$tmp/repo/addons/maneki_vfx"
	shown="$url at $tag"
fi

replaced=0
order=0
if [ -e "$dest" ]; then
	real_dest=$(cd "$dest" && pwd -P)
	new=""
	[ -n "$src" ] && new=$(version_of "$src")
	if [ -z "$src" ]; then
		echo "addons/maneki_vfx already exists in $PROJECT (version ${installed:-unknown}). Left as it is; pass --update to replace it with this skill's release ($(mvfx_skill_version))."
	elif [ "$real_dest" = "$src" ]; then
		echo "addons/maneki_vfx in $PROJECT is the source itself; nothing to copy"
	elif [ -z "$installed" ]; then
		mvfx_die "install-addon.sh: $dest exists but is not a maneki-vfx addon (it has no maneki_vfx.gd and catalog/catalog.json); move it away first"
	elif [ $replace -eq 0 ]; then
		echo "addons/maneki_vfx already exists in $PROJECT (version $installed; the source has $new). Left as it is; pass --update to replace it."
	else
		order=$(mvfx_vercmp "$new" "$installed")
		if [ "$order" -eq 0 ] && [ $force -eq 0 ]; then
			echo "addons/maneki_vfx is already maneki-vfx $installed, the source's version; nothing to update (--force reinstalls it)"
		elif [ "$order" -lt 0 ] && [ $downgrade -eq 0 ]; then
			mvfx_die "install-addon.sh: the source is maneki-vfx $new, older than the project's $installed, so replacing it would go back a release. Pass --allow-downgrade to do that. To get $installed or later instead, update the skill: $(mvfx_skill_update)"
		else
			what=""
			if [ "$order" -gt 0 ]; then
				echo "updating addons/maneki_vfx: maneki-vfx $installed -> $new"
				lo=$installed; hi=$new; what="what changed since $installed"
			elif [ "$order" -lt 0 ]; then
				echo "going back: addons/maneki_vfx maneki-vfx $installed -> $new"
				lo=$new; hi=$installed; what="what you leave behind by going back to $new"
			else
				echo "reinstalling maneki-vfx $installed"
			fi
			changelog=""
			if [ "$order" -lt 0 ]; then set -- "$dest/CHANGELOG.md" "$src/../../CHANGELOG.md" "$src/CHANGELOG.md"; else set -- "$src/../../CHANGELOG.md" "$src/CHANGELOG.md"; fi
			for c in "$@"; do
				if [ -f "$c" ] && grep -q "^## \[${hi:-none}\]" "$c"; then
					changelog=$c
					break
				fi
			done
			if [ -n "$what" ] && [ -n "$changelog" ]; then
				entries=$(changelog_between "$changelog" "$lo" "$hi")
				if [ -n "$entries" ]; then
					echo "$what (CHANGELOG.md):"
					printf '%s\n' "$entries"
					breaking=$(printf '%s\n' "$entries" | grep -c '^  ### Breaking')
					if [ "$breaking" -gt 0 ]; then
						echo "$breaking of these releases list Breaking changes: read them, and make the edits they give that migrate.sh below does not make for you."
					fi
				else
					echo "the changelog has no entries between $lo and $hi"
				fi
			elif [ -n "$what" ]; then
				echo "no CHANGELOG.md with $hi's entries next to the source or the installed addon; read https://github.com/francosae/maneki-vfx/blob/main/CHANGELOG.md"
			fi
			replace_addon
			replaced=1
			echo "replaced addons/maneki_vfx (version $(version_of "$dest")) from ${shown:-$src}"
			recorded=$(mvfx_updated_from "$PROJECT")
			if [ "$order" -gt 0 ]; then
				if [ -z "$recorded" ] || [ "$(mvfx_vercmp "$recorded" "$installed")" -gt 0 ]; then
					printf '%s\n' "$installed" >"$recfile" && recorded=$installed
				fi
				echo "recorded $recorded, the release your files were written for, in addons/maneki_vfx.updated-from: migrate.sh takes it as --from until it has run on the whole project"
			elif [ -n "$recorded" ] && [ "$(mvfx_vercmp "$recorded" "$new")" -ge 0 ]; then
				rm -f "$recfile"
				recorded=""
			fi
			if [ "$order" -lt 0 ]; then
				printf '%s\n' "$new" >"$pinfile" && echo "pinned the project to $new (addons/maneki_vfx.pin), so the skill stops suggesting $installed; --update --unpin moves it forward again"
			fi
		fi
	fi
else
	mkdir -p "$PROJECT/addons" || mvfx_die "install-addon.sh: cannot create $PROJECT/addons"
	cp -R "$src" "$dest" || mvfx_die "install-addon.sh: copy to $dest failed"
	rm -f "$dest/.gdignore"
	echo "installed addons/maneki_vfx (version $(version_of "$dest")) from ${shown:-$src}"
fi

if [ -n "${src:-}" ] && is_addon "$dest" && [ ! -f "$dest/CHANGELOG.md" ] && [ -f "$src/../../CHANGELOG.md" ]; then
	cp "$src/../../CHANGELOG.md" "$dest/CHANGELOG.md" 2>/dev/null
fi

if [ $pin -eq 1 ] && is_addon "$dest"; then
	version_of "$dest" >"$pinfile" && echo "pinned the project to $(version_of "$dest") (addons/maneki_vfx.pin): check.sh and validate.sh stop suggesting updates, and --update refuses until --unpin. Commit the file so everyone on the project stays on it."
fi

if [ -f "$dest/tools/install.gd" ]; then
	mvfx_godot
	log=$(mktemp "${TMPDIR:-/tmp}/mvfx-install.XXXXXX") || mvfx_die "install-addon.sh: cannot make a temp file"
	set -- --headless --path "$PROJECT" --script res://addons/maneki_vfx/tools/install.gd
	if [ $hdr -eq 1 ]; then set -- "$@" -- --hdr-2d; fi
	"$GODOT" "$@" >"$log" 2>&1
	code=$?
	mvfx_quiet <"$log" | sed 's/Run again with -- --hdr-2d/Run install-addon.sh again with --hdr-2d/'
	rm -f "$log"
	if [ $code -ne 0 ]; then
		echo "install-addon.sh: tools/install.gd failed (Godot exit $code); the addon is copied but not set up." >&2
		exit 1
	fi
else
	echo "this addon has no tools/install.gd; enable maneki-vfx in Project > Project Settings > Plugins"
fi

if [ $replaced -eq 1 ] && [ -f "$dest/tools/migrate.gd" ]; then
	set -- --project "$PROJECT" --check
	if [ -n "${recorded:-}" ]; then set -- "$@" --from "$recorded"; else set -- "$@" --from "$(version_of "$dest")"; fi
	echo "checking the project's own effects, styles and assets.json against $(version_of "$dest"):"
	out=$("$MVFX_SCRIPTS/migrate.sh" "$@" "$PROJECT" 2>&1)
	mcode=$?
	printf '%s\n' "$out" | sed 's/^/  /'
	shift 2
	shift
	fix="$MVFX_SCRIPTS/migrate.sh --project $PROJECT --write $* $PROJECT"
	if [ $mcode -eq 0 ]; then
		echo "your files need no changes."
		rm -f "$recfile"
	elif [ $mcode -eq 1 ]; then
		echo "to bring them up to date, so they keep loading and build as they did, commit first, then run it now:"
		echo "  $fix"
	else
		echo "the check did not run (see above); run it yourself: $MVFX_SCRIPTS/migrate.sh --project $PROJECT --check $* $PROJECT"
	fi
fi

if [ -f "$PROJECT/.gitignore" ] && ! grep -qs 'maneki-vfx' "$PROJECT/.gitignore"; then
	echo "hint: add two lines to $PROJECT/.gitignore: .maneki-vfx/ (renders and backups) and project.godot.maneki-vfx.bak (the installer's copy of project.godot)"
fi
echo "next: $MVFX_SCRIPTS/check.sh --project $PROJECT"
