"""Savings goals fed by budget categories, and debt payoff notes."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from app.models import Setting
from app.services import budget_service as bs
from sqlalchemy.orm import Session


@pytest.fixture()
def db(seeded_db: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    monkeypatch.setattr(bs, "current_month", lambda *a, **k: "2026-12")
    row = seeded_db.get(Setting, bs.BUDGET_KEY)
    if row is not None:
        seeded_db.delete(row)
        seeded_db.commit()
    bs.set_income_default(seeded_db, "40000")
    return seeded_db


def _goal(payload: dict, name: str) -> dict:
    return next(g for g in payload["goals"] if g["name"] == name)


def test_goal_without_categories_suggests_monthly_amount(db: Session) -> None:
    out = bs.save_goal(db, {"name": "Bike", "target": "30000", "target_date": "2027-06"})
    bike = _goal(out, "Bike")
    # Dec 2026 .. Jun 2027 = 7 months
    assert bike["months_left"] == 7
    assert Decimal(bike["needed_per_month"]) == Decimal("4285.71")
    assert bike["status"] == "not_started"
    assert "4,286 kr a month" in bike["suggestion"]


def test_linked_category_tracks_goal_and_stops_when_full(db: Session) -> None:
    out = bs.save_goal(
        db, {"name": "Bike", "target": "30000", "target_date": "2027-06", "start_balance": "2000"}
    )
    goal_id = _goal(out, "Bike")["id"]
    out = bs.save_category(
        db, {"name": "Bike pot", "type": "savings", "amount": "2000", "goal_id": goal_id}
    )
    bike = _goal(out, "Bike")
    assert bike["status"] == "behind"
    assert Decimal(bike["needed_per_month"]) == Decimal(4000)  # 28 000 / 7
    assert Decimal(bike["shortfall_per_month"]) == Decimal(2000)

    out = bs.save_category(
        db,
        {
            "id": out["categories"][0]["id"],
            "name": "Bike pot",
            "type": "savings",
            "amount": "5000",
            "goal_id": goal_id,
        },
    )
    bike = _goal(out, "Bike")
    assert bike["status"] == "on_track"
    assert bike["eta"] == "2027-05"  # 2000 + 6 * 5000 = 32 000 ≥ 30 000
    values = out["categories"][0]["values"]
    assert Decimal(values["2027-05"]) == Decimal(3000)  # only what is left
    assert Decimal(values["2027-06"]) == 0  # money freed after the goal is full


def test_deleting_goal_unlinks_categories(db: Session) -> None:
    out = bs.save_goal(db, {"name": "House", "target": "100000"})
    goal_id = _goal(out, "House")["id"]
    bs.save_category(db, {"name": "House", "type": "savings", "amount": "1000", "goal_id": goal_id})
    out = bs.delete_goal(db, goal_id)
    assert out["goals"] == []
    assert out["categories"][0]["goal_id"] is None


def test_payoff_note_only_near_the_end(db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    bs.save_category(
        db,
        {"name": "Klarna", "type": "debt", "amount": "500", "start": "2026-12", "end": "2027-11"},
    )

    def titles(month: str) -> list[str]:
        monkeypatch.setattr(bs, "current_month", lambda *a, **k: month)
        return [i["title"] for i in bs.build_budget(db)["insights"] if "Klarna" in i["title"]]

    assert titles("2026-12") == []
    assert titles("2027-09") == []
    assert titles("2027-10") == ["Next month is the last Klarna payment"]
    assert titles("2027-11") == []
    assert titles("2027-12") == []


def test_budget_month_starts_on_payday() -> None:
    data = {"payday": 26, "paydays": {"2026-12": "2026-12-27"}}
    assert bs.current_month(data, date(2026, 11, 25)) == "2026-10"
    assert bs.current_month(data, date(2026, 11, 26)) == "2026-11"
    assert bs.current_month(data, date(2026, 12, 1)) == "2026-11"
    assert bs.current_month(data, date(2026, 12, 26)) == "2026-11"  # Dec salary comes the 27th
    assert bs.current_month(data, date(2026, 12, 27)) == "2026-12"
    assert bs.current_month(data, date(2027, 2, 25)) == "2027-01"
    assert bs.current_month(data, date(2027, 2, 26)) == "2027-02"
    # Payday after the month's last day falls on the last day.
    assert bs.current_month({"payday": 31}, date(2027, 2, 28)) == "2027-02"
    # Default payday 1 keeps calendar months.
    assert bs.current_month({}, date(2026, 12, 1)) == "2026-12"


def test_set_payday_validates_and_resets(db: Session) -> None:
    out = bs.set_payday(db, {"day": 26})
    assert out["payday"] == 26
    out = bs.set_payday(db, {"month": "2026-12", "date": "2026-12-27"})
    dec = next(m for m in out["months"] if m["month"] == "2026-12")
    assert dec["starts_on"] == "2026-12-27" and dec["pay_overridden"]
    with pytest.raises(bs.BudgetProblem):
        bs.set_payday(db, {"month": "2026-12", "date": "2027-02-01"})
    out = bs.set_payday(db, {"month": "2026-12", "date": None})
    dec = next(m for m in out["months"] if m["month"] == "2026-12")
    assert dec["starts_on"] == "2026-12-26" and not dec["pay_overridden"]


def test_moving_payday_back_keeps_balance_check(
    db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    out = bs.save_category(db, {"name": "Pot", "type": "savings", "amount": "1000"})
    pot = out["categories"][0]["id"]
    bs.set_checkpoint(db, {"balances": {pot: "33000"}})  # filed under 2026-12
    monkeypatch.setattr(bs, "current_month", lambda *a, **k: "2026-11")
    bs.set_payday(db, {"day": 26})
    assert bs._load(db)["checkpoint"]["month"] == "2026-11"
    assert bs.checkpoint_total(db) == ("2026-11", Decimal("33000.00"))


def test_goal_already_saved_counts_towards_wealth(db: Session) -> None:
    from app.services import money_service

    before = Decimal(money_service.build_money(db)["wealth_now"])
    bs.save_goal(db, {"name": "Bike", "target": "30000", "start_balance": "4000"})
    after = Decimal(money_service.build_money(db)["wealth_now"])
    assert after - before == Decimal(4000)


def test_pot_created_after_balance_check_still_counts(db: Session) -> None:
    """The user's case: balance check in Nov, then a new Bike category with 2 000 in Nov."""
    out = bs.save_category(db, {"name": "Buffer", "type": "savings", "amount": "1000"})
    buffer = out["categories"][0]["id"]
    bs.set_checkpoint(db, {"balances": {buffer: "10000"}})
    out = bs.save_goal(db, {"name": "Bike", "target": "30000", "target_date": "2027-06"})
    goal = _goal(out, "Bike")["id"]
    out = bs.save_category(
        db,
        {
            "name": "Bike",
            "type": "savings",
            "amount": "2000",
            "goal_id": goal,
            "start": "2026-12",
            "end": "2026-12",
        },
    )
    bike = _goal(out, "Bike")
    assert Decimal(bike["saved"]) == Decimal(2000)
    assert Decimal(bike["needed_per_month"]) == Decimal("4666.67")
    assert bs.checkpoint_total(db) == ("2026-12", Decimal("12000.00"))


