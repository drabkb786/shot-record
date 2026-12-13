import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / "docs" / "phase-1" / "sources.lock.json"


def git(folder, *args):
    command = ["git", "-C", str(folder), *args]
    env = {**os.environ, "GIT_LFS_SKIP_SMUDGE": "1", "GIT_TERMINAL_PROMPT": "0"}
    return subprocess.check_output(command, env=env)


def verify(folder, spec):
    if not (folder / ".git").is_dir():
        raise ValueError(f"Missing checkout at {folder}")
    head = git(folder, "rev-parse", "HEAD").decode().strip()
    tree = git(folder, "rev-parse", "HEAD^{tree}").decode().strip()
    if (head, tree) != (spec["commit"], spec["tree"]):
        raise ValueError(f"Revision mismatch in {folder}")
    if git(folder, "status", "--porcelain", "--untracked-files=normal"):
        raise ValueError(f"Local changes in {folder}. Choose a clean --directory.")
    git(folder, "fsck", "--strict", "--no-dangling")
    for path, expected in spec["license_sha256"].items():
        if hashlib.sha256(git(folder, "show", "HEAD:" + path)).hexdigest() != expected:
            raise ValueError(f"License mismatch in {folder / path}")
    entries = git(folder, "ls-tree", "-r", "-z", "HEAD").split(b"\0")
    blobs = {}
    for row in filter(None, entries):
        meta, path = row.split(b"\t", 1)
        mode, kind, digest = meta.split()
        if kind != b"blob":
            raise ValueError(f"Unexpected tree entry {path!r}")
        blobs[path] = digest
    if len(blobs) != spec["files"]:
        raise ValueError(f"File count mismatch in {folder}")
    return blobs


def checkout(root, spec, offline):
    key, repo, commit = spec["id"], spec["repository"], spec["commit"]
    if not re.fullmatch(r"[a-z0-9-]+", key) or not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        raise ValueError("Invalid repository entry")
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Invalid commit")
    target = root / key
    if target.exists() or offline:
        return verify(target, spec)
    root.mkdir(parents=True, exist_ok=True)
    print(f"Fetching {repo} at {commit[:12]}", flush=True)
    with TemporaryDirectory(dir=root) as staging:
        work = Path(staging) / key
        work.mkdir()
        git(work, "init", "--quiet")
        git(work, "remote", "add", "origin", f"https://github.com/{repo}.git")
        git(work, "fetch", "--quiet", "--no-tags", "--depth=1", "origin", commit)
        git(work, "checkout", "--quiet", "--detach", commit)
        blobs = verify(work, spec)
        work.rename(target)
        return blobs


def main():
    parser = argparse.ArgumentParser(description="Fetch and verify Noway Shot reference snapshots.")
    parser.add_argument("--directory", type=Path, default=ROOT / ".research")
    parser.add_argument("--verify-only", action="store_true", help="Check existing snapshots offline")
    args = parser.parse_args()
    specs = json.loads(LOCK.read_text(encoding="utf-8"))["sources"]
    trees = {}
    for spec in specs:
        tree = checkout(args.directory.resolve(), spec, args.verify_only)
        trees[spec["id"]] = tree
        print(f'{spec["name"]}: {spec["commit"][:12]} verified, {len(tree):,} files')
    a, b = trees["openscreen"], trees["capturia"]
    common = a.keys() & b.keys()
    equal = sum(a[path] == b[path] for path in common)
    print(f"Verified {sum(map(len, trees.values())):,} tracked files across {len(trees)} snapshots")
    print(f"OpenScreen and Capturia: {len(common):,} shared paths, {equal:,} identical blobs at those paths")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Source check failed: {error}")
