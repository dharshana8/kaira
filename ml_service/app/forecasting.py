from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import date

import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression

from .schemas import (
    AnalyzeRequest,
    InventoryForecastInput,
    MonthlyValue,
    ProductDemandHistory,
    ProductionInput,
    ProductionWorkItem,
)

MIN_MONTHS = 3
MIN_CONSUMPTION_DAYS = 5
MIN_CONSUMPTION_SPAN_DAYS = 14
PRIORITY_WEIGHTS = {"LOW": 10, "NORMAL": 20, "HIGH": 30, "URGENT": 40}


def _monthly_series(history: Sequence[MonthlyValue]) -> pd.Series:
    if not history:
        return pd.Series(dtype=float, index=pd.PeriodIndex([], freq="M"))

    frame = pd.DataFrame(
        [{"period": point.month, "value": point.value} for point in history]
    )
    frame["period"] = pd.PeriodIndex(frame["period"], freq="M")
    values = frame.set_index("period")["value"].sort_index()
    full_periods = pd.period_range(values.index.min(), values.index.max(), freq="M")
    return values.reindex(full_periods, fill_value=0.0).astype(float)


def _linear_forecast(values: pd.Series, periods: int) -> list[float]:
    indexes = np.arange(len(values), dtype=float).reshape(-1, 1)
    model = LinearRegression().fit(indexes, values.to_numpy(dtype=float))
    future_indexes = np.arange(len(values), len(values) + periods, dtype=float).reshape(-1, 1)
    return [max(0.0, float(value)) for value in model.predict(future_indexes)]


def _forecast_months(last_period: pd.Period, horizon_days: int) -> list[str]:
    count = math.ceil(horizon_days / 30)
    return [str(last_period + offset) for offset in range(1, count + 1)]


def _round(value: float) -> float:
    return round(max(0.0, value), 2)


def _forecast_product(
    product: ProductDemandHistory,
    horizon_days: int,
) -> dict:
    values = _monthly_series(product.history)
    history = [
        {"month": str(period), "quantity": _round(value)}
        for period, value in values.items()
    ]
    if len(values) < MIN_MONTHS:
        return {
            "productId": product.product_id,
            "productName": product.product_name,
            "unit": product.unit,
            "sufficientData": False,
            "actualMonths": len(values),
            "reason": f"At least {MIN_MONTHS} complete months are required.",
            "history": history,
            "forecast": [],
        }

    periods = _forecast_months(values.index[-1], horizon_days)
    predictions = _linear_forecast(values, len(periods))
    return {
        "productId": product.product_id,
        "productName": product.product_name,
        "unit": product.unit,
        "sufficientData": True,
        "actualMonths": len(values),
        "reason": None,
        "history": history,
        "forecast": [
            {"month": month, "quantity": _round(quantity)}
            for month, quantity in zip(periods, predictions)
        ],
    }


def forecast_demand(
    demand_history: Sequence[ProductDemandHistory],
    horizon_days: int,
) -> dict:
    products = [
        _forecast_product(product, horizon_days)
        for product in demand_history
    ]
    products.sort(
        key=lambda product: sum(
            period["quantity"] for period in product["forecast"]
        ),
        reverse=True,
    )
    forecast_months = next(
        ([point["month"] for point in product["forecast"]] for product in products if product["forecast"]),
        [],
    )
    sufficient = any(product["sufficientData"] for product in products)
    return {
        "forecastPeriod": {
            "from": forecast_months[0],
            "through": forecast_months[-1],
            "horizonDays": horizon_days,
        }
        if forecast_months
        else {"horizonDays": horizon_days},
        "method": "Linear regression on monthly order quantities; predictions are clamped at zero.",
        "sufficientData": sufficient,
        "message": None if sufficient else "Insufficient complete monthly order history for a reliable baseline.",
        "products": products[:15],
    }


def forecast_sales(history: Sequence[MonthlyValue], horizon_days: int) -> dict:
    values = _monthly_series(history)
    actuals = [
        {"month": str(period), "amount": _round(value)}
        for period, value in values.items()
    ]
    if len(values) < MIN_MONTHS:
        return {
            "forecastPeriod": {"horizonDays": horizon_days},
            "method": "Linear regression on completed monthly order totals.",
            "sufficientData": False,
            "message": f"At least {MIN_MONTHS} complete months of completed sales are required.",
            "history": actuals,
            "forecast": [],
        }

    months = _forecast_months(values.index[-1], horizon_days)
    forecasts = _linear_forecast(values, len(months))
    return {
        "forecastPeriod": {
            "from": months[0],
            "through": months[-1],
            "horizonDays": horizon_days,
        },
        "method": "Linear regression on completed monthly order totals; estimates are clamped at zero.",
        "sufficientData": True,
        "message": None,
        "history": actuals,
        "forecast": [
            {"month": month, "amount": _round(amount)}
            for month, amount in zip(months, forecasts)
        ],
    }


