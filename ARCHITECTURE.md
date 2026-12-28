# Architecture

One Node 24 process owns YAML records, an in-memory state projection and one
outbound Home Assistant WebSocket. Supervisor installs from litepanel/ and
supplies its own token. A mock is a separate development entry point only.

* Admin HTTP and WebSocket on 8099 accept the Supervisor peer only in app
  mode. Browser-relative URLs survive changing Ingress prefixes. A separate
  development mode allows local editing. Preview uses the same renderer
  with read-only data on this authenticated channel.
* Viewer HTTP and WebSocket on 8080 share one authorization decision. Only
  display fields and explicitly granted entities cross this boundary.
  Native HA frames terminate on the server. A service response acknowledges
  a request. Only the state stream updates the displayed device state.
* The editor uses modern DOM APIs. Its canvas reuses the independent ES5
  renderer. Grid units map to percentage rectangles to keep the tablet's
  layout cost low. No client application framework or CDN is required.
* Small records are validated before atomic replacement by one writer.
  A revision precondition prevents stale edits. Reload changes invalidate
  live sessions. Keep one process per data directory.

[HA-LightDash](https://github.com/richkershaw/HA-LightDash) informed the
card vocabulary, fixed-grid concept and palette directions. LitePanel has
its own schema, renderer, permission model, styles and bidirectional protocol.
No LightDash code or runtime is required.
