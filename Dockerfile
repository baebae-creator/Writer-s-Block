FROM python:3.12-slim
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir .
ENV BOOK_MCP_HOME=/data PORT=8000
VOLUME ["/data"]
EXPOSE 8000
CMD ["book-publisher-mcp", "--http"]
