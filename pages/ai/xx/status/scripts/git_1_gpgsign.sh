#
# Commits are signed with ssh key and GitHub shows them as "Verified".
#
#   CHECK: steps below. --label does only the local ones (1 - 5 and 7): no network, no signature
#   FIX:   only step 5, loads the key with ssh-add. For other failed steps it prints the command to run by hand,
#          because they change global git config or the GitHub account
#
# Works on $(pwd): config of the repository is taken into account, outside of a repository only global / system one.
#
# The key to check is the public key built from two env vars defined globally in ~/.any_shell_common.sh:
#   export SSH_KEYS="/Volumes/WINSCP/ssh/ssh"         # directory with ssh keys
#   export GIT_GPGSIGN_PUBLIC_KEY="stopsopa.pub"      # name of the .pub file in that directory
# which gives path to the key: ${SSH_KEYS}/${GIT_GPGSIGN_PUBLIC_KEY}
#
# Steps (script stops with exit code 1 on the first step which fails):
#    1. env vars SSH_KEYS and GIT_GPGSIGN_PUBLIC_KEY are defined
#    2. file ${SSH_KEYS}/${GIT_GPGSIGN_PUBLIC_KEY} exists
#    3. versions: git >= 2.34 (ssh signing), OpenSSH >= 8.2 (ssh-keygen -Y)
#    4. git config: gpg.format, user.signingkey, commit.gpgsign, tag.gpgsign
#       - current value (and file it comes from) next to default value and value needed for signing
#    5. private part of the key is loaded in ssh-agent
#       not loaded -> ssh-add ${SSH_KEYS_DIR}/${DEFAULT_SSH_KEY} (might ask for passphrase) and the agent is checked again.
#       Both env vars are required only then:
#         export SSH_KEYS_DIR="/Volumes/WINSCP/ssh/ssh"   # directory with ssh keys
#         export DEFAULT_SSH_KEY="stopsopa"               # name of the private key file in that directory
#    6. test signature can be made with the key
#    7. git config user.email is set
#    8. allowed signers file (gpg.ssh.allowedSignersFile) - only a warning, not needed for signing,
#       needed only to VERIFY signatures locally (git log --show-signature)
#    9. gh cli is installed
#   10. gh cli is authenticated
#   11. the key is registered on GitHub as SIGNING key
#   12. git config user.email is a verified email of the GitHub account
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/git_1_gpgsign.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/git_1_gpgsign.sh           # all steps. Exit code 0 = passed (warnings possible), 1 = a step failed
#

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

if [[ -n "${1}" && "${1}" != "--label" ]]; then

  echo "${0} error: unknown argument \${1}=>${1}<, expected --label or nothing" >&2

  exit 1
fi

if [[ "${1}" == "--label" ]]; then

  if OUTPUT="$(GPGSIGN_QUICK="1" /bin/bash "${_DIR}/${_0}" < /dev/null 2>&1)"; then

    echo "CORRECT git gpgsign: configured locally, pick to check GitHub too"
  else

    # message of the failed step without: name of the script, values (>...<) and the command which fixes it
    REASON="$(sed -n "s/^${_0} error: //p" <<< "${OUTPUT}" | head -n 1 | sed -e 's/ - fix:.*$//' -e 's/ (see above)$//' -e 's/ \{0,1\}=\{0,1\}>[^<>=][^<]*<//g')"

    HINT="pick to see the fix"

    if [[ "${REASON}" == *"not loaded in ssh-agent" ]]; then

      HINT="pick to load it"
    fi

    echo "ERROR   git gpgsign: ${REASON:-check failed}, ${HINT}"
  fi

  exit 0
fi

# Succeeds when version given as major (first argument) and minor (second argument)
# is at least major (third argument) and minor (fourth argument).
#   version_ge 2 39 2 34   # ok
#   version_ge 2 30 2 34   # not ok
function version_ge {
  [[ "${1}" -gt "${3}" || ( "${1}" -eq "${3}" && "${2}" -ge "${4}" ) ]]
}

