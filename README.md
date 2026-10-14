# Home Workout Timer

A single static page that runs interval workouts from a JSON file. No build step, no
dependencies. Intended to run on localhost only.

## Run it

```sh
npx http-server -p 8080
# or: python3 -m http.server 8080
```

Then open <http://localhost:8080>.

## Run it on your phone (and keep the screen on)

`navigator.wakeLock` only exists in a *secure context*. `http://localhost` counts as
one, but `http://192.168.x.x:8080` from your phone does **not** — the toggle will be
disabled and the screen will dim mid-workout. Serve over TLS instead:

```sh
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365 \
  -subj "/CN=localhost"
npx http-server -S -C cert.pem -K key.pem -p 8080
```

Open `https://<your-laptop-ip>:8080` on the phone and accept the certificate warning
once. `key.pem` and `cert.pem` are gitignored.

## Controls

| Control | Action |
| --- | --- |
| Start / Pause | Start or pause the countdown (also `Space`) |
| ◀◀ / ▶▶ | Previous / skip step (also `←` / `→`) |
| ↻ | Restart the current step |
| ✖ | Reset to the first step (asks for confirmation first) |
| ⚙ | Settings: sound (beeps on the final 3 seconds and at each phase change), keep the screen awake (on by default), rest duration |

Settings are remembered in `localStorage`, as is the last workout you picked.

The timer counts down in green during an exercise and blue during rest, and flashes
red over the last 10 seconds of every step.

## Workout files

`workouts/index.json` is the manifest that fills the dropdown:

```json
[
  { "file": "full-body.json", "name": "Full body (upper + lower)" }
]
```

Each workout file is an array of blocks. A block has a `title` and a `steps` array;
the blocks run once each, top to bottom.

```json
[
  {
    "title": "Upper body",
    "steps": [
      { "title": "Push-ups", "description": "Slow and controlled.", "duration": 45 },
      { "title": "Rest", "description": "Shake out the arms.", "duration": 25, "type": "rest" },
      { "title": "Side plank", "description": "Right side first.", "duration": 60, "switchSide": true }
    ]
  }
]
```

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | Shown large above the timer |
| `duration` | yes* | Seconds, a positive number. *Optional on rest steps — omitted means the **Rest duration** setting (default 25s) |
| `description` | no | Shown under the timer |
| `type` | no | `"exercise"` (default) or `"rest"` — picks the colour |
| `switchSide` | no | `true` for a two-sided exercise — see below |

### Two-sided exercises

Set `"switchSide": true` on a step that is done right side first, then left. The
step's `duration` is the *total* for both sides, so a 60-second side plank means 30
seconds a side.

The handover falls at `floor(duration / 2)` seconds remaining. The cue goes up two
seconds **before** that, so you get a warning rather than a surprise: the timer
flashes yellow, a **SWITCH SIDE** badge appears and a double blip sounds. The cue
runs for 3 seconds — the two seconds of warning plus the handover second itself.

For a 60-second step the badge is therefore up at 32, 31 and 30 seconds remaining,
and the switch itself happens at 30.

A two-sided step also shows a small **⇄** icon next to its title for its whole
duration, so you know the switch is coming before the badge fires, and the "Next:"
line marks an upcoming two-sided step with the same icon.

If the cue overlaps the last 10 seconds — only possible on steps of 24 seconds or
less — the red final-countdown flash takes over the digits, but the yellow badge
still shows. Both timings are constants at the top of `app.js` (`SWITCH_LEAD`,
`SWITCH_CUE`).

To add a workout: drop a new `.json` file in `workouts/` and add one line to
`workouts/index.json`. A malformed file shows an error banner naming the offending
block and step rather than a blank page.
