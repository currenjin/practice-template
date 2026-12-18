"""Read only set.json members. Return length-prefixed bytes, never filesystem paths."""
import io
import stat
import sys
import zipfile

MIB = 1024 * 1024
raw = sys.stdin.buffer.read(4 * MIB + 1)
if len(raw) > 4 * MIB:
    sys.exit(1)
with zipfile.ZipFile(io.BytesIO(raw)) as archive:
    members = archive.infolist()
    if len(members) > 128 or sum(m.file_size for m in members) > 8 * MIB:
        sys.exit(1)
    remaining = 8 * MIB
    for member in members:
        parts = member.filename.split('/')
        if parts[-1] != 'set.json' or '__MACOSX' in parts:
            continue
        if (any(p in ('', '.', '..') for p in parts) or '\\' in member.filename
                or member.filename != member.orig_filename or member.flag_bits & 1
                or stat.S_IFMT(member.external_attr >> 16) not in (0, stat.S_IFREG)
                or member.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                or member.file_size > 2 * MIB):
            sys.exit(1)
        with archive.open(member) as stream:
            data = stream.read(min(remaining, 2 * MIB) + 1)
        remaining -= len(data)
        if remaining < 0 or len(data) != member.file_size:
            sys.exit(1)
        sys.stdout.buffer.write(len(data).to_bytes(4, 'big'))
        sys.stdout.buffer.write(data)
