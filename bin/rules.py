#!/usr/bin/env python3
import re
import subprocess
import sys

CODE = (".c", ".h", ".php", ".inc", ".ts", ".js", ".mjs", ".vue", ".css")
COMMENT = re.compile(r"^\s*(//|/\*|\*\s|<!--|#(?!!|\[|\s*(include|define|if|ifdef|ifndef|else|elif|endif|undef|pragma|error)\b))")
PRIVATE = re.compile(r"/Users/(?!runner)\w+|/home/(?!runner|node)\w+")


def problems(path, text):
    for number, line in enumerate(text.splitlines(), 1):
        if path.endswith(CODE) and COMMENT.match(line):
            yield number, "no comments: say it with a name (an outside constraint goes in the pull request)"
        if PRIVATE.search(line):
            yield number, "a path of someone's computer"


def self_test():
    assert list(problems("a.c", "#include <x.h>\n#ifdef Y\n#endif\nint a;\n")) == []
    assert len(list(problems("a.c", "// why\n/* why */\n"))) == 2
    assert len(list(problems("a.php", "# why\n#[Pure]\n"))) == 1
    assert len(list(problems("a.md", "// fine\nsee /Users/" + "someone/x\n"))) == 1


if __name__ == "__main__":
    self_test()
    files = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], check=True, capture_output=True, text=True).stdout.split("\0")
    found = 0
    for path in filter(None, files):
        try:
            text = open(path, encoding="utf-8").read()
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for number, why in problems(path, text):
            print("%s:%d: %s" % (path, number, why))
            found += 1
    sys.exit(bool(found))
