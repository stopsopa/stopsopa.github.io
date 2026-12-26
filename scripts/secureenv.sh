

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

cd "${_dir}"

export NODE_OPTIONS=


if [ "${1}" != "encode" ] && [ "${1}" != "decode" ]; then

    echo "argument should be 'encode' or 'decode'"
    exit 1;
fi

# check early, before asking for the password - no point to bother the user when the tool is missing
if ! command -v securenv >/dev/null 2>&1; then

    cat <<EEE
${0} error: cli tool 'securenv' not found in PATH

How to install:

  1. download binary for your platform (each release lists curl / wget commands and SHA-256 checksums):
       https://github.com/stopsopa/securenv/releases

  2. move it to PATH and make it executable:
       sudo cp securenv /usr/local/bin/securenv
       sudo chmod a+x /usr/local/bin/securenv

  3. verify:
       securenv --help

  later update with: sudo securenv --update

EEE
    exit 1
fi

# generated with (open to change it):
# https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh
source "bash/auth/auth.sh" "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh" --html --map password PASSWORD <<EEE
<script src="https://stopsopa.github.io/alert-webcomponent/alert-box.js"></script>

<div style="max-width: 1000px; margin: 0 auto">
<alert-box type="important" alert="Environment variables">
  Provide password for securenv
</alert-box>
</div>
EEE

if [ "${PASSWORD}" = "" ]; then
    echo "PASSWORD is not obtained via bash/auth/auth.sh"
    exit 1
fi

if [ "${1}" = "encode" ]; then
    securenv encrypt .env .env.enc  --mask ENCODEMASK --password="${PASSWORD}"
else
    securenv decrypt .env.enc .env  --mask ENCODEMASK --password="${PASSWORD}"
fi


