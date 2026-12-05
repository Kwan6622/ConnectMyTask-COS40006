# ConnectMyTask AI service

FastAPI service that estimates a task budget in VND and scores budget fraud risk. Only the Node backend calls it.

## Run locally (Windows, Python 3.10)

```powershell
cd ai-service
py -3.10 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env   # then set AI_SERVICE_KEY (same value as the backend .env)
.venv\Scripts\python -m uvicorn pricing:app --host 127.0.0.1 --port 8000 --reload
```

Check http://127.0.0.1:8000/health, or try the endpoints at http://127.0.0.1:8000/docs.
Python 3.12+ will not install the pinned numpy/scikit-learn.

## Docker

From the repository root, `docker compose up --build` starts this service next to the backend (see the root README). To run it alone:

```powershell
docker build -t cmt-ai ai-service
docker run --rm -p 127.0.0.1:8000:8000 -e AI_SERVICE_KEY=change-me cmt-ai
```

The image contains `pricing.py`, `fraud.py` and `models/` only (no data, notebooks or tests). It runs as a non-root user and has a `/health` healthcheck.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | status, model mode, sklearn versions |
| POST | `/v1/pricing/estimate` | `X-AI-Key` | budget band in VND (used by the backend) |
| POST | `/v1/fraud/score` | `X-AI-Key` | budget risk flag (`fraud.py`): backend rules + AI price and account signals |
| POST | `/recommend`, `/predict-price` | `X-AI-Key` | legacy aliases |

With `AI_SERVICE_KEY` empty the key check is off (a warning is printed). Use that for local dev only.

## Tests

`fraud_cases.json` is the expected output of the backend rules (`src/modules/tasks/riskEvaluator.js`). Both `test_api.py` and the backend test `riskAssess.test.js` check against it, so change the rules on both sides together and regenerate the file.

```powershell
.venv\Scripts\python -m pytest -q
```

## Fraud score

`/v1/fraud/score` has two layers. The final level is the higher of the two; signals can raise the rule level but never lower it.

1. `rules`: the same rules as the backend fallback (pinned by `fraud_cases.json`).
2. Signals: each one that fires adds points. 0.35 points or more gives MEDIUM; 0.6 or more gives HIGH.

| Signal | Points |
|---|---|
| Budget under half of the AI price estimate | 0.4 |
| Budget under the AI price estimate | 0.2 |
| Account younger than 1 day | 0.2 |
| Account younger than 7 days | 0.1 |
| Active warnings | 0.15 each, at most 0.3 |
| 5 or more other tasks posted in 24 h | 0.25 |
| 3–4 other tasks posted in 24 h | 0.1 |
| Same description in 2 or more other tasks (30 days) | 0.25 |
| Same description in 1 other task (30 days) | 0.15 |

The backend sends the account facts in `signals`.

## Settings (`ai-service/.env`)

- `AI_SERVICE_KEY`: shared secret; the backend sends it as `X-AI-Key`.
- `VND_PER_SGD_MARKET` (default 7500): the model is trained on SGD prices. This factor maps them to Vietnamese market prices. It is not the exchange rate.
- `AI_CORS_ORIGINS`: comma-separated origins; empty disables CORS.
