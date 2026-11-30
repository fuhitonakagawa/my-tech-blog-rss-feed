import re
import stat
import sys
import zipfile
from pathlib import Path

# 既知のバックアップ形式だけを復元先へ書き出す。
archive, directory, kind = sys.argv[1:]
marker, allowed = {
    "acquisition": ("index.json", r"(?:index|feed-acquisition-v1-[a-f0-9]{64})\.json"),
    "slack": ("monitor.json", r"monitor\.json"),
}[kind]
with zipfile.ZipFile(archive) as backup:
    entries = backup.infolist()
    names = {entry.filename for entry in entries}
    if (
        marker not in names
        or len(entries) != len(names)
        or any(
            not re.fullmatch(allowed, entry.filename)
            or stat.S_ISLNK(entry.external_attr >> 16)
            or entry.file_size > 32 * 1024 * 1024
            for entry in entries
        )
    ):
        raise ValueError("バックアップのファイル一覧が不正です")
    output = Path(directory)
    output.mkdir(exist_ok=False)
    backup.extractall(output, entries)