# Prints one git config key: current value (with the file it comes from), default, needed and the verdict.
# Arguments: key, default value, needed value, verdict
function config_row {
  local RAW=""
  local VALUE=""
  local ORIGIN="not set anywhere"
  # output format: file:/path/to/config<TAB>value
  RAW="$(git config --show-origin --get "${1}")"
  if [[ -n "${RAW}" ]]; then
    ORIGIN="${RAW%%$'\t'*}"
    VALUE="${RAW#*$'\t'}"
  fi
  cat <<EEE
   ${1}
     current: >${VALUE}< (${ORIGIN})
     default: ${2}
     needed:  ${3}
     result:  ${4}

EEE
}

RED=$'\033[31m'
GREEN=$'\033[32m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# Final status, printed always as the last thing (trap on EXIT, so it covers every "exit 1" of the steps):
# green when all steps passed, red when the script stopped on a failed step.
function final_status {
  local CODE="${?}"
  if [[ "${CODE}" == "0" ]]; then
    cat <<EEE
${GREEN}${BOLD}
🎉 all good - commits will be signed and GitHub will show them as Verified
${RESET}
EEE
  else
    cat <<EEE
${RED}${BOLD}
❌ signing is NOT configured correctly - fix the error above and run the check again
${RESET}
EEE
  fi

  # the menu of status.sh covers the output, so it has to wait until the output is read
  if [[ -t 0 ]]; then

    printf '%s' "${GREEN}Press any key to continue...${RESET}"

    IFS= read -r -s -n 1

    echo ""
  fi

  exit "${CODE}"
}

trap final_status EXIT

cat <<EEE

Checking if git is configured to do proper gpgsign:

EEE

if [[ "${SSH_KEYS}" == "" ]]; then

    echo "${_0} error: env var SSH_KEYS is not defined globally in ~/.any_shell_common.sh"

    exit 1
fi

if [[ "${GIT_GPGSIGN_PUBLIC_KEY}" == "" ]]; then

    echo "${_0} error: env var GIT_GPGSIGN_PUBLIC_KEY is not defined globally in ~/.any_shell_common.sh"

    exit 1
fi

cat <<EEE

1) SSH_KEYS is defined >${SSH_KEYS}<, GIT_GPGSIGN_PUBLIC_KEY is defined >${GIT_GPGSIGN_PUBLIC_KEY}<

EEE

# full path to the public key: directory SSH_KEYS (trailing slash tolerated) + file name GIT_GPGSIGN_PUBLIC_KEY
KEY_FILE="${SSH_KEYS%/}/${GIT_GPGSIGN_PUBLIC_KEY}"

if [[ ! -f "${KEY_FILE}" ]]; then

    echo "${_0} error: file \${SSH_KEYS}/\${GIT_GPGSIGN_PUBLIC_KEY}=>${KEY_FILE}< doesn't exist"

    exit 1
fi

# public key file: <type> <base64 blob> [comment] - the blob identifies the key everywhere below
KEY_BLOB="$(cut -d' ' -f2 "${KEY_FILE}")"

if [[ -z "${KEY_BLOB}" ]]; then

    echo "${_0} error: file >${KEY_FILE}< doesn't look like ssh public key (expected: <type> <key> [comment])"

    exit 1
fi

cat <<EEE

2) file >${KEY_FILE}< does exist

EEE

# ---- 3: versions

GIT_VERSION="$(git --version 2>&1)"

if [[ ! "${GIT_VERSION}" =~ ([0-9]+)\.([0-9]+) ]]; then

    echo "${_0} error: can't read version of git from >${GIT_VERSION}<"

    exit 1
fi

if ! version_ge "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" 2 34; then

    echo "${_0} error: git >= 2.34 is needed for signing with ssh key, found >${GIT_VERSION}<"

    exit 1
fi

# ssh prints its version to stderr
SSH_VERSION="$(ssh -V 2>&1)"

if [[ ! "${SSH_VERSION}" =~ OpenSSH_([0-9]+)\.([0-9]+) ]]; then

    echo "${_0} error: can't read version of OpenSSH from >${SSH_VERSION}<"

    exit 1
fi

if ! version_ge "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" 8 2; then

    echo "${_0} error: OpenSSH >= 8.2 is needed (ssh-keygen -Y sign), found >${SSH_VERSION}<"

    exit 1
fi

cat <<EEE

