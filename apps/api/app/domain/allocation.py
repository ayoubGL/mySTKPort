"""Deterministic monthly allocation engine.

Documented contracts
--------------------
* All monetary inputs and outputs are NOK decimals. No random state is used.
* ``deployable = budget + additional_cash``. No action may spend more than this, fees
  included. Whole shares only.
* ``capital_base`` is current invested value + cash + this month's budget. Constraint
  weights use that capital base; diversification describes the invested mix (cash excluded).
  Fees are separately shown and deducted from leftover cash.
* RED_FLAG and INSUFFICIENT_DATA holdings are never funded. This is a hard invariant and is
  also enforced by settings validation.
* A trade is only a candidate when its post-trade stock, sector and foreign-currency weights
  remain at or below the configured hard caps.
* Objective = 35% diversification + 25% quality + 25% income + 15% constraint headroom.
  Score = objective(after) − objective(before) − fee-drag points − complexity penalty.
  Holding cash has score 0, so it wins whenever no trade clears its own costs.
* Target weights are score-tilted and capped, and are informational; action sizing is
  governed by hard caps and the deployable amount, not by a need to hit a target exactly.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any

from app.domain.enums import DividendPolicy, HealthStatus
from app.domain.fees import FeeSchedule, TradeEstimate, estimate_buy
from app.domain.health import compare_health
from app.domain.money import ZERO, money, percent, safe_div

MAX_CAP_EPSILON = Decimal("0.0005")


@dataclass(frozen=True)
class HoldingSnapshot:
    instrument_id: int
    ticker: str
    name: str
    sector: str | None
    country: str | None
    currency: str
    market_value_nok: Decimal
    health_status: str = HealthStatus.INSUFFICIENT_DATA
    health_score: int | None = None
    dividend_yield: Decimal = ZERO
    is_etf: bool = False


@dataclass(frozen=True)
class Candidate:
    instrument_id: int
    ticker: str
    name: str
    sector: str | None
    country: str | None
    currency: str
    price_native: Decimal
    fx_rate: Decimal
    health_status: str
    health_score: int | None
    dividend_yield: Decimal = ZERO
    is_etf: bool = False
    price_date: date | None = None
    liquidity_ok: bool = True
    dividend_policy: DividendPolicy = DividendPolicy.UNKNOWN

    @property
    def price_nok(self) -> Decimal:
        return money(self.price_native * self.fx_rate)


@dataclass(frozen=True)
class AllocationConstraints:
    max_stock_weight: Decimal = Decimal("0.35")
    max_sector_weight: Decimal = Decimal("0.50")
    max_foreign_currency_weight: Decimal = Decimal("0.55")
    min_holdings: int = 8
    min_health_to_add: str = HealthStatus.WATCH
    allow_split: bool = True
    core_enabled: bool = False
    core_ticker: str | None = None
    core_target_weight: Decimal = Decimal("0.25")
    max_price_age_days: int = 7
    split_min_leg_nok: Decimal = Decimal("200")
    split_max_fee_drag: Decimal = Decimal("0.015")


@dataclass(frozen=True)
class AllocationInput:
    as_of: date
    budget_nok: Decimal
    cash_nok: Decimal
    holdings: tuple[HoldingSnapshot, ...]
    candidates: tuple[Candidate, ...]
    constraints: AllocationConstraints
    fee_schedule: FeeSchedule


@dataclass(frozen=True)
class Allocation:
    instrument_id: int
    ticker: str
    name: str
    kind: str  # ADD | OPEN | BUY_CORE
    shares: int
    price_nok: Decimal
    gross_nok: Decimal
    fee_nok: Decimal
    total_nok: Decimal
    current_weight: Decimal
    target_weight: Decimal
    sector: str | None
    country: str | None
    currency: str
    health_status: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "instrument_id": self.instrument_id,
            "ticker": self.ticker,
            "name": self.name,
            "kind": self.kind,
            "shares": self.shares,
            "price_nok": str(self.price_nok),
            "gross_nok": str(self.gross_nok),
            "fee_nok": str(self.fee_nok),
            "total_nok": str(self.total_nok),
            "current_weight": str(self.current_weight),
            "target_weight": str(self.target_weight),
            "sector": self.sector,
            "country": self.country,
            "currency": self.currency,
            "health_status": self.health_status,
        }


@dataclass(frozen=True)
class RuleFired:
    code: str
    kind: str  # hard_constraint | preference | note | exclusion
    message: str

    def as_dict(self) -> dict[str, str]:
        return {"code": self.code, "kind": self.kind, "message": self.message}


@dataclass(frozen=True)
class ActionProposal:
    action: str  # ADD | OPEN | SPLIT | BUY_CORE | HOLD_CASH
    title: str
    summary: str
    allocations: tuple[Allocation, ...]
    gross_nok: Decimal
    fees_nok: Decimal
    leftover_nok: Decimal
    fee_drag: Decimal
    score: Decimal
    objective_before: Decimal
    objective_after: Decimal
    score_breakdown: dict[str, str]
    before: dict[str, Any]
    after: dict[str, Any]
    rules_fired: tuple[RuleFired, ...]
    what_would_change: tuple[str, ...]
    primary_ticker: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "action": self.action,
            "title": self.title,
            "summary": self.summary,
            "allocations": [a.as_dict() for a in self.allocations],
            "gross_nok": str(self.gross_nok),
            "fees_nok": str(self.fees_nok),
            "leftover_nok": str(self.leftover_nok),
            "fee_drag": str(self.fee_drag),
            "score": str(self.score),
            "objective_before": str(self.objective_before),
            "objective_after": str(self.objective_after),
            "score_breakdown": self.score_breakdown,
            "before": self.before,
            "after": self.after,
            "rules_fired": [r.as_dict() for r in self.rules_fired],
            "what_would_change": list(self.what_would_change),
            "primary_ticker": self.primary_ticker,
        }


@dataclass(frozen=True)
class ExcludedCandidate:
    ticker: str
    name: str
    reasons: tuple[str, ...]

    def as_dict(self) -> dict[str, Any]:
        return {"ticker": self.ticker, "name": self.name, "reasons": list(self.reasons)}


@dataclass(frozen=True)
class AllocationPlan:
    as_of: date
    budget_nok: Decimal
    cash_nok: Decimal
    deployable_nok: Decimal
    recommended: ActionProposal
    alternatives: tuple[ActionProposal, ...]
    target_weights: dict[str, Decimal]
    target_cash_weight: Decimal
    excluded: tuple[ExcludedCandidate, ...]
    fee_schedule_configured: bool
    notes: tuple[str, ...] = ()
    candidate_count: int = 0
    objective_weights: dict[str, str] = field(
        default_factory=lambda: {
            "diversification": "0.35",
            "quality": "0.25",
            "income": "0.25",
            "headroom": "0.15",
        }
    )

    def as_dict(self) -> dict[str, Any]:
        return {
            "as_of": self.as_of.isoformat(),
            "budget_nok": str(self.budget_nok),
            "cash_nok": str(self.cash_nok),
            "deployable_nok": str(self.deployable_nok),
            "recommended": self.recommended.as_dict(),
            "alternatives": [a.as_dict() for a in self.alternatives],
            "target_weights": {k: str(v) for k, v in self.target_weights.items()},
            "target_cash_weight": str(self.target_cash_weight),
            "excluded": [e.as_dict() for e in self.excluded],
            "fee_schedule_configured": self.fee_schedule_configured,
            "notes": list(self.notes),
            "candidate_count": self.candidate_count,
            "objective_weights": self.objective_weights,
        }


def _sector(candidate: Candidate | HoldingSnapshot | Allocation) -> str:
    return candidate.sector or "Unclassified"


def _currency(candidate: Candidate | HoldingSnapshot) -> str:
    return candidate.currency or "NOK"


def _ticker_key(ticker: str) -> str:
    return ticker.upper()


def _weight(value: Decimal, base: Decimal) -> Decimal:
    return safe_div(value, base, ZERO)


def _is_fundable(candidate: Candidate, required: str) -> bool:
    if candidate.health_score is None:
        return False
    if not compare_health(candidate.health_status, required):
        return False
    return candidate.health_status in (
        HealthStatus.HEALTHY.value,
        HealthStatus.WATCH.value,
    )


def _eligibility_reasons(
    candidate: Candidate, constraints: AllocationConstraints, as_of: date
) -> tuple[str, ...]:
    reasons: list[str] = []
    if candidate.price_native <= 0 or candidate.fx_rate <= 0:
        reasons.append("No usable price")
    if not candidate.liquidity_ok:
        reasons.append("Marked illiquid")
    if candidate.price_date is None:
        reasons.append("No price date")
    elif (as_of - candidate.price_date).days > constraints.max_price_age_days:
        reasons.append(
            f"Price is stale ({(as_of - candidate.price_date).days} days old; "
            f"limit {constraints.max_price_age_days})"
        )
    if candidate.health_status in (
        HealthStatus.RED_FLAG.value,
        HealthStatus.INSUFFICIENT_DATA.value,
    ):
        reasons.append(f"Health status {candidate.health_status} can never be funded")
    elif not compare_health(candidate.health_status, constraints.min_health_to_add):
        reasons.append(
            f"Health status {candidate.health_status} is below {constraints.min_health_to_add}"
        )
    if candidate.health_score is None:
        reasons.append("No health score")
    return tuple(dict.fromkeys(reasons))


def _target_weights(
    *,
    input_: AllocationInput,
    candidates_by_id: dict[int, Candidate],
    eligible_ids: set[int],
    held_by_id: dict[int, HoldingSnapshot],
) -> tuple[dict[int, Decimal], Decimal]:
    held_eligible = [h.instrument_id for h in input_.holdings if h.instrument_id in eligible_ids]
    target_count = max(input_.constraints.min_holdings, len(held_eligible))
    universe_ids = list(dict.fromkeys(held_eligible))
    # Fill the holding-count goal with the best eligible watchlist candidates not yet held.
    newcomers = [
        c
        for c in candidates_by_id.values()
        if c.instrument_id in eligible_ids and c.instrument_id not in held_by_id
    ]
    newcomers.sort(
        key=lambda c: (
            (c.health_score or 0),
            float(c.dividend_yield),
            c.ticker,
        ),
        reverse=True,
    )
    for candidate in newcomers:
        if len(universe_ids) >= target_count:
            break
        universe_ids.append(candidate.instrument_id)
    if not universe_ids:
        return {}, Decimal("1")

    raw: dict[int, Decimal] = {}
    for instrument_id in universe_ids:
        maybe_candidate = candidates_by_id.get(instrument_id)
        if maybe_candidate is None:
            continue
        score = Decimal(maybe_candidate.health_score or 0) / Decimal("100")
        income_tilt = Decimal("1") + min(maybe_candidate.dividend_yield, Decimal("0.08")) * Decimal(
            "2.5"
        )
        raw[instrument_id] = max(Decimal("0.05"), score) * income_tilt
    if not raw:
        return {}, Decimal("1")

    core_id: int | None = None
    core_share = Decimal("0")
    if input_.constraints.core_enabled and input_.constraints.core_ticker:
        for candidate in candidates_by_id.values():
            if (
                candidate.instrument_id in eligible_ids
                and candidate.is_etf
                and candidate.ticker.upper() == input_.constraints.core_ticker.upper()
            ):
                core_id = candidate.instrument_id
                core_share = min(
                    input_.constraints.core_target_weight,
                    input_.constraints.max_stock_weight,
                )
                break

    rest_ids = [i for i in raw if i != core_id]
    raw_total = sum((raw[i] for i in rest_ids), ZERO)
    weights: dict[int, Decimal] = {}
    if core_id is not None:
        weights[core_id] = core_share
    remaining_share = Decimal("1") - core_share
    if raw_total > 0 and remaining_share > 0:
        for instrument_id in rest_ids:
            weights[instrument_id] = raw[instrument_id] / raw_total * remaining_share
    elif remaining_share > 0:
        return weights, Decimal("1") - sum(weights.values(), ZERO)

    # Iteratively enforce caps, dropping any excess into a cash target if no capacity exists.
    for _ in range(40):
        excess = ZERO
        for instrument_id in list(weights):
            cap = input_.constraints.max_stock_weight
            if weights[instrument_id] > cap:
                excess += weights[instrument_id] - cap
                weights[instrument_id] = cap
        sector_totals: dict[str, Decimal] = {}
        for instrument_id, weight in weights.items():
            cand = candidates_by_id.get(instrument_id)
            if cand:
                sector_totals[_sector(cand)] = sector_totals.get(_sector(cand), ZERO) + weight
        for sector, total in sector_totals.items():
            cap = input_.constraints.max_sector_weight
            if total > cap:
                factor = cap / total
                for instrument_id in list(weights):
                    cand = candidates_by_id.get(instrument_id)
                    if cand and _sector(cand) == sector:
                        reduced = weights[instrument_id] * factor
                        excess += weights[instrument_id] - reduced
                        weights[instrument_id] = reduced
        foreign_total = sum(
            (
                weight
                for instrument_id, weight in weights.items()
                if (cand := candidates_by_id.get(instrument_id)) and _currency(cand) != "NOK"
            ),
            ZERO,
        )
        foreign_cap = input_.constraints.max_foreign_currency_weight
        if foreign_total > foreign_cap:
            factor = foreign_cap / foreign_total
            for instrument_id in list(weights):
                cand = candidates_by_id.get(instrument_id)
                if cand and _currency(cand) != "NOK":
                    reduced = weights[instrument_id] * factor
                    excess += weights[instrument_id] - reduced
                    weights[instrument_id] = reduced
        if excess <= Decimal("0.000001"):
            break
        capacity: dict[int, Decimal] = {}
        for instrument_id in weights:
            cand = candidates_by_id.get(instrument_id)
            if cand is None:
                continue
            stock_room = input_.constraints.max_stock_weight - weights[instrument_id]
            if stock_room <= 0:
                continue
            sector_room = input_.constraints.max_sector_weight - sector_totals.get(
                _sector(cand), ZERO
            )
            if sector_room <= 0:
                continue
            cap = min(stock_room, sector_room)
            if _currency(cand) != "NOK":
                room = input_.constraints.max_foreign_currency_weight - foreign_total
                if room <= 0:
                    continue
                cap = min(cap, room)
            if cap > 0:
                capacity[instrument_id] = cap
        if not capacity:
            break
        capacity_total = sum(capacity.values(), ZERO)
        allocation = min(excess, capacity_total)
        for instrument_id, capacity_value in capacity.items():
            weights[instrument_id] += allocation * capacity_value / capacity_total
    target_cash = max(ZERO, Decimal("1") - sum(weights.values(), ZERO))
    return weights, target_cash


def _state_metrics(
    *, input_: AllocationInput, values: dict[int, Decimal], capital_base: Decimal
) -> dict[str, Any]:
    """Composition metrics used by the objective and shown before/after."""

    invested = money(sum(values.values(), ZERO))
    if invested > 0:
        invested_weights = {
            instrument_id: value / invested for instrument_id, value in values.items() if value > 0
        }
    else:
        invested_weights = {}
    hhi = sum((w * w for w in invested_weights.values()), ZERO)
    weight_by_id = {i: w for i, w in invested_weights.items()}
    sector_weights: dict[str, Decimal] = {}
    for instrument_id, weight in weight_by_id.items():
        candidate = next((c for c in input_.candidates if c.instrument_id == instrument_id), None)
        holding = next((h for h in input_.holdings if h.instrument_id == instrument_id), None)
        sector = (
            _sector(candidate) if candidate else (_sector(holding) if holding else "Unclassified")
        )
        sector_weights[sector] = sector_weights.get(sector, ZERO) + weight
    currency_weights: dict[str, Decimal] = {}
    for instrument_id, weight in weight_by_id.items():
        candidate = next((c for c in input_.candidates if c.instrument_id == instrument_id), None)
        holding = next((h for h in input_.holdings if h.instrument_id == instrument_id), None)
        currency = _currency(candidate) if candidate else (_currency(holding) if holding else "NOK")
        currency_weights[currency] = currency_weights.get(currency, ZERO) + weight
    foreign_weight = sum((w for ccy, w in currency_weights.items() if ccy != "NOK"), ZERO)

    quality_points = ZERO
    income_nok = ZERO
    for instrument_id, value in values.items():
        if value <= 0:
            continue
        holding = next((h for h in input_.holdings if h.instrument_id == instrument_id), None)
        candidate = next((c for c in input_.candidates if c.instrument_id == instrument_id), None)
        score = (
            candidate.health_score
            if candidate and candidate.health_score is not None
            else (holding.health_score if holding and holding.health_score is not None else 0)
        )
        yield_value = (
            candidate.dividend_yield if candidate else (holding.dividend_yield if holding else ZERO)
        )
        quality_points += value * Decimal(score) / Decimal("100")
        income_nok += value * yield_value
    quality = safe_div(quality_points, invested, ZERO)
    income_yield = safe_div(income_nok, invested, ZERO)
    income_score = min(Decimal("1"), income_yield / Decimal("0.06"))
    counts = len([v for v in values.values() if v > 0])
    holdings_progress = min(
        Decimal("1"), Decimal(counts) / Decimal(max(1, input_.constraints.min_holdings))
    )
    diversification = (Decimal("1") - hhi) * Decimal("0.65") + holdings_progress * Decimal("0.35")
    stock_usage = max(weight_by_id.values(), default=ZERO)
    sector_usage = max(sector_weights.values(), default=ZERO)
    headroom_parts = [
        max(ZERO, Decimal("1") - stock_usage / input_.constraints.max_stock_weight),
        max(ZERO, Decimal("1") - sector_usage / input_.constraints.max_sector_weight),
        max(
            ZERO,
            Decimal("1") - foreign_weight / input_.constraints.max_foreign_currency_weight,
        ),
    ]
    headroom = sum(headroom_parts, ZERO) / Decimal(len(headroom_parts))
    objective = (
        Decimal("0.35") * diversification
        + Decimal("0.25") * quality
        + Decimal("0.25") * income_score
        + Decimal("0.15") * headroom
    ) * Decimal("100")
    return {
        "invested_nok": str(money(invested)),
        "cash_nok": str(money(capital_base - invested)),
        "largest_weight": str(stock_usage),
        "hhi": str(hhi),
        "holdings_count": counts,
        "current_yield": str(income_yield),
        "income_nok": str(money(income_nok)),
        "quality": str(quality),
        "diversification": str(diversification),
        "headroom": str(headroom),
        "objective": str(objective.quantize(Decimal("0.0001"))),
        "weights": {str(k): str(v) for k, v in weight_by_id.items()},
    }


def _allocation_from_estimate(
    *,
    candidate: Candidate,
    estimate: TradeEstimate,
    kind: str,
    current_weight: Decimal,
    target_weight: Decimal,
) -> Allocation:
    return Allocation(
        instrument_id=candidate.instrument_id,
        ticker=candidate.ticker,
        name=candidate.name,
        kind=kind,
        shares=estimate.shares,
        price_nok=estimate.price_nok,
        gross_nok=estimate.gross_nok,
        fee_nok=estimate.fee_nok,
        total_nok=estimate.total_nok,
        current_weight=current_weight,
        target_weight=target_weight,
        sector=candidate.sector,
        country=candidate.country,
        currency=candidate.currency,
        health_status=candidate.health_status,
    )


def _purchase_limit(
    *,
    candidate: Candidate,
    input_: AllocationInput,
    values: dict[int, Decimal],
    capital_base: Decimal,
    held_by_id: dict[int, HoldingSnapshot],
    cap_margin: Decimal = Decimal("0"),
) -> Decimal:
    stock_current = values.get(candidate.instrument_id, ZERO)
    stock_room = (input_.constraints.max_stock_weight - cap_margin) * capital_base - stock_current
    sector_current = sum(
        (
            value
            for instrument_id, value in values.items()
            if any(
                c.instrument_id == instrument_id and _sector(c) == _sector(candidate)
                for c in input_.candidates
            )
            or (
                instrument_id in held_by_id
                and _sector(held_by_id[instrument_id]) == _sector(candidate)
            )
        ),
        ZERO,
    )
    sector_room = (
        input_.constraints.max_sector_weight - cap_margin
    ) * capital_base - sector_current
    currency_room = Decimal("1e18")
    if _currency(candidate) != "NOK":
        foreign_current = sum(
            value
            for instrument_id, value in values.items()
            if (
                (
                    (
                        cand := next(
                            (c for c in input_.candidates if c.instrument_id == instrument_id), None
                        )
                    )
                    and _currency(cand) != "NOK"
                )
                or (instrument_id in held_by_id and _currency(held_by_id[instrument_id]) != "NOK")
            )
        )
        currency_room = (
            input_.constraints.max_foreign_currency_weight - cap_margin
        ) * capital_base - foreign_current
    limit = min(stock_room, sector_room, currency_room)
    return max(ZERO, money(limit))


def _make_single_action(
    *,
    input_: AllocationInput,
    candidate: Candidate,
    available: Decimal,
    values: dict[int, Decimal],
    before: dict[str, Any],
    capital_base: Decimal,
    target_weights_by_id: dict[int, Decimal],
    held_by_id: dict[int, HoldingSnapshot],
    kind: str,
) -> tuple[ActionProposal | None, str | None]:
    limit = min(
        available,
        _purchase_limit(
            candidate=candidate,
            input_=input_,
            values=values,
            capital_base=capital_base,
            held_by_id=held_by_id,
        ),
    )
    estimate = estimate_buy(limit, candidate.price_nok, input_.fee_schedule)
    if estimate.shares <= 0:
        if limit < candidate.price_nok:
            if limit <= 0:
                return None, "No room under concentration caps"
            return None, (
                f"One share costs {candidate.price_nok:.2f} NOK but the available amount under "
                "caps is smaller"
            )
        return None, "Not enough available cash for one whole share including fees"
    after_values = dict(values)
    after_values[candidate.instrument_id] = (
        after_values.get(candidate.instrument_id, ZERO) + estimate.gross_nok
    )
    after = _state_metrics(input_=input_, values=after_values, capital_base=capital_base)
    fee_drag = estimate.fee_drag
    fee_penalty = fee_drag * Decimal("100")
    objective_before = Decimal(before["objective"])
    objective_after = Decimal(after["objective"])
    marginal = objective_after - objective_before
    score = marginal - fee_penalty
    current_weight = _weight(values.get(candidate.instrument_id, ZERO), capital_base)
    target_weight = target_weights_by_id.get(candidate.instrument_id, ZERO)
    allocation = _allocation_from_estimate(
        candidate=candidate,
        estimate=estimate,
        kind=kind,
        current_weight=current_weight,
        target_weight=target_weight,
    )
    rules: list[RuleFired] = [
        RuleFired(
            "health_gate",
            "hard_constraint",
            f"{candidate.ticker} passed the health gate ({candidate.health_status}, "
            f"score {candidate.health_score}).",
        ),
        RuleFired(
            "whole_shares",
            "preference",
            f"Whole-share lot: {estimate.shares} × {candidate.price_nok:.2f} NOK.",
        ),
        RuleFired(
            "leftover_cash",
            "note",
            f"{estimate.leftover_nok:.2f} NOK remains uninvested after this purchase and its fee.",
        ),
    ]
    if input_.fee_schedule.is_configured:
        rules.append(
            RuleFired(
                "fee_drag",
                "hard_constraint" if fee_drag > Decimal("0.05") else "note",
                f"Fee drag is {fee_drag * 100:.2f}% of the purchase ({estimate.fee_nok:.2f} NOK).",
            )
        )
    if score <= 0:
        rules.append(
            RuleFired(
                "cost_exceeds_benefit",
                "note",
                "Objective improvement does not cover fee drag; holding cash ranks higher.",
            )
        )
    if kind == "OPEN":
        title = f"Open a position in {candidate.name}"
        summary = (
            f"Buy {estimate.shares} share{'s' if estimate.shares != 1 else ''} of "
            f"{candidate.ticker} for {estimate.gross_nok:.2f} NOK."
        )
        rules.append(
            RuleFired(
                "new_holding",
                "preference",
                "Increases the holding count toward your "
                f"{input_.constraints.min_holdings}-holding goal.",
            )
        )
    elif kind == "BUY_CORE":
        title = f"Add to core holding {candidate.name}"
        summary = f"Buy {estimate.shares} shares of {candidate.ticker} as the diversified base."
        rules.append(
            RuleFired(
                "core_holding",
                "preference",
                "Core enabled: this trade increases the diversified base before satellites.",
            )
        )
    else:
        title = f"Add to {candidate.name}"
        summary = (
            f"Buy {estimate.shares} share{'s' if estimate.shares != 1 else ''} of "
            f"{candidate.ticker} for {estimate.gross_nok:.2f} NOK."
        )
        rules.append(
            RuleFired(
                "underweight",
                "preference",
                f"Heading into the target weight: now {current_weight * 100:.1f}% vs "
                f"target {target_weight * 100:.1f}%.",
            )
        )
    if marginal > 0 and fee_drag >= 0 and score > 0:
        rules.append(
            RuleFired(
                "selection",
                "preference",
                "Best marginal objective improvement after fee drag among eligible actions.",
            )
        )

    what_change = [
        f"If {candidate.ticker}'s health fell below {input_.constraints.min_health_to_add}, "
        "it would be excluded.",
        f"If the fee schedule made drag exceed {max(Decimal('0.02'), fee_drag):.1%}, "
        "holding cash could rank higher.",
        f"If the post-trade stock weight reached the "
        f"{input_.constraints.max_stock_weight:.0%} cap, the purchase would be trimmed.",
    ]
    if kind in ("OPEN", "BUY_CORE"):
        what_change.append(
            "If another eligible holding offered a larger diversification or income improvement, "
            "it could rank above this action."
        )
    proposal = ActionProposal(
        action=kind,
        title=title,
        summary=summary,
        allocations=(allocation,),
        gross_nok=estimate.gross_nok,
        fees_nok=estimate.fee_nok,
        leftover_nok=estimate.leftover_nok,
        fee_drag=fee_drag,
        score=score.quantize(Decimal("0.0001")),
        objective_before=objective_before.quantize(Decimal("0.0001")),
        objective_after=objective_after.quantize(Decimal("0.0001")),
        score_breakdown={
            "objective_gain": str(marginal.quantize(Decimal("0.0001"))),
            "fee_drag_points": str(fee_penalty.quantize(Decimal("0.0001"))),
            "complexity_points": "0",
            "total": str(score.quantize(Decimal("0.0001"))),
            "formula": "objective(after) − objective(before) − fee drag% × 100",
        },
        before=before,
        after=after,
        rules_fired=tuple(rules),
        what_would_change=tuple(what_change),
        primary_ticker=candidate.ticker,
    )
    return proposal, None


def _hold_action(
    *, input_: AllocationInput, before: dict[str, Any], deployable: Decimal
) -> ActionProposal:
    notes = [
        RuleFired(
            "hold_cash",
            "preference",
            "No trade clears its fee drag and marginal objective gain this month.",
        )
    ]
    if not input_.fee_schedule.is_configured:
        notes.append(
            RuleFired(
                "fee_not_configured",
                "note",
                "No user fee schedule is configured; calculations assume zero fees.",
            )
        )
    return ActionProposal(
        action="HOLD_CASH",
        title="Hold cash this month",
        summary=(
            f"Keep the {deployable:.2f} NOK available. No purchase improves the objective "
            "enough to justify its friction."
        ),
        allocations=(),
        gross_nok=ZERO,
        fees_nok=ZERO,
        leftover_nok=money(deployable),
        fee_drag=ZERO,
        score=ZERO,
        objective_before=Decimal(before["objective"]),
        objective_after=Decimal(before["objective"]),
        score_breakdown={
            "objective_gain": "0",
            "fee_drag_points": "0",
            "complexity_points": "0",
            "total": "0",
            "formula": "Holding cash is the zero-improvement baseline.",
        },
        before=before,
        after=before,
        rules_fired=tuple(notes),
        what_would_change=(
            "A larger deployable amount lowers fixed-fee drag and could unlock an addition.",
            "A higher-health candidate or a fee schedule with lower drag could rank above cash.",
            "If a current holding is below its target weight, a bigger monthly contribution "
            "may be needed for one whole share.",
        ),
        primary_ticker=None,
    )


def build_monthly_plan(input_: AllocationInput) -> AllocationPlan:
    """Pure, deterministic monthly recommendation."""

    budget = max(ZERO, money(input_.budget_nok))
    cash = max(ZERO, money(input_.cash_nok))
    deployable = money(budget + cash)
    holdings_value = money(sum((h.market_value_nok for h in input_.holdings), ZERO))
    capital_base = money(holdings_value + cash + budget)
    values = {h.instrument_id: h.market_value_nok for h in input_.holdings}
    held_by_id = {h.instrument_id: h for h in input_.holdings}
    candidates_by_id = {c.instrument_id: c for c in input_.candidates}

    excluded: list[ExcludedCandidate] = []
    eligible_ids: set[int] = set()
    for candidate in input_.candidates:
        reasons = list(_eligibility_reasons(candidate, input_.constraints, input_.as_of))
        core_ticker = (input_.constraints.core_ticker or "").upper()
        if (
            candidate.is_etf
            and core_ticker
            and candidate.ticker.upper() == core_ticker
            and not input_.constraints.core_enabled
        ):
            reasons.append("Core holding is disabled in settings")
        if reasons:
            excluded.append(ExcludedCandidate(candidate.ticker, candidate.name, tuple(reasons)))
        else:
            eligible_ids.add(candidate.instrument_id)
    for candidate in input_.candidates:
        if candidate.health_status == HealthStatus.HEALTHY.value:
            continue
        if candidate.instrument_id not in eligible_ids and not any(
            e.ticker == candidate.ticker for e in excluded
        ):
            excluded.append(
                ExcludedCandidate(
                    candidate.ticker,
                    candidate.name,
                    ("Health status is not eligible for new money",),
                )
            )

    target_weights_by_id, target_cash = _target_weights(
        input_=input_,
        candidates_by_id=candidates_by_id,
        eligible_ids=eligible_ids,
        held_by_id=held_by_id,
    )
    before = _state_metrics(input_=input_, values=values, capital_base=capital_base)

    actions: list[ActionProposal] = [
        _hold_action(input_=input_, before=before, deployable=deployable)
    ]
    failures: list[str] = []

    for candidate in sorted(input_.candidates, key=lambda c: c.ticker):
        if candidate.instrument_id not in eligible_ids:
            continue
        if (
            candidate.is_etf
            and candidate.ticker.upper() == (input_.constraints.core_ticker or "").upper()
        ):
            if not input_.constraints.core_enabled:
                continue
            kind = "BUY_CORE"
        elif candidate.instrument_id in held_by_id:
            current_w = _weight(held_by_id[candidate.instrument_id].market_value_nok, capital_base)
            target_w = target_weights_by_id.get(candidate.instrument_id, ZERO)
            if current_w >= target_w - MAX_CAP_EPSILON:
                continue
            kind = "ADD"
        else:
            kind = "OPEN"

        proposal, failure = _make_single_action(
            input_=input_,
            candidate=candidate,
            available=deployable,
            values=values,
            before=before,
            capital_base=capital_base,
            target_weights_by_id=target_weights_by_id,
            held_by_id=held_by_id,
            kind=kind,
        )
        if proposal is not None:
            actions.append(proposal)
        elif failure:
            failures.append(f"{candidate.ticker}: {failure}")
            excluded.append(ExcludedCandidate(candidate.ticker, candidate.name, (failure,)))

    # Splitting: only the two best single-trade candidates, and only when friction is low.
    singles = sorted(
        [a for a in actions if a.action in ("ADD", "OPEN", "BUY_CORE")],
        key=lambda a: a.score,
        reverse=True,
    )
    if input_.constraints.allow_split and len(singles) >= 2:
        first, second = singles[0], singles[1]
        cand_a = candidates_by_id.get(first.allocations[0].instrument_id)
        cand_b = candidates_by_id.get(second.allocations[0].instrument_id)
        if (
            cand_a
            and cand_b
            and cand_a.instrument_id != cand_b.instrument_id
            and first.allocations[0].ticker != second.allocations[0].ticker
        ):
            half = money(deployable / Decimal("2"))
            if half >= input_.constraints.split_min_leg_nok:
                proposal_a, failure_a = _make_single_action(
                    input_=input_,
                    candidate=cand_a,
                    available=half,
                    values=values,
                    before=before,
                    capital_base=capital_base,
                    target_weights_by_id=target_weights_by_id,
                    held_by_id=held_by_id,
                    kind=first.action,
                )
                values_after_a = dict(values)
                if proposal_a:
                    alloc_a = proposal_a.allocations[0]
                    values_after_a[alloc_a.instrument_id] = (
                        values_after_a.get(alloc_a.instrument_id, ZERO) + alloc_a.gross_nok
                    )
                proposal_b, failure_b = (
                    _make_single_action(
                        input_=input_,
                        candidate=cand_b,
                        available=half,
                        values=values_after_a,
                        before=before,
                        capital_base=capital_base,
                        target_weights_by_id=target_weights_by_id,
                        held_by_id=held_by_id,
                        kind=second.action,
                    )
                    if proposal_a
                    else (None, "first leg failed")
                )
                if proposal_a and proposal_b:
                    combined_gross = proposal_a.gross_nok + proposal_b.gross_nok
                    combined_fees = proposal_a.fees_nok + proposal_b.fees_nok
                    combined_total = combined_gross + combined_fees
                    combined_drag = percent(combined_fees, combined_gross)
                    if (
                        combined_total <= deployable
                        and combined_drag <= input_.constraints.split_max_fee_drag
                    ):
                        values_after = dict(values)
                        for alloc in proposal_a.allocations + proposal_b.allocations:
                            values_after[alloc.instrument_id] = (
                                values_after.get(alloc.instrument_id, ZERO) + alloc.gross_nok
                            )
                        after = _state_metrics(
                            input_=input_, values=values_after, capital_base=capital_base
                        )
                        marginal = Decimal(after["objective"]) - Decimal(before["objective"])
                        complexity = Decimal("0.15")
                        score = marginal - combined_drag * Decimal("100") - complexity
                        split_action = ActionProposal(
                            action="SPLIT",
                            title="Split between two holdings",
                            summary=(
                                f"Split the month across {proposal_a.allocations[0].ticker} "
                                f"and {proposal_b.allocations[0].ticker}."
                            ),
                            allocations=proposal_a.allocations + proposal_b.allocations,
                            gross_nok=combined_gross,
                            fees_nok=combined_fees,
                            leftover_nok=money(deployable - combined_total),
                            fee_drag=combined_drag,
                            score=score.quantize(Decimal("0.0001")),
                            objective_before=Decimal(before["objective"]),
                            objective_after=Decimal(after["objective"]),
                            score_breakdown={
                                "objective_gain": str(marginal.quantize(Decimal("0.0001"))),
                                "fee_drag_points": str(
                                    (combined_drag * Decimal("100")).quantize(Decimal("0.0001"))
                                ),
                                "complexity_points": str(complexity),
                                "total": str(score.quantize(Decimal("0.0001"))),
                                "formula": (
                                    "objective(after) − objective(before) − fee drag% × 100 "
                                    "− 0.15 split complexity"
                                ),
                            },
                            before=before,
                            after=after,
                            rules_fired=(
                                RuleFired(
                                    "split_generated",
                                    "preference",
                                    "Two-leg split considered only because both legs fit and total "
                                    f"fee drag is {combined_drag:.2%} (limit "
                                    f"{input_.constraints.split_max_fee_drag:.2%}).",
                                ),
                                RuleFired(
                                    "simplicity_penalty",
                                    "preference",
                                    "A 0.15-point complexity penalty favours simpler single "
                                    "trades.",
                                ),
                            ),
                            what_would_change=(
                                "Higher fee drag would make splitting wasteful.",
                                "A simpler single purchase wins if it improves the objective "
                                "almost as much.",
                            ),
                        )
                        actions.append(split_action)
                else:
                    failures.append(
                        "Split skipped: " + "; ".join(filter(None, [failure_a, failure_b]))
                    )

    actions_sorted = sorted(
        actions,
        key=lambda a: (a.score, a.action != "HOLD_CASH"),
        reverse=True,
    )
    recommended = actions_sorted[0]
    if recommended.score <= 0:
        recommended = next(a for a in actions if a.action == "HOLD_CASH")
    alternatives = tuple(a for a in actions_sorted if a is not recommended)[:5]
    notes: list[str] = []
    if not input_.fee_schedule.entered_by_user:
        notes.append(
            "No fee schedule has been entered. Fee drag is shown as zero; set your broker "
            "schedule in Settings for a complete comparison."
        )
    if failures:
        notes.append("Some candidates could not be funded: " + "; ".join(failures[:5]))
    if excluded:
        notes.append(f"{len(excluded)} holding(s) were excluded by a rule; see the details.")
    if target_cash > 0:
        notes.append(f"The capped target keeps {target_cash:.1%} of the target portfolio in cash.")

    return AllocationPlan(
        as_of=input_.as_of,
        budget_nok=budget,
        cash_nok=cash,
        deployable_nok=deployable,
        recommended=recommended,
        alternatives=alternatives,
        target_weights={
            candidates_by_id[instrument_id].ticker: target_weight
            for instrument_id, target_weight in target_weights_by_id.items()
            if instrument_id in candidates_by_id
        },
        target_cash_weight=target_cash,
        excluded=tuple(excluded),
        fee_schedule_configured=input_.fee_schedule.is_configured,
        notes=tuple(notes),
        candidate_count=len(input_.candidates),
    )


__all__ = [
    "Allocation",
    "AllocationConstraints",
    "AllocationInput",
    "AllocationPlan",
    "Candidate",
    "HoldingSnapshot",
    "build_monthly_plan",
]
