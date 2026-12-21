# IntelliDiary

IntelliDiary is a personal diary with semantic search and a question-and-answer interface. Write one-time or recurring entries, search for past notes by meaning, or open **Ask Your Diary** to get an answer based on relevant entries from your account.

The app uses FastAPI, PostgreSQL with pgvector, all-MiniLM-L6-v2 for local embeddings, ms-marco-MiniLM-L6-v2 for local search reranking, and Groq for answer generation. When you ask a question, the app sends the question and relevant diary text to Groq.

## Run locally

You’ll need Python 3.11 or newer, Docker with Docker Compose, and a Groq API key. If you already have PostgreSQL with pgvector, you can use it instead of Docker by setting `DATABASE_URL` for your database.

1. Clone the repository, open a terminal in the project directory, and install the Python dependencies.

   ```sh
   python3 -m venv .venv
   source .venv/bin/activate
   python -m pip install -r requirements.txt
   ```

   On Windows PowerShell, activate the environment with `.\.venv\Scripts\Activate.ps1`.

2. Copy the example environment file.

   ```sh
   cp .env.example .env
   ```

   On Windows PowerShell, use `Copy-Item .env.example .env`. In `.env`, set `GROQ_API_KEY` and choose a private value for `INTELLIDIARY_AUTH_SECRET`. The example `DATABASE_URL` is for the bundled local PostgreSQL instance. `GROQ_MODEL` is optional and defaults to `openai/gpt-oss-20b`.

3. Provision both retrieval models with an internet connection.

   ```sh
   python -m backend.provision_models
   ```

4. Start PostgreSQL, then run the app.

   ```sh
   docker compose up -d postgres
   python -m uvicorn backend.app:app --reload
   ```

   The app initializes its schema and loads both retrieval models during startup. It requires the model files to be present in the local cache.

5. Open [IntelliDiary](http://127.0.0.1:8000/), create an account, and add a diary entry. Use **Entries** to search or **Ask Your Diary** to ask a question. The [Swagger API docs](http://127.0.0.1:8000/docs) are also available.

## Retrieval model cache

Set these environment variables in `.env` or in the application process environment.

- `HF_HOME` specifies the persistent Hugging Face directory. The default is typically `~/.cache/huggingface`, with models stored under its `hub` subdirectory. Use an absolute path on persistent storage and the same directory for provisioning, the app, backfills, and evaluation. Leave separate cache overrides such as `HF_HUB_CACHE` and `SENTENCE_TRANSFORMERS_HOME` unset to use this location.
- `HF_HUB_OFFLINE=1` enables offline Hugging Face mode. Runtime model loading also explicitly requires local files and enables offline mode.

To provision a custom location, configure `HF_HOME` in `.env` or run:

```sh
python -m backend.provision_models --hf-home /path/to/persistent/huggingface
```

If using the command-line option, set the same `HF_HOME` when starting the app. The provisioning script enables downloads within its own process and can be rerun to reuse existing cached files. If the cache is incomplete, application startup fails with an error identifying the model. Rerun provisioning against the same cache.

Each application worker loads one instance of each model and reuses them for requests. INFO logs report model initialization, BM25 retrieval, query embedding, semantic vector retrieval, RRF fusion and cross-encoder reranking times in milliseconds.
