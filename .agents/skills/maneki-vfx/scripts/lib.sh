MVFX_SCRIPTS=$(cd "$(dirname "$0")" && pwd -P)

mvfx_die() {
	printf '%s\n' "$*" >&2
	exit 2
}

mvfx_quote() {
	q=""
	for a in "$@"; do
		q="$q '$(printf '%s' "$a" | sed "s/'/'\\\\''/g")'"
	done
	printf '%s\n' "${q# }"
}

if [ -z "${MVFX_RERUN:-}" ]; then
	MVFX_RERUN="cd $(mvfx_quote "$(pwd -P)") && $(mvfx_quote "$0" "$@")"
	export MVFX_RERUN
fi

mvfx_abs() {
	case $1 in
		/* | res://* | user://* | [A-Za-z]:[\\/]*) printf '%s\n' "$1" ;;
		*) printf '%s/%s\n' "$(pwd -P)" "${1#./}" ;;
	esac
}

mvfx_godot() {
	GODOT=$("$MVFX_SCRIPTS/godot.sh") || exit 2
}

mvfx_project() {
	if [ -n "$1" ]; then
		PROJECT=$("$MVFX_SCRIPTS/project.sh" --project "$1") || exit 2
		return
	fi
	PROJECT=$("$MVFX_SCRIPTS/project.sh" 2>/dev/null) && return
	if [ -n "${2:-}" ] && [ -f "$2" ]; then
		PROJECT=$(cd "$(dirname "$2")" && "$MVFX_SCRIPTS/project.sh" 2>/dev/null) && return
	fi
	"$MVFX_SCRIPTS/project.sh" >/dev/null
	exit 2
}

mvfx_addon() {
	[ -f "$PROJECT/addons/maneki_vfx/maneki_vfx.gd" ] ||
		mvfx_die "No maneki-vfx addon at $PROJECT/addons/maneki_vfx. Install it with: $MVFX_SCRIPTS/install-addon.sh --project $PROJECT"
}

mvfx_disk() {
	case $1 in
		res://*) printf '%s/%s\n' "$PROJECT" "${1#res://}" ;;
		*) printf '%s\n' "$1" ;;
	esac
}

mvfx_real() {
	printf '%s/%s\n' "$(cd "$(dirname "$1")" && pwd -P)" "$(basename "$1")"
}

mvfx_name() {
	n=$(basename "$1")
	n=${n%.json}
	printf '%s\n' "${n%.vfx}"
}

mvfx_outdir() {
	if [ ! -d "$PROJECT/.maneki-vfx" ] && ! grep -qs 'maneki-vfx' "$PROJECT/.gitignore"; then
		echo "hint: renders are written to .maneki-vfx/ in the project; add the line .maneki-vfx/ to $PROJECT/.gitignore"
	fi
	mkdir -p "$PROJECT/.maneki-vfx/$1" || mvfx_die "cannot create $PROJECT/.maneki-vfx/$1"
}

mvfx_window_up() {
	grep -q ' - Using Device' "$1" 2>/dev/null
}

mvfx_run() {
	runwin=""
	mvfx_wait "$@"
}

mvfx_run_window() {
	runwin=1
	mvfx_wait "$@"
	if [ "$code" -ne 0 ] && [ "$code" -ne 124 ] && ! mvfx_window_up "$runlog"; then
		code=125
	fi
}

mvfx_wait() {
	runlog=$1
	shift
	"$@" >"$runlog" 2>&1 &
	runpid=$!
	waited=0
	stop=""
	while kill -0 "$runpid" 2>/dev/null; do
		if [ "$waited" -ge "${MVFX_TIMEOUT:-300}" ]; then
			stop=124
		elif [ -n "$runwin" ] && [ "$waited" -ge "${MVFX_START_TIMEOUT:-20}" ]; then
			if mvfx_window_up "$runlog"; then runwin=""; else stop=125; fi
		fi
		if [ -n "$stop" ]; then
			exec 3>&2 2>/dev/null
			pkill -P "$runpid"
			kill "$runpid"
			sleep 1
			kill -9 "$runpid"
			wait "$runpid"
			exec 2>&3 3>&-
			code=$stop
			return
		fi
		sleep 1
		waited=$((waited + 1))
	done
	wait "$runpid"
	code=$?
}

mvfx_no_window() {
	if [ "$waited" -ge "${MVFX_START_TIMEOUT:-20}" ]; then
		what="Godot did not open its window within ${MVFX_START_TIMEOUT:-20} s, so it was stopped."
	else
		what="Godot could not open its window: it quit before drawing anything."
	fi
	printf '%s\n' "$1: $what" \
		"The usual cause is a sandbox that blocks windows. Codex's sandbox does; Cursor's and Gemini CLI's can." \
		"This command has to run outside the sandbox." >&2
	if [ -n "${CODEX_SANDBOX:-}" ]; then
		printf '%s\n' "You are in Codex's sandbox (CODEX_SANDBOX=$CODEX_SANDBOX). Run the same command again with escalated permissions" \
			"(sandbox_permissions \"require_escalated\"), with a reason such as \"open a Godot window to render the effect\"." >&2
	else
		printf '%s\n' "Ask the user to approve running it outside the sandbox, or to run it in their own terminal and tell you when it is done:" >&2
	fi
	printf '%s\n' "  $MVFX_RERUN" \
		"If no sandbox is involved, Godot found no display or GPU here. MVFX_START_TIMEOUT sets the wait in seconds." >&2
}

mvfx_quiet() {
	grep -v -E 'leaked at exit|still in use at exit|ObjectDB instances|^ +at: |^ +GDScript backtrace|^ +\[[0-9]+\] |^Godot Engine v|^$|user://logs|app_userdata/|Condition "ret != noErr" is true'
}

mvfx_addon_version() {
	sed -n 's/^const VERSION := "\(.*\)".*/\1/p' "$1/addons/maneki_vfx/maneki_vfx.gd" 2>/dev/null
}

