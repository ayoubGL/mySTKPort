"""Income scenarios, Monte Carlo bands and goal tracking."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import (
    FanChartOut,
    FanRequest,
    GoalCreate,
    GoalOut,
    GoalProjectionOut,
    GoalUpdate,
    IncomeProjectionOut,
    IncomeProjectionRequest,
)
from app.db import get_db
from app.services.projection_service import (
    ProjectionProblem,
    build_fan,
    build_goal_projection,
    build_income_projection,
    create_goal,
    delete_goal,
    list_goals,
    update_goal,
)

router = APIRouter(tags=["projections"])


@router.get("/goals", response_model=list[GoalOut])
def goals(db: Session = Depends(get_db)) -> list[GoalOut]:
    return list_goals(db)


@router.post("/goals", response_model=GoalOut)
def add_goal(payload: GoalCreate, db: Session = Depends(get_db)) -> GoalOut:
    return create_goal(db, payload)


@router.patch("/goals/{goal_id}", response_model=GoalOut)
def edit_goal(goal_id: int, payload: GoalUpdate, db: Session = Depends(get_db)) -> GoalOut:
    try:
        return update_goal(db, goal_id, payload)
    except ProjectionProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.delete("/goals/{goal_id}")
def remove_goal(goal_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    try:
        return delete_goal(db, goal_id)
    except ProjectionProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/projections/income", response_model=IncomeProjectionOut)
def income(payload: IncomeProjectionRequest, db: Session = Depends(get_db)) -> IncomeProjectionOut:
    try:
        return build_income_projection(db, payload)
    except ProjectionProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/projections/fan", response_model=FanChartOut)
def fan(payload: FanRequest, db: Session = Depends(get_db)) -> FanChartOut:
    try:
        return build_fan(db, payload)
    except ProjectionProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/projections/goal", response_model=GoalProjectionOut)
def goal_projection(
    goal_id: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
) -> GoalProjectionOut:
    try:
        return build_goal_projection(db, goal_id)
    except ProjectionProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
