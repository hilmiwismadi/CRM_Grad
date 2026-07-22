# scripts/archive — spent one-off scripts

These are **already-executed, one-time** DB maintenance scripts kept for reference only.
They hardcode specific lead IDs and the local `crm.db` path. **Do NOT re-run them** — doing so
would duplicate inserts / re-delete rows. Kept out of the repo root to keep it tidy; git history
preserves them if ever needed.

| File | What it did (once) | When |
|------|--------------------|------|
| `merge.py` | Merged lead 486 → 485 (moved chats, fixed `contact_phone`, added a contact node, deleted lead 486) | Jul 2 |
| `fix_yahya.py` | Added "Yahya" contact node to lead 487 and reset its `current_phone`/`current_name` | Jul 3 |

For live/recurring tooling see the parent `scripts/` folder (e.g. `backup-vps-db.sh`).
Schema changes belong in `db.py::init_db()` (additive), not in ad-hoc scripts like these.
