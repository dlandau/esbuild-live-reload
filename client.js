// Live-reload browser client (development only).
//
// Import it once from your entrypoint:
//   import "esbuild-live-reload/client"
//
// It opens an EventSource to the esbuild SSE server and reloads the page when a
// rebuild is signalled (JS/CSS/views/Ruby — see index.js). The port is injected
// at build time from LIVE_RELOAD_PORT via esbuild `define`, so this file needs no
// per-app edit. It's a no-op off localhost / *.local hosts, and silent when the
// watcher isn't running, so it's harmless if it ships to production.

const RELOAD_PORT = process.env.LIVE_RELOAD_PORT
const host = typeof window !== "undefined" ? window.location.hostname : ""

if (RELOAD_PORT && (host.endsWith(".local") || host === "localhost" || host === "127.0.0.1")) {
  try {
    const source = new EventSource(`${window.location.protocol}//${host}:${RELOAD_PORT}`)
    source.onmessage = (event) => {
      if (event.data === "reload") window.location.reload()
    }
    source.onerror = () => {} // normal when the esbuild watcher isn't running
  } catch (e) {}
}
