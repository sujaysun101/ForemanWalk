import sys, unittest
sys.path.insert(0, "tools")
from near_miss_log import NearMiss, summarize_by_area, riskiest_area, high_severity

E = [
    NearMiss("deck", "load swung near crew", 4),
    NearMiss("deck", "unsecured tool dropped", 2),
    NearMiss("pit", "truck reversed without spotter", 5),
]

class T(unittest.TestCase):
    def test_summary(self):
        s = summarize_by_area(E)
        self.assertEqual(s["deck"], {"count": 2, "max_severity": 4, "total_severity": 6})
        self.assertEqual(s["pit"]["count"], 1)
    def test_riskiest(self):
        self.assertEqual(riskiest_area(E), "deck")
        self.assertIsNone(riskiest_area([]))
    def test_high(self):
        self.assertEqual([e.area for e in high_severity(E)], ["deck", "pit"])
        self.assertEqual(high_severity(E, 5)[0].area, "pit")

if __name__ == "__main__":
    unittest.main()
