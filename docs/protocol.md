# WebSocket protocol v1

Load `GET /d/<slug>` over HTTP or HTTPS, then open the same origin at
`/d/<slug>/ws?v=0.5.6&receipts=1` using ws or wss. The v field identifies
the client in Diagnostics. The receipts flag enables delivery tracking.
Supply the browser Origin. Both requests check
the enabled dashboard, IP/CIDR and optional device cookie. No token or
credential belongs in the URL. Messages are UTF-8 JSON objects.

## Server messages

```json
{"type":"snapshot","seq":1,"receipts":true,"online":true,"revision":"f07452","entities":{"light.pendant":{"state":"on","brightness":170,"dimmable":true,"actions":["brightness"]}}}
{"type":"state","seq":2,"id":"light.pendant","state":"on","brightness":150,"dimmable":true,"actions":["brightness"]}
{"type":"ack","requestId":3,"ok":true}
{"type":"heartbeat","seq":2,"beat":1}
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
acknowledgements do not. A snapshot establishes a new baseline.

## Viewer delivery

After a snapshot with `receipts: true`, the viewer reports the highest
contiguous sequence it has applied. It confirms snapshots immediately,
batches changes for up to 500 ms and replies to each 10-second heartbeat
immediately with the matching beat number. Example viewer messages follow.

```json
{"type":"receipt","seq":2}
{"type":"receipt","seq":2,"beat":1}
```

Receipt sequences must be positive and cannot decrease or exceed the
last sequence sent. Beat numbers must be fresh and already issued.
Invalid receipts close the socket. A separate limit of 40 receipts per
socket per 10 seconds keeps them outside the command budget. Receipts
never trigger HA services or change permissions.

The server checks outstanding batches after three seconds. If the oldest
batch remains unconfirmed, it sends one authorized snapshot from memory
to that viewer. No further recovery snapshot is sent until the viewer
confirms the first. On a gap, the viewer pauses commands and waits for
the new baseline. The server terminates a connection after 25 seconds
without a valid heartbeat reply covering any recovery snapshot. The
viewer has its own 25-second deadline for heartbeats or snapshots and a
20-second initial snapshot deadline. A native pong does not extend these
deadlines. Reconnects use backoff. Returning to the foreground or coming
back online also refreshes the connection. Commands are never replayed.

Without negotiation, older clients continue to receive the original
30-second heartbeat without a beat number. The viewer retains the
70-second fallback for an older server. Neither mode polls Home Assistant.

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

For a position with a valid Home Assistant timestamp, the viewer also
receives `media_position_updated_at` (Unix milliseconds) and
`media_position_age_ms` (nonnegative age at send time). The age lets
the viewer account for elapsed playback even if its clock differs from
the server's. Without a timestamp the viewer measures from receipt.
Only visible large players advance the display locally while playing.
The estimate stops at the reported duration and never triggers a poll.

## Client messages

```json
{"type":"action","requestId":3,"id":"light.pendant","action":"brightness","value":150}
```

Use a positive 31-bit request number, unique among in-flight commands.
No extra fields are accepted. A malformed frame can produce a negative ack
with requestId 0. For recognized requests the server echoes requestId.
Binary input, rate violations or stale sessions close the connection.
The maximum input is 1024 bytes. Limits include 60 command frames per client IP
per 10 seconds and 200 HTTP or upgrade requests per IP per minute.

| Domain | Server-recognized actions |
| --- | --- |
| light | turn_on, turn_off, brightness (integer 1–255) |
| media_player | media_play, media_pause, media_previous_track, media_next_track, volume_down, volume_mute, volume_up |
| fan | turn_on, turn_off, percentage (integer 1–100) |
| switch, input_boolean, group, automation | turn_on, turn_off |
| climate | set_temperature (number, dashboard and device bounds) |
| cover | open_cover, stop_cover, close_cover, set_cover_position (integer 0–100) |
| button, input_button | press |
| scene, script | turn_on |
| lock | lock, unlock |

Omit value for nonnumeric actions. The backend derives the sole entity
target from the checked grant. Brightness maps to light.turn_on with a
brightness parameter. Percentage maps to fan.set_percentage. All other
mappings use the approved action and checked domain. Sensitive controls
also require an administrator decision. Devices requiring a PIN or other
unsupported argument may reject a command.

Cover commands require individual grants and the corresponding
[Home Assistant cover feature](https://github.com/home-assistant/core/blob/dev/homeassistant/components/cover/const.py).
Open, close, set position and stop use bits 1, 2, 4 and 8 respectively.
The server maps a set_cover_position value to the position service argument.
Zero fully closes the cover and 100 fully opens it. A successful ack
releases the controls so a moving cover can be stopped from the wide card.
Only reported current_position updates move the confirmed slider position.
During a drag the vertical card previews the target locally. It sends
one set_cover_position on release if the target differs from the reported
position. Canceled drags send no action. The arrow uses opening or closing
events when available. A requested direction expires after 30 seconds
without a movement report and clears earlier on arrival or command failure.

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

Admin validation responses include the error summary and, for field
errors, the first issue's message and path. For example,
`["pages",1,"cards",2,"entity"]` identifies the entity field on the
third card of the second page. The editor uses these indices for both
the initial review and the final save.

The separate outbound HA socket authenticates once, subscribes to
state_changed, reads get_states and the area, device and entity registries,
and buffers intervening events. It uses correlated result IDs and ping/pong.
On loss, the backend backs off with jitter, then authenticates, subscribes
and resynchronizes. It never polls Core for states.
