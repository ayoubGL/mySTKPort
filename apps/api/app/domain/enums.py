"""Shared vocabularies. Kept free of framework and I/O imports."""

from enum import StrEnum


class AccountType(StrEnum):
    ASK = "ASK"
    REGULAR = "REGULAR"


class TransactionType(StrEnum):
    BUY = "BUY"
    SELL = "SELL"
    DIVIDEND = "DIVIDEND"
    DEPOSIT = "DEPOSIT"
    WITHDRAWAL = "WITHDRAWAL"
    FEE = "FEE"
    FX = "FX"
    SPLIT = "SPLIT"


class DividendType(StrEnum):
    REGULAR = "REGULAR"
    SPECIAL = "SPECIAL"
    VARIABLE = "VARIABLE"
    UNKNOWN = "UNKNOWN"


class DividendStatus(StrEnum):
    PAID = "PAID"
    EXPECTED = "EXPECTED"
    ESTIMATED = "ESTIMATED"


class DividendPolicy(StrEnum):
    REGULAR = "REGULAR"
    VARIABLE = "VARIABLE"
    SPECIAL = "SPECIAL"
    MIXED = "MIXED"
    UNKNOWN = "UNKNOWN"


class HealthStatus(StrEnum):
    HEALTHY = "HEALTHY"
    WATCH = "WATCH"
    RED_FLAG = "RED_FLAG"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class FollowedStatus(StrEnum):
    YES = "YES"
    NO = "NO"
    PARTIAL = "PARTIAL"
    UNKNOWN = "UNKNOWN"


class ImportStatus(StrEnum):
    PREVIEWED = "PREVIEWED"
    COMMITTED = "COMMITTED"
    UNDONE = "UNDONE"
    FAILED = "FAILED"


class SnapshotKind(StrEnum):
    MONTHLY = "MONTHLY"
    EVENT = "EVENT"


class DataSource(StrEnum):
    BROKER = "BROKER"
    MANUAL = "MANUAL"
    PROVIDER = "PROVIDER"
    SYSTEM = "SYSTEM"
    DEMO = "DEMO"


class MessageRole(StrEnum):
    USER = "USER"
    ASSISTANT = "ASSISTANT"


class PlanAction(StrEnum):
    ADD = "ADD"
    OPEN = "OPEN"
    SPLIT = "SPLIT"
    HOLD_CASH = "HOLD_CASH"
    BUY_CORE = "BUY_CORE"
