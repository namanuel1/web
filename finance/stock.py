import yfinance as yf
import pandas as pd

from .formatting import safe_get, df_to_records, truncate_text


def fetch_stock_price(ticker: str) -> dict:
    """Get current stock price and key trading data."""
    try:
        t = yf.Ticker(ticker)
        info = t.info
        if not info or info.get("trailingPegRatio") is None and info.get("currentPrice") is None:
            # Try fast_info as fallback
            pass

        result = safe_get(info, [
            "shortName", "symbol", "currency",
            "currentPrice", "previousClose", "open",
            "dayHigh", "dayLow", "volume",
            "marketCap", "fiftyTwoWeekHigh", "fiftyTwoWeekLow",
            "fiftyDayAverage", "twoHundredDayAverage",
        ])

        if result.get("currentPrice") is None:
            # Use fast_info fallback
            fi = t.fast_info
            result["currentPrice"] = getattr(fi, "last_price", None)
            result["previousClose"] = getattr(fi, "previous_close", None)
            result["marketCap"] = getattr(fi, "market_cap", None)

        if result.get("currentPrice") is None:
            return {"error": f"Could not find data for ticker '{ticker}'. Check the symbol."}

        return result
    except Exception as e:
        return {"error": f"Error fetching price for '{ticker}': {str(e)}"}


def fetch_company_info(ticker: str) -> dict:
    """Get company profile and fundamentals."""
    try:
        t = yf.Ticker(ticker)
        info = t.info

        result = safe_get(info, [
            "longName", "shortName", "symbol",
            "sector", "industry", "country", "city", "state",
            "website", "fullTimeEmployees",
            "longBusinessSummary",
            "marketCap", "enterpriseValue",
            "trailingPE", "forwardPE", "pegRatio",
            "priceToBook", "priceToSalesTrailing12Months",
            "dividendYield", "dividendRate",
            "beta", "trailingEps", "forwardEps",
            "returnOnEquity", "returnOnAssets",
            "revenueGrowth", "earningsGrowth",
            "profitMargins", "operatingMargins", "grossMargins",
        ])

        # Truncate long summary
        if result.get("longBusinessSummary"):
            result["longBusinessSummary"] = truncate_text(result["longBusinessSummary"], 1000)

        if not result.get("longName") and not result.get("shortName"):
            return {"error": f"Could not find company info for ticker '{ticker}'."}

        return result
    except Exception as e:
        return {"error": f"Error fetching info for '{ticker}': {str(e)}"}


def fetch_financials(ticker: str, statement: str = "all") -> dict:
    """Get financial statements (income, balance, cashflow)."""
    try:
        t = yf.Ticker(ticker)
        result = {}

        if statement in ("all", "income"):
            df = t.income_stmt
            result["income_statement"] = df_to_records(df)

        if statement in ("all", "balance"):
            df = t.balance_sheet
            result["balance_sheet"] = df_to_records(df)

        if statement in ("all", "cashflow"):
            df = t.cashflow
            result["cash_flow"] = df_to_records(df)

        if not any(result.values()):
            return {"error": f"No financial data found for '{ticker}'."}

        return result
    except Exception as e:
        return {"error": f"Error fetching financials for '{ticker}': {str(e)}"}


def fetch_historical_prices(ticker: str, period: str = "1mo", interval: str = "1d") -> list[dict] | dict:
    """Get historical price data."""
    valid_periods = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"]
    valid_intervals = ["1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h", "1d", "5d", "1wk", "1mo", "3mo"]

    if period not in valid_periods:
        return {"error": f"Invalid period '{period}'. Valid: {valid_periods}"}
    if interval not in valid_intervals:
        return {"error": f"Invalid interval '{interval}'. Valid: {valid_intervals}"}

    try:
        t = yf.Ticker(ticker)
        df = t.history(period=period, interval=interval)
        if df.empty:
            return {"error": f"No historical data for '{ticker}'."}
        return df_to_records(df)
    except Exception as e:
        return {"error": f"Error fetching history for '{ticker}': {str(e)}"}


def fetch_analyst_recommendations(ticker: str) -> list[dict] | dict:
    """Get analyst recommendations."""
    try:
        t = yf.Ticker(ticker)
        recs = t.recommendations
        if recs is None or (isinstance(recs, pd.DataFrame) and recs.empty):
            return {"error": f"No analyst recommendations found for '{ticker}'."}
        return df_to_records(recs, max_rows=20)
    except Exception as e:
        return {"error": f"Error fetching recommendations for '{ticker}': {str(e)}"}


def fetch_compare_stocks(tickers: list[str]) -> list[dict] | dict:
    """Compare key metrics for multiple stocks."""
    if len(tickers) > 10:
        return {"error": "Maximum 10 tickers for comparison."}

    results = []
    for ticker in tickers:
        data = fetch_stock_price(ticker)
        if "error" not in data:
            # Add some extra fundamentals
            try:
                info = yf.Ticker(ticker).info
                data["trailingPE"] = info.get("trailingPE")
                data["forwardPE"] = info.get("forwardPE")
                data["dividendYield"] = info.get("dividendYield")
                data["beta"] = info.get("beta")
                data["profitMargins"] = info.get("profitMargins")
            except Exception:
                pass
        results.append(data)

    return results


def fetch_news(ticker: str) -> list[dict] | dict:
    """Get recent news for a ticker."""
    try:
        t = yf.Ticker(ticker)
        news = t.news
        if not news:
            return {"error": f"No news found for '{ticker}'."}

        items = []
        for article in news[:10]:
            content = article.get("content", {})
            items.append({
                "title": content.get("title"),
                "publisher": content.get("provider", {}).get("displayName") if content.get("provider") else None,
                "link": content.get("canonicalUrl", {}).get("url") if content.get("canonicalUrl") else None,
                "publishDate": content.get("pubDate"),
                "summary": truncate_text(content.get("summary"), 300),
            })

        return items
    except Exception as e:
        return {"error": f"Error fetching news for '{ticker}': {str(e)}"}
