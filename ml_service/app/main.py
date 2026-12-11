from fastapi import FastAPI

from .forecasting import analyze
from .schemas import AnalyzeRequest

app = FastAPI(title="KAIRA ML Insights", version="1.0.0")


@app.get("/health")
def health():
    return {"status": "ok", "service": "kaira-ml"}


@app.post("/analyze")
def analyze_insights(request: AnalyzeRequest):
    return analyze(request)