3) versions are fine: >${GIT_VERSION}< (needed >= 2.34), >${SSH_VERSION}< (needed >= 8.2)

EEE

# ---- 4: git config

CONFIG_ERRORS="0"

RESULT_FORMAT="OK"
if [[ "$(git config --get gpg.format)" != "ssh" ]]; then
  RESULT_FORMAT="WRONG - fix: git config --global gpg.format ssh"
  CONFIG_ERRORS="$((CONFIG_ERRORS + 1))"
fi

# user.signingkey can be: path to a key file (also with ~), the key itself (ssh-...) or key::<the key>
SIGNINGKEY="$(git config --get user.signingkey)"
SIGNINGKEY_BLOB=""
if [[ "${SIGNINGKEY}" == key::* ]]; then
  SIGNINGKEY_BLOB="$(echo "${SIGNINGKEY#key::}" | cut -d' ' -f2)"
elif [[ "${SIGNINGKEY}" == ssh-* || "${SIGNINGKEY}" == ecdsa-* || "${SIGNINGKEY}" == sk-* ]]; then
  SIGNINGKEY_BLOB="$(echo "${SIGNINGKEY}" | cut -d' ' -f2)"
elif [[ -f "${SIGNINGKEY/#\~/${HOME}}" ]]; then
  SIGNINGKEY_BLOB="$(cut -d' ' -f2 "${SIGNINGKEY/#\~/${HOME}}")"
fi

RESULT_SIGNINGKEY="OK (the same key as >${KEY_FILE}<)"
if [[ "${SIGNINGKEY_BLOB}" != "${KEY_BLOB}" ]]; then
  RESULT_SIGNINGKEY="WRONG (not set, file doesn't exist or it is different key than >${KEY_FILE}<) - fix: git config --global user.signingkey \"${KEY_FILE}\""
  CONFIG_ERRORS="$((CONFIG_ERRORS + 1))"
fi

RESULT_COMMIT="OK"
if [[ "$(git config --type=bool --get commit.gpgsign 2>/dev/null)" != "true" ]]; then
  RESULT_COMMIT="WRONG (commits are signed only with: git commit -S) - fix: git config --global commit.gpgsign true"
  CONFIG_ERRORS="$((CONFIG_ERRORS + 1))"
fi

# not needed to sign commits, so only a warning
RESULT_TAG="OK"
if [[ "$(git config --type=bool --get tag.gpgsign 2>/dev/null)" != "true" ]]; then
  RESULT_TAG="WARNING (tags are signed only with: git tag -s) - fix: git config --global tag.gpgsign true"
fi

cat <<EEE

4) git config (in directory >${_PWD}<):

$(config_row "gpg.format" "openpgp (signing with gpg, not with ssh key)" "ssh" "${RESULT_FORMAT}")
$(config_row "user.signingkey" "(not set)" "${KEY_FILE} (or that key itself)" "${RESULT_SIGNINGKEY}")
$(config_row "commit.gpgsign" "false (commits are not signed)" "true" "${RESULT_COMMIT}")
$(config_row "tag.gpgsign" "false (tags are not signed)" "true (only to sign tags, commits are signed without it)" "${RESULT_TAG}")

EEE

if [[ "${CONFIG_ERRORS}" != "0" ]]; then

    echo "${_0} error: git config is not ready for signing, wrong values >${CONFIG_ERRORS}< (see above)"

    exit 1
fi

# ---- 5: key in ssh-agent

# git signs with the .pub file by asking ssh-agent for the private part - so it has to be loaded there.
# ssh-add -L exit codes: 0 keys listed, 1 agent has no keys, 2 can't connect to the agent
AGENT_KEYS="$(ssh-add -L 2>&1)"
AGENT_CODE="${?}"

if [[ "${AGENT_CODE}" == "2" ]]; then

    echo "${_0} error: can't connect to ssh-agent (SSH_AUTH_SOCK=>${SSH_AUTH_SOCK}<): ${AGENT_KEYS}"

    exit 1
fi

# the fix, never for --label
if [[ "${AGENT_KEYS}" != *"${KEY_BLOB}"* && "${GPGSIGN_QUICK}" != "1" ]]; then

    if [[ -z "${SSH_KEYS_DIR}" || -z "${DEFAULT_SSH_KEY}" ]]; then

        echo "${_0} error: key is not loaded in ssh-agent and can't be loaded, both env vars have to be defined: SSH_KEYS_DIR=>${SSH_KEYS_DIR}<, DEFAULT_SSH_KEY=>${DEFAULT_SSH_KEY}<"

        exit 1
    fi

    PRIVATE_KEY="${SSH_KEYS_DIR%/}/${DEFAULT_SSH_KEY}"

    if [[ ! -f "${PRIVATE_KEY}" ]]; then

        echo "${_0} error: key is not loaded in ssh-agent and can't be loaded, file \${SSH_KEYS_DIR}/\${DEFAULT_SSH_KEY}=>${PRIVATE_KEY}< doesn't exist"

        exit 1
    fi

    echo "private part of the key is not loaded in ssh-agent, loading: ssh-add ${PRIVATE_KEY}"

    if ! ssh-add "${PRIVATE_KEY}"; then

        echo "${_0} error: ssh-add failed, PRIVATE_KEY=>${PRIVATE_KEY}<"

        exit 1
    fi

    AGENT_KEYS="$(ssh-add -L 2>&1)"

    if [[ "${AGENT_KEYS}" != *"${KEY_BLOB}"* ]]; then

        echo "${_0} error: loaded key PRIVATE_KEY=>${PRIVATE_KEY}< is not the private part of >${KEY_FILE}<, check DEFAULT_SSH_KEY and GIT_GPGSIGN_PUBLIC_KEY"

        exit 1
    fi
fi

if [[ "${AGENT_KEYS}" != *"${KEY_BLOB}"* ]]; then

    echo "${_0} error: private part of the key >${KEY_FILE}< is not loaded in ssh-agent - fix: ssh-add <path to the private key>"

    exit 1
fi

cat <<EEE

5) private part of the key is loaded in ssh-agent

