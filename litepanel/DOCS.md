# Using HA-LitePanel

## Install and connect

Use Home Assistant OS with a current Supervisor that supplies Ingress user
groups. The implementation targets the December 2026 Supervisor interface.
Open Settings → Apps → Install app → ⋮ → Repositories, add the hosted Git
repository URL, select HA-LitePanel, then Install, Start and Open Web UI.
Use an administrator account. Port 8099 is internal and must remain private.
The editor and preview work while the direct viewer is disabled.

## Build a dashboard

1. Open **Dashboards → Create dashboard** to name a new dashboard and choose
   its viewer URL slug. The editor suggests an available slug. Save the
   new dashboard, then use **Dashboards** to switch among saved dashboards,
   duplicate, import or delete them. Copies start disabled and omit device
   keys. A slug must be unique and use lowercase letters, digits or hyphens.
   Changing it also changes bookmarked URLs.
2. In **Layout** set the display name, slug, grid and target resolution.
   Rotate swaps width and height. For a Xoom try 1280×800 and 6 columns by
   4 rows. Stretch scales grid cells to the available viewport. Turn it
   off to scale the whole design uniformly. Leave space for the page bar.
3. Search **Entities**, filter by area, device, domain or availability,
   then drag onto the canvas. On touch, drag by the icon or tap the row
   to insert into free space. **Cards** adds a specific component. Select
   **Entity** on the right and search by name or ID. Choose a result by
   tapping it or using the arrow keys and Enter. Escape cancels the search.
   Choose **None** to clear an existing selection. The list shows compatible
   entities for each card. For example, **Brightness** lists dimmable lights.
   **Status**, group members and visibility conditions accept any entity.
   Drag a selected card to move it. The corner
   handle snaps its size to grid cells. Overlap is possible. Move a card
   or adjust its span if another card is behind it. Use the zoom percentage
   to fit again. Arrows undo and redo edits. The viewer automatically scales
   content in crowded cards to avoid scrollbars. Enlarge a crowded card in
   the editor if the resulting text or touch controls are too small.
4. Select **Card** to change the label, icon, color, type size, numeric
   precision, unit or visibility condition. An equality condition controls
   visibility in preview and on the tablet. Editing keeps hidden cards
   selectable. Horizontal and vertical groups contain member entity tiles.
   Lists show compact values. Use separate temperature and humidity tiles
   for paired room sensors. Weather shows current conditions.
5. Add pages using **＋ Page**. Select a page, then tap its highlighted
   tab to rename it. Press Enter or tap outside to apply the name. Press
   Escape to cancel. **Edit page** also lets you rename or delete a page.
   Navigation buttons jump to a chosen page. Check destinations after
   deleting pages. On the viewer, swipe left for the next page or right
   for the previous one. Tap the up arrow to hide the header. A thin
   line across the top shows one segment per page and highlights the
   current page. Tap the small down arrow below that line or swipe or drag
   down outside a slider to restore the header.
6. Try **Style** for live previews of ha-dark, daylight, glass, hearth,
   ink, sage, soft, bauhaus and terminal. Selecting a base replaces overrides.
   Name a custom style and adjust six colors, type size, radius, spacing or
   an optional local JPEG, PNG or WebP under 370 KB. The image is embedded
   in YAML. Saved named styles can be copied from other dashboards.
   Lightweight mode avoids shadows and decorative gradients. Glass has a
   solid fallback. Use a small JPEG or no wallpaper on legacy devices.
7. **Preview** uses authenticated editor data and cannot send commands.
   It does not require an IP grant. **YAML** exports a complete draft or
   validates and applies edits to it. Keep exports private because they
   include network rules and device key hashes. Import via **Dashboards**.
8. **Review & save** shows the dashboard status, allowed addresses and
   device key requirements. **Edit access** takes you to network settings.
   Search by entity name or ID, or filter by **Control** and **Read only**.
   Sensitive or unclassified entities needing approval appear first.
   Select **Review** to jump to the affected entity. Filters only change
   the list you see. **Save dashboard** saves the entire dashboard.
   If validation fails on a card, the editor opens its page, outlines
   the card in red and focuses the first invalid field. Fix that field
   and review again. The draft keeps your other changes.
   Changes disconnect affected viewers immediately. Save before leaving.

## Lights and switches

Select a light, then choose **Card → Card size**. A compact **1 × 1** light
has a power icon and a name. Tap the bulb to switch power. A filled bulb
with rays indicates an active light. The outline indicates an inactive
light. Read-only icons display state. The fan icon also controls power.

