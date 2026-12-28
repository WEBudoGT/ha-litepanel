# HA-LitePanel

A local Home Assistant app for turning an old tablet into a wall control panel.
Design dashboards in a modern browser, then give the tablet one URL and a
small, explicit set of permissions. The viewer uses vanilla ES5, local SVGs
and one WebSocket. Home Assistant credentials stay on the server.

![Living room dashboard with climate, lights, media controls and fan](docs/viewer.png)

Tap the up arrow to hide the header. A thin strip highlights your current
page. Swipe left or right to change pages. Swipe down or tap the small
down arrow below the strip to restore the header.
[See the hidden header and compact dimmer](docs/compact.png).

## Try it without Home Assistant

Use Node 24 and npm from the repository root.

```sh
cd litepanel
npm ci
npm run demo
```

Open the [editor](http://127.0.0.1:8099/), the
[living room](http://127.0.0.1:8090/d/living-room) or the
[30-sensor benchmark](http://127.0.0.1:8090/d/benchmark).
The demo runs a mock on loopback port 18123, seeds examples on first
launch and persists changes in ignored `litepanel/data/demo/`. Stop with
Ctrl+C. Port 8099 in development is local-only and has no user login.

![Visual editor with entity library, canvas and properties](docs/editor.png)

Select a card and search **Entity** by name or ID. The editor filters
the results to match the card. [See the entity picker](docs/entity-picker.png).

Search **Cards** for **Blinds** to add a Cover card. Choose the
[wide buttons or vertical position slider](docs/blinds.png).
Release the slider to send the target position. A [direction arrow](docs/blinds-moving.png)
shows which way the blind is moving.

If a field fails validation when saving, the editor opens the affected page,
[highlights the card and focuses the field](docs/save-error.png).

[Review permissions](docs/review.png) shows viewer access, actions and
limits. Search by name or ID and filter for controls, read-only entities
or sensitive access that needs review.

## Install as a Home Assistant app

Use an up-to-date Home Assistant OS installation on amd64 or aarch64.
This local project must first be available at a Git URL accessible to
Supervisor. Use the actual URL of your hosted fork. For example, replace
OWNER in `https://github.com/OWNER/ha-litepanel`. The source build needs
network access for the base image and npm packages at installation time.

1. As an administrator open **Settings → Apps → Install app → ⋮ → Repositories**.
2. Paste the repository URL, choose **Add**, close the dialog, then refresh.
3. Select **HA-LitePanel → Install → Start → Open Web UI**. Supervisor provides authentication.
4. Drag an entity onto the canvas. Set the name and slug under **Layout**.
   Under **Access** add the tablet's reserved address. Approve only needed
   actions. Enable the dashboard, then **Review & save → Save dashboard**.
5. In the app's **Configuration** enable the viewer. Under **Network**, show
   disabled ports if necessary and map **8080/tcp** to **8090**. Save and restart the app.
6. Open **Share** in the editor to copy the URL or scan its locally generated
   QR code. For a slug of `living-room`, try
   `http://homeassistant.local:8090/d/living-room` from the authorized tablet.

The editor stays behind Ingress. Both viewer switches start off. A blank
allowlist denies access. Read [Security](SECURITY.md) before enabling controls.

## Docker Compose development

```sh
docker compose up --build -d
docker compose logs panel
docker compose down
```

Open `http://127.0.0.1:8099/` after startup. The mock is the default.
To test direct viewing use `VIEWER_ENABLED=1 docker compose up --build -d`.
The host mappings are loopback-only. Docker may present the host as a bridge
gateway. Authorize only the observed client IP inside the container, or use
the native demo for predictable loopback addresses. The named volume survives
`docker compose down`. Keep this development network private.

For an explicitly authorized standalone HA connection, put `HA_URL` and
`HA_TOKEN` in a private, ignored root `.env` file. Use an HTTP(S) base URL
or the complete ws(s) endpoint ending in `/api/websocket`. Use a dedicated
account and protect the file. Restart Compose after changes. The default
mock requires no credentials. The app installation ignores these variables.

## Project map

| Location | Purpose |
| --- | --- |
| [litepanel/DOCS.md](litepanel/DOCS.md) | Editor, access, tablet setup and troubleshooting |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Component and trust boundaries |
| [docs/development.md](docs/development.md) | Build, test, extension and release guide |
| [docs/protocol.md](docs/protocol.md) | WebSocket messages and behavior |
| [docs/performance.md](docs/performance.md) | Measured transfer and resource use |
| [litepanel/src](litepanel/src) | HA client, permissions, storage, HTTP and WS |
| [litepanel/public](litepanel/public) | Independent viewer and editor assets |
| [litepanel/examples](litepanel/examples) | Importable dashboard YAML |
| [litepanel/tests](litepanel/tests) | Unit, integration, browser, packaging and measurement |
| [.github/workflows](.github/workflows) | CI and tag-triggered GHCR publication |
| [ROADMAP.md](ROADMAP.md) | Completed checks and remaining field validation |

MIT licensed. See [third-party notices](litepanel/NOTICES.md).
