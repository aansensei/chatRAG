# The API, its ingest workers and the built web app in one image.
FROM python:3.11-slim

# easyocr brings in OpenCV, which needs these two system libraries.
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# The CPU build of torch keeps the image several gigabytes smaller than the default CUDA one.
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ .

# Accounts, uploads and downloaded models live in one volume.
ENV LOCAL_STORAGE_PATH=/data HF_HOME=/data/models HF_HUB_OFFLINE=0 PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8000
HEALTHCHECK --start-period=120s --interval=30s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/docs', timeout=5)"
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
