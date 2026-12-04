"""Check site/courses.json (the shared course library) before it goes live.

Each course: {"id", "name", "tees", "county", "par": [18 numbers 3-6], "si": [1..18 once each]}
Run: python3 tools/check_courses.py
"""
import json
import re
import sys
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "site" / "courses.json"
courses = json.loads(path.read_text(encoding="utf-8"))
problems = []
ids = set()
if not isinstance(courses, list):
    sys.exit("courses.json must be a list")
for c in courses:
    name = c.get("name", "?")
    cid = c.get("id", "")
    if not re.fullmatch(r"[a-z0-9-]{2,60}", cid):
        problems.append(f"{name}: id must be lower-case letters, numbers and dashes")
    if cid in ids:
        problems.append(f"{name}: id {cid} used twice")
    ids.add(cid)
    par, si = c.get("par", []), c.get("si", [])
    if len(par) != 18 or any(not isinstance(p, int) or p < 3 or p > 6 for p in par):
        problems.append(f"{name}: needs 18 pars between 3 and 6")
    if sorted(si) != list(range(1, 19)):
        problems.append(f"{name}: stroke index must use 1 to 18 exactly once")
    if not c.get("tees"):
        problems.append(f"{name}: say which tees the card is for")
for c in sorted(courses, key=lambda x: x.get("name", "")):
    print(f"{c.get('name')} ({c.get('tees')}): par {sum(c.get('par', []))}")
if problems:
    print("\n".join("PROBLEM: " + p for p in problems))
    sys.exit(1)
print(f"{len(courses)} courses OK")
