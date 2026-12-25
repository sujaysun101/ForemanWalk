import sys,os; sys.path.insert(0,os.path.join(os.path.dirname(__file__),"..","tools"))
from incident_severity import *
def test_osha_clocks():
    assert osha_clock_hours("fatality")==8 and osha_clock_hours("hospitalization")==24 and osha_clock_hours("near_miss") is None
def test_missing_ppe_raises_score():
    a=assess("near_miss",hazard="fall",ppe_worn=[]); b=assess("near_miss",hazard="fall",ppe_worn=["harness"])
    assert a["ppe_missing"]==["harness"] and a["score"]>b["score"]
def test_recordable_flag_and_band():
    r=assess("recordable"); assert r["record_on_300_log"] and r["band"]=="high"
def test_unknown_kind():
    try: score_incident("scratch"); assert False
    except ValueError: pass
