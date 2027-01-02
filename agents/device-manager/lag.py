"""Find what makes the mouse and the screen lag. It changes nothing.

Prints the recorded mouse delay of the last 30 minutes against the history,
the busiest programs, and the apps that hold up every mouse event.
Run it with: python3 agents/device-manager/lag.py
"""
import collections
import ctypes
import json
import os
import statistics
import subprocess
import time

RECORD = os.path.expanduser("~/.local/state/device-manager/input-delay.jsonl")
CORE_GRAPHICS = "/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics"
MOUSE_MOVED = 5
LIMIT_MS = 60  # A normal minute had a worst delay of about 30 ms on 2 January 2027.


class Tap(ctypes.Structure):
    _fields_ = [
        ("id", ctypes.c_uint32), ("point", ctypes.c_uint32), ("options", ctypes.c_uint32),
        ("mask", ctypes.c_uint64), ("owner", ctypes.c_int32), ("target", ctypes.c_int32),
        ("enabled", ctypes.c_bool), ("low", ctypes.c_float), ("average", ctypes.c_float), ("high", ctypes.c_float),
    ]


def verdict(rows, now):
    """Compare the minutes of the last half hour with every older minute."""
    rows = [row for row in rows if "worst_ms" in row and row.get("moves", 0) > 150]
    stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now - 1800))
    recent = [row["worst_ms"] for row in rows if row["at"] >= stamp]
    older = [row["worst_ms"] for row in rows if row["at"] < stamp]
    if not recent:
        return "mouse: not used in the last 30 minutes"
    worst = statistics.median(recent)
    before = f", before that {statistics.median(older):.0f} ms" if older else ""
    return f"mouse: {'LAG' if worst > LIMIT_MS else 'fine'}, worst delay {worst:.0f} ms (median of {len(recent)} minutes{before})"


def processor():
    """Return pid -> (seconds used, priority, name)."""
    table = {}
    for line in subprocess.run(["ps", "-Awwo", "pid=,pri=,time=,comm="], capture_output=True, text=True).stdout.splitlines():
        parts = line.split(None, 3)
        if len(parts) < 4:
            continue
        days, _, rest = parts[2].rpartition("-")
        total = 0.0
        for part in rest.split(":"):
            total = total * 60 + float(part)
        table[int(parts[0])] = (total + int(days or 0) * 86400, parts[1], parts[3].rsplit("/", 1)[-1])
    return table


def taps(graphics):
    """Return the enabled taps that hold up mouse movement, as pid -> delay in ms."""
    count = ctypes.c_uint32(0)
    graphics.CGGetEventTapList(0, None, ctypes.byref(count))
    size = count.value + 8
    found = (Tap * size)()
    graphics.CGGetEventTapList(size, found, ctypes.byref(count))
    return {tap.owner: tap.average / 1000 for tap in found[: count.value] if tap.enabled and tap.options == 0 and tap.mask & 1 << MOUSE_MOVED}


def main():
    rows = [json.loads(line) for line in open(RECORD)] if os.path.exists(RECORD) else []
    print(verdict(rows, time.time()))
    graphics = ctypes.CDLL(CORE_GRAPHICS)
    idle = graphics.CGEventSourceSecondsSinceLastEventType
    idle.restype, idle.argtypes = ctypes.c_double, [ctypes.c_int32, ctypes.c_uint32]
    first, start = processor(), time.time()
    delays, holders = collections.defaultdict(list), {}
    taps(graphics)  # Each read resets the numbers.
    for _ in range(100):
        time.sleep(0.1)
        now = taps(graphics)
        holders.update(now)
        # While the mouse rests the number keeps growing, so it means nothing then.
        if idle(1, MOUSE_MOVED) < 0.05:
            for pid, delay in now.items():
                delays[pid].append(delay)
    last, span = processor(), time.time() - start
    use = collections.Counter()
    for pid, (used, priority, name) in last.items():
        use[name, priority] += (used - first[pid][0] if pid in first else 0) / span
    print("busiest:", ", ".join(f"{name} {share:.0%} (priority {priority})" for (name, priority), share in use.most_common(10)))
    for pid in holders:
        _, priority, name = last.get(pid, (0, "?", "ended"))
        seen = delays[pid]
        delay = f"middle {statistics.median(seen):.1f} ms, highest {max(seen):.1f} ms" if seen else "mouse did not move"
        print(f"holds up the mouse: {name} {pid}, priority {priority}, {delay}")


if __name__ == "__main__":
    # Self-check: slow minutes must read as lag, and minutes without movement must not count.
    example = [{"at": "2027-01-02T08:0%d:08Z" % n, "moves": moves, "worst_ms": worst} for n, moves, worst in ((1, 900, 140), (2, 900, 120), (3, 20, 5))]
    assert "LAG, worst delay 130 ms (median of 2" in verdict(example, 1798877100)
    assert "not used" in verdict(example, 1798887100)
    main()
