import argparse
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

BASE = Path(__file__).resolve().parents[2]
DOCS = BASE / "docs" / "studio" / "phase-01"


def git(folder, *args):
    env = dict(os.environ, GIT_LFS_SKIP_SMUDGE="1", GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1")
    return subprocess.check_output(["git", "-C", str(folder), *args], env=env)


def validate(rows):
    if len(rows) != 25 or any(len({row[k] for row in rows}) != len(rows) for k in ("id", "repository")):
        raise ValueError("Expected 25 distinct Phase 01 sources")
    original = json.loads((BASE / "docs/phase-1/sources.lock.json").read_text(encoding="utf8"))
    for old in original["sources"]:
        match = next(r for r in rows if r["id"] == old["id"])
        if any(match[k] != old[k] for k in ("repository", "commit", "tree")):
            raise ValueError("Changed original snapshot " + old["id"])
    for row in rows:
        if not re.fullmatch(r"[a-z0-9-]+", row["id"]) or not re.fullmatch(r"[\w-]+/[\w.-]+", row["repository"]):
            raise ValueError("Invalid repository")
        if not all(re.fullmatch("[a-f0-9]{40}", row[k]) for k in ("commit", "tree")):
            raise ValueError("Invalid revision")
        if not row["notice_sha256"] or len(row["anchors"]) < 2:
            raise ValueError("Insufficient evidence for " + row["id"])


def verify(folder, spec):
    if not folder.is_dir():
        raise ValueError(f"Missing {folder}")
    commit = git(folder, "rev-parse", "HEAD").decode().strip()
    tree = git(folder, "rev-parse", "HEAD^{tree}").decode().strip()
    if (commit, tree) != (spec["commit"], spec["tree"]):
        raise ValueError(f"Incorrect revision in {folder}")
    git(folder, "fsck", "--full", "--no-dangling", "--no-progress")
    links, blobs = {}, {}
    for record in git(folder, "ls-tree", "-rz", "HEAD").split(b"\0"):
        if record:
            meta, name = record.split(b"\t", 1)
            mode, kind, obj = meta.split()
            target = links if kind == b"commit" else blobs
            target[name.decode("utf8", errors="surrogateescape")] = obj.decode()
    if links != spec["gitlinks"] or len(blobs) != spec["blobs"]:
        raise ValueError(f"Gitlink or file count mismatch in {folder}")
    for path, expected in spec["notice_sha256"].items():
        if hashlib.sha256(git(folder, "cat-file", "blob", blobs[path])).hexdigest() != expected:
            raise ValueError(f"Notice mismatch in {spec['id']}/{path}")
    for path, start, end in spec["anchors"]:
        lines = git(folder, "cat-file", "blob", blobs[path]).splitlines()
        if not 1 <= start <= end <= len(lines) or not b"".join(lines[start-1:end]).strip():
            raise ValueError(f"Invalid source lines in {spec['id']}/{path}")


def inspect(root, row, fetch):
    dest = root / row["id"]
    if not fetch or dest.exists():
        return verify(dest, row)
    root.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=root) as stage:
        folder = Path(stage) / "snapshot"
        git(stage, "init", "--bare", "-q", str(folder))
        url = "https://github.com/" + row["repository"] + ".git"
        git(folder, "fetch", "--no-tags", "--no-recurse-submodules", "--depth=1", "-q", url, row["commit"])
        git(folder, "update-ref", "--no-deref", "HEAD", row["commit"])
        verify(folder, row)
        folder.rename(dest)


def main():
    parser = argparse.ArgumentParser(description="Check the pinned Noway Shot Studio 2.0 research evidence.")
    parser.add_argument("--directory", type=Path, default=BASE / ".research/studio2")
    parser.add_argument("--fetch", action="store_true", help="Fetch missing bare repositories before verification")
    args = parser.parse_args()
    rows = json.loads((DOCS / "sources.lock.json").read_text(encoding="utf8"))["sources"]
    validate(rows)
    for row in rows:
        inspect(args.directory.resolve(), row, args.fetch)
        print(row["id"], row["commit"][:12], row["blobs"], "verified", flush=True)
    print("Repositories", len(rows), "tracked blob entries", sum(r["blobs"] for r in rows))
    for key in ("gitlinks", "notice_sha256", "anchors"):
        print(key, sum(len(r[key]) for r in rows))


if __name__ == "__main__":
    main()
