FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64 AS python
WORKDIR /search
ENV OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=2 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt
COPY index.py .

FROM python AS model
RUN pip install --no-cache-dir --only-binary=:all: onnx==1.23.2
COPY runtime/ runtime/
RUN python index.py runtime --text-only
COPY vocabulary.py .
RUN python - <<'PY'
import onnx
from pathlib import Path
from vocabulary import index_vocabulary

index_vocabulary(Path("runtime"))
Path("runtime/tokenizer.json").unlink()
model = Path("runtime/text_model_quantized.onnx")
onnx.save_model(onnx.load(model), model, save_as_external_data=True,
                location="weights.data", size_threshold=131072)
model.with_name("weights.data").chmod(0o444)
PY

FROM python
COPY --from=model /search/runtime/ runtime/
COPY serve.py container.py vocabulary.py .
RUN env -u PYTHONDONTWRITEBYTECODE python -c "import serve, container"
USER 65534:65534
EXPOSE 3261
CMD ["python", "container.py"]