def _inventory_history(item: InventoryForecastInput) -> pd.Series:
    if not item.daily_consumption:
        return pd.Series(dtype=float, index=pd.DatetimeIndex([]))

    frame = pd.DataFrame(
        [
            {"day": point.day, "quantity": point.quantity}
            for point in item.daily_consumption
        ]
    )
    frame["day"] = pd.to_datetime(frame["day"])
    values = frame.set_index("day")["quantity"].sort_index()
    dates = pd.date_range(values.index.min(), item.as_of_date, freq="D")
    return values.reindex(dates, fill_value=0.0).astype(float)


def _forecast_daily_usage(values: pd.Series, horizon_days: int) -> list[float]:
    indexes = np.arange(len(values), dtype=float).reshape(-1, 1)
    model = LinearRegression().fit(indexes, values.to_numpy(dtype=float))
    future_indexes = np.arange(
        len(values),
        len(values) + horizon_days,
        dtype=float,
    ).reshape(-1, 1)
    return [max(0.0, float(value)) for value in model.predict(future_indexes)]


def predict_inventory_item(
    item: InventoryForecastInput,
    horizon_days: int,
) -> dict:
    history = _inventory_history(item)
    usage_days = len(item.daily_consumption)
    history_span = len(history)
    sufficient = (
        usage_days >= MIN_CONSUMPTION_DAYS
        and history_span >= MIN_CONSUMPTION_SPAN_DAYS
    )
    predicted_usage = (
        sum(_forecast_daily_usage(history, horizon_days))
        if sufficient
        else 0.0
    )
    order_requirement = item.planned_order_requirement
    net_projected_quantity = (
        item.available_quantity - predicted_usage - order_requirement
    )
    projected_quantity = max(0.0, net_projected_quantity)
    restock_target = max(
        item.reorder_level,
        item.maximum_stock_level or 0.0,
    )
    below_reorder_now = item.available_quantity <= item.reorder_level
    demand_is_known = sufficient or order_requirement > 0

    if below_reorder_now:
        status = "LOW_STOCK_NOW"
    elif demand_is_known and net_projected_quantity <= 0:
        status = "LIKELY_STOCKOUT"
    elif demand_is_known and net_projected_quantity <= item.reorder_level:
        status = "LIKELY_LOW_STOCK"
    elif not sufficient and order_requirement == 0:
        status = "INSUFFICIENT_HISTORY"
    else:
        status = "STOCKED"

    suggested_restock = (
        _round(max(0.0, restock_target - net_projected_quantity))
        if demand_is_known or below_reorder_now
        else None
    )
    average_daily_usage = (
        float(history.mean())
        if sufficient and not history.empty
        else None
    )
    days_until_reorder = (
        max(0.0, (item.available_quantity - item.reorder_level) / average_daily_usage)
        if average_daily_usage and average_daily_usage > 0
        else None
    )

    if not sufficient and order_requirement == 0 and not below_reorder_now:
        reason = "Not enough dated issue transactions to estimate consumption."
    elif order_requirement > 0 and not sufficient:
        reason = "Restock estimate uses confirmed order requirements only; consumption history is insufficient."
    elif below_reorder_now and not sufficient:
        reason = "Current available stock is at or below reorder level; consumption history is insufficient."
    else:
        reason = "Uses current available stock, dated issue history, and unreserved order requirements."

    return {
        "materialId": item.material_id,
        "materialName": item.material_name,
        "unit": item.unit,
        "status": status,
        "sufficientConsumptionHistory": sufficient,
        "observedUsageDays": usage_days,
        "averageDailyConsumption": _round(average_daily_usage) if average_daily_usage is not None else None,
        "predictedConsumption": _round(predicted_usage) if sufficient else None,
        "plannedOrderRequirement": _round(order_requirement),
        "projectedAvailableQuantity": _round(projected_quantity),
        "daysUntilReorder": round(days_until_reorder, 1) if days_until_reorder is not None else None,
        "suggestedRestockQuantity": suggested_restock,
        "reason": reason,
    }


