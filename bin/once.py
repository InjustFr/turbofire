#!/usr/bin/env python3
import hashlib
import os
import subprocess
import sys
import tempfile
from pathlib import Path

TOOLS = [["php", "-v"], ["node", "-v"], ["cbmc", "--version"], ["uname", "-mr"]]


def output(command, **options):
    try:
        return subprocess.run(command, capture_output=True, text=True, **options).stdout.strip()
    except FileNotFoundError:
        return ""


def key(target, paths):
    listed = output(["git", "ls-files", "-co", "--exclude-standard", "--", "Makefile", "bin/once.py", *paths]).splitlines()
    files = sorted({path for path in listed if os.path.isfile(path)})
    hashes = output(["git", "hash-object", "--stdin-paths"], input="\n".join(files), check=True)
    image = os.environ.get("WORKER_IMAGE", "")
    tools = [output(tool) for tool in TOOLS] + [image, image and output(["docker", "image", "inspect", "-f", "{{.Id}}", image])]
    return hashlib.sha256(repr([target, files, hashes, tools]).encode()).hexdigest()


def really_runs():
    flags = os.environ.get("MAKEFLAGS", "").split(" ")[0]
    return flags.startswith("-") or "=" in flags or not set(flags) & set("inqt")


def once(target, paths, run):
    passed = Path(output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], check=True), "turbofire-passed")
    before = key(target, paths)
    if (passed / before).is_file():
        print("%s: ok, passed before on the same files" % target, flush=True)
        return 0
    status = run(target)
    if status == 0 and really_runs() and key(target, paths) == before:
        passed.mkdir(exist_ok=True)
        (passed / before).write_text(target)
    return status


def self_test():
    ran = []

    def ran_with(status, edit=None):
        def run(target):
            ran.append(target)
            if edit:
                Path("a/x").write_text(edit)
            return status
        before = len(ran)
        assert once("t", ["a", ":!a/ignored"], run) in (0, status)
        return len(ran) > before

    with tempfile.TemporaryDirectory() as folder, open(os.devnull, "w") as quiet:
        here, stdout, makeflags = os.getcwd(), sys.stdout, os.environ.pop("MAKEFLAGS", None)
        os.chdir(folder)
        sys.stdout = quiet
        try:
            subprocess.run(["git", "init", "-q"], check=True)
            Path("a").mkdir()
            Path("a/x").write_text("1")
            for flags in ["n", "i", "t", "ks", "kn -j3"]:
                os.environ["MAKEFLAGS"] = flags
                assert ran_with(0) and really_runs() == (flags == "ks")
                if flags == "ks":
                    assert not ran_with(0)
                    Path("a/x").write_text("0")
            for flags in ["", " -j3 -- IMAGE=int", "IMAGE=int", "--jobserver-fds=3,4 -j"]:
                os.environ["MAKEFLAGS"] = flags
                assert really_runs()
            assert ran_with(1) and ran_with(0) and not ran_with(0)
            Path("b").write_text("read by no one")
            Path("a/ignored").write_text("1")
            assert not ran_with(0)
            Path("a/new").write_text("1")
            assert ran_with(0) and not ran_with(0)
            Path("a/new").unlink()
            assert not ran_with(0)
            Path("a/x").unlink()
            assert ran_with(0)
            assert ran_with(0) is False
            Path("a/x").write_text("2")
            assert ran_with(0, edit="3") and ran_with(0)
        finally:
            sys.stdout = stdout
            os.chdir(here)
            os.environ.pop("MAKEFLAGS", None)
            if makeflags is not None:
                os.environ["MAKEFLAGS"] = makeflags


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        sys.exit()
    sys.exit(once(sys.argv[1], sys.argv[2:], lambda target: subprocess.run(["make", target]).returncode))
