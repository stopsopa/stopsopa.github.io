

#
# Opens the browser on given static landing page, lets the user type the password there
# (or lets password manager extension like Bitwarden autofill it) and prints that password to stdout.
#
# Purpose: delegate delivering passwords from the password manager to cli scripts
# using its browser integration. No backend needed - the landing page is static html (see auth.html).
# The listener on 127.0.0.1 and the output formats are implemented in auth.ts - this script wraps it
# and adds the "sourced" mode which exports the values directly to the calling shell.
#
# Only the values are printed to stdout, all other messages go to stderr.
# Can be called from any directory.
#
# URL of the landing page is built as:
#
#   ${CLIAUTH_SCHEMA}://${CLIAUTH_HOSTNAME}[:${CLIAUTH_PORT}]/auth.html<first argument>
#
#   CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT - OPTIONAL, defaults are hardcoded in this script:
#         CLIAUTH_SCHEMA="https"
#         CLIAUTH_HOSTNAME="stopsopa.github.io"
#         CLIAUTH_PORT="443"
#       which gives https://stopsopa.github.io/auth.html...
#       So nothing has to be defined to use the public page - that is on purpose, to not require
#       these variables in .env of every project which uses this script.
#       To override: define them in .env in the root of the project (optional file, read through
#       bash/exportsource.sh) or export them in the environment.
#       Order: exported in the environment > .env > hardcoded default (each variable separately).
#       The port is added to the url only when it is not default for the schema:
#       not for https + 443, not for http + 80, not when CLIAUTH_PORT is empty.
#       The script fails when CLIAUTH_SCHEMA is not "http" or "https" or CLIAUTH_PORT is not a number.
#       Variables already exported in the environment win over .env, that is the way to run it
#       against any other server which serves /auth.html and /public/preprocessed.js
#       (e.g. local dev server of this project):
#         CLIAUTH_SCHEMA="http" CLIAUTH_HOSTNAME="localhost" CLIAUTH_PORT="<port>" /bin/bash bash/auth/json.sh
#   first argument - REQUIRED, everything what should be after /auth.html: query and/or hash in one string.
#       It has to start with ? or #, e.g. "?test=abc&two=val#some_hash", "?db=prod", "#only_hash"
#       (when you need nothing pass just "?"). The script fails when it is empty.
#       The query and the hash stay in the address bar of the page, so they can be used
#       by password manager to match the right entry or by your logic in onDelivered() in auth.html.
#
# Server: the only server this script needs is the temporary listener on 127.0.0.1 (inside auth.ts).
#   It is launched by this script and closed when this script ends (values delivered, timeout or error),
#   both moments are printed to stderr:
#     auth.ts: listener launched on http://127.0.0.1:54321/ (timeout 120 sec)
#     auth.ts: listener on http://127.0.0.1:54321/ closed (exit code 0)
#   Port: by default the system picks a free port (no collision possible).
#   AUTH_PORT=4567 forces particular port - when it is taken by another server the script fails with an error.
#
# Terminal mode: CLIAUTH_NO_BROWSER=true - for pure terminal environment (ssh, no browser available).
#   No listener is launched and no browser is opened. Instead (everything on stderr, stdout stays for the values):
#     1. the url which would be opened in the browser is printed
#     2. the name of the login item in Bitwarden (the first argument: "?p=...&s=...") is printed,
#        to find the values in the password manager manually
#     3. the fields are asked one by one in the terminal (read from /dev/tty, so it works also
#        inside $(...) and with --html heredoc). Field with "pass", "secret" or "token" in the name is not echoed.
#   After the last field everything continues as usual: the same output, also in sourced mode.
#   --html, --browser, AUTH_TIMEOUT and AUTH_PORT are ignored in this mode. Ctrl+C cancels (exit 1).
#   Only the exact value "true" switches it on.
#     CLIAUTH_NO_BROWSER=true /bin/bash bash/auth/env_vars.sh
#     export CLIAUTH_NO_BROWSER=true      # e.g. in the profile of a server without a browser
#
# Help page: --help (or -h) prints it to stdout (exit 0). No arguments at all: the same page on stderr and exit 1
#   (stderr, to not let PASSWORD="$(/bin/bash bash/auth/auth.sh)" capture the help as the value).
#
# Generator link: --generate <script> [extra query]
#   Doesn't capture anything, opens nothing - only prints (stdout) the url of the generator on the landing page
#   for given script of the current project. The user opens it, creates the login item in Bitwarden
#   and gets the "?p=...&s=..." string (the first argument for this script) with the ready snippet.
#     project - "git remote get-url origin" of the repository this script lives in,
#               normalised to https://<host>/<owner>/<repo> (ssh form and .git suffix are handled)
#     script  - first argument after --generate: path of the script relative to the root of the project.
#               The file has to exist (protection against typos - Bitwarden item is matched by that path).
#     extra query - optional, added as is after "&" (other parameters of the generator, see SPEC.md)
#
#   /bin/bash bash/auth/auth.sh --generate scripts/secureenv.sh
#       https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh
#
#   /bin/bash bash/auth/auth.sh --generate scripts/secureenv.sh "fields=abcc:ABCC&mode=json"
#       https://stopsopa.github.io/auth.html?project=https://github.com/stopsopa/stopsopa.github.io&script=scripts/secureenv.sh&fields=abcc:ABCC&mode=json
#
# Examples:
#
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash")"
#       default browser
#
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser Firefox)"
#   PASSWORD="$(BROWSER=Firefox /bin/bash bash/auth/auth.sh "?a=b#my_hash")"
#       particular browser by name (macOS: application name, linux/windows: name of the binary from PATH)
#       Name is portable between machines - prefer it. Use a path (below) only to pin one particular install,
#       e.g. when there are few versions of the same browser.
#
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "/Applications/Firefox.app")"
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "/Applications/Firefox Developer Edition.app")"
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "/Applications/Google Chrome.app")"
#       macOS: particular browser by path - it has to be the path to the application bundle (*.app),
#       because the value is passed to "open -a <browser> <url>".
#       WARNING: path to the binary inside of the bundle (/Applications/Firefox.app/Contents/MacOS/firefox)
#       will not work here.
#
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "/usr/bin/firefox")"
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "/usr/bin/google-chrome")"
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "/snap/bin/chromium")"
#       linux: particular browser by full path to its binary, it is executed as "<browser> <url>"
#
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "C:/Program Files/Mozilla Firefox/firefox.exe")"
#   PASSWORD="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --browser "C:/Program Files/Google/Chrome/Application/chrome.exe")"
#       windows (git bash): particular browser by full path to its binary, it is executed as "<browser> <url>"
#
#   PASSWORD="$(BROWSER="/usr/bin/firefox" /bin/bash bash/auth/auth.sh "?a=b#my_hash")"
#       every path above can be passed also through BROWSER env var (--browser wins when both are given)
#
#   PASSWORD="$(AUTH_TIMEOUT=30 /bin/bash bash/auth/auth.sh "?a=b#my_hash")"
#       give up after 30 sec (default 120)
#
#   JSON_STDOUT="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --json username password extra_data)"
#       more fields: the page shows one input per field, stdout is one line of json:
#       {"username":"...","password":"...","extra_data":"..."}
#
#   source bash/auth/auth.sh "?a=b#my_hash" --json username password extra_data
#       SOURCED with --json: nothing is printed to stdout, the same json is assigned to the variable
#       ${JSON_STDOUT} of the calling shell (the name is fixed, the variable is not exported).
#       On error: the same behaviour as in sourced --map described below (calling script is terminated).
#       see json.sh
#
#   source bash/auth/auth.sh "?a=b#my_hash" --map username MY_USER password MY_PASS
#       SOURCED with --map: pairs <field> <ENV>, the page shows one input per field
#       and the values are exported straight to the calling shell: in the next line
#       ${MY_USER} and ${MY_PASS} are available (existing variables with these names are overridden).
#       Nothing is printed to stdout.
#       On error: message is printed to stderr and the calling script is terminated (exit 1),
#       so no check is needed after this line.
#       (when sourced directly in interactive terminal it does "return 1" instead, to not close the terminal)
#       see env_vars.sh
#
#   ENV_VARS="$(/bin/bash bash/auth/auth.sh "?a=b#my_hash" --map username MY_USER password MY_PASS)"
#       EXECUTED with --map: nothing is exported, stdout is in .env format:
#       MY_USER='...'
#       MY_PASS='...'
#
#   source bash/auth/auth.sh "?a=b#my_hash" --html --map password MY_PASS <<EEE
#   <h2>Production database</h2>
#   <p>Password of user <b>admin</b></p>
#   EEE
#       --html: html from stdin (heredoc) is shown on the page above the generated fields.
#       Works in every mode (also executed, also with --json and without it).
#       It is a flag (stdin is not read without it) on purpose: reading stdin always would hang
#       or steal the input of the calling script when its stdin is not a terminal.
#       <script> tags in that html (inline and with src) are executed by the page,
#       so it can load e.g. web components from cdn - see json.sh and env_vars.sh
#
#   Field names: only a-z A-Z 0-9 _ . Field with "pass", "secret" or "token" in the name is masked in the browser.
#   --browser and --html can be combined with --json or --map (put them before --json / --map).
#
#   After the values are delivered the page tries to close its tab (see onDelivered() in auth.html).
#   The same when this script ends without the values - Ctrl+C in the terminal, timeout
#   (see onCancelled() in auth.html, the page watches the listener through GET /wait).
#
# Exit codes: 0 - values printed/exported, 1 - error or timeout
#
# How the sourced mode with --map works:
#   1. auth.ts prints ENV='value' lines (values in single quotes, safe to source)
#   2. they are saved to temporary file (mktemp - readable only by the current user)
#   3. bash/exportsource.sh turns that file into "export ENV='value'" lines
#   4. the temporary file is removed
#   5. export lines are evaluated in the calling shell
#
# All logic is in a function with local variables, to not overwrite variables of the calling script
# (like _DIR) when this file is sourced. Only ___AUTH_* names are used outside and they are removed at the end.
#

