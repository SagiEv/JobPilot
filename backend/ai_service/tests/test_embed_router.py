"""
Embedding Router Tests.
Tests the /embed endpoint with mocked sentence-transformers model.
"""
import pytest
import numpy as np
from unittest.mock import patch, MagicMock


class TestEmbedEndpoint:
    @patch("embed_router.model")
    def test_returns_vector(self, mock_model):
        """POST /embed with valid text → returns embedding vector."""
        fake_vector = np.array([0.1, 0.2, 0.3, 0.4, 0.5], dtype=np.float32)
        mock_model.encode.return_value = fake_vector

        with patch("router.rate_limiter.redis.Redis"):
            from fastapi.testclient import TestClient
            from main import app
            client = TestClient(app)

            response = client.post("/embed", json={"text": "Hello world"})

        assert response.status_code == 200
        data = response.json()
        assert "embedding" in data
        assert isinstance(data["embedding"], list)
        assert len(data["embedding"]) == 5
        assert abs(data["embedding"][0] - 0.1) < 0.01

    def test_model_not_loaded_returns_500(self):
        """When embedding model is None → 500."""
        with patch("embed_router.model", None):
            with patch("router.rate_limiter.redis.Redis"):
                from fastapi.testclient import TestClient
                from main import app
                client = TestClient(app)

                response = client.post("/embed", json={"text": "Hello"})

        assert response.status_code == 500
        assert "not loaded" in response.json()["detail"].lower()

    def test_onnx_embedder_uses_fastembed_with_single_thread(self, monkeypatch):
        """_LazyOnnxEmbedder lazily instantiates fastembed.TextEmbedding with threads=1."""
        import sys
        import types
        from embed_router import _LazyOnnxEmbedder, DEFAULT_EMBED_MODEL

        monkeypatch.setenv("ENABLE_LOCAL_EMBEDDINGS", "true")
        monkeypatch.setenv("EMBED_THREADS", "1")

        init_calls = []

        class FakeTextEmbedding:
            def __init__(self, model_name, threads=None):
                init_calls.append((model_name, threads))

            def embed(self, texts):
                assert texts == ["Node.js backend developer"]
                yield np.array([0.25, 0.75], dtype=np.float32)

        fake_mod = types.SimpleNamespace(TextEmbedding=FakeTextEmbedding)
        monkeypatch.setitem(sys.modules, "fastembed", fake_mod)

        embedder = _LazyOnnxEmbedder(DEFAULT_EMBED_MODEL)
        vec = embedder.encode("Node.js backend developer")

        assert init_calls == [(DEFAULT_EMBED_MODEL, 1)]
        assert vec.tolist() == [0.25, 0.75]

    def test_embeddings_disabled_env_returns_503(self, monkeypatch):
        """ENABLE_LOCAL_EMBEDDINGS=false returns 503 without loading ONNX model."""
        from embed_router import _LazyOnnxEmbedder, DEFAULT_EMBED_MODEL

        monkeypatch.setenv("ENABLE_LOCAL_EMBEDDINGS", "false")
        embedder = _LazyOnnxEmbedder(DEFAULT_EMBED_MODEL)

        with patch("embed_router.model", embedder):
            with patch("router.rate_limiter.redis.Redis"):
                from fastapi.testclient import TestClient
                from main import app
                client = TestClient(app)
                response = client.post("/embed", json={"text": "Hello"})

        assert response.status_code == 503
