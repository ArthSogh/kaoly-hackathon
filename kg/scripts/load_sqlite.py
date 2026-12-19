#!/usr/bin/env python3
"""Load every Brevane CSV/JSONL file, raw, into one SQLite database for profiling.

Standard library only. All columns stay TEXT (no cleaning): the goal is to
measure the data as it is. Table name = file stem.

Usage: python3 kg/scripts/load_sqlite.py <data_dir> <out.sqlite>
"""
import csv
import json
import sqlite3
import sys
from pathlib import Path

LYON = {"clients_lyon_ebp", "factures_lyon_ebp", "interventions_lyon"}


def main(data_dir: str, out: str) -> None:
    data = Path(data_dir)
    Path(out).unlink(missing_ok=True)
    db = sqlite3.connect(out)
    for path in sorted(data.glob("*/*.csv")):
        if "context-en" in path.parts:
            continue
        name = path.stem
        with open(path, encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f, delimiter=";" if name in LYON else ",")
            header = next(reader)
            cols = ", ".join(f'"{c}" TEXT' for c in header)
            db.execute(f'CREATE TABLE "{name}" ({cols})')
            marks = ",".join("?" * len(header))
            rows = [r for r in reader if len(r) == len(header)]
            db.executemany(f'INSERT INTO "{name}" VALUES ({marks})', rows)
        print(f"{name:28s} {len(rows):>7d} rows  {len(header)} cols")
    for name in ("courriels", "teams"):
        rows = [json.loads(l) for l in open(data / "messagerie" / f"{name}.jsonl", encoding="utf-8") if l.strip()]
        keys = list(rows[0].keys())
        db.execute(f'CREATE TABLE "{name}" ({", ".join(f"{k} TEXT" for k in keys)})')
        db.executemany(
            f'INSERT INTO "{name}" VALUES ({",".join("?" * len(keys))})',
            [[json.dumps(r.get(k), ensure_ascii=False) if isinstance(r.get(k), (list, dict)) else r.get(k) for k in keys] for r in rows],
        )
        print(f"{name:28s} {len(rows):>7d} rows  {len(keys)} cols")
    db.commit()


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
