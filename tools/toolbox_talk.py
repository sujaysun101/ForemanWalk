"""Toolbox talk topic rotator and attendance check."""
from dataclasses import dataclass, field

DEFAULT_TOPICS = ["fall protection", "ladder safety", "electrical hazards",
                  "ppe basics", "heat illness", "housekeeping", "scaffolding",
                  "lockout tagout"]

def topic_for_week(week_index, topics=None):
    topics = list(DEFAULT_TOPICS) if topics is None else list(topics)
    if not topics:
        raise ValueError("topics must not be empty")
    return topics[week_index % len(topics)]

def rotation_schedule(weeks, topics=None, start=0):
    return [(w, topic_for_week(start + w, topics)) for w in range(weeks)]

@dataclass
class Attendance:
    session: str
    expected: list = field(default_factory=list)
    present: list = field(default_factory=list)

def attendance_check(att):
    expected, present = set(att.expected), set(att.present)
    return {"missing": sorted(expected - present),
            "unexpected": sorted(present - expected),
            "rate": round(len(expected & present) / len(expected), 3) if expected else 1.0,
            "complete": expected <= present}
