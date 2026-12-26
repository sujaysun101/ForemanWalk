import sys; sys.path.insert(0, "tools")
import pytest
from toolbox_talk import topic_for_week, rotation_schedule, Attendance, attendance_check, DEFAULT_TOPICS

def test_rotation_wraps():
    assert topic_for_week(0) == DEFAULT_TOPICS[0]
    assert topic_for_week(len(DEFAULT_TOPICS)) == DEFAULT_TOPICS[0]
    assert rotation_schedule(2, topics=["a", "b"], start=1) == [(0, "b"), (1, "a")]
    with pytest.raises(ValueError):
        topic_for_week(0, topics=[])

def test_attendance():
    out = attendance_check(Attendance("mon", ["a", "b", "c"], ["a", "c", "d"]))
    assert out["missing"] == ["b"] and out["unexpected"] == ["d"]
    assert out["rate"] == round(2 / 3, 3) and out["complete"] is False

def test_attendance_complete_and_empty():
    assert attendance_check(Attendance("tue", ["a"], ["a"]))["complete"] is True
    assert attendance_check(Attendance("wed"))["rate"] == 1.0
