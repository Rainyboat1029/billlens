# Note: the short note strings below are Chinese because the app is for Chinese students;
# they are data, not interface text (the UI and all documentation are English).

#!/usr/bin/env python3
"""Generate the synthetic demo ledger that ships with BillLens.

The file this script writes (data/ledger-0.json) is the ONLY ledger in the
artefact. It contains no real records: every transaction id, timestamp, amount
and note is produced here from a fixed seed, so the file can be regenerated
byte-for-byte and checked by a marker.

Shape of the output is a budgeting app's event log, as the prototype expects:

    [ {"id": <op id>, "timestamp": <ms>, "type": "update"|"delete",
       "value": {...transaction...} | <deleted id string>}, ... ]

A "delete" removes an earlier transaction, so the log holds more operations
than live transactions — the prototype replays it instead of trusting the list.

Amounts are stored in 1/10000 yuan, exactly as the real app exports them, so
the AI has to work the unit out (that is part of the demo).

Run:  python3 tools/make_ledger.py        # rewrites data/ledger-0.json
"""

import json
import random
import uuid
from datetime import datetime, timedelta
from pathlib import Path

SEED = 7
OUT = Path(__file__).resolve().parent.parent / "data" / "ledger-0.json"
UNIT = 10000  # amounts are stored in 1/10000 yuan

# --- the budget story we want to demonstrate ---------------------------------
# (categoryId, note, total in yuan for the month, number of transactions)
OCT_2026 = [
    ("dinner", "食堂晚饭", 786.4, 23),
    ("launch", "食堂午饭", 645.3, 22),
    ("shopping", "卫衣", 609.0, 2),
    ("6CFDE105-8629-4141-8A5B-8A098E770AA0", "网约车", 370.0, 3),
    ("travel", "酒店", 274.0, 1),
    ("89705D72-AACB-4E7D-8761-E69B7A4C7244", "奶茶", 257.5, 11),
    ("breakfast", "包子豆浆", 232.5, 20),
    ("4DF1F587-4EBF-42A3-BAF8-01DD36E5409E", "画册", 219.0, 1),
    ("office", "打印", 203.0, 4),
    ("C91E9670-55D7-4523-87F6-CA33D0E475A9", "高铁票", 161.0, 1),
    ("electronics", "充电头", 108.2, 1),
    ("snack", "薯片", 87.1, 5),
    ("other-expenses", "快递", 57.2, 1),
    ("electricity", "电费", 50.0, 2),
    ("entertainment", "电影", 39.8, 2),
    ("gifts", "伴手礼", 37.4, 1),
    ("taxi", "打车", 31.5, 2),
    ("charity", "捐赠", 30.0, 1),
    ("household", "洗衣液", 8.5, 1),
    ("cleaning", "洗衣房", 3.2, 1),
]

SEP_2026 = [
    ("dinner", "食堂晚饭", 576.0, 24),
    ("launch", "食堂午饭", 506.0, 23),
    ("shopping", "运动鞋", 750.0, 3),
    ("travel", "酒店", 255.0, 1),
    ("89705D72-AACB-4E7D-8761-E69B7A4C7244", "矿泉水", 220.0, 10),
    ("breakfast", "牛奶馒头", 206.0, 21),
    ("6CFDE105-8629-4141-8A5B-8A098E770AA0", "网约车", 180.0, 3),
    ("office", "文具", 135.0, 3),
    ("snack", "坚果", 96.0, 6),
    ("other-expenses", "杂费", 60.0, 2),
    ("entertainment", "游戏月卡", 50.0, 2),
    ("taxi", "打车", 45.0, 3),
    ("electricity", "电费", 45.0, 1),
    ("household", "纸巾", 24.0, 2),
    ("cleaning", "干洗", 12.0, 3),
    ("subway", "地铁", 5.0, 2),
]

AUG_TAIL = [
    ("dinner", "食堂晚饭", 96.0, 3),
    ("launch", "食堂午饭", 74.0, 3),
    ("breakfast", "包子豆浆", 22.0, 2),
]

INCOME = [
    # (month, day, categoryId, note, yuan)
    (8, 26, "wage", "生活费", 3500.0),
    (9, 1, "wage", "生活费", 3500.0),
    (10, 1, "wage", "生活费", 3500.0),
    (10, 17, "hongbao-income", "红包", 2000.0),
    (10, 21, "hongbao-income", "红包", 200.0),
    (10, 24, "hongbao-income", "红包", 160.0),
    (10, 25, "refund", "报销", 300.0),
    (10, 27, "hongbao-income", "红包", 100.0),
    (10, 28, "hongbao-income", "红包", 100.0),
]


def split(total, n, rng):
    """Split `total` yuan into n casual-looking amounts that sum exactly."""
    if n == 1:
        return [total]
    weights = [rng.uniform(0.55, 1.45) for _ in range(n)]
    scale = total / sum(weights)
    parts = [round(w * scale, 1) for w in weights]
    parts[-1] = round(total - sum(parts[:-1]), 1)
    return parts


def month_days(year, month):
    if month == 12:
        return 31
    return (datetime(year, month + 1, 1) - timedelta(days=1)).day


def tx(category, note, yuan, when, rng, kind="expense"):
    return {
        "creatorId": 100000001,
        "categoryId": category,
        "amount": int(round(yuan * UNIT)),
        "id": str(uuid.UUID(int=rng.getrandbits(128), version=4)),
        "time": int(when.timestamp() * 1000),
        "tagIds": [],
        "comment": note,
        "type": kind,
    }


def build():
    rng = random.Random(SEED)
    live = []

    for year, month, profile in ((2026, 8, AUG_TAIL), (2026, 9, SEP_2026), (2026, 10, OCT_2026)):
        days = month_days(year, month)
        first_day = 24 if month == 8 else 1
        span = days - first_day + 1
        for category, note, total, n in profile:
            for amount in split(total, n, rng):
                day = rng.randint(first_day, days)
                when = datetime(year, month, day, rng.randint(7, 22), rng.randint(0, 59))
                live.append(tx(category, note, amount, when, rng))

    for month, day, category, note, yuan in INCOME:
        when = datetime(2026, month, day, rng.randint(8, 20), rng.randint(0, 59))
        live.append(tx(category, note, yuan, when, rng, kind="income"))

    live.sort(key=lambda t: t["time"])

    ops = []
    for t in live:
        ops.append({"id": str(uuid.UUID(int=rng.getrandbits(128), version=4)),
                    "timestamp": t["time"] + 1000, "type": "update", "value": t})

    # three rows a real user would have deleted again — the log must replay them
    for victim in rng.sample([t for t in live if t["type"] == "expense"], 3):
        ops.append({"id": str(uuid.UUID(int=rng.getrandbits(128), version=4)),
                    "timestamp": victim["time"] + 5000, "type": "delete", "value": victim["id"]})
        live.remove(victim)

    ops.sort(key=lambda o: o["timestamp"])
    return ops, live


def main():
    ops, live = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(ops, ensure_ascii=False, indent=0), encoding="utf-8")

    print(f"wrote {OUT.relative_to(OUT.parents[2])}")
    print(f"  {len(ops)} operations -> {len(live)} live transactions")
    for month in (8, 9, 10):
        rows = [t for t in live if datetime.fromtimestamp(t["time"] / 1000).month == month]
        spend = sum(t["amount"] for t in rows if t["type"] == "expense") / UNIT
        income = sum(t["amount"] for t in rows if t["type"] == "income") / UNIT
        print(f"  2026-{month:02d}: {len(rows):3d} txns, spend {spend:8.2f}, income {income:8.2f}")


if __name__ == "__main__":
    main()
