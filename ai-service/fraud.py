"""Task fraud / budget-risk scoring.

Two layers:
1. Rules: an exact port of the backend rules in src/modules/tasks/riskEvaluator.js
   (score_task). fraud_cases.json pins their output for both implementations; the backend
   uses its own copy when this service is down. Returned under "rules".
2. Signals (phase 3): the budget against the AI price estimate, plus account signals the
   backend sends (account age, warnings, posting rate, copied descriptions). Each adds
   points; the points give a level that can raise the rule level but never lower it.
"""
from __future__ import annotations

import math
from typing import Any, Callable

from fastapi import APIRouter
from pydantic import BaseModel

RULES_VERSION = "rules-2026.12-1"
SIGNALS_VERSION = "signals-2026.12-1"

# Signal points -> level. One strong signal (budget under half the AI estimate) gives
# MEDIUM; HIGH needs it plus something about the account, or several account signals.
SIGNAL_MEDIUM_AT = 0.35
SIGNAL_HIGH_AT = 0.6
LEVEL_RANK = {None: 0, "MEDIUM": 1, "HIGH": 2}

# Set by pricing.py at import: (category, title, description, location) -> VND band dict.
_price_estimator: Callable[[str, str, str, str], dict[str, Any]] | None = None


def set_price_estimator(fn: Callable[[str, str, str, str], dict[str, Any]]) -> None:
    global _price_estimator
    _price_estimator = fn

CATEGORY_MIN_BUDGET_VND: dict[str, int] = {
    "CLEANING": 250000,
    "HOME_REPAIR": 350000,
    "DELIVERY": 100000,
    "MOVING": 700000,
    "IT_SUPPORT": 300000,
    "PERSONAL_ASSISTANT": 250000,
    "TUTORING": 200000,
    "OTHER": 200000,
}

KEYWORD_BUDGET_MODIFIERS: list[dict[str, Any]] = [
    {
        "keywords": ["deep clean", "deep cleaning", "full apartment", "whole house"],
        "multiplier": 1.6,
        "reason": "Task scope suggests a more intensive service than a standard cleaning job",
    },
    {
        "keywords": ["fragile", "glass", "heavy", "stairs", "multiple floors"],
        "multiplier": 1.25,
        "reason": "Task involves extra handling risk or effort",
    },
    {
        "keywords": ["urgent", "asap", "today", "tonight", "immediately"],
        "multiplier": 1.2,
        "reason": "Urgent tasks usually require a higher budget",
    },
    {
        "keywords": ["install", "replacement parts", "materials included"],
        "multiplier": 1.3,
        "reason": "Task may require parts or additional materials",
    },
]


class AccountSignals(BaseModel):
    accountAgeDays: float | None = None
    activeWarnings: int | None = None
    recentTaskCount24h: int | None = None  # other tasks this requester posted in 24 h
    duplicateDescriptionCount: int | None = None  # other tasks (30 days) with the same text


class FraudInput(BaseModel):
    category: str | None = ""
    budget: float | None = None
    title: str | None = ""
    description: str | None = ""
    location: str | None = ""
    signals: AccountSignals | None = None


def js_round(value: float) -> int:
    # JavaScript Math.round (half up); Python's round() is half-to-even.
    return int(math.floor(value + 0.5))


def adjusted_threshold(title: str, description: str, base: int) -> tuple[int, list[str]]:
    # JS String.toLowerCase().trim(), joined with one space.
    text = f"{(title or '').lower().strip()} {(description or '').lower().strip()}"
    threshold = base
    reasons: list[str] = []
    for rule in KEYWORD_BUDGET_MODIFIERS:
        if any(keyword in text for keyword in rule["keywords"]):
            threshold = js_round(threshold * rule["multiplier"])
            reasons.append(rule["reason"])
    return threshold, reasons


def score_task(task: FraudInput) -> dict[str, Any]:
    category = (task.category or "").upper().strip()
    budget = float(task.budget or 0)
    base = CATEGORY_MIN_BUDGET_VND.get(category, CATEGORY_MIN_BUDGET_VND["OTHER"])
    threshold, reasons = adjusted_threshold(task.title or "", task.description or "", base)

    result: dict[str, Any] = {
        "isSuspicious": False,
        "riskLevel": None,
        "suspiciousReason": None,
        "expectedMinBudget": threshold,
        "baseExpectedMinBudget": base,
        "riskHints": reasons,
        "score": 0.0,
        "rulesVersion": RULES_VERSION,
    }
    if not budget or budget >= threshold:
        return result

    ratio = budget / threshold
    result.update(
        isSuspicious=True,
        riskLevel="HIGH" if ratio < 0.5 else "MEDIUM",
        suspiciousReason=(
            f"{reasons[0]}. Budget looks unusually low for this task."
            if reasons
            else "Budget is unusually low for this type of job"
        ),
        # 0 = budget at the expected minimum, 1 = budget of zero.
        score=round(max(0.0, min(1.0, 1 - ratio)), 2),
    )
    return result


