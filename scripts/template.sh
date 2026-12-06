
# Usually it's good idea to execute it after /bin/bash scripts/uglify.sh

# Finds all *.template.html and process them to *.rendered.html in the same location
# <%url pages/bookmarklets/jira-create.uglify.min.js %>
# <%inject pages/bookmarklets/periscope.uglify.js %>
# <%script pages/bookmarklets/periscope.uglify.js %>

# /bin/bash scripts/template.sh
# /bin/bash scripts/template.sh pages/js/popper/html-vanilla/index.template.html

# export NODE_OPTIONS="" 

# CHECK=false - skip tsc type-check in ts.sh: build.sh runs npx tsc anyway and in dev
#   it would type-check whole project on startup and on every template change (chokidar)

set -e

if [ "$1" = "" ]; then
  # -prune: don't even enter node_modules and __linked (symlinks to other projects - huge trees)
  find . -type d \( -name 'node_modules' -o -name '__linked' \) -prune -o -type f -name '*.template.html' -print \
    | CHECK=false SILENT=true /bin/bash ts.sh scripts/template.v2.ts
else
  echo "${1}" \
    | CHECK=false SILENT=true /bin/bash ts.sh scripts/template.v2.ts
fi