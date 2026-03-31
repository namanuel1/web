from mcp.server.fastmcp import FastMCP

from finance.stock import (
    fetch_stock_price,
    fetch_company_info,
    fetch_financials,
    fetch_historical_prices,
    fetch_analyst_recommendations,
    fetch_compare_stocks,
    fetch_news,
)

mcp = FastMCP("Finance Researcher")


@mcp.tool()
def get_stock_price(ticker: str) -> dict:
    """Get current stock price and key trading data for a ticker symbol.

    Returns current price, open, high, low, volume, market cap, and moving averages.
    Example: get_stock_price("AAPL")
    """
    return fetch_stock_price(ticker)


@mcp.tool()
def get_company_info(ticker: str) -> dict:
    """Get detailed company profile and fundamental metrics.

    Returns company name, sector, industry, description, valuation ratios (P/E, P/B),
    margins, growth rates, dividend info, and more.
    Example: get_company_info("MSFT")
    """
    return fetch_company_info(ticker)


@mcp.tool()
def get_financials(ticker: str, statement: str = "all") -> dict:
    """Get financial statements for a company.

    Args:
        ticker: Stock ticker symbol (e.g. "AAPL")
        statement: Which statement to fetch - "income", "balance", "cashflow", or "all"

    Returns income statement, balance sheet, and/or cash flow data for recent periods.
    """
    return fetch_financials(ticker, statement)


@mcp.tool()
def get_historical_prices(ticker: str, period: str = "1mo", interval: str = "1d") -> list[dict] | dict:
    """Get historical price data for a stock.

    Args:
        ticker: Stock ticker symbol (e.g. "TSLA")
        period: Time period - 1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, ytd, max
        interval: Data interval - 1m, 5m, 15m, 30m, 1h, 1d, 5d, 1wk, 1mo

    Returns OHLCV data (Open, High, Low, Close, Volume) for each interval.
    """
    return fetch_historical_prices(ticker, period, interval)


@mcp.tool()
def get_analyst_recommendations(ticker: str) -> list[dict] | dict:
    """Get recent analyst recommendations and ratings for a stock.

    Returns up to 20 most recent analyst recommendations with firm, grade, and action.
    Example: get_analyst_recommendations("NVDA")
    """
    return fetch_analyst_recommendations(ticker)


@mcp.tool()
def compare_stocks(tickers: list[str]) -> list[dict] | dict:
    """Compare key metrics across multiple stocks side by side.

    Args:
        tickers: List of ticker symbols to compare (max 10)

    Returns price, market cap, P/E, dividend yield, beta, and margins for each stock.
    Example: compare_stocks(["AAPL", "MSFT", "GOOGL"])
    """
    return fetch_compare_stocks(tickers)


@mcp.tool()
def get_news(ticker: str) -> list[dict] | dict:
    """Get recent news articles for a stock.

    Returns up to 10 recent news articles with title, publisher, link, and summary.
    Example: get_news("AMZN")
    """
    return fetch_news(ticker)


def main():
    mcp.run()


if __name__ == "__main__":
    main()
