# Stage 1: Build React/Vite frontend for All-in-One Koyeb mode
FROM node:20-alpine AS web-builder
WORKDIR /build/web
COPY web/package.json web/package-lock.json* ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN rm -f tsconfig.tsbuildinfo && npm run build

# Stage 2: Python Bot + FastAPI runtime
FROM python:3.11-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

COPY bot/requirements.txt /app/bot/requirements.txt
RUN pip install --no-cache-dir -r /app/bot/requirements.txt

COPY bot/ /app/bot/
COPY --from=web-builder /build/web/dist /app/web/dist

WORKDIR /app/bot
EXPOSE 8000

CMD ["python", "-m", "app.main"]
