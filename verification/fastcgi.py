#!/usr/bin/env python3
import socket
import struct
import sys
from urllib.parse import urlsplit

ROOT = "/app/public"
BEGIN, END, PARAMS, STDIN, STDOUT, STDERR = 1, 3, 4, 5, 6, 7


def record(kind, content=b""):
    return struct.pack(">BBHHBx", 1, kind, 1, len(content), 0) + content


def pair(name, value):
    name, value = name.encode(), value.encode()
    lengths = b"".join(struct.pack(">B", n) if n < 128 else struct.pack(">I", n | 1 << 31) for n in (len(name), len(value)))
    return lengths + name + value


def read(stream, length):
    data = stream.read(length)
    if len(data) != length:
        sys.exit("PHP-FPM closed the connection without an answer")
    return data


def main(arguments):
    *options, url = arguments
    url = urlsplit(url)
    script = url.path if url.path.endswith(".php") else "/index.php"
    params = {
        "REQUEST_METHOD": "GET",
        "REQUEST_URI": url.path + ("?" + url.query if url.query else ""),
        "QUERY_STRING": url.query,
        "SCRIPT_NAME": script,
        "SCRIPT_FILENAME": ROOT + script,
        "DOCUMENT_ROOT": ROOT,
        "SERVER_PROTOCOL": "HTTP/1.1",
    }
    for option, argument in zip(options[::2], options[1::2]):
        if option == "--param":
            name, equals, value = argument.partition("=")
            params.pop(name, None)
            if equals:
                params[name] = value
            continue
        name, colon, value = argument.partition(":")
        params["HTTP_" + (name if colon else name.rstrip(";")).upper().replace("-", "_")] = value.lstrip(" ")
    answer = {STDOUT: b"", STDERR: b""}
    with socket.create_connection((url.hostname, url.port), timeout=10) as connection, connection.makefile("rb") as stream:
        connection.sendall(
            record(BEGIN, struct.pack(">HB5x", 1, 0))
            + record(PARAMS, b"".join(pair(name, value) for name, value in params.items()))
            + record(PARAMS)
            + record(STDIN)
        )
        kind = None
        while kind != END:
            _, kind, _, length, padding = struct.unpack(">BBHHBx", read(stream, 8))
            content = read(stream, length + padding)[:length]
            if kind in answer:
                answer[kind] += content
    headers, _, body = answer[STDOUT].partition(b"\r\n\r\n")
    for line in headers.split(b"\r\n"):
        name, _, value = line.partition(b":")
        if name.lower() == b"status" and int(value.split()[0]) >= 400:
            sys.exit("PHP-FPM answered %s" % value.strip().decode())
    sys.stdout.buffer.write(body + answer[STDERR])
    if answer[STDERR]:
        sys.exit("PHP logged: %s" % answer[STDERR].decode(errors="replace"))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except OSError as error:
        sys.exit("cannot reach PHP-FPM: %s" % error)