Switch cards show the name and a toggle. An outlined toggle with the knob
on the left means off. A filled toggle with the knob on the right means on.
Tap the icon to change power when permitted. Choosing a custom icon keeps
a separate switch indicator visible. Unavailable switches show a warning.

Grant **Brightness** to show a slider on a dimmable light. On a **1 × 1**
card, slide up to brighten and down to dim. On a **2 × 1** card, slide
right to brighten and left to dim. Drag to preview the percentage and
release to send one request. The card then shows the level reported by
Home Assistant. Dragging the slider leaves the page and header unchanged.

Saved layouts keep their dimensions. Light and Brightness cards use the
compact layout at one column and the wide layout at two or more.
Changing the size preserves all grants.

To keep a compact light as a simple toggle, select it in the editor,
open **Card** and clear **Show vertical dimmer**. Choose **Review & save**
to persist the change. The setting defaults to on and affects only that
card. Other cards for the same light and the wide slider keep working.
In YAML use `compact_dimmer: false`. Remove the **Brightness** permission
under **Access** to block brightness commands across the entire dashboard.

## Blinds and shades

Search **Cards** for “blinds” and add **Cover**. Select a cover entity
and choose **Card → Card size**. Existing cards keep their dimensions.

* **Wide · 2 × 1** shows the device name, state, reported percentage
  when available and the permitted Open, Stop and Close buttons.
* **Vertical · 1 × 2** shows the name, percentage and a position slider
  with no buttons. Use the top and bottom of the slider for full travel.
  The picker lists covers that report a position or support setting one.
  Drag up to open and down to close. The percentage previews your target.
  Release to send one command if the position changed. Canceling a drag
  sends nothing. The percentage then follows Home Assistant's reports.
  A blinking arrow points up for opening and down for closing. It shows
  the requested direction for up to 30 seconds while waiting for movement
  reports. Home Assistant's reported direction takes precedence.
  With reduced motion enabled, the arrow stays steady.
  The thumb stays hidden when the position is unknown.

Grant **Set cover position** under **Card** or **Access** to enable
adjustment on supported devices. This permission allows the full range
from 0% (closed) to 100% (open), including both endpoints, independently
of the Open and Close button permissions. All cards for an entity share
the same grants across the dashboard.

## Media players

Add a `media_player` entity and grant the individual actions you want
under **Card** or **Access**. The **1 × 1** remote has previous, play/pause,
next, volume down, mute and volume up. Grant both **Media play** and
**Media pause** for a two-way playback button. A switch that powers
speakers can only control power.

Select **Large · 2 × 2** to add the player name, playback state, title,
artist, album, volume and progress. Custom sizes show details when both
dimensions are at least two cells. When Home Assistant supplies a position
and duration, the viewer advances progress locally once per second during
playback. It uses the position timestamp when available and otherwise
starts from the time the update arrived. Progress freezes on pause or
buffering and resyncs on a seek, track change or new position report.
Changing volume or mute alone keeps the clock running.
The viewer does not stream media, fetch artwork or poll the player. Unsupported or ungranted
actions are disabled. Mute requires a known mute state.

## Authorize a tablet

Under **Access**, enter one address or CIDR per line. Examples are
`192.168.60.20`, `fd42:60::20`, `192.168.70.0/24` and `fd42:70::/64`.
A match in either list is enough. Both lists empty means deny all.
Prefer individual reservations. A device key is an additional requirement.
Use **Generate device key**, copy the value once, save, and type it on the
tablet's first visit. The browser stores a dashboard-scoped HttpOnly cookie.
Revoke a key and save to drop that device. With required keys and no keys
left, no device can connect. Use separate dashboards for different rights.

Every referenced entity starts read-only. Select allowed actions under
**Card** or **Access**. Grant both power directions to show a two-way toggle.
A brightness grant uses turn_on and may power on a light. A percentage grant
may start a fan. Limits default to 1–255 brightness, 1–100 percent and
18–28 for thermostat targets in the device's HA units. Set appropriate
temperature limits for your installation, especially with Fahrenheit.
HA capabilities and device temperature bounds also apply. Groups and
templates can operate other devices. Check automations and scenes before
granting any write access. Sensitive and unclassified entities require an
explicit decision. Camera and alarm entities have no stream or arm/disarm
commands. Removing unused grants also removes unused YAML-only grants.

Enable the dashboard in Layout. Under the app's Configuration enable
**Enable viewer** and map the disabled 8080/tcp network port to 8090.
Save and restart after app option or port changes. Editing a dashboard
requires no restart. From an allowed IP visit, for example,
`http://homeassistant.local:8090/d/kitchen`. In **Share**, adjust the
hostname and port if necessary. The QR contains the URL alone.

