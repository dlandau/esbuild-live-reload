# esbuild-live-reload

A small, shareable esbuild build driver with built-in live reload for Rails apps
(or any app that bundles its JS with esbuild). It bundles your entrypoint, and in
`--reload` mode runs an SSE server plus a [chokidar](https://github.com/paulmillr/chokidar)
watcher so the browser reloads on **JS, CSS, view, and Ruby** changes — not just JS.

One source of truth: the build config, the SSE server, and the `chokidar` version
all live here, so apps can't drift apart.

## Install

```jsonc
// package.json
"devDependencies": {
  "esbuild-live-reload": "dlandau/esbuild-live-reload#v1.0.0",
  "esbuild": "^0.24.0"   // peer dependency — your app provides it
}
```

(Installs straight from GitHub — no registry, no auth for a public repo.)

## Usage

**1. Replace your build script.** `app/javascript/esbuild-config.js`:

```js
require("esbuild-live-reload").run({
  entry: "app/javascript/application.js", // default shown
  // outdir: "app/assets/builds",         // default
  // watchPaths: [...],                   // default watches views/controllers/
  //                                      // models/helpers/jobs/mailers/lib/locales
  //                                      // + the built application.{js,css}
})
```

Run it the usual three ways:

```bash
node app/javascript/esbuild-config.js            # build once
node app/javascript/esbuild-config.js --watch    # watch + rebuild
node app/javascript/esbuild-config.js --reload   # watch + rebuild + live reload
```

**2. Import the client** once, from your entrypoint:

```js
// app/javascript/application.js
import "esbuild-live-reload/client"
```

**3. Tell the client which port to reach.** The SSE server always listens on
container port **5678**; publish it to a host port and pass that port as
`LIVE_RELOAD_PORT`. In Docker Compose:

```yaml
services:
  esbuild:
    command: bin/dev           # → Procfile.dev runs your --reload build
    environment:
      LIVE_RELOAD_PORT: "5683" # the host port below; baked into the client bundle
    ports:
      - "5683:5678"            # host:container
```

That's the only per-app value. `LIVE_RELOAD_PORT` is injected into the client
bundle at build time via esbuild `define`, so `client.js` itself stays identical
across every app. With no `LIVE_RELOAD_PORT` set it falls back to `5678`.

## Options

`run(options)`:

| option | default | meaning |
|---|---|---|
| `entry` | `"app/javascript/application.js"` | esbuild entry point |
| `outdir` | `"app/assets/builds"` | output directory |
| `watchPaths` | views/controllers/models/helpers/jobs/mailers/`lib/**/*.rb`/locales + built `application.{js,css}` | extra (non-JS-graph) paths chokidar watches in `--reload` mode |
| `esbuildOptions` | `{}` | merged into the esbuild config (override/add anything) |

Production builds (`RAILS_ENV=production`) minify, drop sourcemaps, and never
start the watcher or SSE server.

## License

MIT
