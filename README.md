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
| ♪ | Beeps on the final 3 seconds and at each phase change |
| ☼ | Keep the screen awake (on by default) |

Both toggles are remembered in `localStorage`, as is the last workout you picked.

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
      { "title": "Rest", "description": "Shake out the arms.", "duration": 20, "type": "rest" }
    ]
  }
]
```

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | Shown large above the timer |
| `duration` | yes | Seconds, a positive number |
| `description` | no | Shown under the timer |
| `type` | no | `"exercise"` (default) or `"rest"` — picks the colour |

To add a workout: drop a new `.json` file in `workouts/` and add one line to
`workouts/index.json`. A malformed file shows an error banner naming the offending
block and step rather than a blank page.
