import math
import pandas as pd


def safe_get(info: dict, keys: list[str]) -> dict:
    """Extract multiple keys from a dict, returning None for missing keys."""
    return {k: info.get(k) for k in keys}


def df_to_records(df: pd.DataFrame, max_rows: int | None = None) -> list[dict]:
    """Convert a DataFrame to a list of dicts with clean date/NaN handling."""
    if df is None or df.empty:
        return []

    df = df.copy()

    # Convert column names (often Timestamps) to ISO strings
    if hasattr(df.columns, 'strftime'):
        df.columns = [c.isoformat() if hasattr(c, 'isoformat') else str(c) for c in df.columns]

    if max_rows:
        df = df.iloc[:max_rows]

    records = df.reset_index().to_dict(orient='records')

    # Clean NaN and Timestamps
    cleaned = []
    for record in records:
        clean = {}
        for k, v in record.items():
            if isinstance(v, pd.Timestamp):
                clean[k] = v.isoformat()
            elif isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
                clean[k] = None
            else:
                clean[k] = v
        cleaned.append(clean)

    return cleaned


def truncate_text(text: str | None, max_len: int = 500) -> str | None:
    """Truncate long text."""
    if not text:
        return text
    if len(text) <= max_len:
        return text
    return text[:max_len] + "..."
