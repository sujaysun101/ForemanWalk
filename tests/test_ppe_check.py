
import unittest,sys; sys.path.insert(0,"tools")
from ppe_check import compliance, is_compliant
class T(unittest.TestCase):
 def test_partial(self):
  out=compliance(["hard hat","vest"]); self.assertEqual(out["percent"],50.0); self.assertEqual(out["missing"],["glasses","boots"])
 def test_full(self): self.assertTrue(is_compliant(["hard hat","vest","glasses","boots"]))
if __name__=="__main__": unittest.main()
