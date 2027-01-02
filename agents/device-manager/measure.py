"""Measure this Mac for the Device Manager and keep a history.

Prints one line of numbers, the same numbers from about a day ago, and
processes that look stuck or orphaned. It changes nothing except its own
history file. Run it with: python3 agents/device-manager/measure.py
"""
import glob
import os
import re
import subprocess
import time

HISTORY = os.path.expanduser("~/.local/state/device-manager/metrics.tsv")
# macOS can release snapshots and other purgeable data, so this is more than free space.
AVAILABLE = """ObjC.import("Foundation");
var url = $.NSURL.fileURLWithPath("/System/Volumes/Data"), result = Ref();
url.getResourceValueForKeyError(result, "NSURLVolumeAvailableCapacityForImportantUsageKey", null);
Math.floor(ObjC.unwrap(result[0]) / Math.pow(2, 30))"""
REPO = "/Users/lopu/things/code/lopugit/thingtime"
FIELDS = ["time", "free_gb", "snapshots", "load5", "load15", "swap_mb", "worktrees", "packs", "queued", "available_gb", "idle_pct"]
# Programs that are meant to stay busy or to run without a parent.
EXPECTED = re.compile(r"/System/|/usr/(libexec|sbin)/|(?<!/Python)\.app/|mongod |pm2|/Library/(PrivilegedHelper|Application Support)")


def run(*command):
    return subprocess.run(command, capture_output=True, text=True, errors="replace").stdout


def seconds(value):
    """Turn a ps time such as 1-02:03:04 or 910:15.05 into seconds."""
    days, _, rest = value.rpartition("-")
    total = 0.0
    for part in rest.split(":"):
        total = total * 60 + float(part)
    return total + int(days or 0) * 86400


def suspects(rows):
    """Find busy loops and servers whose parent is gone."""
    found = []
    for pid, parent, elapsed, cpu, command in rows:
        age = seconds(elapsed)
        # A watch build in a slot never ends, and then every other command waits.
        if "/heavy_queue.py " in command and age > 1200:
            found.append(f"slow queue? {pid} age {elapsed} {command.split('/heavy_queue.py ')[1][:120]}")
            continue
        if EXPECTED.search(command):
            continue
        if age > 3600 and seconds(cpu) / age > 0.8:
            found.append(f"busy loop? {pid} age {elapsed} cpu {cpu} {command[:120]}")
            continue
        # A built Thingtime server never exits after SIGTERM, so tests leave many behind.
        limit = 1800 if "/.output/server/index.mjs" in command else 3 * 3600
        if parent == "1" and age > limit and re.search(r"^\S*(node|python\S*|Python) ", command):
            found.append(f"orphan?    {pid} age {elapsed} cpu {cpu} {command[:120]}")
    return found


def busy_services(before, after, span):
    """Find macOS services that are stuck on a core or hold a lot of memory."""
    found = []
    for pid, (cpu, kilobytes, command) in after.items():
        name = command.rsplit("/", 1)[-1]
        if not re.match(r"/System/|/usr/libexec/", command) or name == "WindowServer" or pid not in before:
            continue
        share = (seconds(cpu) - seconds(before[pid][0])) / span
        if share > 0.8 or int(kilobytes) > 4 * 2**20:
            found.append(f"busy service? {pid} cpu {share:.0%} memory {int(kilobytes) / 2**20:.1f} GB {name}")
    return found


def sample():
    rows = [line.split(None, 3) for line in run("ps", "-Awwo", "pid=,time=,rss=,comm=").splitlines()]
    return {row[0]: row[1:] for row in rows if len(row) == 4}


def main():
    disk = os.statvfs("/System/Volumes/Data")
    load = os.getloadavg()
    swap = re.search(r"used = ([\d.]+)M", run("sysctl", "vm.swapusage"))
    # The first sample of top counts since the start of the Mac, so the last one is used.
    idle = re.findall(r"([\d.]+)% idle", run("top", "-l", "2", "-n", "0"))
    now = [
        str(int(time.time())),
        str(disk.f_bavail * disk.f_frsize // 2**30),
        str(run("tmutil", "listlocalsnapshots", "/").count("com.apple.TimeMachine")),
        f"{load[1]:.0f}",
        f"{load[2]:.0f}",
        f"{float(swap.group(1)):.0f}" if swap else "",
        str(len(run("git", "-C", REPO, "worktree", "list").splitlines())),
        str(len(glob.glob(REPO + "/.git/objects/pack/*.pack"))),
        str(len(glob.glob(os.path.expanduser("~/.local/state/*-queue/*.ticket")))),
        run("osascript", "-l", "JavaScript", "-e", AVAILABLE).strip(),
        f"{float(idle[-1]):.0f}",
    ]
    old = []
    if os.path.exists(HISTORY):
        with open(HISTORY) as history:
            old = [line.rstrip("\n").split("\t") for line in history][1:]
    os.makedirs(os.path.dirname(HISTORY), exist_ok=True)
    with open(HISTORY, "a") as history:
        if not old:
            history.write("\t".join(FIELDS) + "\n")
        history.write("\t".join(now) + "\n")
    print("now       ", dict(zip(FIELDS[1:], now[1:])))
    if old:
        target = int(now[0]) - 86400
        before = min(old, key=lambda row: abs(int(row[0]) - target))
        print(f"{(int(now[0]) - int(before[0])) / 3600:4.1f} h ago", dict(zip(FIELDS[1:], before[1:])))
    rows = [line.split(None, 4) for line in run("ps", "-Awwo", "pid=,ppid=,etime=,time=,command=").splitlines()]
    first, start = sample(), time.time()
    time.sleep(10)
    services = busy_services(first, sample(), time.time() - start)
    print("\n".join(suspects([row for row in rows if len(row) == 5]) + services) or "no suspects")


if __name__ == "__main__":
    # Self-check: the pc.py loop of 24 December 2026 must be found, an idle app must not.
    loop = ["29414", "1", "16:25:58", "910:15.05", "/Library/Frameworks/Python.framework/Resources/Python.app/Contents/MacOS/Python pc.py"]
    idle = ["1", "0", "20-12:44:51", "0:10.00", "/Applications/Some.app/Contents/MacOS/Some"]
    server = ["1", "1", "45:00", "0:03.00", "node /repo/remix/.output/server/index.mjs"]
    slot = ["1", "2", "33:08", "0:00.04", "/Applications/Xcode.app/Python /repo/heavy_queue.py build npm run build:x -- --watch"]
    assert len(suspects([loop, idle, server, slot])) == 3
    # fseventsd on 2 January 2027: a full core and 13.5 GB. An idle service must not show.
    event = "/System/Library/FSEvents.framework/Support/fseventsd"
    early = {"109": ["2135:53.73", "13817392", event], "7": ["0:01.00", "9000", "/usr/libexec/trustd"]}
    late = {"109": ["2136:04.03", "13817392", event], "7": ["0:01.10", "9000", "/usr/libexec/trustd"]}
    assert len(busy_services(early, late, 10)) == 1
    main()
