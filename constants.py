"""
Shared SOP-tracker taxonomy (single source of truth on the backend).
The frontend mirrors labels in frontend/src/sopTags.ts — keep codes in sync.
"""

SOP_CONDITIONS = ("new_lead", "reply_standard", "reply_prev_year")

# tag -> {condition, label, action}
# action: None | 'set_fu' | 'set_gmeet' | 'add_contact'  (extra step the UI prompts for)
SOP_TAGS = {
    "no_reply":           {"condition": "new_lead",        "label": "No Reply",               "action": None},
    "send_pdf_link":      {"condition": "reply_standard",  "label": "Send PDF Link",          "action": None},
    "receive_client_pdf": {"condition": "reply_standard",  "label": "Receive Client PDF",     "action": None},
    "fu_needed":          {"condition": "reply_standard",  "label": "FU Needed",              "action": "set_fu"},
    "gmeet_proposed":     {"condition": "reply_standard",  "label": "GMeet Proposed",         "action": None},
    "gmeet_align":        {"condition": "reply_standard",  "label": "GMeet Align",            "action": "set_gmeet"},
    "first_hand_given":   {"condition": "reply_prev_year", "label": "1st Hand Given",         "action": "add_contact"},
    "wait_client":        {"condition": "reply_prev_year", "label": "Wait Client to Contact", "action": "set_fu"},
    "event_not_prepared": {"condition": "reply_prev_year", "label": "Event Not Prepared",     "action": "set_fu"},
}

# Monotonic pipeline_stage auto-advance (decision #3): forward-progress tags bump
# the linear stage; off-ramp stages (GHOSTED/NEXT_YEAR/REJECTED/TODO/FOLLOW_UP) are
# NOT ranked, so an existing manual off-ramp is never overwritten and never downgraded.
STAGE_RANK = {
    "LEAD": 0, "FIRST_CONTACT": 1, "CONTACT_HUNT": 2,
    "NEGOTIATION": 3, "PORTFOLIO_SENT": 4, "MEETING_SETUP": 5, "DEAL": 6,
}
TAG_STAGE = {
    "no_reply":           "FIRST_CONTACT",
    "first_hand_given":   "CONTACT_HUNT",
    "receive_client_pdf": "NEGOTIATION",
    "send_pdf_link":      "PORTFOLIO_SENT",
    "gmeet_proposed":     "MEETING_SETUP",
    "gmeet_align":        "MEETING_SETUP",
}


def compute_stage_advance(current_stage: str, tag: str):
    """Return the stage to advance to (monotonic), or None to leave stage unchanged."""
    target = TAG_STAGE.get(tag)
    if not target:
        return None
    cur_rank = STAGE_RANK.get(current_stage)
    if cur_rank is None:
        # current stage is an off-ramp / unknown -> respect it, don't auto-change
        return None
    return target if STAGE_RANK[target] > cur_rank else None


# ── Daily kanban columns (weekly buckets + 'Approached') ─────
# 'rejected' shares the Deal column slot in the UI (stacked below it).
DAILY_COLUMNS = ["approached", "follow_up", "gmeet", "next_year", "ghosted", "deal", "rejected"]
DAILY_COLUMN_LABELS = {
    "approached": "Approached", "follow_up": "Follow Up", "gmeet": "Gmeet",
    "next_year": "Next Year", "ghosted": "Ghosted", "deal": "Deal", "rejected": "Rejected",
}

# Column-DEFINING tags: only these move a lead between kanban columns.
# 'ghosted'/'deal' are pseudo-tags emitted by drag-classify (no natural SOP tag).
# Annotation tags (send_pdf_link, receive_client_pdf, first_hand_given) are
# deliberately NOT here — they are progress notes and must NOT reclassify the card.
TAG_COLUMN = {
    "no_reply": "approached",
    "fu_needed": "follow_up", "wait_client": "follow_up",
    "gmeet_proposed": "gmeet", "gmeet_align": "gmeet",
    "event_not_prepared": "next_year",
    "ghosted": "ghosted", "deal": "deal", "rejected": "rejected",
}
# Furthest-progress ordering (Q2): higher rank wins when a lead has several tags in a day.
# Strict total order per user hierarchy: fu < ghosted < next_year < gmeet < rejected < Deal.
# (Previously next_year/ghosted/rejected were tied at rank 4, causing placement to
# depend on activity-row order — the "unsynchronized daily vs weekly" bug.)
COLUMN_RANK = {"approached": 1, "follow_up": 2, "ghosted": 3,
               "next_year": 4, "gmeet": 5, "rejected": 6, "deal": 7}

# Drag target column -> how to record it (Q3: append a logged interaction).
COLUMN_TAG = {  # forward/next_year columns map to a representative SOP tag
    "approached": "no_reply", "follow_up": "fu_needed",
    "gmeet": "gmeet_proposed", "next_year": "event_not_prepared",
}
COLUMN_STAGE = {  # terminal columns set the pipeline stage directly
    "next_year": "NEXT_YEAR", "ghosted": "GHOSTED", "deal": "DEAL", "rejected": "REJECTED",
}
TERMINAL_COLUMNS = ("ghosted", "deal", "rejected")   # set stage directly (no SOP tag exists)

# Rejecting a lead requires picking a reason (enforced server-side in
# classify_lead). The preset list itself is user-editable, stored in
# app_settings — see db.get_rejection_reasons / db.set_rejection_reasons.


def furthest_column(tags) -> str:
    """Pick the highest-rank column among a set of activity tags."""
    best, best_rank = None, -1
    for t in tags:
        col = TAG_COLUMN.get(t)
        if col and COLUMN_RANK[col] > best_rank:
            best, best_rank = col, COLUMN_RANK[col]
    return best or "approached"