EEE

# ---- 6: test signature

# skipped for --label: some agents ask for confirmation (touch id, password) on every signature
if [[ "${GPGSIGN_QUICK}" != "1" ]]; then

  SIGN_OUTPUT="$(echo "test" | ssh-keygen -Y sign -n git -f "${KEY_FILE}" 2>&1)"

  if [[ "${?}" != "0" ]]; then

    echo "${_0} error: test signature with the key >${KEY_FILE}< failed: ${SIGN_OUTPUT}"

    exit 1
  fi

  cat <<EEE

6) test signature made with the key (ssh-keygen -Y sign)

EEE
fi

# ---- 7: user.email

USER_EMAIL="$(git config --get user.email)"

if [[ -z "${USER_EMAIL}" ]]; then

    echo "${_0} error: git config user.email is not set - fix: git config --global user.email <email>"

    exit 1
fi

cat <<EEE

7) git config user.email is set >${USER_EMAIL}< ($(git config --show-origin --get user.email | cut -f1))

EEE

# everything below is only a warning or needs network
if [[ "${GPGSIGN_QUICK}" == "1" ]]; then

  exit 0
fi

# ---- 8: allowed signers file (warning only)

# Not needed to sign. It is the list "email -> public key" git uses to VERIFY ssh signatures locally
# (git log --show-signature, git verify-commit). Without it git can't tell whose signature it is.
ALLOWED_SIGNERS="$(git config --get gpg.ssh.allowedSignersFile)"
ALLOWED_SIGNERS="${ALLOWED_SIGNERS/#\~/${HOME}}"

if [[ -z "${ALLOWED_SIGNERS}" ]]; then
  ALLOWED_RESULT="WARNING gpg.ssh.allowedSignersFile is not set: signing works, but local verification (git log --show-signature) will not"
elif [[ ! -f "${ALLOWED_SIGNERS}" ]]; then
  ALLOWED_RESULT="WARNING gpg.ssh.allowedSignersFile points to not existing file >${ALLOWED_SIGNERS}<"
elif grep -F -- "${KEY_BLOB}" "${ALLOWED_SIGNERS}" | grep -qF -- "${USER_EMAIL}"; then
  ALLOWED_RESULT="allowed signers file >${ALLOWED_SIGNERS}< has line with >${USER_EMAIL}< and the key"
