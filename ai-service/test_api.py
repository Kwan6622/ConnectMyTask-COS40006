"""Contract tests for the API the Node backend relies on."""

PAYLOAD = {
    "category": "CLEANING",
    "title": "Clean 2-bedroom apartment",
    "description": "Standard apartment cleaning, kitchen and bathroom.",
    "location": "district 1",
}


def test_health_reports_model_and_currency(client):
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["currency"] == "VND"
    assert body["model"]["mode"]


def test_estimate_returns_vnd_band(client):
    res = client.post("/v1/pricing/estimate", json=PAYLOAD)
    assert res.status_code == 200
    body = res.json()
    assert body["currency"] == "VND"
    assert body["meta"]["currency"] == "VND"
    assert body["minPrice"] <= body["suggestedPrice"] <= body["maxPrice"]
    # Vietnamese market range for a flat clean, not an SGD number or a raw FX conversion.
    assert 100_000 <= body["suggestedPrice"] <= 2_000_000
    assert body["suggestedPrice"] % 10_000 == 0
    assert body["sgdEstimate"]["suggested"] > 0


def test_legacy_recommend_matches_v1(client):
    a = client.post("/recommend", json=PAYLOAD).json()
    b = client.post("/v1/pricing/estimate", json=PAYLOAD).json()
    assert a["suggestedPrice"] == b["suggestedPrice"]


def test_key_required_when_configured(client, api_key):
    assert client.post("/v1/pricing/estimate", json=PAYLOAD).status_code == 401
    assert client.post("/predict-price", json=PAYLOAD, headers={"X-AI-Key": "wrong"}).status_code == 401
    ok = client.post("/v1/pricing/estimate", json=PAYLOAD, headers={"X-AI-Key": api_key})
    assert ok.status_code == 200
    # Health stays open for container checks.
    assert client.get("/health").status_code == 200


def test_no_cors_headers_by_default(client):
    res = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in res.headers


# --- Fraud scoring (phase 2) -------------------------------------------------
import json
from pathlib import Path

FRAUD_CASES = json.loads((Path(__file__).parent / "fraud_cases.json").read_text(encoding="utf-8"))["cases"]
FRAUD_KEYS = ("isSuspicious", "riskLevel", "suspiciousReason", "expectedMinBudget", "baseExpectedMinBudget", "riskHints")


def test_fraud_matches_backend_rules_exactly(client):
    for case in FRAUD_CASES:
        res = client.post("/v1/fraud/score", json=case["input"])
        assert res.status_code == 200, case["input"]
        rules = res.json()["rules"]
        for key in FRAUD_KEYS:
            assert rules[key] == case["expected"][key], (case["input"], key, rules[key])


def test_fraud_never_lowers_the_rule_level(client):
    rank = {None: 0, "MEDIUM": 1, "HIGH": 2}
    for case in FRAUD_CASES:
        body = client.post("/v1/fraud/score", json=case["input"]).json()
        assert rank[body["riskLevel"]] >= rank[case["expected"]["riskLevel"]], case["input"]


def test_fraud_score_and_version(client):
    flagged = client.post("/v1/fraud/score", json={"category": "HOME_REPAIR", "budget": 100000}).json()
    assert flagged["riskLevel"] == "HIGH" and 0.7 < flagged["score"] <= 1
    clean = client.post("/v1/fraud/score", json={"category": "HOME_REPAIR", "budget": 400000}).json()
    assert clean["score"] == 0 and clean["rulesVersion"]


def test_fraud_requires_key_when_configured(client, api_key):
    assert client.post("/v1/fraud/score", json={"category": "CLEANING", "budget": 1}).status_code == 401


# --- Phase 3 signals ----------------------------------------------------------
CLEAN_JOB = {"category": "CLEANING", "title": "Clean 2-bedroom apartment",
             "description": "Standard apartment cleaning, kitchen and bathroom.", "location": "district 1"}


def score(client, **extra):
    return client.post("/v1/fraud/score", json={**CLEAN_JOB, **extra}).json()


def codes(body):
    return {s["code"] for s in body["signals"]}


def test_fair_budget_on_an_established_account_is_clean(client):
    body = score(client, budget=600000, signals={"accountAgeDays": 200, "activeWarnings": 0,
                                                  "recentTaskCount24h": 0, "duplicateDescriptionCount": 0})
    assert body["isSuspicious"] is False and body["signals"] == []
    assert body["priceEstimate"]["min"] > 0


def test_rules_pass_but_under_half_the_ai_estimate_is_medium(client):
    # 200k clears the 200k TUTORING rule but is under half of the AI band for 2-hour lessons.
    job = {"category": "TUTORING", "title": "Math tutor", "description": "Grade 9 math, 2 hours.", "location": "district 10"}
    body = client.post("/v1/fraud/score", json={**job, "budget": 200000}).json()
    assert body["priceEstimate"]["min"] > 400000, body["priceEstimate"]
    assert body["rules"]["isSuspicious"] is False
    assert body["riskLevel"] == "MEDIUM"
    assert "BUDGET_UNDER_HALF_AI_ESTIMATE" in codes(body)
    assert "AI price estimate" in body["suspiciousReason"]


def test_slightly_under_the_estimate_alone_is_not_flagged(client):
    est = score(client, budget=600000)["priceEstimate"]
    body = score(client, budget=est["min"] - 10000)
    assert codes(body) == {"BUDGET_UNDER_AI_ESTIMATE"}
    assert body["isSuspicious"] is False


def test_under_half_plus_new_account_is_high(client):
    est = score(client, budget=600000)["priceEstimate"]
    body = score(client, budget=est["min"] // 2 - 10000, signals={"accountAgeDays": 0.2})
    assert body["riskLevel"] == "HIGH"
    assert {"BUDGET_UNDER_HALF_AI_ESTIMATE", "NEW_ACCOUNT"} <= codes(body)


def test_account_signals_alone_can_flag_a_fair_budget(client):
    body = score(client, budget=600000, signals={"activeWarnings": 2, "recentTaskCount24h": 6,
                                                  "duplicateDescriptionCount": 3})
    assert body["riskLevel"] == "HIGH"
    assert {"ACCOUNT_WARNINGS", "POSTING_BURST", "COPIED_DESCRIPTION"} <= codes(body)
    assert body["modelVersion"].startswith("rules-")


def test_rule_flag_keeps_the_rule_reason_first(client):
    body = client.post("/v1/fraud/score", json={"category": "HOME_REPAIR", "budget": 100000,
                                                "title": "Fix door", "description": "Hinge broken"}).json()
    assert body["riskLevel"] == "HIGH"
    assert body["suspiciousReason"].startswith("Budget is unusually low for this type of job")