def test_add_money_to_goal(db: Session) -> None:
    out = bs.save_goal(db, {"name": "Bike", "target": "30000", "target_date": "2027-06"})
    goal = _goal(out, "Bike")["id"]
    out = bs.add_to_goal(db, goal, {"amount": "2000"})  # no category yet: one-month one
    assert Decimal(_goal(out, "Bike")["saved"]) == Decimal(2000)
    bs.save_category(
        db,
        {
            "name": "Bike monthly",
            "type": "savings",
            "amount": "3000",
            "goal_id": goal,
            "start": "2027-01",
        },
    )
    out = bs.add_to_goal(db, goal, {"amount": "500", "month": "2027-01"})
    monthly = next(c for c in out["categories"] if c["name"] == "Bike monthly")
    assert Decimal(monthly["values"]["2027-01"]) == Decimal(3500)
    assert Decimal(monthly["values"]["2027-02"]) == Decimal(3000)


def test_delete_goal_with_or_without_categories(db: Session) -> None:
    out = bs.save_goal(db, {"name": "A", "target": "1000"})
    a = _goal(out, "A")["id"]
    bs.save_category(db, {"name": "A pot", "type": "savings", "amount": "100", "goal_id": a})
    out = bs.delete_goal(db, a, with_categories=True)
    assert not any(c["name"] == "A pot" for c in out["categories"])


def test_deleting_checked_pot_keeps_money_as_other(db: Session) -> None:
    out = bs.save_category(db, {"name": "Old pot", "type": "savings", "amount": "500"})
    pot = out["categories"][0]["id"]
    bs.set_checkpoint(db, {"balances": {pot: "2000"}})
    before = bs.checkpoint_total(db)
    out = bs.delete_category(db, pot)
    assert out["checkpoint"]["other"] == "2000"
    assert pot not in out["checkpoint"]["balances"]
    assert bs.checkpoint_total(db) == before


