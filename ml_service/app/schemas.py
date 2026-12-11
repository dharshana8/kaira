from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class StrictModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        extra="forbid",
        populate_by_name=True,
    )


class MonthlyValue(StrictModel):
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    value: float = Field(ge=0, le=1_000_000_000)


class ProductDemandHistory(StrictModel):
    product_id: str = Field(min_length=1, max_length=100)
    product_name: str = Field(min_length=1, max_length=150)
    unit: str = Field(min_length=1, max_length=32)
    history: list[MonthlyValue] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def unique_months(self):
        months = [point.month for point in self.history]
        if len(months) != len(set(months)):
            raise ValueError("history months must be unique")
        return self


class DailyUsage(StrictModel):
    day: date
    quantity: float = Field(gt=0, le=1_000_000_000)


class InventoryForecastInput(StrictModel):
    material_id: str = Field(min_length=1, max_length=100)
    material_name: str = Field(min_length=1, max_length=150)
    unit: str = Field(min_length=1, max_length=32)
    available_quantity: float = Field(ge=0, le=1_000_000_000)
    reorder_level: float = Field(ge=0, le=1_000_000_000)
    maximum_stock_level: float | None = Field(default=None, ge=0, le=1_000_000_000)
    planned_order_requirement: float = Field(default=0, ge=0, le=1_000_000_000)
    as_of_date: date
    daily_consumption: list[DailyUsage] = Field(default_factory=list, max_length=90)

    @model_validator(mode="after")
    def validate_daily_history(self):
        days = [point.day for point in self.daily_consumption]
        if len(days) != len(set(days)):
            raise ValueError("daily consumption dates must be unique")
        if any(day > self.as_of_date for day in days):
            raise ValueError("daily consumption dates cannot be after asOfDate")
        earliest = self.as_of_date - timedelta(days=90)
        if any(day < earliest for day in days):
            raise ValueError("daily consumption dates must be within 90 days of asOfDate")
        return self


class ProductionWorkItem(StrictModel):
    item_id: str = Field(min_length=1, max_length=150)
    order_number: str = Field(min_length=1, max_length=60)
    product_name: str = Field(min_length=1, max_length=150)
    priority: Literal["LOW", "NORMAL", "HIGH", "URGENT"] = "NORMAL"
    status: str = Field(min_length=1, max_length=40)
    due_date: date | None = None
    planned_quantity: int = Field(ge=0, le=1_000_000_000)
    completed_quantity: int = Field(ge=0, le=1_000_000_000)
    remaining_quantity: int = Field(ge=0, le=1_000_000_000)
    unassigned_quantity: int = Field(ge=0, le=1_000_000_000)
    active_assignment_count: int = Field(default=0, ge=0, le=100_000)


class ArtisanWorkload(StrictModel):
    artisan_id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)
    active_assignment_count: int = Field(default=0, ge=0, le=100_000)


class ProductionInput(StrictModel):
    work_items: list[ProductionWorkItem] = Field(default_factory=list, max_length=500)
    artisans: list[ArtisanWorkload] = Field(default_factory=list, max_length=500)


class AnalyzeRequest(StrictModel):
    horizon_days: Literal[30, 60, 90] = 30
    as_of_date: date
    demand_history: list[ProductDemandHistory] = Field(default_factory=list, max_length=500)
    sales_history: list[MonthlyValue] = Field(default_factory=list, max_length=24)
    inventory_items: list[InventoryForecastInput] = Field(default_factory=list, max_length=500)
    production: ProductionInput = Field(default_factory=ProductionInput)

    @model_validator(mode="after")
    def unique_sales_months(self):
        months = [point.month for point in self.sales_history]
        if len(months) != len(set(months)):
            raise ValueError("sales history months must be unique")
        return self