# "true" when this file is sourced, "false" when executed
___AUTH_SOURCED="false"

if [[ -n "${BASH_VERSION}" && "${BASH_SOURCE[0]}" != "${0}" ]]; then

  ___AUTH_SOURCED="true"
fi

if [[ -n "${ZSH_VERSION}" && "${ZSH_EVAL_CONTEXT}" == *:file* ]]; then

  ___AUTH_SOURCED="true"
fi

# Whole logic of the script. Arguments: the same as arguments of the script.
# Returns 0 on success, 1 on error (after printing the message to stderr).
___auth_main() {

  local _SUFFIX _PREFIX _URL _ENV _SCHEMA _HOST _PORT _SHELL _DIR _0 _SCRIPT _BINARY _ROOT _ARG _MAP _JSON _OUT _TMP _EXPORTS _CODE _GENERATE _GEN_SCRIPT _GEN_EXTRA _GEN_REMOTE _GEN_PROJECT _HELP _GREEN _RESET _DEFAULT_SCHEMA _DEFAULT_HOSTNAME _DEFAULT_PORT

  _SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
  _SHELL="$(basename ${_SHELL//-/})"
  case ${_SHELL} in
    zsh)
      _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
      _0="$( basename "${(%):-%N}" )"
      _SCRIPT="${(%):-%x}"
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

  _ROOT="$(cd "${_DIR}/../.." && pwd)"

  # ${_SCRIPT} instead of ${0} in error messages: when sourced ${0} is the name of the calling script

  # help page: --help (stdout, code 0) or no arguments at all (stderr, code 1).
  # No arguments -> stderr + error on purpose: PASSWORD="$(/bin/bash auth.sh)" must not capture the help as the value
  if [[ "${#}" == "0" || "${1}" == "--help" || "${1}" == "-h" ]]; then

    # the help is long - the skill and its home project go first, in green, to not get lost
    # (local names with underscore: not to overwrite GREEN / RESET of the calling shell when sourced)
    # green background + black text: plain green text was barely visible on light terminal themes
    _GREEN=$'\033[42m\033[30m'

    _RESET=$'\033[0m'

    _HELP="$(cat <<EEE
