# Development and release guide

Use Node 24 LTS, npm, Git and optionally Docker with Compose v2. Run
commands from the repository root unless indicated.

```sh
cd litepanel
npm ci
npm test
npx playwright install chromium
npm run browser
npm run bench
npm run demo
```

The browser harness uses installed Google Chrome on macOS when available,
otherwise Playwright Chromium. It starts ephemeral servers, blocks external
HTTP requests, checks socket hosts and captures screenshots in test-results.
The demo uses ports 8099, 8090 and 18123. Stop it before testing Compose.
The mock has no credentials, provides simulated registry metadata and
entities, and only runs when explicitly started. Tests can inject a failure
with the mock state's fail flag or suppress a state event with silent.

```sh
# From the repository root
docker compose config -q
sh litepanel/tests/compose.sh
docker build --platform linux/amd64 -t ha-litepanel:amd64 litepanel
docker build --platform linux/arm64 -t ha-litepanel:arm64 litepanel
```

The smoke script uses its own project and removes only its test containers
and volume. Docker Desktop or QEMU may be necessary for non-native builds.
A production container expects Supervisor and /data/options.json.
Never publish port 8099 in production. Compose is an explicit local-only
development exception. Images contain the mock entry point for the separate
Compose service. The production entry point never starts it.

## Extend a card

1. Add a type to src/policy.ts. Extend the strict card schema, including
   entity and page validation. Add an MDI path mapping in scripts/assets.mjs.
2. Entity tiles already use the shared binder. For a distinct component add
   an ES5 builder in public/view.js. It receives the card, container and
   context. Register updates through ctx.watch and use textContent. Use
   ctx.clock for minute ticks. Never insert configuration as HTML.
3. Update auto-selection and fields in public/admin.js and the viewer
   stylesheet. Validate with the ES5 parser and exercise preview, touch,
   narrow layouts and the real tablet. Update the expected card count.
4. For a control, explicitly map the domain, action, capabilities and bounds
   in the server policy. Project only necessary attributes in src/ha.ts.
   Extend protocol docs, mock behavior, rejection tests and browser checks.
5. Run the verification commands above. Regenerate examples after changes
   using node scripts/examples.mjs after npm run build. The PNG app marks
   can be regenerated using node scripts/branding.mjs on a host with Arial.

## Persistence

The canonical version-1 YAML contains id, name, enabled, access, theme,
style, lite, grid, entities and pages. Coordinates and navigation page
indices are zero-based. Width and height spans use positive whole cells.
See the example files. The loader migrates version 0 top-level cards into
a Home page. Saving writes the new shape. Unknown versions, unsafe tags,
aliases, ambiguous keys and invalid paths are rejected. Each document
has a revision. Writes use a temporary sibling, flush and rename. The
single process serializes commits. A slug change also backs up the old
path. After a power loss during a rename, inspect the old .bak file.
Use the editor for live configuration. External file edits require restart.

## Release

1. Review access tests, CI and ROADMAP.md. Update config.yaml, package.json,
   package-lock.json, the Dockerfile version fallback, viewer version and
   CHANGELOG.md. Use one semantic version, for example 0.1.0.
2. Test the exact commit on disposable Supervisor installations for both
   architectures. Verify Ingress, viewer isolation, backup and restore,
   tablet behavior and HA restart recovery. Record any compatibility caveats.
3. With explicit authorization to publish, make the Git repository accessible
   to Supervisor and create a matching v-prefixed tag on GitHub. The publish
   workflow checks the version, runs tests and uses Buildx to push
   ghcr.io/OWNER/ha-litepanel with the numeric version tag for amd64 and
   arm64. Grant Packages write to the workflow and set public visibility
   for a public release. Never reuse an existing release tag.
4. The default manifest omits image so Supervisor builds the source. Switch
   to a published image only after both platforms and public pulls are
   verified. Use the lowercase, untagged GHCR path in the image field.
   Always publish a new image before updating that manifest.

## Design references

* [Home Assistant apps](https://developers.home-assistant.io/docs/apps/)
* [Configuration](https://developers.home-assistant.io/docs/apps/configuration/)
* [Communication](https://developers.home-assistant.io/docs/apps/communication/)
* [Ingress](https://contributors.home-assistant.io/apps/guides/ingress/)
* [Publishing](https://developers.home-assistant.io/docs/apps/publishing/)
* [Supervisor Ingress implementation](https://github.com/home-assistant/supervisor/blob/2026.12.1/supervisor/api/ingress.py)
* [Home Assistant WebSocket API](https://developers.home-assistant.io/docs/api/websocket/)
* [HA-LightDash visual and functional reference](https://github.com/richkershaw/HA-LightDash)
