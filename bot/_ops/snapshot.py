"""Update one static follower snapshot from an exact public count and UTC timestamp."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import sys, re

page = Path(__file__).resolve().parents[1] / "index.html"
html = page.read_text()
count = int(sys.argv[1])
when = datetime.fromisoformat(sys.argv[2].replace("Z", "+00:00"))
previous = datetime.fromisoformat(re.search('<time datetime="([^"]+)"', html)[1])
if when.tzinfo is None or not previous < when <= datetime.now(timezone.utc) or count < 0:
    sys.exit("Expected a newer verified count with an explicit time zone and no future date.")
local = when.astimezone(ZoneInfo("America/New_York"))
label = local.strftime("%b %d, %Y at %I:%M %p ET").replace(" 0"," ")
progress = min(count,10000)
markup = f'''<div class="scale"><h2 id="goal">Reveal at 10K</h2><span>{count:,} / 10,000</span></div>
      <progress aria-labelledby="goal" aria-valuetext="{count:,} of 10,000 X followers" value="{progress}" max="10000"></progress>
      <p>X followers as of <time datetime="{local.isoformat(timespec='seconds')}">{label}</time></p>'''
updated, n = re.subn(r'<div class="scale">.*?</time></p>',lambda _:markup,html,flags=re.S)
if n != 1:
    sys.exit("Snapshot markup changed")
page.write_text(updated)
