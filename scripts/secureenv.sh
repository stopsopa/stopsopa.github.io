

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

source "bash/auth/auth.sh" "?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh" --html --map password PASSWORD <<EEE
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


