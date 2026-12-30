#!/usr/bin/env python3
"""Offline tests: no GitHub token, network or real release/tag mutation."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import subprocess as sp
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("publish_release", Path(__file__).with_name("publish-release.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
TAG = "v2026.12.31.100"
SHA = "1234567" + "0" * 33
TAG_OBJECT = "f" * 40
NAMES = {
    "sigamemaker-2026.12.31.100.g1234567-linux-x86_64.tar.gz",
    "sigamemaker_2026.12.31.100+g1234567-1_amd64.deb",
    "sigamemaker-2026.12.31.100.g1234567-1-x86_64.pkg.tar.zst",
}


def sha256(data):
    return hashlib.sha256(data).hexdigest()


class PublishTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.manifest = {
            "schema": 1, "name": "sigamemaker", "tag": TAG, "source_sha": SHA,
            "source_repository": "https://github.com/Palgogo/SIGameMaker",
            "preview": False, "platform": "linux-x86_64", "sequence": 100,
            "version": "2026.12.31+g1234567",
            "debian_version": "2026.12.31.100+g1234567-1",
            "arch_version": "2026.12.31.100.g1234567-1",
            "packages": [],
        }
        for name in NAMES:
            data = name.encode()
            (self.directory / name).write_bytes(data)
            self.manifest["packages"].append(
                {"filename": name, "sha256": sha256(data), "bytes": len(data)})
        (self.directory / "RELEASE-NOTES.md").write_text("Neutral test fixture only")
        self.write_manifest()
        self.local = module.verify_artifacts(self.directory, TAG, SHA)

    def write_manifest(self):
        (self.directory / "PROVENANCE.json").write_text(json.dumps(self.manifest))
        (self.directory / "SHA256SUMS").write_text("".join(
            f"{sha256(p.read_bytes())}  {p.name}\n"
            for p in sorted(self.directory.iterdir()) if p.name != "SHA256SUMS"
        ))

    def remote(self, draft=True):
        return {"id": 789, "tag_name": TAG, "draft": draft, "prerelease": False,
                "assets": [{"name": name, "digest": "sha256:" + digest, "state": "uploaded"}
                           for name, digest in self.local.items()],
                "html_url": "https://example.invalid/release"}

    def test_invalid_tags_and_source(self):
        for tag in ["v2026.12.31.0100", "v2026.02.30.100", "v2026.12.31.0", "preview"]:
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                module.verify_artifacts(self.directory, tag, SHA)
        with self.assertRaises(ValueError):
            module.verify_artifacts(self.directory, TAG, "f" * 40)

    def test_integrity(self):
        (self.directory / next(iter(NAMES))).write_bytes(b"tampered")
        with self.assertRaises(ValueError):
            module.verify_artifacts(self.directory, TAG, SHA)

    def test_preview_and_inventory(self):
        self.manifest["preview"] = True
        self.write_manifest()
        with self.assertRaises(ValueError):
            module.verify_artifacts(self.directory, TAG, SHA)
        self.manifest["preview"] = False
        self.manifest["packages"].pop()
        self.write_manifest()
        with self.assertRaises(ValueError):
            module.verify_artifacts(self.directory, TAG, SHA)

    def test_extra_asset(self):
        (self.directory / "TEST-ONLY.tar.gz").write_bytes(b"fixture")
        with self.assertRaises(ValueError):
            module.verify_artifacts(self.directory, TAG, SHA)

    def test_duplicate_or_newer_rejected_before_creation(self):
        newer = {"tag_name": "v2027.01.01.1", "draft": False, "prerelease": False}
        for entry in [self.remote(), self.remote(False), newer]:
            with patch.object(module, "check_source"), patch.object(module, "releases", return_value=[entry]), \
                 patch.object(module, "command") as command, self.assertRaises(ValueError):
                module.publish(self.directory, TAG, SHA, TAG_OBJECT)
                command.assert_not_called()
            command.assert_not_called()

    def test_remote_asset_mismatch_leaves_draft(self):
        remote = self.remote()
        remote["assets"][0]["digest"] = "sha256:" + "0" * 64
        with patch.object(module, "check_source"), patch.object(module, "releases", side_effect=[[], [remote]]), \
             patch.object(module, "command") as command, self.assertRaises(ValueError):
            module.publish(self.directory, TAG, SHA, TAG_OBJECT)
        self.assertEqual(command.call_count, 1)
        self.assertIn("--draft", command.call_args.args)

    def test_tag_moves_before_publish(self):
        with patch.object(module, "check_source", side_effect=[None, ValueError("tag moved")]), \
             patch.object(module, "releases", side_effect=[[], [self.remote()]]), \
             patch.object(module, "command") as command, self.assertRaises(ValueError):
            module.publish(self.directory, TAG, SHA, TAG_OBJECT)
        self.assertEqual(command.call_count, 1)

    def test_publish_exact_new_release(self):
        with patch.object(module, "check_source") as check, \
             patch.object(module, "releases", side_effect=[[], [self.remote()]]), \
             patch.object(module, "command", side_effect=["draft staged", json.dumps(self.remote(False))]) as command:
            module.publish(self.directory, TAG, SHA, TAG_OBJECT)
        self.assertEqual(check.call_count, 2)
        create, publish = [call.args for call in command.call_args_list]
        self.assertIn("--verify-tag", create)
        self.assertIn("--draft", create)
        self.assertIn(SHA, create)
        self.assertEqual(publish[:5], ("gh", "api", "-X", "PATCH", "repos/Palgogo/SIGameMaker/releases/789"))
        self.assertIn("draft=false", publish)
        self.assertIn("make_latest=true", publish)

    def test_source_must_be_exact_main_ancestor(self):
        lines = f"{TAG_OBJECT}\trefs/tags/{TAG}\n{SHA}\trefs/tags/{TAG}^{{}}"
        with patch.object(module, "command", side_effect=[TAG_OBJECT, "tag", SHA, lines, "", "", SHA]) as command:
            module.check_source(TAG, SHA, TAG_OBJECT)
        self.assertEqual(command.call_args_list[5].args, ("git", "merge-base", "--is-ancestor", SHA, "FETCH_HEAD"))

    def test_refuse_reannotation_lightweight_or_moved_tag(self):
        for lines in [
            f"{'a' * 40}\trefs/tags/{TAG}\n{SHA}\trefs/tags/{TAG}^{{}}",
            f"{TAG_OBJECT}\trefs/tags/{TAG}\n{'a' * 40}\trefs/tags/{TAG}^{{}}",
            f"{SHA}\trefs/tags/{TAG}",
        ]:
            with patch.object(module, "command", side_effect=[TAG_OBJECT, "tag", SHA, lines]), self.assertRaises(ValueError):
                module.check_source(TAG, SHA, TAG_OBJECT)
        with patch.object(module, "command", side_effect=[TAG_OBJECT, "commit"]), self.assertRaises(ValueError):
            module.check_source(TAG, SHA, TAG_OBJECT)

    def test_real_disposable_git_annotated_tag_and_ancestry(self):
        # Real local Git refs (including peeled object); no network or remote repo.
        bare = self.directory / "fixture-origin.git"
        work = self.directory / "fixture-work"
        sp.check_call(["git", "init", "-q", "--bare", str(bare)])
        sp.check_call(["git", "init", "-q", "-b", "main", str(work)])

        def git(*args):
            return sp.check_output(["git", "-C", str(work), *args], text=True,
                                   stderr=sp.PIPE).strip()

        git("config", "user.email", "fixture@example.invalid")
        git("config", "user.name", "Fixture")
        git("commit", "--allow-empty", "-m", "neutral fixture")
        git("remote", "add", "origin", str(bare))
        git("push", "origin", "main")
        git("tag", "-a", TAG, "-m", "fixture stable tag")
        git("push", "origin", f"refs/tags/{TAG}")
        sha = git("rev-parse", "HEAD")
        tag_object = git("rev-parse", f"refs/tags/{TAG}")

        def real_git(*args):
            self.assertEqual(args[0], "git")
            return git(*args[1:])

        with patch.object(module, "command", side_effect=real_git):
            module.check_source(TAG, sha, tag_object)
            git("tag", "-f", "-a", TAG, "-m", "reannotated same commit")
            with self.assertRaises(ValueError):
                module.check_source(TAG, sha, tag_object)

    def test_newer_unpublished_canonical_tag_blocks_publication(self):
        lines = (f"{TAG_OBJECT}\trefs/tags/{TAG}\n{SHA}\trefs/tags/{TAG}^{{}}\n"
                 f"{'a' * 40}\trefs/tags/v2027.01.01.1")
        with patch.object(module, "command", side_effect=[TAG_OBJECT, "tag", SHA, lines]), self.assertRaises(ValueError):
            module.check_source(TAG, SHA, TAG_OBJECT)


if __name__ == "__main__":
    unittest.main()