${_GREEN}
Skill securenv-xx - home project: https://github.com/stopsopa/stopsopa.github.io

  Ready use case of this library: "xx secureenv" command (encode .env -> .env.enc, decode .env.enc -> .env
  with securenv cli, password delivered by this script).
  The skill "securenv-xx" mounts it in xx.ts of any project (brings needed files, adds the command to xx.ts,
  uses --generate to set up the Bitwarden item).
${_RESET}
cliauth (${_SCRIPT}) - delivers values (passwords) from password manager (Bitwarden) to cli scripts
through the browser: opens static landing page /auth.html, the values typed / autofilled there
are printed to stdout or exported to the calling shell. No backend needed.

Usage:

  /bin/bash ${_SCRIPT} "?query=string#hash" [--browser <name>] [--html] [--json <field> ... | --map <field> <ENV> ...]
  source    ${_SCRIPT} "?query=string#hash" [--browser <name>] [--html] [--json <field> ... | --map <field> <ENV> ...]
  /bin/bash ${_SCRIPT} --generate <script> [extra query]
  /bin/bash ${_SCRIPT} --help

  first argument   everything what goes after /auth.html, has to start with ? or # (just "?" when nothing needed).
                   Password manager matches the login item by it, normally "?p=<project>&s=<script>" - see --generate
  --browser <name> particular browser (name or path), also BROWSER env var
  --html           html from stdin (heredoc) is shown on the page above the fields
  --json <field>.. executed: one line of json on stdout, sourced: json in \${JSON_STDOUT}
  --map <field> <ENV>..
                   executed: ENV='value' lines on stdout, sourced: variables exported to the calling shell
  (no --json / --map: one field, its value on stdout)