def _vnd(value: float) -> str:
    return f"{int(value):,}".replace(",", ".") + " VND"


def collect_signals(task: FraudInput) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Each fired signal: {code, points, reason}. Also returns the price band used."""
    fired: list[dict[str, Any]] = []
    budget = float(task.budget or 0)

    band = None
    if budget > 0 and _price_estimator is not None:
        try:
            band = _price_estimator(task.category or "OTHER", task.title or "", task.description or "", task.location or "")
        except Exception:
            band = None
    if band and band.get("min", 0) > 0:
        ratio = budget / band["min"]
        estimate = f"{_vnd(band['min'])} - {_vnd(band['max'])}"
        if ratio < 0.5:
            fired.append({"code": "BUDGET_UNDER_HALF_AI_ESTIMATE", "points": 0.4,
                          "reason": f"Budget is under half of the AI price estimate ({estimate})."})
        elif ratio < 1:
            fired.append({"code": "BUDGET_UNDER_AI_ESTIMATE", "points": 0.2,
                          "reason": f"Budget is below the AI price estimate ({estimate})."})

    s = task.signals or AccountSignals()
    if s.accountAgeDays is not None:
        if s.accountAgeDays < 1:
            fired.append({"code": "NEW_ACCOUNT", "points": 0.2, "reason": "The account was created less than a day ago."})
        elif s.accountAgeDays < 7:
            fired.append({"code": "RECENT_ACCOUNT", "points": 0.1, "reason": "The account is less than a week old."})
    if s.activeWarnings:
        fired.append({"code": "ACCOUNT_WARNINGS", "points": min(0.3, 0.15 * s.activeWarnings),
                      "reason": f"The account has {s.activeWarnings} active warning(s)."})
    if s.recentTaskCount24h is not None:
        if s.recentTaskCount24h >= 5:
            fired.append({"code": "POSTING_BURST", "points": 0.25, "reason": f"{s.recentTaskCount24h} other tasks posted in the last 24 hours."})
        elif s.recentTaskCount24h >= 3:
            fired.append({"code": "FREQUENT_POSTING", "points": 0.1, "reason": f"{s.recentTaskCount24h} other tasks posted in the last 24 hours."})
    if s.duplicateDescriptionCount:
        fired.append({"code": "COPIED_DESCRIPTION", "points": 0.25 if s.duplicateDescriptionCount >= 2 else 0.15,
                      "reason": f"The same description is used in {s.duplicateDescriptionCount} other task(s)."})
    return fired, band


def assess(task: FraudInput) -> dict[str, Any]:
    rules = score_task(task)
    fired, band = collect_signals(task)
    points = round(min(1.0, sum(f["points"] for f in fired)), 2)
    signal_level = "HIGH" if points >= SIGNAL_HIGH_AT else "MEDIUM" if points >= SIGNAL_MEDIUM_AT else None

    level = max(rules["riskLevel"], signal_level, key=lambda lv: LEVEL_RANK[lv])
    reasons = ([rules["suspiciousReason"]] if rules["isSuspicious"] else []) + (
        [f["reason"] for f in fired] if signal_level else []
    )
    return {
        "isSuspicious": level is not None,
        "riskLevel": level,
        # Shown to admins; keep the strongest two reasons.
        "suspiciousReason": " ".join(reasons[:2]) if level else None,
        "expectedMinBudget": rules["expectedMinBudget"],
        "baseExpectedMinBudget": rules["baseExpectedMinBudget"],
        "riskHints": rules["riskHints"],
        "score": round(max(rules["score"], points), 2),
        "reasons": reasons,
        "signals": fired,
        "signalScore": points,
        "priceEstimate": band,
        "rules": rules,
        "rulesVersion": RULES_VERSION,
        "modelVersion": f"{RULES_VERSION}+{SIGNALS_VERSION}",
    }


router = APIRouter(prefix="/v1/fraud", tags=["fraud"])


@router.post("/score")
def fraud_score(task: FraudInput) -> dict[str, Any]:
    return assess(task)
