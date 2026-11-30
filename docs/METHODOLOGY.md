# Methodology

All outputs are deterministic given their inputs, except the explicitly seeded Monte Carlo
sample. Financial amounts use `decimal.Decimal`; rates are decimal fractions in code.

## Portfolio reconstruction

Transactions are sorted by date then ID and replayed. Cash is derived from deposits,
withdrawals, buys/sells, fees, FX and net dividends. Cost basis uses moving average cost in
NOK, including buy fees. Sells realise P/L against the average cost of the shares actually
sold; an oversell is capped at the held quantity and its proceeds are reduced accordingly.
Splits add shares without changing total cost. Positions and snapshots are rebuilt from the
ledger rather than edited directly.

## Returns

- **XIRR** — annualised money-weighted return from dated external cash flows (Newton with a
  bisection fallback; `None` without both signs).
- **TWR** — chained period returns, excluding contributions at period start.
- **Yield** — trailing recorded dividends / current market value.
- **Yield on cost** — projected income / current cost basis.
- Tax, benchmark and display values are shown separately and never folded silently into
  these numbers.

## Dividend health

Nine weighted components: FCF payout (18), earnings payout (10), dividend growth (14), cut
history (14), leverage (12), interest coverage (8), stability (10), yield sanity (8) and
valuation (6). Sector-specific leverage tolerances apply (e.g. utilities vs financials).
Variable/special payers are assessed on cash coverage, resilience and income variability
rather than consecutive-increase streaks. Missing components reduce confidence; insufficient
data yields no score. Red flags and insufficient-data names are excluded from new funding.
The score is an explainable heuristic, not a credit rating or prediction.

## Monthly allocation engine

Inputs: as-of date, budget, investable cash, current holdings, candidate universe, hard
constraints and the user-entered fee schedule. Deployable = budget + cash. Whole-share
purchases only.

Candidate actions: add/open a name, split across two names, optional core overweight, or
hold cash. Hard checks reject post-trade breach of max single-stock, max sector or max
foreign-currency weights; red flags/insufficient data and stale prices are rejected. Cash
has score 0.

Objective = 35% diversification + 25% quality + 25% income + 15% constraint headroom.
Score = objective(after) − objective(before) − fee-drag points − split-complexity penalty.
The engine returns the best action and ranked alternatives, every rule that fired, exclusions
with reasons, fee drag, before/after metrics, and “what would change it”. Target weights are
informational; sizing follows hard caps and the deployable amount.

## Tax estimates

`Skatteetaten` parameters are configurable per year and dated in Settings. The shipped 2026
defaults use a general rate of 22%, adjustment factor 1.72 and effective dividend rate
37.84%. The 2025 shielding rate is 3.6%; the 2026 shielding rate is a **provisional 3.4%**
estimate pending the official January 2027 publication and is labelled as such.

ASK is modelled as deferral: no annual dividend/gain tax, with estimated tax on withdrawal
above net contributions after shielding. Regular accounts are taxed annually on dividends
after shielding, with observed foreign withholding treated as a creditable prepayment. A
hypothetical sale estimate is shown separately. These estimates ignore wealth tax, detailed
lot matching, personal deductions, treaty complexity and several carry-forward rules. They
are informational only, not tax advice.

## Projections

Income scenarios compound the current run-rate at low/base/high dividend growth and add
contributions at the starting yield, with reinvested dividends in the `reinvested` variant.
Capital mark-to-market growth is a separate explicit assumption. A seeded bootstrap fan
chart resamples supplied historical monthly returns with replacement; P10/P50/P90 bands and
simulated goal probability are shown. Required contribution is solved by bisection on the
same projection model. All are scenarios, not forecasts; dividends can be cut.

## Outcome scorecard

For each stored plan, take its allocated shares and recorded purchase cost. At 3, 6 and 12
months after the plan date, value the basket at the latest local price on/before the target,
add gross recorded dividends, and express the result as a return. Compare with cash (0%) and
the configured benchmark (price plus recorded dividends). Fees are included in the simulated
purchase cost; no reinvestment or tax is modelled. Windows not elapsed are pending, and
missing prices are insufficient data — never estimated. Outcome cells describe a hypothetical
plan, not the user's actual trades.

## Time travel

A requested date is reconstructed from transactions with trade dates on/before it, using the
latest local price and FX on/before each relevant date. The nearest stored snapshot is shown
for audit. This is not a broker statement; missing prices or stale data are disclosed.
