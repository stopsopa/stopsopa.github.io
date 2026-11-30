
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
# Before running start the server with the landing page in another terminal:
#
#   /bin/bash bash/auth/server.sh
#
# Examples:
#
#   /bin/bash bash/auth/env_vars.sh
#       default browser
#
#   /bin/bash bash/auth/env_vars.sh --browser Firefox
#       particular browser
#
#   AUTH_DEMO_PORT=9000 /bin/bash bash/auth/env_vars.sh
#       when server.sh was started with the same AUTH_DEMO_PORT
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

export NODE_OPTIONS=

# STEP 2-3: nothing to do - url of the landing page is built by auth.sh:
#   ${GITHUB_SOURCES_PREFIX}/auth.html<first argument of auth.sh>
# GITHUB_SOURCES_PREFIX comes from .env in the root of the project.
# To run this demo against the local server (/bin/bash bash/auth/server.sh):
#   GITHUB_SOURCES_PREFIX="http://localhost:8765" /bin/bash bash/auth/env_vars.sh

# STEP 4: get the values. --map takes pairs: <field in the browser> <name of env var>.
# The browser shows 3 inputs: username, password, extra_data.
# After pressing "Send to CLI" auth.sh (because it is SOURCED, not executed) exports
# ENV_TARGET_USERNAME, ENV_TARGET_PASSWORD and ENV_TARGET_EXTRA_DATA into this shell.
# On error (timeout, wrong arguments...) auth.sh prints the message to stderr and terminates this script
# with exit code 1 - so no check is needed here.
# "${@}" (e.g. --browser Firefox) goes before --map, because --map takes all following values as pairs
#
# --html + heredoc: raw html from stdin is shown on the page above the generated fields.
# Without the --html flag stdin is not read at all (then remove also the heredoc).
# <script> tags in that html are executed by the page - here it loads <alert-box> web component from cdn
# (https://stopsopa.github.io/alert-webcomponent/).
# Shell variables are expanded in it (like ${0} below),
# use <<'EEE' (quoted delimiter) to pass the text without expanding anything.
source "${_DIR}/auth.sh" "?test=abc&two=val#some_hash" "${@}" --html --map username ENV_TARGET_USERNAME password ENV_TARGET_PASSWORD extra_data ENV_TARGET_EXTRA_DATA <<EEE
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
