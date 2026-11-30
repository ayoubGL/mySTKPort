"""Ephemeral what-if and tax estimate routes."""

from __future__ import annotations

from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import TaxEstimateOut, WhatIfRequest, WhatIfResultOut
from app.db import get_db
from app.services.sandbox_service import SandboxProblem, run_what_if
from app.services.tax_service import build_tax_estimate

router = APIRouter(tags=["sandbox"])


@router.post("/sandbox/what-if", response_model=WhatIfResultOut)
def what_if(payload: WhatIfRequest, db: Session = Depends(get_db)) -> WhatIfResultOut:
    try:
        return run_what_if(db, payload)
    except SandboxProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/tax/estimate", response_model=TaxEstimateOut)
def tax_estimate(
    account_type: str | None = Query(default=None, pattern="^(ASK|REGULAR)$"),
    withdrawal: Decimal = Query(default=Decimal("0"), ge=0),
    db: Session = Depends(get_db),
) -> TaxEstimateOut:
    return build_tax_estimate(db, account_type=account_type, withdrawal_nok=withdrawal)
