
#
# Demo of auth.sh --json: captures 3 values typed (or autofilled by Bitwarden) in the browser as one json.
# Can be called from any directory.
#
# Before running start the server with the landing page in another terminal:
#
#   /bin/bash bash/auth/server.sh
#
# Examples:
#
#   /bin/bash bash/auth/json.sh
#       default browser
#
#   /bin/bash bash/auth/json.sh --browser Firefox
#       particular browser
#
#   AUTH_DEMO_PORT=9000 /bin/bash bash/auth/json.sh
#       when server.sh was started with the same AUTH_DEMO_PORT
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

export NODE_OPTIONS=

# STEP 2: url of the static landing page (served by server.sh)
URL="http://localhost:${AUTH_DEMO_PORT:-8765}/index.html"

# STEP 3: make sure the landing page is reachable (server.sh is running)
if ! curl -s -o /dev/null "${URL}"; then

  echo "${0} error: landing page URL=>${URL}< is not reachable, start it first: /bin/bash ${_DIR}/server.sh" >&2

  exit 1
fi

# STEP 4: get the values. The browser shows 3 inputs: username, password, extra_data.
# After pressing "Send to CLI" auth.sh (because it is SOURCED, not executed) assigns one line of json
# to the variable JSON_STDOUT of this shell:
#   {"username":"...","password":"...","extra_data":"..."}
# On error (timeout, wrong arguments...) auth.sh prints the message to stderr and terminates this script
# with exit code 1 - so no check is needed here.
# "${@}" (e.g. --browser Firefox) goes before --json, because --json takes all following values as fields
#
# --html + heredoc: raw html from stdin is shown on the page above the generated fields.
# Without the --html flag stdin is not read at all (then remove also the heredoc).
# <script> tags in that html are executed by the page - here it loads <alert-box> web component from cdn
# (https://stopsopa.github.io/alert-webcomponent/).
# Shell variables are expanded in it (like ${URL} below),
# use <<'EEE' (quoted delimiter) to pass the text without expanding anything.
source "${_DIR}/auth.sh" "${URL}" "${@}" --html --json username password extra_data <<EEE
<script src="https://stopsopa.github.io/alert-webcomponent/alert-box.js"></script>
<!-- the html is rendered above the form in full width of the page - the width is limited here -->
<div style="max-width: 1000px; margin: 0 auto">
<alert-box type="warning" alert="Production">
  These credentials give <strong>write access</strong> to the production database.
</alert-box>
<alert-box type="tip" data-oneline>Let Bitwarden fill the fields in.</alert-box>
<h2>Custom html from json.sh</h2>
<p>
  This block was passed through <b>stdin</b> of auth.sh from the page <a href="${URL}">${URL}</a>.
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