def predict_inventory(
    items: Sequence[InventoryForecastInput],
    horizon_days: int,
) -> dict:
    predictions = [
        predict_inventory_item(item, horizon_days)
        for item in items
    ]
    status_order = {
        "LOW_STOCK_NOW": 0,
        "LIKELY_STOCKOUT": 1,
        "LIKELY_LOW_STOCK": 2,
        "INSUFFICIENT_HISTORY": 3,
        "STOCKED": 4,
    }
    predictions.sort(key=lambda item: status_order[item["status"]])
    return {
        "horizonDays": horizon_days,
        "method": "Dated ISSUE movement trend plus unreserved confirmed order requirements; no consumption is inferred when history is insufficient.",
        "items": predictions,
    }


def _priority_score(item: ProductionWorkItem, as_of_date: date) -> tuple[int, date]:
    score = PRIORITY_WEIGHTS[item.priority]
    if item.due_date:
        days_until_due = (item.due_date - as_of_date).days
        if days_until_due < 0:
            score += 60
        elif days_until_due <= 3:
            score += 45
        elif days_until_due <= 7:
            score += 30
        elif days_until_due <= 30:
            score += 10
    sort_date = item.due_date or date.max
    return score, sort_date


def optimize_production(production: ProductionInput, as_of_date: date) -> dict:
    work_items = [item for item in production.work_items if item.remaining_quantity > 0]
    work_items.sort(
        key=lambda item: (
            -_priority_score(item, as_of_date)[0],
            _priority_score(item, as_of_date)[1],
            item.item_id,
        )
    )

    priorities = []
    for position, item in enumerate(work_items, start=1):
        score, _ = _priority_score(item, as_of_date)
        reasons = [f"{item.priority.title()} order priority"]
        if item.due_date:
            days_until_due = (item.due_date - as_of_date).days
            if days_until_due < 0:
                reasons.append(f"Overdue by {abs(days_until_due)} day(s)")
            elif days_until_due <= 7:
                reasons.append(f"Due in {days_until_due} day(s)")
        priorities.append(
            {
                "rank": position,
                "itemId": item.item_id,
                "orderNumber": item.order_number,
                "productName": item.product_name,
                "priority": item.priority,
                "status": item.status,
                "dueDate": item.due_date.isoformat() if item.due_date else None,
                "plannedQuantity": item.planned_quantity,
                "completedQuantity": item.completed_quantity,
                "remainingQuantity": item.remaining_quantity,
                "score": score,
                "reasons": reasons,
            }
        )

    workloads = [
        {
            "artisanId": artisan.artisan_id,
            "artisanName": artisan.name,
            "currentAssignmentCount": artisan.active_assignment_count,
        }
        for artisan in production.artisans
    ]
    workloads.sort(
        key=lambda item: (item["currentAssignmentCount"], item["artisanId"])
    )
    tentative_counts = {
        artisan["artisanId"]: artisan["currentAssignmentCount"]
        for artisan in workloads
    }
    suggestions = []
    for item in work_items:
        if item.unassigned_quantity <= 0 or not workloads:
            continue
        artisan = min(
            workloads,
            key=lambda candidate: (
                tentative_counts[candidate["artisanId"]],
                candidate["artisanId"],
            ),
        )
        before = tentative_counts[artisan["artisanId"]]
        tentative_counts[artisan["artisanId"]] = before + 1
        suggestions.append(
            {
                "itemId": item.item_id,
                "orderNumber": item.order_number,
                "productName": item.product_name,
                "unassignedQuantity": item.unassigned_quantity,
                "suggestedArtisanId": artisan["artisanId"],
                "suggestedArtisanName": artisan["artisanName"],
                "currentAssignmentCount": before,
                "reason": "Selected by lowest open assignment count; artisan skills and capacity are not modeled.",
            }
        )

    return {
        "method": "Rule-based ranking by order priority and due date; workload suggestions balance open assignment counts.",
        "dataAvailable": bool(work_items),
        "message": None if work_items else "No pending production work was found.",
        "priorities": priorities[:100],
        "workload": workloads if production.artisans else [],
        "workloadSuggestions": suggestions,
        "workloadNote": (
            "Suggestions are advisory only. The system has no artisan capacity or product-skill data and does not create assignments."
        ),
    }


def analyze(request: AnalyzeRequest) -> dict:
    demand = forecast_demand(request.demand_history, request.horizon_days)
    sales = forecast_sales(request.sales_history, request.horizon_days)
    inventory = predict_inventory(request.inventory_items, request.horizon_days)
    production = optimize_production(request.production, request.as_of_date)
    return {
        "horizonDays": request.horizon_days,
        "asOfDate": request.as_of_date.isoformat(),
        "demandForecast": demand,
        "salesForecast": sales,
        "inventoryPrediction": inventory,
        "productionPlan": production,
    }
