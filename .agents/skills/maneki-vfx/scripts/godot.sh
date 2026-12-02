#!/bin/sh
usage="usage: godot.sh [--project <dir>]   prints the path of a Godot 4 binary (set GODOT_BIN to choose one)"
about="Prints the path of a Godot 4 binary. It looks at GODOT_BIN, then godot and godot4 on PATH, then the macOS
app, then common Linux and Windows (Git Bash) install folders. Exits 1, naming GODOT_BIN, when none is found."

while [ $# -gt 0 ]; do
	case $1 in
		-h|--help) printf '%s\n\n%s\n' "$usage" "$about"; exit 0 ;;
		--project) shift ;;
		*) echo "godot.sh: unknown argument $1" >&2; echo "$usage" >&2; exit 2 ;;
	esac
	[ $# -gt 0 ] && shift
done

is_godot4() {
	[ -n "$1" ] && [ -f "$1" ] && [ -x "$1" ] || return 1
	case $("$1" --version 2>/dev/null | tail -n 1) in
		4.*) return 0 ;;
	esac
	return 1
}

try() {
	if is_godot4 "$1"; then
		printf '%s\n' "$1"
		exit 0
	fi
}

if [ -n "${GODOT_BIN:-}" ]; then
	bin=$GODOT_BIN
	case $bin in *.app|*.app/) bin="${bin%/}/Contents/MacOS/Godot" ;; esac
	try "$bin"
	echo "godot.sh: GODOT_BIN is set to $GODOT_BIN, which is not an executable Godot 4 binary." >&2
	exit 1
fi

for name in godot godot4 Godot godot.exe godot4.exe; do
	p=$(command -v "$name" 2>/dev/null) && try "$p"
done

try /Applications/Godot.app/Contents/MacOS/Godot
try "$HOME/Applications/Godot.app/Contents/MacOS/Godot"
for p in /Applications/Godot*.app/Contents/MacOS/Godot "$HOME"/Applications/Godot*.app/Contents/MacOS/Godot \
	"$HOME/Library/Application Support/Steam/steamapps/common/Godot Engine/Godot.app/Contents/MacOS/Godot"; do
	try "$p"
done

for p in /usr/bin/godot /usr/local/bin/godot /usr/bin/godot4 /usr/local/bin/godot4 "$HOME/.local/bin/godot" \
	/snap/bin/godot /snap/bin/godot4 /var/lib/flatpak/exports/bin/org.godotengine.Godot \
	"$HOME/.local/share/flatpak/exports/bin/org.godotengine.Godot" \
	"$HOME/.steam/steam/steamapps/common/Godot Engine/godot.x86_64" \
	/opt/godot*/Godot_v4*_linux.x86_64 /opt/godot*/godot "$HOME"/Godot*/Godot_v4*_linux.x86_64 \
	"$HOME"/Downloads/Godot_v4*_linux.x86_64 "$HOME"/Downloads/Godot_v4*/Godot_v4*_linux.x86_64; do
	try "$p"
done

for p in "/c/Program Files/Godot/"Godot_v4*_win64_console.exe "/c/Program Files/Godot/"Godot_v4*_win64.exe \
	"/c/Program Files/Godot/Godot.exe" "$HOME/scoop/apps/godot/current/godot.exe" \
	"$HOME/AppData/Local/Microsoft/WinGet/Links/godot.exe" \
	"$HOME"/Godot*/Godot_v4*_win64_console.exe "$HOME"/Downloads/Godot_v4*/Godot_v4*_win64_console.exe \
	"$HOME"/Downloads/Godot_v4*_win64_console.exe \
	"/c/Program Files (x86)/Steam/steamapps/common/Godot Engine/godot.windows.opt.tools.64.exe"; do
	try "$p"
done

echo "godot.sh: no Godot 4 found. Install Godot 4.7 or later (https://godotengine.org/download) or set GODOT_BIN to its binary, e.g. export GODOT_BIN=/path/to/Godot" >&2
exit 1
