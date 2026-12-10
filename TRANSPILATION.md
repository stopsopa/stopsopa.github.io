There are few ways typescript is treated here

NOTE: node runs \*.ts directly (native type stripping), so \*.ts executed only by node (server.ts, bash/ tools, tests ...)
are excluded in [transpile.ignore](transpile.ignore) and are called as `node file.ts` - no \*.js next to them.
Only \*.ts loaded in the browser are still transpiled to \*.js (list in the "node only" block of transpile.ignore).

NOTE: no transpiler should ever enter [/cdn](cdn/README.md) - it holds only hardlinks to files living elsewhere in the
project, sources are processed in their own location. It is excluded in every config:

- [transpile.ignore](transpile.ignore): `/cdn/`
- [es.ignore](es.ignore): covered by `/*` on top (everything in the root is ignored unless un-ignored)
- [bundle.ignore](bundle.ignore): `/cdn/`
- [tsconfig.json](tsconfig.json): not excluded - tsc only type checks there (`noEmit`), it doesn't produce files

When adding new transpiler / config exclude `/cdn` there too.

# transpile.sh

[transpile.ignore](transpile.ignore)

This is just for finding _.ts files and transpiling each file right next to _.js

it uses esbuild but with one go for all found and transpiles all of them in one go.

It has not bundling capabilities, just transpiles flat.

Good for watch mode. NOTE: if you need good watch mode and simple transpilation stick to this one.

It finds new \*.ts files automatically.

# es.sh

[es.ignore](es.ignore)

NOTE: use this one when you need more granular control over esbuild for given file (including bundling).
It is not so great in watch mode - but that was done pretty well too with some clever tricks.

More flexible which can switch between transpiling and bundling for special cases
but is not so great to achieve watch mode alone

WARNING: YOU HAVE TO UNCOMMENT IN - [es.ignore](es.ignore) IF YOU PREFER [es.sh](es.sh) (esbuild) - [transpile.ignore](transpile.ignore) IF YOU PREFER [transpile.sh](transpile.sh) (typescript)
TEST:
/bin/bash es.sh <---- this one is not part of xx start, only build.sh ref:89uh980uvi
/bin/bash transpile.sh transpile.ignore

See
pages/bash/xx/xx.node.cjs
that is good example how to override esbuild setup for individual files

# bundle.sh

To find all _.entry.js & _.entry.jsx and transpiling to:

/dist/[name].bundle.js
/dist/[name].bundle.css

# tsc.sh

[tsconfig.json](tsconfig.json)

This uses npx tsc just for transpilation.
It is generally looking into all files it can see except obvious exclusions like node_modules. But that can be changed in [tsconfig.json](tsconfig.json)

---

# other interesting

## https://github.com/stopsopa/select-component/blob/cbadec62e52e1007acef87abc89f050bdb31be3c/tsc-watch.sh

this one is interesting because we first run tsc in watch mode and then tap to its output and we can run whatever we want after
so we can run here transpilation and formatting

So fundamentally we are relying on tsc watch which is generally more flexible in reacting to only typescript changes
so we can typecheck and do watever we want after
