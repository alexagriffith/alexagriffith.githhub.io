"""Select public full-length videos, independently preserving each last verified episode."""
import datetime as dt
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen

CHANNELS = {"alexas": ("alexasinput", "UCAm6kk_XwfdtLbYs2HzvFNw"),
            "attention": ("AttentionDeficitAI", "UCHAMiidFFNejlb0ZTi2FdIg")}
PATH = Path(__file__).resolve().parents[1] / "data/podcast-videos.json"


def read(url):
    with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=15) as response:
        return response.read().decode()


def latest(handle, channel):
    base = "https://www.youtube.com/@" + handle
    found = subprocess.run(
        ["yt-dlp", "--ignore-config", "--flat-playlist", "--playlist-end", "20",
         "--no-update", "--quiet", "--dump-json", base + "/videos"],
        capture_output=True, text=True, check=True, timeout=55)
    for line in found.stdout.splitlines():
        item = json.loads(line)
        vid = item["id"]
        if not re.fullmatch(r"[\w-]{11}", vid, re.ASCII):
            raise ValueError("Invalid video ID")
        if item.get("live_status") in ("is_upcoming", "is_live"):
            continue
        if item.get("duration") is None:
            raise ValueError("Cannot verify length for " + vid)
        if item["duration"] < 600 or re.search(r"(?i)\b(shorts?|teaser|trailer|clip|preview|highlights)\b", item["title"]):
            continue
        watch = "https://www.youtube.com/watch?v=" + vid
        meta = json.loads(read("https://www.youtube.com/oembed?format=json&url=" + watch))
        raw = read(watch)
        def value(k):
            m = re.search('"'+k+'":"([^"]+)"', raw)
            if not m:
                raise ValueError("Missing " + k)
            return m[1]
        if value("channelId") != channel or meta["author_url"].lower() != base.lower():
            raise ValueError("Channel mismatch")
        if '"playableInEmbed":true' not in raw or int(value("lengthSeconds")) < 600:
            raise ValueError("Cannot verify embedding or duration")
        published = dt.datetime.fromisoformat(value("publishDate").replace("Z", "+00:00"))
        if published > dt.datetime.now(dt.timezone.utc) or not meta["title"].strip():
            raise ValueError("Not a published episode")
        return dict(id=vid, title=meta["title"], published=published.isoformat(), channel=channel)
    raise ValueError("No verified long-form upload")


def refresh(previous, lookup=latest, pause=time.sleep):
    result, errors = previous.copy(), {}
    for key, channel in CHANNELS.items():
        for delay in (0, 5, 20):
            if delay:
                pause(delay)
            try:
                candidate = lookup(*channel)
                if key in previous and dt.datetime.fromisoformat(candidate["published"]) < dt.datetime.fromisoformat(previous[key]["published"]):
                    raise ValueError("Refusing to regress to an older episode")
                result[key] = candidate
                break
            except Exception as exc:
                if delay == 20:
                    errors[key] = str(exc)
    return result, errors


if __name__ == "__main__":
    old = json.loads(PATH.read_text()) if PATH.exists() else {}
    new, failures = refresh(old)
    if new != old and set(new) == set(CHANNELS):
        tmp = PATH.with_suffix(".tmp")
        tmp.write_text(json.dumps(new, ensure_ascii=False, indent=2) + "\n")
        tmp.replace(PATH)
    print(json.dumps({"episodes": new, "failures": failures}, ensure_ascii=False))
    sys.exit(int(bool(failures)))

