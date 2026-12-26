"""Near-miss log summarizer by area."""
from dataclasses import dataclass

@dataclass
class NearMiss:
    area: str
    description: str
    severity: int

def summarize_by_area(entries):
    summary = {}
    for e in entries:
        slot = summary.setdefault(e.area, {"count": 0, "max_severity": 0, "total_severity": 0})
        slot["count"] += 1
        slot["max_severity"] = max(slot["max_severity"], e.severity)
        slot["total_severity"] += e.severity
    return dict(sorted(summary.items()))

def riskiest_area(entries):
    summary = summarize_by_area(entries)
    if not summary:
        return None
    return max(summary.items(), key=lambda kv: (kv[1]["total_severity"], kv[1]["count"]))[0]

def high_severity(entries, minimum=4):
    return [e for e in entries if e.severity >= minimum]
