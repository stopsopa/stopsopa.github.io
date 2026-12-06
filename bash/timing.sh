
# Minimal step timer for top level scripts (build.sh, dev.sh).
# Created to find which steps of "xx build" / "xx dev" take the most time.
#
# Steps:
#   1. source it - the clock starts
#   2. after every step call _timing_mark "label" - records time since previous mark (or since source)
#   3. at the end call _timing_report - prints table: seconds, % of total, label
#
# Usage:
#
#   source bash/timing.sh
#   npx tsc
#   _timing_mark "npx tsc"
#   /bin/bash scripts/template.sh
#   _timing_mark "scripts/template.sh"
#
#   _timing_report                      # prints report to stdout
#   _timing_report var/timing-build.log # prints and also saves it to the file
#
# Uses perl for sub-second time because bash 3.2 (macOS) has no EPOCHREALTIME.
# Background processes (&) are not measured, only time spent in the main script between marks.

_timing_now() {
  perl -MTime::HiRes=time -e 'printf "%.3f", time'
}

_TIMING_START="$(_timing_now)"
_TIMING_LAST="${_TIMING_START}"
_TIMING_LABELS=()
_TIMING_SECONDS=()

# record time elapsed since previous mark under given label
_timing_mark() {
  local NOW
  NOW="$(_timing_now)"
  _TIMING_LABELS+=("${1}")
  _TIMING_SECONDS+=("$(perl -e 'printf "%.3f", $ARGV[0] - $ARGV[1]' "${NOW}" "${_TIMING_LAST}")")
  _TIMING_LAST="${NOW}"
}

# print table of all marks, optionally save it to file given as first argument
_timing_report() {
  local TOTAL REPORT I
  TOTAL="$(perl -e 'printf "%.3f", $ARGV[0] - $ARGV[1]' "${_TIMING_LAST}" "${_TIMING_START}")"
  REPORT="$(
    for I in "${!_TIMING_LABELS[@]}"; do
      perl -e 'printf "  %8.3fs  %5.1f%%  %s\n", $ARGV[0], ($ARGV[1] > 0 ? 100 * $ARGV[0] / $ARGV[1] : 0), $ARGV[2]' \
        "${_TIMING_SECONDS[${I}]}" "${TOTAL}" "${_TIMING_LABELS[${I}]}"
    done
    printf "  %8.3fs  100.0%%  TOTAL\n" "${TOTAL}"
  )"

  cat <<EEE

  timing report:

${REPORT}

EEE

  if [[ -n "${1}" ]]; then
    mkdir -p "$(dirname "${1}")"
    echo "${REPORT}" > "${1}"
  fi
}
