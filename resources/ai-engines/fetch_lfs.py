"""
Install step of managed models: a GitHub commit archive keeps Git LFS files as small pointer files.
Replaces every pointer under the current folder with the real file from GitHub's LFS media host.
Usage: python fetch_lfs.py <owner/repo> <commit>
"""
import hashlib
import os
import sys
import urllib.request

repo, commit = sys.argv[1], sys.argv[2]
PREFIX = b"version https://git-lfs.github.com/spec/v1"
fetched = 0
for root, dirs, files in os.walk("."):
    dirs[:] = [d for d in dirs if d not in (".git", "__pycache__")]
    for name in files:
        path = os.path.join(root, name)
        if os.path.getsize(path) > 1024:
            continue
        with open(path, "rb") as f:
            head = f.read()
        if not head.startswith(PREFIX):
            continue
        fields = dict(line.split(" ", 1) for line in head.decode("ascii", "replace").splitlines() if " " in line)
        oid = fields.get("oid", "").removeprefix("sha256:").strip()
        rel = os.path.relpath(path, ".").replace(os.sep, "/")
        url = f"https://media.githubusercontent.com/media/{repo}/{commit}/{rel}"
        print(f"LFS: {rel} <- {url}", flush=True)
        tmp = path + ".part"
        digest = hashlib.sha256()
        with urllib.request.urlopen(url, timeout=120) as resp, open(tmp, "wb") as out:
            while chunk := resp.read(1 << 20):
                digest.update(chunk)
                out.write(chunk)
        if oid and digest.hexdigest() != oid:
            os.remove(tmp)
            raise SystemExit(f"LFS file {rel}: checksum mismatch")
        os.replace(tmp, path)
        fetched += 1
print(f"LFS: {fetched} file(s) fetched", flush=True)