Examples:

  PASSWORD="\$(/bin/bash ${_SCRIPT} "?p=github.com/owner/repo&s=scripts/my.sh")"

  source ${_SCRIPT} "?p=github.com/owner/repo&s=scripts/my.sh" --map username MY_USER password MY_PASS

  source ${_SCRIPT} "?p=github.com/owner/repo&s=scripts/my.sh" --html --map password PASSWORD <<EOF
  <h2>Password for my script</h2>
  EOF

--generate <script> [extra query]

  Start here when you add this library to a new script.
  Specify the path to the script in which you will use this library (relative to the root of the project,
  the file has to exist) and it will generate (print to stdout) the link to the generator on the landing page:

    /bin/bash ${_SCRIPT} --generate scripts/secureenv.sh

    https://stopsopa.github.io/auth.html?project=https://github.com/owner/repo&script=scripts/secureenv.sh

  "project" is taken from "git remote get-url origin" of this repository, "script" is the given path.
  Open that link: it guides through creating the login item in Bitwarden for that script
  and gives ready snippet with the first argument ("?p=...&s=...") to paste into the script.
  Nothing is captured and no browser is opened in this mode.
  [extra query] - other parameters of the generator, added as is, e.g.:

    /bin/bash ${_SCRIPT} --generate scripts/secureenv.sh "fields=abcc:ABCC&mode=json"

