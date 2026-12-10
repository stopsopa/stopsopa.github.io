
# 
# see TRANSPILATION.md
# 
# /bin/bash transpile.sh transpile.ignore
# /bin/bash transpile.sh transpile.ignore --watch
# 
# That script is responsible just for transpiling
# 
export NODE_OPTIONS=""

if [ ! -f "${1}" ]; then

    # normally ${1} is transpile.ignore
    echo "${0} error: file ${1} doesn't exist"
    exit 1
fi

# There is one confusion here
# because transpile.ts transforms *.ts files into *.js files
# but I've designed it to return *.js but I think it is a mistake
# 
# I did that becasue I wanted to process output *.js files with 
# preamble.ts but I forgot that first I will 
# have to prettify *.ts file
# 
# I think good solution will be to create another 
# script which will generate *.js from *.ts and other way around
# but actually that could be done in oneliner

# Speedups (both modes below), found with BENCH_TRANSPILE:
#   - transpile.ts is run directly by node (native type stripping), not through ts.sh:
#     ts.sh was loading .env again (~0.27s) and type-checking whole project (tsc) - not needed just to transpile
#   - sed instead of bash/file/extswap.sh (0.16s per call) to swap extension at the end of each line
#     (sed -u in the pipe: unbuffered, otherwise in --watch mode lines would get stuck in sed's output buffer)

# list of all *.ts files in the project, first step of both modes below
_transpile_find() {
  find . -type d \( \
         -name node_modules \
      -o -name __linked \
      -o -name .git \
      -o -name coverage \
      -o -name noprettier \
      -o -name .opencode \
  \) -prune \
  -o -type \
  f -name "*.ts" \
  -print
}

if [[ -n "${BENCH_TRANSPILE}" ]]; then

  # Benchmark mode: the same steps as the pipe in "else" below, but executed one by one:
  # stdout of each step is saved to file in var/transpile.sh/ and that file is stdin of the next step.
  # This way each step can be timed separately (in the pipe all steps run in parallel).
  # Timing report is printed at the end (bash/timing.sh) and saved to var/transpile.sh/timing.log
  # var/transpile.sh/ is removed and recreated on every run.
  # NOTICE: don't combine with --watch (transpile.ts step would never end)
  #
  #   BENCH_TRANSPILE=1 /bin/bash transpile.sh transpile.ignore
  #
  #   the same way build.sh calls it:
  #   BENCH_TRANSPILE=1 PRETTIER_BATCH_SIZE=1000 /bin/bash transpile.sh transpile.ignore
  #
  #   or whole build, report of transpile.sh will be printed in the middle of the build output:
  #   BENCH_TRANSPILE=1 /bin/bash build.sh
  _BENCH="var/transpile.sh"

  rm -rf "${_BENCH}"
  mkdir -p "${_BENCH}"

  source bash/timing.sh
  _timing_trap "${_BENCH}/timing.log"

  _transpile_find > "${_BENCH}/1_find.txt"
  _timing_mark "1 find *.ts"

  node gitignore.js transpile.ignore < "${_BENCH}/1_find.txt" > "${_BENCH}/2_gitignore.txt"
  _timing_mark "2 gitignore.js transpile.ignore"

  node transpile.ts "$@" --forward-stdin-to-stdout < "${_BENCH}/2_gitignore.txt" > "${_BENCH}/3_transpile.txt"
  _timing_mark "3 node transpile.ts"

  sed 's/\.js$/.ts/' < "${_BENCH}/3_transpile.txt" > "${_BENCH}/4_extswap_js_ts.txt"
  _timing_mark "4 sed js -> ts"

  node transpile_prettier_pipe.ts --forward-stdin-to-stdout < "${_BENCH}/4_extswap_js_ts.txt" > "${_BENCH}/5_prettier.txt"
  _timing_mark "5 transpile_prettier_pipe.ts (PRETTIER_BATCH_SIZE=>${PRETTIER_BATCH_SIZE}<)"

  sed 's/\.ts$/.js/' < "${_BENCH}/5_prettier.txt" > "${_BENCH}/6_extswap_ts_js.txt"
  _timing_mark "6 sed ts -> js"

  node bash/node/preamble.ts transpile.preamble --forward-stdin-to-stdout < "${_BENCH}/6_extswap_ts_js.txt" > "${_BENCH}/7_preamble.txt"
  _timing_mark "7 preamble.ts"

  node bash/git/addToGitignore.ts .gitignore transpile_sh < "${_BENCH}/7_preamble.txt" > "${_BENCH}/8_addToGitignore.txt"
  _timing_mark "8 addToGitignore.ts"

  cat "${_BENCH}/8_addToGitignore.txt"
else
  _transpile_find \
  | node gitignore.js transpile.ignore \
  | node transpile.ts "$@" --forward-stdin-to-stdout \
  | sed -u 's/\.js$/.ts/' \
  | node transpile_prettier_pipe.ts --forward-stdin-to-stdout \
  | sed -u 's/\.ts$/.js/' \
  | node bash/node/preamble.ts transpile.preamble --forward-stdin-to-stdout \
  | node bash/git/addToGitignore.ts .gitignore transpile_sh
fi

# old version --------------- vvv
# find . -type d \( \
#        -name node_modules \
#     -o -name __linked \
#     -o -name .git \
#     -o -name coverage \
#     -o -name noprettier \
#     -o -name .opencode \
# \) -prune \
# -o -type \
# f -name "*.ts" \
# -print \
# | node gitignore.js transpile.ignore \
# | /bin/bash ts.sh transpile.ts "$@" --forward-stdin-to-stdout \
# | IN=js OUT=ts /bin/bash bash/file/extswap.sh \
# | node transpile_prettier_pipe.ts --forward-stdin-to-stdout \
# | IN=ts OUT=js /bin/bash bash/file/extswap.sh \
# | node bash/node/preamble.ts transpile.preamble --forward-stdin-to-stdout \
# | node bash/git/addToGitignore.ts .gitignore transpile_sh
# old version --------------- ^^^