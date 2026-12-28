set -eu
umask 077
test -f "$FORKETTE_STATE/identity.json" || { echo 'Pair the agent first.' >&2; exit 1; }
test "$(id -u)" != 0 || { echo 'Install under an unprivileged service user.' >&2; exit 1; }
# Allow spaces, reject unit specifiers, XML delimiters, quotes and newlines.
case "$FORKETTE_BINARY$FORKETTE_STATE" in
  *[!a-zA-Z0-9_./\ -]*) echo 'Use simple absolute installation and state paths.' >&2; exit 1 ;;
esac
case "$(uname -s)" in
 Linux)
    dir="$HOME/.config/systemd/user"
    mkdir -p "$dir"
    set -C
    cat > "$dir/forkette-agent.service" <<EOF
[Unit]
Description=Forkette Git review agent
After=network-online.target

[Service]
ExecStart="$FORKETTE_BINARY" run --state "$FORKETTE_STATE"
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths="$FORKETTE_STATE"

[Install]
WantedBy=default.target
EOF
    systemctl --user daemon-reload
    systemctl --user enable --now forkette-agent.service
    ;;
 Darwin)
    dir="$HOME/Library/LaunchAgents"
    mkdir -p "$dir"
    plist="$dir/dev.forkette.agent.plist"
    set -C
    cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>dev.forkette.agent</string>
<key>ProgramArguments</key><array><string>$FORKETTE_BINARY</string><string>run</string><string>--state</string><string>$FORKETTE_STATE</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict></plist>
EOF
    launchctl bootstrap "gui/$(id -u)" "$plist"
    ;;
 *) echo 'No installer for this platform.' >&2; exit 1 ;;
esac
