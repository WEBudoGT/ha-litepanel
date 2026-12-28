# HA-LitePanel contributor guide

Read ARCHITECTURE.md and SECURITY.md before changing network boundaries.
Work in litepanel/ with Node 24. Run npm ci, npm test and npm run browser.
Keep production self-contained in that Docker build context. Use local mock
data for tests. Never log credentials or commit runtime data. Do not publish
or operate a real installation without the owner's authorization.

Keep releases on 0.5.x and increment only the patch number until the
owner explicitly approves moving to 0.6.x.

The viewer must parse as ES5 and run on Android Firefox 52.0.2 without
modern API polyfills. Use native DOM, flexible boxes and percentages, no
modules, external resources, CSS flex gap, polling or perpetual animation.
Measure the 30-entity dashboard after changes. Keep discovery and editing
strictly on the admin listener. Extend action schemas, permission checks,
capability checks, tests and docs together. Check ROADMAP.md for progress.
