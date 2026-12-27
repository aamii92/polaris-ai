import unittest
from unittest.mock import patch
from nomad import NomadRequest, rank_plan

class NomadTests(unittest.TestCase):
    def test_no_key(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": ""}):
            result = rank_plan(NomadRequest(region="Архангай", days=3, interest="food", conditions="caution"))
            self.assertEqual(result, {"source":"rules", "ids":["ark-dairy","ark-ger"]})
    def test_valid_ai(self):
        req = NomadRequest(region="Архангай", days=2, interest="food", conditions="normal")
        self.assertEqual(rank_plan(req, lambda *_: '["ark-ger","ark-dairy","ark-pasture"]')["source"], "gemini")
    def test_invented_and_duplicate_ids(self):
        req = NomadRequest(region="Архангай", days=3, interest="food", conditions="caution")
        for raw in ['["ark-pasture","ark-ger"]','["ark-ger","ark-ger"]','invalid']:
            self.assertEqual(rank_plan(req,lambda *_:raw)["source"],"rules")
    def test_invalid_input(self):
        with self.assertRaises(ValueError):
            NomadRequest(region="invalid",days=4,interest="food",conditions="normal")

if __name__ == "__main__":
    unittest.main()
