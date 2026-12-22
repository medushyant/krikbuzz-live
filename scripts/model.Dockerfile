FROM python:3.12-slim
WORKDIR /app
COPY scripts/requirements.txt ./
RUN pip install --no-cache-dir torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu && pip install --no-cache-dir -r requirements.txt
RUN useradd -m runner && mkdir /cache && chown runner:runner /cache
USER runner
ENV HF_HOME=/cache MODEL_BIND=0.0.0.0
COPY scripts/local_model.py ./
HEALTHCHECK --interval=10s --start-period=180s --timeout=4s CMD python -c "import socket; socket.create_connection(('127.0.0.1',8851), 3).close()"
CMD ["python","local_model.py"]
