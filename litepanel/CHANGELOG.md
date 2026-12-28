# 0.5.6

- Preview vertical blind positions while dragging and send a single command on release.
- Show a blinking direction arrow while blinds open or close.
- Advance large media players once per second locally and sync progress with Home Assistant playback events.

# 0.5.5

- Give the vertical blinds card a full-height position slider without buttons.
- Search and filter permissions by access level, see action limits and jump to sensitive approvals.
- Keep the dashboard save action visible while reviewing long entity lists.

# 0.5.4

- Add wide 2 × 1 and vertical 1 × 2 Cover cards for blinds and shades.
- Add a separate Set cover position grant and correct the Home Assistant Stop capability check.
- Select the affected page and card and focus the invalid editor field on save.

# 0.5.3

- Add space below the page strip and a small down arrow to restore the header.
- Show switch state with a filled or outlined toggle and keep the name visible.
- Search the card editor by entity name or ID and filter results by card type.

# 0.5.2

- Confirm batches of updates from each viewer and check for a reply every 10 seconds.
- Resend the latest authorized state to lagging viewers and reconnect silent viewers after 25 seconds.
- Show socket activity, processed updates, heartbeat replies and recovery counts in Diagnostics.

# 0.5.1

- Choose whether to show the vertical dimmer on each compact light card.
- Check for missed dashboard updates every 30 seconds and recover silent connections.
- Refresh device states on wake and network return while keeping the current page and header.

# 0.5.0

- Rename the active page directly from its tab in the editor.
- Keep a thin page indicator across the top when the header is hidden.
- Adjust brightness on 1×1 light cards with a vertical slider.

# 0.4.0

- Choose a compact 1×1 light or a wide 2×1 light with a permanent dimmer.
- Read power from the bulb icon and adjust brightness with a larger borderless slider.
- Add a 1×1 media remote or a 2×2 player with track, progress and volume details.
- Grant individual playback and volume actions in the editor.

# 0.3.0

- Tap a device icon to switch power and the brightness icon to open a light's dimmer.
- Preview brightness while dragging and display the actual level returned by a dimmer.
- Handle rounded and delayed brightness changes and skip repeated levels.
- Hide the header with a compact up arrow and swipe down to restore it.

# 0.2.0

- Optional debug logging in the Home Assistant app Log tab.
- Named dashboard creation with available URL slugs.
- Automatic fitting for card content as the dashboard changes size.
- Swipe between pages and hide or restore the viewer header.

# 0.1.0

Initial local release with Supervisor Ingress, a graphical editor,
independent ES5 viewer, 22 card types, nine themes, per-dashboard
permissions, YAML persistence and a mock development environment.
