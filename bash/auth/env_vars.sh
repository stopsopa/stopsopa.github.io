
#
# Demo of sourced auth.sh --map: captures 3 values typed (or autofilled by Bitwarden) in the browser
# and exports them as env vars with one line:
#
#   field in the browser    env var
#   username                ENV_TARGET_USERNAME
#   password                ENV_TARGET_PASSWORD
#   extra_data              ENV_TARGET_EXTRA_DATA
#
# Can be called from any directory.
# NOTICE: when executed with /bin/bash the variables are exported only inside this script.
# To have them in your own script copy step 4 there.
#
# Examples:
#
#   /bin/bash bash/auth/env_vars.sh
#       default browser
#
#   /bin/bash bash/auth/env_vars.sh --browser Firefox
#       particular browser
#
#   PROD_SCHEMA="http" PROD_HOSTNAME="localhost" PROD_PORT="<port>" /bin/bash bash/auth/env_vars.sh
#       landing page from another server instead of the one from .env
#

# STEP 1: find the directory of this script, to find auth.sh no matter from where this script is called
_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    _SCRIPT="${0}"
    _BINARY="/bin/sh"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    _SCRIPT="${BASH_SOURCE[0]}"
    _BINARY="/bin/bash"
    ;;
esac
_PWD="$(pwd)"

export PROD_SCHEMA="https" 
export PROD_HOSTNAME="stopsopa.github.io.com" 
export PROD_PORT="4339" 

export NODE_OPTIONS=

source "${_DIR}/auth.sh" "?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh" "${@}" --html --map username ENV_TARGET_USERNAME password ENV_TARGET_PASSWORD extra_data ENV_TARGET_EXTRA_DATA <<EEE
<script src="https://stopsopa.github.io/alert-webcomponent/alert-box.js"></script>
<!-- the html is rendered above the form in full width of the page - the width is limited here -->
<div style="max-width: 1000px; margin: 0 auto">
<alert-box type="important" alert="Environment variables">
  The values will be exported in the calling shell as
  <ul>
    <li>ENV_TARGET_USERNAME</li>
    <li>ENV_TARGET_PASSWORD</li>
    <li>ENV_TARGET_EXTRA_DATA</li>
  </ul>
</alert-box>
<h2>Custom html from env_vars.sh</h2>
<p>
  This block was passed through <b>stdin</b> of auth.sh by ${0}.
  <br />
  Values will be exported as <b>ENV_TARGET_USERNAME</b>, <b>ENV_TARGET_PASSWORD</b> and <b>ENV_TARGET_EXTRA_DATA</b>.
</p>
</div>
EEE

# STEP 5: just print them to prove they arrived - never do that in real script
cat <<EEE

  ENV_TARGET_USERNAME:   >${ENV_TARGET_USERNAME}<
  ENV_TARGET_PASSWORD:   >${ENV_TARGET_PASSWORD}<
  ENV_TARGET_EXTRA_DATA: >${ENV_TARGET_EXTRA_DATA}<

EEE

source "${_DIR}/auth.sh" "?test=abc&two=val#some_hash" "${@}" --map password ENV_TARGET_PASSWORD

# STEP 5: just print them to prove they arrived - never do that in real script
cat <<EEE

  ENV_TARGET_PASSWORD:   >${ENV_TARGET_PASSWORD}<

EEE

source "${_DIR}/auth.sh" "?test=abc&two=val#some_hash" "${@}" --map username ENV_TARGET_USERNAME

# STEP 5: just print them to prove they arrived - never do that in real script
cat <<EEE

  ENV_TARGET_USERNAME:   >${ENV_TARGET_USERNAME}<

EEE
