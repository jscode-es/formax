"""
Builds a CUDA extension from a git repository with source fixes (install step of managed models).
Usage: python build_git_extension.py <repo-url> <commit> <dest-dir> [--sub <subdir>] [--fix <file>::<find>::<replace>]...  (\\n in <replace> = new line)
Clones with submodules (needs git), checks out the pinned commit, applies each fix to every
occurrence in <file> (skipped when <find> is absent: upstream changed) and runs
`pip install --no-build-isolation` in the current Python (run inside the Visual Studio environment).
"""
import argparse
import os
import shutil
import subprocess
import sys

parser = argparse.ArgumentParser()
parser.add_argument("repo")
parser.add_argument("commit")
parser.add_argument("dest")
parser.add_argument("--sub", default="")
parser.add_argument("--fix", action="append", default=[])
args = parser.parse_args()


def run(cmd, cwd=None):
    print("$", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


if os.path.isdir(args.dest):
    shutil.rmtree(args.dest, ignore_errors=True)
run(["git", "clone", "--recursive", args.repo, args.dest])
run(["git", "checkout", args.commit], cwd=args.dest)
run(["git", "submodule", "update", "--init", "--recursive"], cwd=args.dest)

for spec in args.fix:
    file, find, replace = spec.split("::", 2)
    replace = replace.replace("\\n", "\n")  # "\n" in the argument = new line (cmd.exe cannot pass real ones)
    path = os.path.join(args.dest, file)
    with open(path, "r", encoding="utf-8") as f:
        text = f.read()
    if find not in text:
        print(f"[fix skipped] {file}: '{find}' not found", flush=True)
        continue
    with open(path, "w", encoding="utf-8") as f:
        f.write(text.replace(find, replace))
    print(f"[fixed] {file}: {text.count(find)} x '{find}'", flush=True)

run([sys.executable, "-m", "pip", "install", "--no-build-isolation", os.path.join(args.dest, args.sub) if args.sub else args.dest])