## Network layout and proxies

Example firewall policy for an obsolete tablet:

```text
Management VLAN 10       admin laptop → HA HTTPS → Ingress → app:8099
Legacy VLAN 60           Xoom 192.168.60.20 → HA host 192.168.10.5:8090
HA container network     app → supervisor/core/websocket
```

Allow established replies and local DHCP, DNS and NTP. Block the tablet
from HA Core, other VLANs, peers and the internet except for the viewer
rule. Mirror restrictions on IPv6. Never port-forward the viewer publicly.
IP controls depend on address ownership and correct routing. NAT can
merge clients. An attacker with the same address or a stolen cookie can
reuse grants. HTTP can expose data and device keys. Prefer a local TLS
terminator compatible with your clients and a dedicated viewer hostname.
Browsers share cookies across ports of a hostname.

For direct viewing leave Trusted viewer proxies empty. For Nginx, HAProxy
or Traefik, preserve Host, path, Origin and WebSocket upgrades. Use a
dedicated host with the viewer at its root. Set Viewer origin to the exact
browser origin such as `https://panel.home.arpa` without a trailing slash.
Trust only actual proxy IPs as seen by the container. Forwarded addresses
are walked from right to left until the first untrusted hop. The edge
proxy must replace client-supplied forwarding headers. Restrict the backend
to that proxy by firewall. This example runs inside a TLS Nginx server.

```nginx
location / {
    proxy_pass http://192.168.10.5:8090;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 90s;
}
```

## Tablet setup and troubleshooting

For more detail in the Home Assistant app **Log** tab, enable **Debug logging**
in **Configuration**, save, then restart the app. Debug output includes Home
Assistant connection and retry activity, dashboard changes and viewer action
outcomes. It omits credentials, raw messages and entity states. For Compose
development, set `DEBUG_LOGGING=1` before starting the containers.

Use a dedicated Firefox profile, landscape orientation, normal page zoom,
a reserved IP and a bookmark to the viewer. Avoid storing an HA login on
Android 4.4.4. If local DNS does not resolve, use the reserved host IP
and update Viewer origin to match. Test wake from sleep, reconnection,
battery temperature, memory pressure and sustained idle CPU on real hardware.

* **Editor returns 404** — Open through Ingress as an admin. Update Core
  and Supervisor if the proxy does not supply the system-admin group.
  Preserve the external Host and WebSocket subprotocol through HA proxies.
* **Viewer refuses a connection** — Verify both the app toggle and network
  mapping, dashboard enablement, IP after NAT, slug, cookie and Origin.
  Unknown paths and unauthorized requests deliberately look alike.
* **Offline** — Check Diagnostics for HA activity and connection errors.
  Restarting Core causes a reconnect and fresh snapshot. Refresh an editor
  tab after restarting the app. No commands are queued for replay.
* **Stale tablet display** — Reload open viewers once after upgrading.
  In **Diagnostics**, find the tablet by address and check its version.
  Tap **Refresh** for new readings. **Socket activity** includes automatic
  browser replies. **Last processed update** advances when the page confirms
  a new snapshot or change. It can stay old on a quiet dashboard. Check
  **Last viewer heartbeat reply** for a fresh response every 10 seconds.
  A small pending count is normal while the page batches confirmations.
  If the page falls behind, the server sends it a fresh copy of the allowed
  states from memory. The recovery counter resets on each new connection.
  A silent viewer reconnects after 25 seconds plus retry delay. A sleeping
  tablet may have to wake before it can reconnect. Returning to the page
  or coming back online also refreshes state. The current page and header
  are preserved. Enable debug logging to see recoveries and timeouts.
* **No level update** or **No confirmation** — Check the physical device
  and its HA state. A service response can arrive before a device reports
  its new level. The viewer keeps the last reported state and accepts late
  updates. Dimmers may round the requested level to a supported step.
* **Restricted or missing entity** — Check registry permissions and review
  sensitive access. Refresh discovery by reconnecting the app after
  renaming devices, changing areas or adding registry entries.
* **Stale edit** — Export your draft, reload and reconcile it with the
  latest saved copy. A corrupt file loads its last valid backup disabled.
  Without a valid backup it is skipped. Check Diagnostics and restore
  from a private export or Home Assistant backup.

Supervisor backs up app data under /data. Dashboard YAML lives in
/data/dashboards. Each overwritten record has a .yaml.bak sibling.
The file `/data/settings.yaml` mirrors the graphical app
options. Edit those in Home Assistant. Run one instance per data directory.
