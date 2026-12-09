from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.forecasting import (
    forecast_demand,
    forecast_sales,
    optimize_production,
    predict_inventory_item,
)
from app.main import app
from app.schemas import (
    ArtisanWorkload,
    InventoryForecastInput,
    MonthlyValue,
    ProductDemandHistory,
    ProductionInput,
    ProductionWorkItem,
)

client = TestClient(app)


def monthly_values(values: list[tuple[str, float]]) -> list[MonthlyValue]:
    return [MonthlyValue(month=month, value=value) for month, value in values]


def test_demand_and_sales_forecasts_use_history_and_report_the_period():
    history = monthly_values(
        [("2026-01", 10), ("2026-02", 15), ("2026-03", 20), ("2026-04", 25)]
    )
    product = ProductDemandHistory(
        productId="product-1",
        productName="Handwoven basket",
        unit="piece",
        history=history,
    )

    demand = forecast_demand([product], 60)
    sales = forecast_sales(history, 60)

    assert demand["sufficientData"] is True
    assert demand["forecastPeriod"] == {
        "from": "2026-05",
        "through": "2026-06",
        "horizonDays": 60,
    }
    assert [point["quantity"] for point in demand["products"][0]["forecast"]] == [30, 35]
    assert sales["forecast"][0]["amount"] == 30
    assert "accuracy" not in sales


def test_short_histories_return_insufficient_data_without_predictions():
    product = ProductDemandHistory(
        productId="product-2",
        productName="New product",
        unit="piece",
        history=monthly_values([("2026-03", 4), ("2026-04", 5)]),
    )

    demand = forecast_demand([product], 30)
    sales = forecast_sales(product.history, 30)

    assert demand["sufficientData"] is False
    assert demand["products"][0]["forecast"] == []
    assert sales["sufficientData"] is False
    assert sales["forecast"] == []


def test_inventory_uses_known_orders_without_inventing_consumption():
    item = InventoryForecastInput(
        materialId="material-1",
        materialName="Cotton",
        unit="kg",
        availableQuantity=8,
        reorderLevel=5,
        maximumStockLevel=20,
        plannedOrderRequirement=10,
        asOfDate=date(2026, 12, 9),
        dailyConsumption=[],
    )

    prediction = predict_inventory_item(item, 30)

    assert prediction["sufficientConsumptionHistory"] is False
    assert prediction["predictedConsumption"] is None
    assert prediction["projectedAvailableQuantity"] == 0
    assert prediction["suggestedRestockQuantity"] == 22
    assert prediction["status"] == "LIKELY_STOCKOUT"


def test_inventory_flags_current_low_stock_even_without_usage_history():
    item = InventoryForecastInput(
        materialId="material-2",
        materialName="Dye",
        unit="l",
        availableQuantity=1,
        reorderLevel=3,
        maximumStockLevel=10,
        asOfDate=date(2026, 12, 9),
    )

    prediction = predict_inventory_item(item, 30)

    assert prediction["status"] == "LOW_STOCK_NOW"
    assert prediction["suggestedRestockQuantity"] == 9
    assert prediction["predictedConsumption"] is None


def test_production_ranking_and_workload_suggestions_are_advisory():
    production = ProductionInput(
        workItems=[
            ProductionWorkItem(
                itemId="order-1:product-1",
                orderNumber="ORD-1",
                productName="Basket",
                priority="NORMAL",
                status="PROCESSING",
                dueDate=date(2026, 12, 20),
                plannedQuantity=10,
                completedQuantity=2,
                remainingQuantity=8,
                unassignedQuantity=4,
            ),
            ProductionWorkItem(
                itemId="order-2:product-2",
                orderNumber="ORD-2",
                productName="Mat",
                priority="HIGH",
                status="CONFIRMED",
                dueDate=date(2026, 12, 10),
                plannedQuantity=12,
                completedQuantity=0,
                remainingQuantity=12,
                unassignedQuantity=12,
            ),
        ],
        artisans=[
            ArtisanWorkload(artisanId="artisan-1", name="A", activeAssignmentCount=2),
            ArtisanWorkload(artisanId="artisan-2", name="B", activeAssignmentCount=0),
        ],
    )

    result = optimize_production(production, date(2026, 12, 9))

    assert result["priorities"][0]["orderNumber"] == "ORD-2"
    assert result["workloadSuggestions"][0]["suggestedArtisanId"] == "artisan-2"
    assert result["workloadNote"].startswith("Suggestions are advisory only")
    assert all(
        "capacity" in suggestion["reason"]
        for suggestion in result["workloadSuggestions"]
    )


def test_api_health_and_rejects_invalid_inputs():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["service"] == "kaira-ml"

    invalid_horizon = client.post(
        "/analyze",
        json={"horizonDays": 15, "asOfDate": "2026-12-09"},
    )
    assert invalid_horizon.status_code == 422

    invalid_history = client.post(
        "/analyze",
        json={
            "horizonDays": 30,
            "asOfDate": "2026-12-09",
            "salesHistory": [
                {"month": "2026-03", "value": 2},
                {"month": "2026-03", "value": 3},
            ],
        },
    )
    assert invalid_history.status_code == 422

    invalid_usage_window = client.post(
        "/analyze",
        json={
            "horizonDays": 30,
            "asOfDate": "2026-12-09",
            "inventoryItems": [{
                "materialId": "material-1",
                "materialName": "Cotton",
                "unit": "kg",
                "availableQuantity": 10,
                "reorderLevel": 2,
                "asOfDate": "2026-12-09",
                "dailyConsumption": [{
                    "day": "2026-01-01",
                    "quantity": 1,
                }],
            }],
        },
    )
    assert invalid_usage_window.status_code == 422


def test_api_returns_insufficient_data_for_empty_history():
    response = client.post(
        "/analyze",
        json={
            "horizonDays": 30,
            "asOfDate": "2026-12-09",
            "demandHistory": [],
            "salesHistory": [],
            "inventoryItems": [],
            "production": {"workItems": [], "artisans": []},
        },
    )

    assert response.status_code == 200
    assert response.json()["demandForecast"]["sufficientData"] is False
    assert response.json()["salesForecast"]["sufficientData"] is False
    assert response.json()["inventoryPrediction"]["items"] == []
