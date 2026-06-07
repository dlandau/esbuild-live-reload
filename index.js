// esbuild-live-reload — shared esbuild driver + live-reload SSE server.
//
// One source of truth for an app's dev build. Each app's
// app/javascript/esbuild-config.js becomes a 1-line call:
//
//   require("esbuild-live-reload").run({ entry: "app/javascript/application.js" })
//
// Run it the same way as before:
//   node app/javascript/esbuild-config.js            # build once
//   node app/javascript/esbuild-config.js --watch    # watch + rebuild
//   node app/javascript/esbuild-config.js --reload    # watch + rebuild + SSE live-reload
//
// The browser client (./client) connects to the SSE server on the host port
// published by docker-compose. That port is read from LIVE_RELOAD_PORT and baked
// into the client bundle here via esbuild `define`, so the client source stays
// app-agnostic — the only per-app value lives in the app's compose file.

const esbuild = require("esbuild")
const chokidar = require("chokidar")
const picomatch = require("picomatch")
const http = require("http")

// chokidar 4 dropped glob support, so we keep the glob-style `watchPaths` API and
// translate it ourselves: hand chokidar each pattern's non-glob base directory to
// watch recursively, then filter events with picomatch (the matcher chokidar 3
// used internally). Returns the longest leading path with no glob characters.
function globBase(pattern) {
  const firstGlob = pattern.search(/[*?[{]/)
  if (firstGlob === -1) return pattern // a plain file or directory path
  const lastSlash = pattern.lastIndexOf("/", firstGlob)
  return lastSlash === -1 ? "." : pattern.slice(0, lastSlash)
}

// The SSE server always *listens* on this fixed container port; docker-compose
// maps it to a per-app host port (LIVE_RELOAD_PORT) that the browser connects to.
const SSE_CONTAINER_PORT = 5678

const DEFAULT_WATCH_PATHS = [
  // Ruby (controllers/models/helpers/jobs/mailers/lib) + views + i18n.
  "app/views/**/*",
  "app/controllers/**/*",
  "app/models/**/*",
  "app/helpers/**/*",
  "app/jobs/**/*",
  "app/mailers/**/*",
  "lib/**/*.rb",
  "config/locales/**/*",
  // Reload after the bundlers write their output, so the browser picks up the
  // fresh build (CSS from sass, JS/Stimulus from esbuild).
  "app/assets/builds/application.css",
  "app/assets/builds/application.js",
]

async function run(userOptions = {}) {
  const opts = {
    entry: "app/javascript/application.js",
    outdir: "app/assets/builds",
    watchPaths: DEFAULT_WATCH_PATHS,
    esbuildOptions: {},
    ...userOptions,
  }

  const isProduction = process.env.RAILS_ENV === "production"
  const watchMode =
    process.argv.includes("--watch") || process.argv.includes("--reload")
  const reloadMode = process.argv.includes("--reload")

  // Host port the browser connects to (published by docker-compose). Baked into
  // the client bundle via `define` so ./client needs no per-app edit.
  const clientPort = process.env.LIVE_RELOAD_PORT || String(SSE_CONTAINER_PORT)

  const esbuildConfig = {
    entryPoints: [opts.entry],
    bundle: true,
    minify: isProduction,
    sourcemap: !isProduction,
    outdir: opts.outdir,
    logLevel: "info",
    format: "esm",
    publicPath: "/assets",
    platform: "browser",
    external: ["fs", "path", "http", "https", "stream", "util", "url", "zlib", "crypto"],
    define: {
      global: "globalThis",
      "process.env.LIVE_RELOAD_PORT": JSON.stringify(clientPort),
    },
    ...opts.esbuildOptions,
  }

  const clients = []

  try {
    if (!watchMode) {
      await esbuild.build(esbuildConfig)
      console.log("Build complete")
      return
    }

    // Watch mode — use the context API for incremental rebuilds.
    const ctx = await esbuild.context(esbuildConfig)

    let building = false
    const rebuild = async () => {
      if (building) return
      building = true
      try {
        await ctx.rebuild()
        console.log("Build succeeded")
        if (reloadMode) {
          clients.forEach((client) => client.write("event: message\ndata: reload\n\n"))
        }
      } catch (error) {
        console.error("Build failed:", error)
      } finally {
        building = false
      }
    }

    await ctx.watch()
    console.log("Watching for changes...")
    await rebuild() // initial build

    if (!reloadMode) return

    // SSE server for live reload, with permissive CORS so the browser at the
    // app's own origin can subscribe across the published port.
    const server = http.createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*")
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS")
      res.setHeader("Access-Control-Allow-Headers", "Content-Type")
      res.setHeader("Access-Control-Allow-Private-Network", "true")
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      })
      clients.push(res)
      req.on("close", () => clients.splice(clients.indexOf(res), 1))
    })

    server.listen(SSE_CONTAINER_PORT)
    console.log(
      `Live reload server running on container port ${SSE_CONTAINER_PORT} ` +
        `(browser connects on host port ${clientPort})`
    )

    // esbuild only tracks the JS graph; watch views/CSS/Ruby/i18n + the built
    // assets ourselves and broadcast a reload when any of them changes.
    //
    // chokidar 4 has no globs: watch each pattern's base directory (recursive by
    // default) and keep only files matching the original patterns. Directories
    // are never ignored, so traversal still descends into them.
    const isMatch = picomatch(opts.watchPaths)
    const watchTargets = [...new Set(opts.watchPaths.map(globBase))]

    chokidar
      .watch(watchTargets, {
        ignoreInitial: true,
        ignored: (filePath, stats) =>
          stats && stats.isFile() ? !isMatch(filePath) : false,
      })
      .on("change", (changed) => {
        console.log(`File changed: ${changed}`)
        clients.forEach((client) => client.write("event: message\ndata: reload\n\n"))
      })
  } catch (error) {
    console.error("Build error:", error)
    process.exit(1)
  }
}

module.exports = { run, SSE_CONTAINER_PORT, DEFAULT_WATCH_PATHS }