else
  ALLOWED_RESULT="WARNING allowed signers file >${ALLOWED_SIGNERS}< has no line with >${USER_EMAIL}< and the key - add: ${USER_EMAIL} $(cut -d' ' -f1,2 "${KEY_FILE}")"
fi

cat <<EEE

8) ${ALLOWED_RESULT}

EEE

# ---- 9: gh cli installed

if ! command -v gh >/dev/null 2>&1; then

    cat <<EEE

${_0} error: gh cli is not installed, can't check the GitHub side

  how to install:

    https://cli.github.com

  or with homebrew:

    brew install gh

  then authenticate:

    gh auth login

EEE

    exit 1
fi

cat <<EEE

9) gh cli is installed >$(gh --version | head -n 1)<

EEE

# ---- 10: gh cli authenticated

GH_AUTH="$(gh auth status 2>&1)"

if [[ "${?}" != "0" ]]; then

    cat <<EEE

${_0} error: gh cli is not authenticated

  to fix it run:

    gh auth login

  output of 'gh auth status':

${GH_AUTH}

EEE

    exit 1
fi

cat <<EEE

10) gh cli is authenticated as >$(gh api user --jq '.login' 2>/dev/null)<

EEE

# ---- 11: key registered on GitHub as signing key

# Key added only as "Authentication key" doesn't count - GitHub keeps signing keys on separate list.
GH_KEYS="$(gh api user/ssh_signing_keys --paginate --jq '.[].key' 2>&1)"

if [[ "${?}" != "0" ]]; then

    cat <<EEE

${_0} error: can't list signing keys from GitHub

  Most likely token of gh cli has no permission (scope) to read signing keys.
  GitHub answers "404 Not Found" in that case.

  to fix it run (it opens the browser to approve the extra scope):

    gh auth refresh -h github.com -s read:ssh_signing_key

  then run this check again.

  Or check by hand that the key is on the list "Signing keys":

    https://github.com/settings/keys

EEE

    exit 1
fi

if [[ "${GH_KEYS}" != *"${KEY_BLOB}"* ]]; then

    cat <<EEE

${_0} error: the key is not registered on GitHub as SIGNING key

  key: ${KEY_FILE}

  (key added only as "Authentication key" doesn't count, it has to be added again as "Signing key")

  to fix it run:

    gh ssh-key add "${KEY_FILE}" --type signing

  or add it by hand (New SSH key -> Key type: Signing Key):

    https://github.com/settings/keys

EEE

    exit 1
fi

cat <<EEE

11) the key is registered on GitHub as signing key

EEE

# ---- 12: user.email is verified email of the GitHub account

# GitHub shows "Verified" only when email of the committer is a verified email of the account owning the key.
# Addresses ...@users.noreply.github.com are generated by GitHub, they are always fine.
if [[ "${USER_EMAIL}" == *@users.noreply.github.com ]]; then
  EMAIL_RESULT="git config user.email >${USER_EMAIL}< is GitHub noreply address"
else
  GH_EMAILS="$(gh api user/emails --paginate --jq '.[] | select(.verified) | .email' 2>&1)"

  if [[ "${?}" != "0" ]]; then

    cat <<EEE

${_0} error: can't list emails of the account from GitHub

  Most likely token of gh cli has no permission (scope) to read emails.

  to fix it run (it opens the browser to approve the extra scope):

    gh auth refresh -h github.com -s user:email

  then run this check again.

  Or check by hand that >${USER_EMAIL}< is on the list and verified:

    https://github.com/settings/emails

EEE

    exit 1
  fi

  if ! echo "${GH_EMAILS}" | grep -qixF -- "${USER_EMAIL}"; then

    cat <<EEE

${_0} error: git config user.email is not a verified email of the GitHub account

  git config user.email: >${USER_EMAIL}<

  Commits would be signed, but GitHub would show them as "Unverified".

  verified emails of the account:

$(echo "${GH_EMAILS}" | sed 's/^/    /')

  to fix it: set one of them (git config --global user.email <email>) or add and verify the email:

    https://github.com/settings/emails

EEE

    exit 1
  fi

  EMAIL_RESULT="git config user.email >${USER_EMAIL}< is verified email of the GitHub account"
fi

cat <<EEE

12) ${EMAIL_RESULT}

EEE
