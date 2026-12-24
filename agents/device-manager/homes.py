#!/usr/bin/env python3
"""List the working folders of open chats in every Claude app on this Mac.

Each Claude app removes clean worktrees that none of its own chats use, once
they have been quiet for a day. It does not know the other app's chats, so it
can remove their folders. The app keeps a worktree that git has locked.

  python3 agents/device-manager/homes.py           list only
  python3 agents/device-manager/homes.py --lock    also lock the homes of open
                                                   chats, and unlock the ones
                                                   whose chat is archived
"""
import glob
import json
import os
import subprocess
import sys

REPO = "/Users/lopu/things/code/lopugit/thingtime"
STORES = "~/Library/Application Support/[Cc]laude*/claude-code-sessions/**/local_*.json"
REASON = "home of an open Claude chat (Device Manager)"


def git(*args):
    return subprocess.run(["git", "-C", REPO, *args], capture_output=True, text=True)


def worktrees(porcelain):
    """Map each linked worktree to its lock reason, or None when unlocked."""
    found, path = {}, None
    for line in porcelain.splitlines():
        if line.startswith("worktree "):
            path = line[9:]
            found[path] = None
        elif line.split(" ")[0] == "locked":
            found[path] = line[7:]
    found.pop(next(iter(found), None), None)  # git lists the main checkout first
    return found


def plan(trees, chats):
    """chats: (folder, archived). Returns (homes, lost, to_lock, to_unlock)."""
    homes, lost, ended = set(), set(), set()
    for folder, archived in chats:
        home = next((t for t in trees if folder == t or folder.startswith(t + "/")), None)
        if archived:
            ended.add(home)
        elif home:
            homes.add(home)
        elif "/worktrees/" in folder:
            lost.add(folder)
    to_lock = {t for t in homes if trees[t] is None}
    # Unlock only on proof that the chat ended: a missing chat file proves nothing.
    to_unlock = {t for t, why in trees.items() if why == REASON and t in ended - homes}
    return homes, lost, to_lock, to_unlock


def self_check():
    trees = worktrees(
        "worktree /r\n\nworktree /r/worktrees/a\n\nworktree /r/worktrees/b\nlocked "
        + REASON + "\n\nworktree /r/worktrees/c\nlocked\n\nworktree /r/worktrees/ab\nlocked "
        + REASON + "\n"
    )
    assert trees == {"/r/worktrees/a": None, "/r/worktrees/b": REASON,
                     "/r/worktrees/c": "", "/r/worktrees/ab": REASON}
    homes, lost, lock, unlock = plan(trees, [
        ("/r/worktrees/a/remix", False), ("/r/worktrees/b", True),
        ("/r/worktrees/gone", False), ("/r", False)])
    assert homes == lock == {"/r/worktrees/a"}
    assert lost == {"/r/worktrees/gone"} and unlock == {"/r/worktrees/b"}


def main():
    self_check()
    chats, apps, unread = [], set(), 0
    for path in glob.glob(os.path.expanduser(STORES), recursive=True):
        try:
            with open(path) as handle:
                chat = json.load(handle)
        except (OSError, ValueError):
            unread += 1
            continue
        apps.add(path.split("/Application Support/")[1].split("/")[0])
        for key in ("cwd", "worktreePath"):
            if chat.get(key):
                chats.append((chat[key], bool(chat.get("isArchived"))))
    trees = worktrees(git("worktree", "list", "--porcelain").stdout)
    homes, lost, to_lock, to_unlock = plan(trees, chats)
    print(f"{len(homes)} of {len(trees)} worktrees are homes of open chats in: "
          f"{', '.join(sorted(apps)) or 'no app found'}")
    if "--lock" in sys.argv:
        # A chat file that cannot be read may be an open chat, so unlock nothing then.
        jobs = [("lock", t) for t in sorted(to_lock)]
        jobs += [("unlock", t) for t in sorted(to_unlock) if not unread]
        for verb, tree in jobs:
            extra = ["--reason", REASON] if verb == "lock" else []
            done = git("worktree", verb, *extra, tree)
            print(verb, os.path.basename(tree), "" if done.returncode == 0 else done.stderr.strip())
    for tree in sorted(homes):
        print("HOME", tree)
    print(f"{len(lost)} open chats' folders are not worktrees any more; {unread} chat files unreadable")


if __name__ == "__main__":
    main()
