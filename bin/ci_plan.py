#!/usr/bin/env python3
import fnmatch
import json
import subprocess
import sys

EXTENSION = ["extension/*", "Makefile"]
PHPS = ["8.3-cli", "8.4-cli", "8.5-cli", "8.5-zts", "8.6-cli", "8.6-zts"]
TYPESCRIPT = ["packages/*", "package.json", "package-lock.json", "tsconfig.base.json", "eslint.config.js", "Makefile"]
COMMAND_LINE = ["packages/cli/*", "packages/profile/*", "package.json", "package-lock.json", "tsconfig.base.json"]
IMAGES = ["php:8.3-cli", "php:8.6-zts", "php:8.5-cli-alpine", "dunglas/frankenphp:1-php8.3", "php:8.6-fpm"]
DEMO = EXTENSION + ["demo/*", "packages/*", "package.json", "package-lock.json", "tsconfig.base.json", "Dockerfile", ".dockerignore", "verification/demo.sh"]
JOBS = {
    **{"PHP " + php: ("docker", "make test-image PHP_IMAGE=php:" + php, EXTENSION + ["verification/docker/extension.sh"]) for php in PHPS},
    **{"Image " + image: ("docker", "make image BASE_IMAGE=" + image, EXTENSION + ["README.md", "verification/image.sh"] + (["verification/fastcgi.py"] if image.endswith("-fpm") else [])) for image in IMAGES},
    "FrankenPHP workers": ("docker", "make worker", EXTENSION + ["verification/docker/*"]),
    "Folder owner": ("docker", "make owner", EXTENSION + ["packages/node/src/*", "packages/cli/src/*", "packages/profile/src/*", "verification/docker/owner.sh"]),
    "Accuracy": ("php", "make accuracy && php bench/overhead.php 3", EXTENSION + ["verification/accuracy.php", "bench/*"]),
    "TypeScript": ("node22", "make ts", TYPESCRIPT),
    "TypeScript on Node 24": ("node24", "make ts", TYPESCRIPT),
    "Run command": ("php node22", "make test-run", EXTENSION + COMMAND_LINE),
    "Interface journey": ("php node22", "make journey", EXTENSION + COMMAND_LINE + ["packages/web/*"]),
    "Demo": ("docker", "make demo", DEMO),
}
READ_BY_NO_JOB = ["docs/*", "*.md", ".claude/*", "LICENSE", ".gitignore", ".editorconfig", "cliff.toml", "verification/engine.c", "verification/step.c", "verification/prove.sh", "bin/rules.py", "bin/once.py"]


def matches(path, globs):
    return any(fnmatch.fnmatch(path, glob) for glob in globs)


def plan(changed):
    known = [glob for _, _, reads in JOBS.values() for glob in reads] + READ_BY_NO_JOB
    everything = not changed or not all(matches(path, known) for path in changed)
    chosen = {name: job for name, job in JOBS.items() if everything or any(matches(path, job[2]) for path in changed)}
    return {"test": list(chosen), "jobs": {name: {"stack": stack, "run": run} for name, (stack, run, _) in chosen.items()}}


def self_test():
    images = ["Image " + image for image in IMAGES]
    assert plan(["README.md", "docs/guides/frontend.md"])["test"] == images
    assert plan(["verification/image.sh"])["test"] == images
    assert plan(["verification/fastcgi.py"])["test"] == ["Image php:8.6-fpm"]
    assert plan(["CONTRIBUTING.md", "docs/guides/frontend.md"])["test"] == []
    assert plan(["extension/engine.h"])["test"] == [name for name in JOBS if not name.startswith("TypeScript")]
    assert plan(["bench/overhead.php"])["test"] == ["Accuracy"]
    assert plan(["demo/README.md"])["test"] == ["Demo"]
    assert plan(["Dockerfile", ".dockerignore"])["test"] == ["Demo"]
    assert plan(["packages/profile/src/read.ts", "package-lock.json"])["test"] == ["Folder owner", "TypeScript", "TypeScript on Node 24", "Run command", "Interface journey", "Demo"]
    assert plan(["packages/cli/src/run.ts"])["test"] == ["Folder owner", "TypeScript", "TypeScript on Node 24", "Run command", "Interface journey", "Demo"]
    assert "Run command" in plan(["extension/turbofire.c"])["test"]
    assert plan(["packages/web/src/App.vue"])["test"] == ["TypeScript", "TypeScript on Node 24", "Interface journey", "Demo"]
    for path in ["extension/turbofire.c", "bench/overhead.php", "docs/guides/frontend.md"]:
        assert not any(name.startswith("TypeScript") for name in plan([path])["test"])
    agent = plan(["packages/node/src/agent.js"])["jobs"].values()
    assert sorted((job["stack"], job["run"]) for job in agent) == [("docker", "make demo"), ("docker", "make owner"), ("node22", "make ts"), ("node24", "make ts")]
    assert plan(["verification/step.c"])["test"] == []
    assert plan(["a-new-file.ts"])["test"] == list(JOBS)
    assert plan([])["test"] == list(JOBS)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        sys.exit()
    base = sys.argv[1] if len(sys.argv) > 1 else ""
    diff = ["git", "diff", "--name-only", "--no-renames", base, "HEAD"]
    changed = subprocess.run(diff, check=True, capture_output=True, text=True).stdout.splitlines() if base else []
    for key, value in plan(changed).items():
        print("%s=%s" % (key, json.dumps(value)))
