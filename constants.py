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