mvfx_skill_version() {
	v=$(sed -n 2p "$MVFX_SCRIPTS/../SOURCE" 2>/dev/null)
	printf '%s\n' "${v#v}"
}

mvfx_pin() {
	[ -f "$1/addons/maneki_vfx.pin" ] && head -n 1 "$1/addons/maneki_vfx.pin" | tr -cd '0-9A-Za-z.+-'
}

mvfx_updated_from() {
	[ -f "$1/addons/maneki_vfx.updated-from" ] && head -n 1 "$1/addons/maneki_vfx.updated-from" | tr -cd '0-9A-Za-z.+-'
}

mvfx_migrate_text() {
	mvfx_from=$(mvfx_updated_from "$PROJECT")
	[ -n "$mvfx_from" ] || return 1
	mvfx_migrate_line="this project's addon was updated from maneki-vfx $mvfx_from (addons/maneki_vfx.updated-from) and its files are not migrated yet: one that relied on a default changed since then builds differently. Commit, then run: $MVFX_SCRIPTS/migrate.sh --project $PROJECT --write --from $mvfx_from $PROJECT"
	return 0
}

mvfx_vercmp() {
	awk -v a="${1#v}" -v b="${2#v}" 'BEGIN {
		na = split(a, x, "."); nb = split(b, y, ".")
		for (i = 1; i <= 3; i++) {
			p = (i <= na) ? x[i] + 0 : 0; q = (i <= nb) ? y[i] + 0 : 0
			if (p < q) { print -1; exit }
			if (p > q) { print 1; exit }
		}
		print 0
	}'
}

mvfx_skill_update() {
	case $MVFX_SCRIPTS in
		*/.claude/plugins/*) echo "claude plugin marketplace update maneki-vfx && claude plugin update maneki-vfx@maneki-vfx" ;;
		*/.codex/plugins/*) echo "codex plugin marketplace upgrade maneki-vfx && codex plugin add maneki-vfx@maneki-vfx" ;;
		*/.gemini/extensions/*) echo "gemini extensions update maneki-vfx" ;;
		*)
			mvfx_repo=$(cd "$MVFX_SCRIPTS/../../.." 2>/dev/null && pwd -P)
			if [ -n "$mvfx_repo" ] && [ -d "$mvfx_repo/.git" ] && [ -f "$mvfx_repo/addons/maneki_vfx/maneki_vfx.gd" ]; then
				echo "git -C $(mvfx_quote "$mvfx_repo") pull"
			elif grep -qs 'maneki-vfx' "${PROJECT:-.}/skills-lock.json"; then
				echo "npx skills update"
			else
				echo "npx skills update if you installed it with the skills CLI; otherwise paste INSTALL_PROMPT.md into your agent again"
			fi ;;
	esac
}

mvfx_drift() {
	mvfx_a=$(mvfx_addon_version "$PROJECT")
	mvfx_s=$(mvfx_skill_version)
	[ -n "$mvfx_a" ] && [ -n "$mvfx_s" ] && [ "$mvfx_a" != "$mvfx_s" ] || return 1
	mvfx_pinned=$(mvfx_pin "$PROJECT")
	if [ "$(mvfx_vercmp "$mvfx_a" "$mvfx_s")" -lt 0 ]; then
		if [ "$mvfx_pinned" = "$mvfx_a" ]; then
			mvfx_drift_text="the project's addon is pinned to $mvfx_a (addons/maneki_vfx.pin); this skill is $mvfx_s and may write fields that $mvfx_a does not know. To update: $MVFX_SCRIPTS/install-addon.sh --project $PROJECT --update --unpin"
		else
			mvfx_drift_text="the project's addon is $mvfx_a, older than this skill ($mvfx_s). Update it (it shows the changelog and backs up the old one first): $MVFX_SCRIPTS/install-addon.sh --project $PROJECT --update. To stay on $mvfx_a: $MVFX_SCRIPTS/install-addon.sh --project $PROJECT --pin"
		fi
	else
		mvfx_drift_text="the project's addon is $mvfx_a, newer than this skill ($mvfx_s), so the skill's references may miss its new fields and renames. Update the skill: $(mvfx_skill_update)"
	fi
	return 0
}

mvfx_drift_notice() {
	mvfx_drift || return 0
	mvfx_stamp="$PROJECT/.maneki-vfx/version-notice"
	mvfx_seen=$(cat "$mvfx_stamp" 2>/dev/null)
	[ "${1:-}" != always ] && [ "$mvfx_pinned" = "$mvfx_a" ] && return 0
	if [ "${1:-}" = always ] || [ "$mvfx_seen" != "$mvfx_a $mvfx_s" ]; then
		printf 'notice: %s\n' "$mvfx_drift_text" >&2
		mkdir -p "$PROJECT/.maneki-vfx" 2>/dev/null && printf '%s\n' "$mvfx_a $mvfx_s" >"$mvfx_stamp" 2>/dev/null
	fi
	return 0
}
