import csv
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE_URL = "https://connect.garmin.com/gc-api/calendar-service/year/{year}/month/{month}"
ITEM_TYPES = {"activity", "workout"}
FIELDS = [
    "date",
    "id",
    "itemType",
    "title",
    "workoutId",
    "averageHR",
    "distance",
    "duration",
    "elapsedDuration",
]


def load_env(path):
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip("'\""))


def headers():
    missing = [k for k in ("GARMIN_COOKIE", "GARMIN_CSRF_TOKEN") if not os.environ.get(k)]
    if missing:
        sys.exit(f"Missing env vars: {', '.join(missing)} (see env.example)")
    return {
        "accept": "*/*",
        "connect-csrf-token": os.environ["GARMIN_CSRF_TOKEN"],
        "cookie": os.environ["GARMIN_COOKIE"],
        # Garmin returns 403 without this
        "sec-fetch-site": "same-origin",
        "user-agent": os.environ.get(
            "GARMIN_USER_AGENT",
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36",
        ),
    }


def fetch_month(year, month, hdrs):
    # Garmin's calendar API uses zero-based months (0 = January)
    url = BASE_URL.format(year=year, month=month - 1)
    req = urllib.request.Request(url, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        sys.exit(f"{url} -> HTTP {e.code}. Cookie/CSRF token probably expired, refresh .env")


def main():
    if len(sys.argv) != 2 or not sys.argv[1].isdigit():
        sys.exit("Usage: python3 main.py <year>")
    year = int(sys.argv[1])

    load_env(Path(__file__).parent / ".env")
    hdrs = headers()

    items = {}
    for month in range(1, 13):
        data = fetch_month(year, month, hdrs)
        count = 0
        for item in data.get("calendarItems", []):
            if item.get("itemType") not in ITEM_TYPES:
                continue
            # The month view includes overflow days from adjacent months
            if not str(item.get("date", "")).startswith(f"{year}-{month:02d}"):
                continue
            items[(item["itemType"], item["id"])] = {f: item.get(f) for f in FIELDS}
            count += 1
        print(f"{year}-{month:02d}: {count} items")

    rows = sorted(items.values(), key=lambda r: (r["date"], r["itemType"], r["id"]))
    out = Path(__file__).parent / f"garmin_{year}.csv"
    with out.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Saved {len(rows)} items to {out.name}")


if __name__ == "__main__":
    main()
