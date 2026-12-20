FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    FRAME_ENGINE_MODE=server \
    FRAME_ENGINE_CACHE_DIR=/cache \
    FRAME_ENGINE_HOST=0.0.0.0

WORKDIR /opt/frame-engine
COPY requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt \
    && install -d -o 65532 -g 65532 -m 0700 /cache
COPY stream_engine.py .
USER 65532:65532
EXPOSE 7859
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.getenv('FRAME_ENGINE_PORT','7859')+'/health', timeout=2).close()"]
CMD ["python", "stream_engine.py"]
