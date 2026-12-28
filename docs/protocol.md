# WebSocket protocol v1

Load `GET /d/<slug>` over HTTP or HTTPS, then open the same origin at
`/d/<slug>/ws?v=0.5.1` using ws or wss. The optional v field identifies
the client in Diagnostics. Supply the browser Origin. Both requests check
the enabled dashboard, IP/CIDR and optional device cookie. No token or
credential belongs in the URL. Messages are UTF-8 JSON objects.

## Server messages

```json
{"type":"snapshot","seq":1,"online":true,"revision":"f07452","entities":{"light.pendant":{"state":"on","brightness":170,"dimmable":true,"actions":["brightness"]}}}
{"type":"state","seq":2,"id":"light.pendant","state":"on","brightness":150,"dimmable":true,"actions":["brightness"]}
{"type":"ack","requestId":3,"ok":true}
{"type":"heartbeat","seq":2}
{"type":"offline","seq":3}
{"type":"changed"}
```

A snapshot replaces all authorized states after connection or HA recovery.
A state frame replaces only one projection. Absent fields are no longer
known. A revision mismatch reloads the page. A changed frame precedes
close code 4003 for a save, deletion, rename or permission change. The
server rechecks identity on reconnect. A read-only entity has no actions.
Restricted states withhold the underlying value.

Each viewer connection has its own sequence counter. Snapshots, state
updates and offline notifications advance it. Unrelated entities and
acknowledgements do not. A snapshot establishes a new baseline. Every
30 seconds the server sends a small heartbeat with the latest sequence
alongside its native WebSocket ping. The viewer sends no heartbeat reply
and makes no periodic state requests.

On a sequence gap, a heartbeat mismatch, or 70 seconds without a heartbeat
or snapshot, the viewer abandons the socket and reconnects with backoff.
The first snapshot on a connection has a 20-second deadline. Returning to
the foreground or coming back online also opens a fresh connection. The
normal authorization and snapshot path restores the current page from
the server's state cache. The viewer never resends commands on recovery.

Projection fields are state, unit and supported_features when present,
with domain-specific brightness, dimmable, percentage, temperature,
current_temperature, min_temp, max_temp, target_temp_step, humidity or
current_position. The server computes permitted capabilities. HA attributes,
registry metadata and service errors are never forwarded wholesale.

Media player projections can also contain media_title, media_artist and
media_album_name (each limited to 160 characters), media_duration and
media_position in whole seconds, volume_level from 0 to 1 and boolean
is_volume_muted. A read grant covers these fields even on compact cards.
Artwork, media_content_id and source lists are excluded.

## Client messages

```json
{"type":"action","requestId":3,"id":"light.pendant","action":"brightness","value":150}
```

Use a positive 31-bit request number, unique among in-flight commands.
No extra fields are accepted. A malformed frame can produce a negative ack
with requestId 0. For recognized requests the server echoes requestId.
Binary input, rate violations or stale sessions close the connection.
The maximum input is 1024 bytes. Limits include 60 messages per client IP
per 10 seconds and 200 HTTP or upgrade requests per IP per minute.

| Domain | Server-recognized actions |
| --- | --- |
| light | turn_on, turn_off, brightness (integer 1–255) |
| media_player | media_play, media_pause, media_previous_track, media_next_track, volume_down, volume_mute, volume_up |
| fan | turn_on, turn_off, percentage (integer 1–100) |
| switch, input_boolean, group, automation | turn_on, turn_off |
| climate | set_temperature (number, dashboard and device bounds) |
| cover | open_cover, stop_cover, close_cover |
| button, input_button | press |
| scene, script | turn_on |
| lock | lock, unlock |

Omit value for nonnumeric actions. The backend derives the sole entity
target from the checked grant. Brightness maps to light.turn_on with a
brightness parameter. Percentage maps to fan.set_percentage. All other
mappings use the approved action and checked domain. Sensitive controls
also require an administrator decision. Devices requiring a PIN or other
unsupported argument may reject a command.

Media commands accept no value. Each service needs a matching feature
and grant. Volume steps require VOLUME_STEP or VOLUME_SET. For volume_mute
the server inverts the last reported boolean is_volume_muted and rejects
requests when that state is missing. A successful media ack releases the
buttons immediately because a step at a volume limit or a track skip may
produce no state change. State frames remain authoritative.

An ack confirms the HA service result only. State frames may arrive before
an ack. The viewer tracks both and never changes device state optimistically.
It clears pending indicators on failure, disconnect or a 15-second timeout.
For brightness, the viewer skips the current level on an already lit lamp.
It accepts a reported on-state within two brightness units of the request.
For coarser steps it allows 500 ms for a changed reading closer to the
target and within 13 units (about 5%) to settle. The reported level always
determines the displayed state.
If no qualifying update arrives within four seconds after a successful
brightness acknowledgement, the card releases the controls and reports
the missing update. Later state events continue to update the card.
Retries apply to the connection only. The server speaks native ping/pong.

## Internal connections

The editor resolves relative `api/init`, `api/*` and `live` paths under
Ingress. The initial response supplies a process-specific nonce for POST
headers and the admin WS subprotocol. Admin messages carry the discovery
catalog and live projections. These paths do not exist on the viewer.

The separate outbound HA socket authenticates once, subscribes to
state_changed, reads get_states and the area, device and entity registries,
and buffers intervening events. It uses correlated result IDs and ping/pong.
On loss, the backend backs off with jitter, then authenticates, subscribes
and resynchronizes. It never polls Core for states.
