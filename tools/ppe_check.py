
"""PPE checklist compliance for site walks."""
REQUIRED=("hard hat","vest","glasses","boots")
def compliance(worn):
    worn={w.lower() for w in worn}
    missing=[r for r in REQUIRED if r not in worn]
    return {"percent": round((len(REQUIRED)-len(missing))/len(REQUIRED)*100,1), "missing": missing}
def is_compliant(worn): return not compliance(worn)["missing"]
