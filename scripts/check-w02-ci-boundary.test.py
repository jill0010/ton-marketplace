"""Negative regression tests for the candidate entry and secret/DB policy."""
from pathlib import Path
import importlib.util
import shutil
import tempfile
import unittest

path = Path(__file__).with_name("check-w02-ci-boundary.py")
spec = importlib.util.spec_from_file_location("boundary", path)
boundary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(boundary)
ROOT = Path(__file__).resolve().parents[1]


class GateTests(unittest.TestCase):
    def test_current_workflows(self):
        boundary.check(ROOT)

    def mutated(self, filename, old, new, expected):
        with tempfile.TemporaryDirectory() as tmp:
            fixture = Path(tmp)
            shutil.copytree(ROOT / ".github", fixture / ".github")
            file = fixture / ".github" / "workflows" / filename
            source = file.read_text()
            self.assertIn(old, source)
            file.write_text(source.replace(old, new, 1))
            with self.assertRaisesRegex(ValueError, expected):
                boundary.check(fixture)

    def test_unrestricted_legacy_event(self):
        self.mutated("reserve-refund-prototype-tests.yml", "branches-ignore: [feature/v4-consolidated]", "branches-ignore: [other]", "automatic candidate")

    def test_secret_in_called_workflow(self):
        self.mutated("gram-payment-functions.yml", "run: npm ci", "run: echo ${{ secrets.PRODUCTION_TOKEN }}", "secret reference")

    def test_inadequate_checkout_policy(self):
        self.mutated("gram-payment-functions.yml", "persist-credentials: false", "persist-credentials: true", "checkout credentials")

    def test_candidate_paths_cannot_skip_checks(self):
        self.mutated("v4-consolidated-ci.yml", "branches: [feature/v4-consolidated]", "branches: [feature/v4-consolidated]\n    paths: ['docs/**']", "every candidate")

    def test_database_loopback(self):
        self.mutated("wallet-identity-audit.yml", "127.0.0.1:5432:5432", "5432:5432", "outside loopback")

    def test_r6_db_loopback(self):
        self.mutated("r5-w5-identity-only.yml", "127.0.0.1:5432:5432", "5432:5432", "outside loopback")

    def test_r6_missing_gate_dependency(self):
        self.mutated("v4-consolidated-ci.yml", "contracts, r6-full, r6-identity, w03-integration]", "contracts, r6-full, w03-integration]", "Aggregate check")

    def test_w03_missing_gate_dependency(self):
        self.mutated("v4-consolidated-ci.yml", "r6-identity, w03-integration]", "r6-identity]", "Aggregate check")

    def test_w03_integration_command_removed(self):
        self.mutated("v4-consolidated-ci.yml", "run: bash tests/r5-revocation-candidate/w03-native-supabase.sh", "run: echo skipped", "integration command")

    def test_w03_managed_integration_command_removed(self):
        self.mutated("v4-consolidated-ci.yml", "run: bash tests/r5-revocation-candidate/w03-native-supabase.sh managed", "run: echo skipped", "managed integration command")

    def test_w03_foundation_integration_command_removed(self):
        self.mutated("v4-consolidated-ci.yml", "run: bash tests/r5-revocation-candidate/w03-native-supabase.sh foundation", "run: echo skipped", "staging foundation integration command")

    def test_missing_gate_dependency(self):
        self.mutated("v4-consolidated-ci.yml", "identity, reserve, auction-db, contracts, r6-full, r6-identity, w03-integration]", "identity, auction-db, contracts, r6-full, r6-identity, w03-integration]", "Aggregate check")


if __name__ == "__main__":
    unittest.main()
