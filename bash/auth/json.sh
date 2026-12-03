
#
# Demo of auth.sh --json: captures 3 values typed (or autofilled by Bitwarden) in the browser as one json.
# Can be called from any directory.
#
# Examples:
#
#   /bin/bash bash/auth/json.sh
#       default browser
#
#   /bin/bash bash/auth/json.sh --browser Firefox
#       particular browser
#
#   PROD_SCHEMA="http" PROD_HOSTNAME="localhost" PROD_PORT="<port>" /bin/bash bash/auth/json.sh
#       landing page from another server instead of the one from .env
#

# STEP 1: find the directory of this script, to call auth.sh no matter from where this script is called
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

source "${_DIR}/auth.sh" "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh" --html --json username password extra_data <<EEE
<script src="https://stopsopa.github.io/alert-webcomponent/alert-box.js"></script>
<!-- the html is rendered above the form in full width of the page - the width is limited here -->
<div style="max-width: 1000px; margin: 0 auto">
<alert-box type="warning" alert="Production">
  These credentials give <strong>write access</strong> to the production database.
</alert-box>
<alert-box type="tip" data-oneline>Let Bitwarden fill the fields in.</alert-box>
<h2>Custom html from json.sh</h2>
<p>
  This block was passed through <b>stdin</b> of auth.sh by ${0}.
  <br />
  Fill in credentials of <span style="color: red">production</span> database.
</p>
</div>
EEE

# STEP 5: use the json. Here: extract one value with node (json goes through stdin, not through arguments,
# to not expose it in the list of processes)
USERNAME="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).username)' <<< "${JSON_STDOUT}")"

# STEP 6: just print it to prove it arrived - never do that in real script
cat <<EEE

  JSON_STDOUT: >${JSON_STDOUT}<

  username extracted from json: >${USERNAME}<

EEE
