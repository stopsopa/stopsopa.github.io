#
# Prints the link to the homepage of the repository of current directory (GitHub, Bitbucket, GitLab...),
# worked out from the url of its remote. With --open the link is also opened in the default browser.
#
# Why: "xx help" prints that link, and key cmd+h of Sublime Merge opens it (SublimeMergeConfig, more in
# pages/ai/xx/status/scripts/git_auto_commit/ADD_Q.md). Keys of Sublime Merge can run only git commands,
# so the key defines an alias just for that one call (nothing is needed in ~/.gitconfig):
#
#   git -c 'alias.homepage=!/bin/bash ~/Workspace/SPECIAL_web/SPECIAL_web/bash/git/homepage_link.sh --open' homepage
#
# "~" is expanded by the shell running the alias, so it can't be in quotes. $HOME in that place gave "/Workspace/...":
# the shell spun by Sublime Merge has no HOME, see "Shell of Sublime Merge has no HOME" in ADD_Q.md
#
# Works on the repository of current directory:
#   cd /any/git/repository
#   /bin/bash bash/git/homepage_link.sh                     # prints https://github.com/owner/repo
#   /bin/bash bash/git/homepage_link.sh --open              # prints it and opens it in the browser
#   /bin/bash bash/git/homepage_link.sh --remote upstream   # other remote than "origin"
#   /bin/bash bash/git/homepage_link.sh --help              # prints this comment
#
# Exit code 0 = link is on stdout (without new line at the end), 1 = error on stderr (not a repository, no such remote, url not recognised)
#
# Recognised urls of the remote, all give https://HOST/OWNER/REPO:
#   git@HOST:OWNER/REPO.git                  scp like, the usual ssh one
#   ssh://git@HOST[:PORT]/OWNER/REPO.git     the port is dropped, it is the port of ssh
#   https://[USER[:TOKEN]@]HOST/OWNER/REPO.git    credentials are dropped (also http:// and git://)
# ".git" and "/" at the end are optional. Remote which is a path on the disk has no homepage: error
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _SCRIPT="${(%):-%N}"
    ;;
  sh)
    _SCRIPT="${0}"
    ;;
  *)
    _SCRIPT="${BASH_SOURCE[0]}"
    ;;
esac

REMOTE="origin"
OPEN=""

while [[ "${#}" -gt 0 ]]; do

  case "${1}" in
    --open)

      OPEN="1"
      ;;
    --remote)

      if [[ -z "${2}" ]]; then

        echo "${0} error: --remote requires name of the remote" >&2

        exit 1
      fi

      REMOTE="${2}"

      shift
      ;;
    --help)

      # the comment from the top of this file, up to the first line which is not a comment
      awk '/^#/ { sub(/^# ?/, ""); print; next } { exit }' "${_SCRIPT}"

      exit 0
      ;;
    *)

      echo "${0} error: unknown argument \${1}=>${1}<, expected --open, --remote <name> or --help" >&2

      exit 1
      ;;
  esac

  shift
done

if ! URL="$(git remote get-url "${REMOTE}" 2> /dev/null)"; then

  echo "${0} error: not a git repository or it has no such remote, REMOTE=>${REMOTE}< pwd=>$(pwd)<" >&2

  exit 1
fi

# first matching rule wins ("t" = skip the rest when something was replaced):
#   1. schema://[user@]host[:port]/path
#   2. [user@]host:path
# then ".git" and "/" from the end
LINK="$(sed -E '
  s/^[[:space:]]+//
  s/[[:space:]]+$//
  s#^[a-zA-Z][a-zA-Z0-9+.-]*://([^@/]*@)?([^/:]+)(:[0-9]+)?/+(.+)$#https://\2/\4#
  t clean
  s#^([^@/:]*@)?([^/:]+):/*(.+)$#https://\2/\3#
  t clean
  s#.*##
  :clean
  s#/+$##
  s#\.git$##
' <<< "${URL}")"

if [[ -z "${LINK}" ]]; then

  echo "${0} error: can't work out the homepage from url of the remote, REMOTE=>${REMOTE}< URL=>${URL}<" >&2

  exit 1
fi

# no new line at the end: the link is ready to be put in the middle of other text
printf '%s' "${LINK}"

if [[ -n "${OPEN}" ]]; then

  if ! open "${LINK}"; then

    echo "${0} error: can't open the link in the browser, LINK=>${LINK}<" >&2

    exit 1
  fi
fi
