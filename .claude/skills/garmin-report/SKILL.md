---
name: garmin-report
description: Export a year of Garmin Connect activities and workouts to CSV and produce the training report (running, HIIT, upper/lower body home workouts). Use when asked for a Garmin/training report, to refresh the Garmin data, or for a training summary for a year or the last month.
argument-hint: "[year]"
---

# Garmin training report

Everything lives in `garmin_exporter/` at the repo root:

- `main.py` — fetches every month of `<year>` from the Garmin Connect calendar API and writes `garmin_<year>.csv`
- `report.html` — reads `garmin_<year>.csv` and shows text summaries (whole year + last complete month), a sessions-per-month chart, running km per month and a monthly table
- `.env` — session secrets (gitignored); `env.example` documents them

Year: use `$ARGUMENTS` if given, otherwise the current year.

## Steps

1. **Check secrets.** If `garmin_exporter/.env` is missing, stop and ask the user to create it from `env.example` (copy a `gc-api` request as cURL from a logged-in connect.garmin.com tab; it needs the `connect-csrf-token` header and the cookie string, where the `session` cookie is the one that matters).

2. **Export.** Run `python3 main.py <year>` from `garmin_exporter/`.
   - HTTP 401/403 means the session or CSRF token is stale: ask the user to refresh `.env` with a fresh cURL copy, then retry. Don't try to work around it.

3. **Check categories.** `report.html` classifies rows in `categorize()`:
   - `workout` items → Upper body / Lower body (title contains "lower" → lower, otherwise upper)
   - activity title starting with "HIIT" → HIIT (interval running; Garmin stores no distance for it)
   - activity title containing "running" → Running
   - anything else (walking, cycling, …) is excluded

   List the distinct `itemType,title` pairs in the CSV. If any activity title looks like running or HIIT but wouldn't match these rules, or a workout title is neither upper nor lower body, tell the user and propose a `categorize()` change instead of silently dropping it.

4. **Summarize in chat.** Read the CSV and give the same text summary the page shows, applying the rules above:
   - Whole year: sessions per category, running km, time, average pace (sum of `duration` ÷ km), average HR on runs, longest run, HIIT time and HR, Jan–Jun vs Jul–Dec progress.
   - Last month (last *complete* month for the current year, December otherwise) compared with the month before.
   - Units: `distance` is centimetres, `duration` is milliseconds, `elapsedDuration` is seconds.

5. **Open the report.** Tell the user to run `python3 -m http.server` in `garmin_exporter/` and open `http://localhost:8000/report.html?year=<year>`. Opened directly as a file it falls back to a CSV file picker.

## Don't

- Don't commit `.env`, `curl_example.txt` or `garmin_*.csv` — they hold a long-lived session cookie and personal health data.
- Don't publish the report or the CSV anywhere unless the user asks.
