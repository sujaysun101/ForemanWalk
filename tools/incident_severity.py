"""Score construction incidents and surface OSHA reporting clocks. Not legal advice."""
SEVERITY={"fatality":100,"hospitalization":90,"amputation":90,"eye_loss":90,"recordable":60,"first_aid":30,"near_miss":40,"property_damage":20}
PPE_REQUIRED={"fall":"harness","welding":"eye_protection","dust":"respirator","noise":"hearing","height":"hard_hat"}
def score_incident(kind, ppe_missing=(), repeat=False, workers_affected=1):
    if kind not in SEVERITY: raise ValueError(f"unknown incident kind: {kind}")
    score=SEVERITY[kind]+min(20,5*len(set(ppe_missing)))+(10 if repeat else 0)+min(10,2*max(0,workers_affected-1))
    return min(100,score)
def osha_clock_hours(kind):
    return {"fatality":8,"hospitalization":24,"amputation":24,"eye_loss":24}.get(kind)
def band(score):
    return "critical" if score>=90 else "high" if score>=60 else "medium" if score>=35 else "low"
def assess(kind, hazard=None, ppe_worn=(), **kw):
    required=PPE_REQUIRED.get(hazard)
    missing=[required] if required and required not in ppe_worn else []
    s=score_incident(kind,missing,**kw)
    return {"score":s,"band":band(s),"ppe_missing":missing,"osha_report_hours":osha_clock_hours(kind),
            "record_on_300_log":kind in ("fatality","hospitalization","amputation","eye_loss","recordable")}
