"""Combine reference-compare stdout files into a portable JSON report."""
import json
import sys
from pathlib import Path

results = []
for name in sorted(sys.argv[1:]):
    text = Path(name).read_text()
    start = text.rfind('\n{\n  "reference_rows_first_us"')
    if start < 0:
        raise ValueError(f"Missing comparison result in {name}")
    result = json.loads(text[start + 1:])
    result["diode_localization"] = json.loads(text.splitlines()[0])["stats"]["diodeLocalization"]
    result["divisions"] = json.loads(text.splitlines()[0])["stats"]["eventDivisions"]
    del result["workdir"]
    del result["state"]
    results.append(result)
print(json.dumps(results, indent=2))
