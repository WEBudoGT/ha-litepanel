# 30-entity benchmark

Measured on macOS arm64 using Node v24.24.0 and the bundled mock. Run
`npm run bench` inside litepanel after `npm ci`. The test loads the built
viewer over loopback and requests gzip. The dashboard is a 6×5 grid with
30 distinct temperature sensors, one page and no background image.

| Payload | Measured bytes |
| --- | ---: |
| HTML with embedded layout, gzip | 1,082 |
| ES5 viewer JS, gzip | 8,624 |
| Shared CSS for all nine themes, gzip | 3,915 |
| Two small local SVGs, uncompressed | 561 |
| Initial WebSocket snapshot, uncompressed | 1,896 |
| **Total initial application payload** | **16,078** |
| One sensor update | 84 |
| One 30-second heartbeat at sequence 1 | 28 |

These sizes count each resource once and exclude transport framing, HTTP
headers, handshakes and user images. Revisions are randomized so gzip byte
counts can vary slightly. JS, CSS and initial application payload were
below the respective 50 KB, 30 KB and 200 KB targets on this fixture.

A five-second idle sample measured 93.55 MiB resident memory and 0.05%
of one CPU core with one HA connection and one viewer WebSocket. The same
process ran the backend, mock and benchmark client. This is a combined
sample. Production memory needs a separate measurement. Larger HA installations,
discovery, high event rates and user imagery can change resource use.
The sample interval is shorter than the heartbeat period.

## Browser idle sample

The `npm run browser` harness opened the benchmark in headless desktop
Chrome 159.0.8154.113 at 1280×800. After 500 ms of settling, the Chrome
DevTools Performance metrics over five seconds showed 10.564 ms of task
time, including 2.783 ms of script time, and 2.61 MiB of used JavaScript
heap at sample end. Total device
power and graphics cost require separate measurements. The benchmark page contains no ticking clock.

Repeat on the Xoom with Android 4.4.4 and Firefox 52.0.2. Compare a
10-minute idle period and an active period with state changes, include
heartbeats, rotate the tablet, suspend and resume Wi-Fi, and check for
growth after repeated navigation. Record cold-load time, touch latency,
resident memory and CPU. ES5 parsing alone cannot verify browser APIs,
CSS behavior, TLS compatibility or Tegra 2 performance.