def test_wealth_target_can_count_cash_or_investing(db: Session) -> None:
    from app.services import money_service

    bs.save_category(
        db, {"name": "Pot", "type": "savings", "amount": "1000", "start_balance": "5000"}
    )
    out = money_service.save_goal(db, {"year": 2027, "target_wealth": "100000", "measure": "cash"})
    goal = out["goals"][0]
    cash = Decimal(out["wealth_now"]) - Decimal(out["months"][-1]["investments"])
    assert goal["measure"] == "cash"
    assert Decimal(goal["current"]) == cash
    out = money_service.save_goal(
        db, {"year": 2027, "target_wealth": "100000", "measure": "investing"}
    )
    investing = next(g for g in out["goals"] if g["measure"] == "investing")
    assert Decimal(investing["current"]) == Decimal(out["months"][-1]["investments"])
    with pytest.raises(money_service.MoneyProblem):
        money_service.save_goal(db, {"year": 2027, "target_wealth": "1", "measure": "gold"})


def test_pot_opening_balance_counts_towards_wealth(db: Session) -> None:
    from app.services import money_service

    before = Decimal(money_service.build_money(db)["wealth_now"])
    bs.save_category(
        db, {"name": "Pot", "type": "savings", "amount": "0", "start_balance": "20000"}
    )
    after = Decimal(money_service.build_money(db)["wealth_now"])
    assert after - before == Decimal(20000)


def test_targets_per_kind_and_projection_from_plan(db: Session) -> None:
    from app.services import money_service

    bs.save_category(db, {"name": "Pot", "type": "savings", "amount": "1000", "start": "2026-12"})
    money_service.save_goal(db, {"year": 2027, "target_wealth": "100000"})
    out = money_service.save_goal(db, {"year": 2027, "target_wealth": "5000", "measure": "cash"})
    kinds = {(g["year"], g["measure"]) for g in out["goals"]}
    assert {(2027, "total"), (2027, "cash")} <= kinds  # both kept
    cash = next(g for g in out["goals"] if g["id"] == "2027-cash")
    assert cash["pace_source"] == "plan"
    # Jan..Dec 2027 of 1 000 a month on top of today's cash
    assert Decimal(cash["projected"]) - Decimal(cash["current"]) == Decimal(12000)
    assert cash["status"] == "on_track"
    out = money_service.save_goal(
        db, {"year": 2027, "target_wealth": "5000", "measure": "investing", "replaces": "2027-cash"}
    )
    assert "2027-cash" not in {g["id"] for g in out["goals"]}
    out = money_service.delete_goal(db, "2027-investing")
    assert "2027-investing" not in {g["id"] for g in out["goals"]}


def test_set_month_saves_every_amount_at_once(db: Session) -> None:
    out = bs.save_category(db, {"name": "Rent", "type": "fixed", "amount": "10000"})
    rent = out["categories"][0]["id"]
    out = bs.save_category(db, {"name": "Gym", "type": "subscription", "amount": "400"})
    gym = next(c["id"] for c in out["categories"] if c["name"] == "Gym")

    out = bs.set_month(
        db,
        {
            "month": "2027-02",
            "scope": "month",
            "cells": [
                {"category_id": "income", "amount": "42000"},
                {"category_id": rent, "amount": "11000"},
                {"category_id": gym, "amount": "0"},
            ],
        },
    )
    feb = next(m for m in out["months"] if m["month"] == "2027-02")
    assert Decimal(feb["income"]) == Decimal(42000)
    by_id = {c["id"]: c for c in out["categories"]}
    assert Decimal(by_id[rent]["values"]["2027-02"]) == Decimal(11000)
    assert Decimal(by_id[gym]["values"]["2027-02"]) == Decimal(0)
    # Only that month changed; the next one keeps the plan.
    assert Decimal(by_id[rent]["values"]["2027-03"]) == Decimal(10000)

    # Reloading from the database returns the same numbers.
    again = {c["id"]: c for c in bs.build_budget(db)["categories"]}
    assert Decimal(again[rent]["values"]["2027-02"]) == Decimal(11000)


def test_set_month_rejects_a_bad_amount_without_saving_anything(db: Session) -> None:
    out = bs.save_category(db, {"name": "Rent", "type": "fixed", "amount": "10000"})
    rent = out["categories"][0]["id"]
    with pytest.raises(bs.BudgetProblem):
        bs.set_month(
            db,
            {
                "month": "2027-02",
                "cells": [
                    {"category_id": rent, "amount": "9000"},
                    {"category_id": "income", "amount": "-5"},
                ],
            },
        )
    again = {c["id"]: c for c in bs.build_budget(db)["categories"]}
    assert Decimal(again[rent]["values"]["2027-02"]) == Decimal(10000)
