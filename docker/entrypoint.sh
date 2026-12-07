#!/bin/sh
# Starts the bundled CUPS scheduler when CUPS_PRINTERS names network printers,
# then runs the print server CLI as the unprivileged `bun` user.
set -eu

# Adds a driverless queue. Both generators ask the printer for its formats and
# options, so it must be on. CUPS's `everywhere` needs PDF, Apple raster (URF) or
# full PWG raster attributes; cups-filters' `driverless` also takes printers that
# only accept PWG raster or PostScript.
add_queue() {
  lpadmin -p "$1" -E -v "$2" -m everywhere 2>/tmp/lpadmin.err && return 0
  if lpadmin -p "$1" -E -v "$2" -m "driverless:$2" 2>>/tmp/lpadmin.err; then
    echo "Added printer $1 with the cups-filters driverless driver"
    return 0
  fi
  return 1
}

if [ -n "${CUPS_PRINTERS:-}" ]; then
  mkdir -p /run/cups
  cupsd -f &
  tries=0
  until [ -S /run/cups/cups.sock ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 100 ]; then echo "CUPS did not start" >&2; exit 1; fi
    sleep 0.1
  done

  names=""
  old_ifs=$IFS
  IFS=','
  for pair in $CUPS_PRINTERS; do
    IFS=$old_ifs
    pair=$(echo "$pair" | tr -d '[:space:]')
    [ -n "$pair" ] || continue
    name=${pair%%=*}
    uri=${pair#*=}
    if [ "$name" = "$pair" ] || ! echo "$name" | grep -Eq '^[A-Za-z0-9_.-]+$'; then
      echo "CUPS_PRINTERS: expected name=ipp://printer/path, got '$pair'" >&2
      exit 1
    fi
    case "$uri" in
      ipp://* | ipps://*) ;;
      *) echo "CUPS_PRINTERS: $name needs an ipp:// or ipps:// URI" >&2; exit 1 ;;
    esac
    attempt=1
    until add_queue "$name" "$uri"; do
      if [ "$attempt" -ge 5 ]; then
        echo "Could not add printer $name at $uri: $(grep -v deprecated /tmp/lpadmin.err | tr '\n' ' '); restart the container once it is on" >&2
        lpadmin -x "$name" 2>/dev/null || true # a failed add can leave a queue with no driver
        break
      fi
      echo "Printer $name at $uri did not answer; retrying in 5 s" >&2
      attempt=$((attempt + 1))
      sleep 5
    done
    names="${names:+$names,}$name"
    IFS=','
  done
  IFS=$old_ifs
  export PRINTERS="${PRINTERS:-$names}"
fi

mkdir -p "$DATA_DIR"
chown -R bun:bun "$DATA_DIR"
exec setpriv --reuid=bun --regid=bun --init-groups --inh-caps=-all bun /app/server/src/cli.ts "$@"