Env vars (all optional):

  CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT
                          where /auth.html is, hardcoded defaults: "https", "stopsopa.github.io", "443"
                          (https://stopsopa.github.io/auth.html). Each one is overridable:
                          environment > .env in the root of the project > default, e.g.:
                          CLIAUTH_SCHEMA="http" CLIAUTH_HOSTNAME="localhost" CLIAUTH_PORT="8080" /bin/bash ${_SCRIPT} ...
  CLIAUTH_NO_BROWSER=true terminal mode (ssh, no browser): fields are asked in the terminal
  AUTH_TIMEOUT=120        seconds to wait for the values
  AUTH_PORT               force port of the temporary listener on 127.0.0.1 (default: free port)
  BROWSER                 the same as --browser

More: comment at the top of ${_SCRIPT}

EEE
)"

    if [[ "${#}" == "0" ]]; then

      printf '%s\n\n' "${_HELP}" >&2

      echo "${_SCRIPT} error: no arguments given - help printed above" >&2

      return 1
    fi

    printf '%s\n\n' "${_HELP}"

    return 0
  fi

  # --generate <script> [extra query]: only print the url of the generator (handled below, when the prefix is known)
  _GENERATE="false"

  if [[ "${1}" == "--generate" ]]; then

    _GENERATE="true"
  fi

  # first argument: what goes after /auth.html (query and/or hash), required
  _SUFFIX="${1}"

  if [[ "${_GENERATE}" == "false" && "${_SUFFIX}" != "?"* && "${_SUFFIX}" != "#"* ]]; then

    echo "${_SCRIPT} error: first argument (query and/or hash to add after /auth.html) is required and has to start with ? or #, it is _SUFFIX=>${_SUFFIX}<, usage: /bin/bash ${_SCRIPT} \"?query=string#hash\" [--browser <name>] [--html] [--json <field> ... | --map <field> <ENV> ...] or /bin/bash ${_SCRIPT} --generate <script> [extra query]" >&2

    return 1
  fi

  # from now on "${@}" are only the arguments for auth.ts after the url
  shift

  # required by the sourced mode with --map, checked always and early to not find it out after typing the values
  if [[ ! -f "${_ROOT}/bash/exportsource.sh" ]]; then

    echo "${_SCRIPT} error: required script >${_ROOT}/bash/exportsource.sh< doesn't exist" >&2

    return 1
  fi

  # HARDCODED DEFAULTS of CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT - the public landing page
  # https://stopsopa.github.io/auth.html. Each one is overridable (separately):
  #   exported in the environment > .env in the root of the project > these defaults
  # The default port is used only together with the default schema (it is the port of that schema):
  # CLIAUTH_SCHEMA="http" without CLIAUTH_PORT means port 80, not http://host:443
  _DEFAULT_SCHEMA="https"

  _DEFAULT_HOSTNAME="stopsopa.github.io"

  _DEFAULT_PORT="443"

  # read the variables from .env (optional file) in a subshell: other variables from .env are not leaked
  # to the calling shell. exportsource.sh without override mode: value already exported in the environment wins
  # (CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT - one per line, in this order)
  # Hardcoded defaults (above) are used for what is defined neither in the environment nor in .env -
  # to not require these variables in every project.
  _ENV="$(
    if [[ -f "${_ROOT}/.env" ]]; then
      eval "$(/bin/bash "${_ROOT}/bash/exportsource.sh" "${_ROOT}/.env")"
    fi
    CLIAUTH_SCHEMA="${CLIAUTH_SCHEMA:-${_DEFAULT_SCHEMA}}"
    CLIAUTH_HOSTNAME="${CLIAUTH_HOSTNAME:-${_DEFAULT_HOSTNAME}}"
    if [[ -z "${CLIAUTH_PORT}" && "${CLIAUTH_SCHEMA}" == "${_DEFAULT_SCHEMA}" ]]; then
      CLIAUTH_PORT="${_DEFAULT_PORT}"
    fi
    printf '%s\n%s\n%s\n' "${CLIAUTH_SCHEMA}" "${CLIAUTH_HOSTNAME}" "${CLIAUTH_PORT}"
  )"

  {
    IFS= read -r _SCHEMA
    IFS= read -r _HOST
    IFS= read -r _PORT
  } <<< "${_ENV}"

  if [[ "${_SCHEMA}" != "http" && "${_SCHEMA}" != "https" ]]; then

    echo "${_SCRIPT} error: CLIAUTH_SCHEMA=>${_SCHEMA}< (environment or >${_ROOT}/.env<) should be 'http' or 'https'" >&2

    return 1
  fi

  if [[ -z "${_HOST}" ]]; then

    echo "${_SCRIPT} error: CLIAUTH_HOSTNAME is empty (environment or >${_ROOT}/.env<)" >&2

    return 1
  fi

  if [[ ! "${_PORT}" =~ ^[0-9]*$ ]]; then

    echo "${_SCRIPT} error: CLIAUTH_PORT=>${_PORT}< (environment or >${_ROOT}/.env<) should be a number or empty" >&2

    return 1
  fi

  # the port is added only when it is not default for the schema (https + 443, http + 80) and not empty
  _PREFIX="${_SCHEMA}://${_HOST}"

  if [[ -n "${_PORT}" && "${_SCHEMA}:${_PORT}" != "https:443" && "${_SCHEMA}:${_PORT}" != "http:80" ]]; then

    _PREFIX="${_PREFIX}:${_PORT}"
  fi

  # --generate: print the url of the generator for given script of this project and finish
  if [[ "${_GENERATE}" == "true" ]]; then

    # "${@}" after the shift above: <script> [extra query]
    _GEN_SCRIPT="${1#./}"

    _GEN_EXTRA="${2#&}"

    if [[ -z "${_GEN_SCRIPT}" ]]; then

      echo "${_SCRIPT} error: --generate requires path of the script relative to the root of the project, usage: /bin/bash ${_SCRIPT} --generate <script> [extra query]" >&2

      return 1
    fi

    if [[ ! -f "${_ROOT}/${_GEN_SCRIPT}" ]]; then

      echo "${_SCRIPT} error: --generate: script _GEN_SCRIPT=>${_GEN_SCRIPT}< doesn't exist in the root of the project >${_ROOT}< (the path has to be relative to that directory)" >&2

      return 1
    fi

    if ! _GEN_REMOTE="$(git -C "${_ROOT}" remote get-url origin 2> /dev/null)"; then

      echo "${_SCRIPT} error: --generate: 'git -C \"${_ROOT}\" remote get-url origin' failed - not a git repository or no remote 'origin'" >&2

      return 1
    fi

    # normalise to https://<host>/<owner>/<repo>:
    #   git@github.com:owner/repo.git            -> https://github.com/owner/repo
    #   ssh://git@github.com[:22]/owner/repo.git -> https://github.com/owner/repo
    #   https://user:token@github.com/owner/repo -> https://github.com/owner/repo (credentials never land in the url)
    _GEN_PROJECT="$(
      printf '%s\n' "${_GEN_REMOTE}" | sed -E \
        -e 's#/+$##' \
        -e 's#\.git$##' \
        -e 's#^ssh://([^@/]+@)?([^/:]+)(:[0-9]+)?/#https://\2/#' \
        -e 's#^[^@/:]+@([^:/]+):#https://\1/#' \
        -e 's#^(https?://)[^/@]+@#\1#'
    )"

    if [[ "${_GEN_PROJECT}" != "http://"* && "${_GEN_PROJECT}" != "https://"* ]]; then

      echo "${_SCRIPT} error: --generate: can't turn the remote _GEN_REMOTE=>${_GEN_REMOTE}< into http(s) url, got _GEN_PROJECT=>${_GEN_PROJECT}<" >&2

      return 1
    fi

    _URL="${_PREFIX}/auth.html?project=${_GEN_PROJECT}&script=${_GEN_SCRIPT}"

    if [[ -n "${_GEN_EXTRA}" ]]; then

      _URL="${_URL}&${_GEN_EXTRA}"
    fi

    printf '%s\n' "${_URL}"

    return 0
  fi

  _URL="${_PREFIX}/auth.html${_SUFFIX}"

  if ! command -v node > /dev/null 2>&1; then

    echo "${_SCRIPT} error: node is not installed or not in PATH" >&2

    return 1
  fi

  _MAP="false"

  _JSON="false"

  for _ARG in "${@}"
  do
    if [[ "${_ARG}" == "--map" ]]; then

      _MAP="true"
    fi

    if [[ "${_ARG}" == "--json" ]]; then

      _JSON="true"
    fi
  done

  # sourced with --map: export the values to the calling shell instead of printing them
  if [[ "${___AUTH_SOURCED}" == "true" && "${_MAP}" == "true" ]]; then

    # auth.ts prints its own error message to stderr
    if ! _OUT="$(node "${_DIR}/auth.ts" "${_URL}" "${@}")"; then

      echo "${_SCRIPT} error: capturing values from the browser failed (timeout or other error - see messages above)" >&2

      return 1
    fi

    # exportsource.sh accepts only a path to a regular file
    if ! _TMP="$(mktemp)"; then

      echo "${_SCRIPT} error: can't create temporary file with mktemp" >&2

      return 1
    fi

    printf '%s\n' "${_OUT}" > "${_TMP}"

    # second argument "true" = override mode: freshly typed values win over
    # variables with the same names already present in the environment
    _EXPORTS="$(/bin/bash "${_ROOT}/bash/exportsource.sh" "${_TMP}" true)"

    _CODE="${?}"

    # no trap for that on purpose: trap would replace the trap of the calling script
    rm -f "${_TMP}"

    if [[ "${_CODE}" != "0" ]]; then

      echo "${_SCRIPT} error: ${_ROOT}/bash/exportsource.sh failed with exit code _CODE=>${_CODE}<" >&2

      return 1
    fi

    # export inside the function creates global exported variables
    eval "${_EXPORTS}"

    return 0
  fi

  # sourced with --json: assign the json to JSON_STDOUT of the calling shell instead of printing it
  if [[ "${___AUTH_SOURCED}" == "true" && "${_JSON}" == "true" ]]; then

    # auth.ts prints its own error message to stderr
    if ! _OUT="$(node "${_DIR}/auth.ts" "${_URL}" "${@}")"; then

      echo "${_SCRIPT} error: capturing values from the browser failed (timeout or other error - see messages above)" >&2

      return 1
    fi

    # not declared as local on purpose: it is the result for the calling shell (not exported)
    JSON_STDOUT="${_OUT}"

    return 0
  fi

  # all other cases: just print what auth.ts prints
  node "${_DIR}/auth.ts" "${_URL}" "${@}"
}

___auth_main "${@}"

___AUTH_CODE="${?}"

unset -f ___auth_main

if [[ "${___AUTH_SOURCED}" == "true" ]]; then

  unset ___AUTH_SOURCED

  if [[ "${___AUTH_CODE}" != "0" ]]; then

    # interactive terminal: exit would close it
    if [[ "${-}" == *i* ]]; then

      unset ___AUTH_CODE

      return 1
    fi

    # sourced from a script: stop that script, so the caller doesn't have to check anything
    exit 1
  fi

  unset ___AUTH_CODE
else

  exit "${___AUTH_CODE}"
fi
