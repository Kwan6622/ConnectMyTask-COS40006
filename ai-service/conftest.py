import pytest
from fastapi.testclient import TestClient

import pricing


@pytest.fixture(scope="session")
def client():
    with TestClient(pricing.app) as c:
        yield c


@pytest.fixture
def api_key(monkeypatch):
    """Turn the X-AI-Key check on for one test."""
    monkeypatch.setattr(pricing, "AI_SERVICE_KEY", "test-key")
    return "test-key"
