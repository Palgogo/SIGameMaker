#!/usr/bin/env python3
"""Publish a new, exact Maker stable tag after the package gates.

The tag is the maintainer's release intent. Never replace a release, a tag or
an asset. The draft is only a staging transaction and is published after remote
asset checks; a failed staging transaction is deliberately left for inspection.
"""
import argparse
import datetime as dt
import hashlib
import json
import re
import subprocess as sp
from pathlib import Path

REPO = "Palgogo/SIGameMaker"
TAG_RE = re.compile(r"v(\d{4}\.\d{2}\.\d{2})\.([1-9][0-9]{0,8})\Z")
SHA_RE = re.compile(r"[0-9a-f]{40}\Z")


def tag_version(tag):
    m = TAG_RE.fullmatch(tag)
    if not m:
        raise ValueError("invalid stable tag")
    date, sequence = m.groups()
    return dt.date.fromisoformat(date.replace(".", "-")), int(sequence)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_artifacts(directory, tag, sha):
    date, sequence = tag_version(tag)
    if not SHA_RE.fullmatch(sha):
        raise ValueError("invalid source SHA")
    date = date.strftime("%Y.%m.%d")
    short = sha[:7]
    base = f"{date}.{sequence}"
    deb = f"{base}+g{short}-1"
    arch = f"{base}.g{short}-1"
    names = {
        f"sigamemaker-{base}.g{short}-linux-x86_64.tar.gz",
        f"sigamemaker_{deb}_amd64.deb",
        f"sigamemaker-{arch}-x86_64.pkg.tar.zst",
    }
    expected = names | {"PROVENANCE.json", "RELEASE-NOTES.md", "SHA256SUMS"}
    files = {path.name: path for path in directory.iterdir()}
    if set(files) != expected or any(p.is_symlink() or not p.is_file() for p in files.values()):
        raise ValueError("unexpected release asset set")
    manifest = json.loads(files["PROVENANCE.json"].read_text())
    identity = {
        "schema": 1, "name": "sigamemaker", "tag": tag, "source_sha": sha,
        "source_repository": f"https://github.com/{REPO}", "preview": False,
        "platform": "linux-x86_64", "sequence": sequence,
        "version": f"{date}+g{short}", "debian_version": deb, "arch_version": arch,
    }
    if any(type(manifest.get(k)) is not type(v) or manifest[k] != v for k, v in identity.items()):
        raise ValueError("release provenance mismatch")
    sums = {}
    for line in files["SHA256SUMS"].read_text().splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  ([^/]+)", line)
        if not match or match[2] in sums:
            raise ValueError("malformed checksum manifest")
        sums[match[2]] = match[1]
    actual = {name: digest(path) for name, path in files.items()}
    if sums != {name: actual[name] for name in expected - {"SHA256SUMS"}}:
        raise ValueError("checksum manifest mismatch")
    packages = manifest.get("packages")
    if not isinstance(packages, list) or len(packages) != len(names):
        raise ValueError("wrong package inventory")
    by_name = {item["filename"]: item for item in packages}
    if set(by_name) != names or any(
        by_name[name]["sha256"] != actual[name] or by_name[name]["bytes"] != files[name].stat().st_size
        for name in names
    ):
        raise ValueError("package provenance mismatch")
    return actual


def command(*args):
    return sp.check_output(args, text=True).strip()


def check_source(tag, sha, tag_object):
    # Fresh remote checks, not just the tag from checkout. An annotated tag
    # supplies both an object and its peeled commit.
    if not SHA_RE.fullmatch(tag_object):
        raise ValueError("invalid pinned tag object SHA")
    ref = f"refs/tags/{tag}"
    if (command("git", "rev-parse", ref) != tag_object
            or command("git", "cat-file", "-t", tag_object) != "tag"
            or command("git", "rev-parse", ref + "^{commit}") != sha):
        raise ValueError("expected exact annotated tag from package gate")
    refs = dict(line.split()[::-1] for line in command(
        "git", "ls-remote", "--tags", "origin", "refs/tags/v*"
    ).splitlines())
    if refs.get(ref) != tag_object or refs.get(ref + "^{}") != sha:
        raise ValueError("remote annotated tag missing, moved or replaced")
    for remote in refs:
        candidate = remote.removeprefix("refs/tags/")
        if remote.startswith("refs/tags/") and TAG_RE.fullmatch(candidate):
            try:
                other = tag_version(candidate)
            except ValueError:
                continue  # invalid calendar date is not a canonical release tag
            if other > tag_version(tag):
                raise ValueError("newer canonical tag already exists; refusing older publication")
    command("git", "fetch", "--no-tags", "origin", "refs/heads/main")
    command("git", "merge-base", "--is-ancestor", sha, "FETCH_HEAD")
    if command("git", "rev-parse", "HEAD") != sha:
        raise ValueError("checked out source mismatch")


def releases():
    # List via authenticated REST API so old drafts are included; do not treat a
    # network/permissions error as 'not found'.
    pages = json.loads(command("gh", "api", "--paginate", "--slurp",
                              f"repos/{REPO}/releases?per_page=100"))
    return [release for page in pages for release in page]


def validate_order(tag, existing):
    requested = tag_version(tag)
    for release in existing:
        if release["tag_name"] == tag:
            raise ValueError("release already exists; refusing overwrite (including drafts)")
        if not release["draft"] and not release["prerelease"]:
            other = release["tag_name"]
            if TAG_RE.fullmatch(other) and tag_version(other) > requested:
                raise ValueError("newer stable release already published")


def exactly_one(tag, existing):
    matches = [release for release in existing if release["tag_name"] == tag]
    if len(matches) != 1:
        raise ValueError("expected exactly one matching release")
    return matches[0]


def verify_remote(release, tag, digest_map, draft):
    if (release["tag_name"] != tag or release["draft"] is not draft
            or release["prerelease"] is not False):
        raise ValueError("unexpected remote release state")
    assets = release["assets"]
    if len(assets) != len(digest_map) or {
        item["name"]: item.get("digest") for item in assets if item.get("state") == "uploaded"
    } != {name: "sha256:" + value for name, value in digest_map.items()}:
        raise ValueError("remote release asset digest mismatch")


def publish(directory, tag, sha, tag_object):
    local = verify_artifacts(directory, tag, sha)
    check_source(tag, sha, tag_object)
    validate_order(tag, releases())
    command("gh", "release", "create", tag, "-R", REPO, "--verify-tag", "--draft",
            "--target", sha, "--title", f"SIGameMaker {tag}", "--notes-file",
            str(directory / "RELEASE-NOTES.md"),
            *[str(directory / name) for name in sorted(local)])
    before = releases()
    release = exactly_one(tag, before)
    verify_remote(release, tag, local, True)
    validate_order(tag, [r for r in before if r["tag_name"] != tag])
    check_source(tag, sha, tag_object)
    # Use the exact staged release ID, not a mutable "latest" selector.
    release_id = release["id"]
    if type(release_id) is not int or release_id <= 0:
        raise ValueError("invalid release ID")
    published = json.loads(command(
        "gh", "api", "-X", "PATCH", f"repos/{REPO}/releases/{release_id}",
        "-F", "draft=false", "-F", "prerelease=false", "-f", "make_latest=true"))
    if published["id"] != release_id:
        raise ValueError("published release ID mismatch")
    verify_remote(published, tag, local, False)
    print(f"Verified published stable release: {published['html_url']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--tag-object", required=True)
    args = parser.parse_args()
    publish(args.directory.resolve(), args.tag, args.sha, args.tag_object)


if __name__ == "__main__":
    main()
