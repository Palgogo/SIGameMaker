"""Release policy unit tests without creating a real repository tag."""
import unittest
from unittest.mock import patch
import build

class ReleasePolicy(unittest.TestCase):
    def test_numeric_same_day_order(self):
        build.check_tag_order("v2026.12.29.10", ["v2026.12.29.2", "v2026.12.28.99", "v2026.12.29.10"])
        with self.assertRaisesRegex(ValueError, "below"):
            build.check_tag_order("v2026.12.29.2", ["v2026.12.29.10"])
        with self.assertRaises(ValueError):
            build.check_tag_order("v2026.12.29.01", [])

    def test_invalid_calendar_and_tag_commit(self):
        with patch.object(build, "git", return_value="1735689600"):
            with self.assertRaises(ValueError):
                build.version("a"*40, "v2026.02.30.1", None)
        with patch.object(build, "git", side_effect=["1735689600","b"*40]):
            with self.assertRaisesRegex(ValueError,"selected commit"):
                build.version("a"*40, "v2026.01.01.1", None)

    def test_preview_identity_and_no_tag_lookup(self):
        with patch.object(build,"git",return_value="1735689600") as git:
            self.assertEqual(build.version("a"*40,None,"2"),(1735689600,"2025.01.01",2))
            git.assert_called_once()
        with patch.object(build,"git",return_value="1735689600"):
            with self.assertRaises(ValueError):
                build.version("a"*40,None,"01")

if __name__=="__main__":
    unittest.main()
