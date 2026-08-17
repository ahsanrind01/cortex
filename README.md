# Cortex — Production RAG Knowledge Chatbot & Engine

> **Point Cortex at any knowledge source (PDFs, Documentation URLs, or GitHub Repositories) and it becomes a conversational assistant grounded strictly in that content, citing exact source chunks, line ranges, and deep links.**

---

## 🌟 What's New in Cortex 2.0

1. **Multi-Source / Incremental Projects**: Ingest multiple heterogeneous sources (e.g. a GitHub repo + internal policy PDFs + documentation URLs) into a single knowledge base over time. Remove individual sources without re-ingesting the whole project.
2. **Structured Citations with Deep Links**:
   - **GitHub Chunks**: Exact line ranges (`#L14-L45`) linking directly back to the GitHub repository file.
   - **Web URLs**: Clean section headings extracted from the DOM displayed alongside matched snippets.
3. **Scheduled Re-Sync for Live Sources**: Differential ingestion for live URLs and GitHub repos. Compares content hashes and only re-embeds changed chunks rather than re-indexing everything. Background worker periodically checks and re-syncs live sources.
4. **Agentic Retrieval & Query-Time Tools**: The chat model can dynamically invoke a `refineSearch` tool mid-answer (capped at 2 extra rounds) if initial context is incomplete, and displays search refinement steps to the user.
5. **Multi-Turn Conversation Memory**: Full conversation history persisted per project. Condenses the last 6 turns into a standalone search query using a fast Groq model before retrieval.
6. **Hybrid Retrieval with RRF Reranking**: Combines dense vector cosine similarity (`pgvector` HNSW) with PostgreSQL full-text search (`tsvector` + GIN) fused via Reciprocal Rank Fusion (RRF).
7. **Retrieval Confidence Signal**: Real-time confidence badge (🟢 High / 🟡 Medium / 🔴 Low) computed from retrieval cosine similarity scores.
8. **Ingestion Deduplication**: SHA-256 content hashing with `ON CONFLICT` upsert preventing duplicate chunks across re-ingestions.
9. **Code-Aware Chunking**: Specialized AST-like line splitting for TypeScript, Python, Go, Rust, Java, and C++ on function/class boundaries.
10. **Export & Shareable Answers**: Download full conversations as Markdown files with complete citations, and one-click "Copy with Citations" action.
11. **Automated RAG Evaluation Harness**: Built-in CLI evaluation framework (`npm run eval`) testing Top-K Recall, Keyword Grounding, and Query Latency.
12. **Multi-User Support**: User registration and secure API keys (`ctx_...`) scoping projects to `user_id` with seamless demo key fallback for local development.

---

## 📸 Demo & Interface

```
+---------------------------------------------------------------------------------------------------------+
|  CORTEX [RAG]          |  NexusTrade Architecture (2 sources, 4 chunks)            [Grounded Streaming] |
|  [+ New Knowledge]     |  [+ Add Source]  [Export MD]  [History]                                        |
|                        +--------------------------------------------------------------------------------+
|  KNOWLEDGE BASES (3)   |                                                                                |
|  * NexusTrade Engine   |  👤 User: What Kafka topics are used for orders and what language is used?     |
|    - Spec.md           |                                                                                |
|    - github.com/api    |  🤖 Cortex Assistant: [🟢 High Confidence]                                      |
|  * Forex Academy       |  The NexusTrade matching engine is written in **Go** and processes FIFO orders |
|  * Legal & Compliance  |  using ring-buffers. It subscribes to the **orders.inbound** Kafka topic.       |
|                        |                                                                                |
|  [Key: ctx_89fa...]    |  [QUOTE] Grounded Citations (2)                                                 |
|  [pgvector + RRF]      |  1. [github.com/nexustrade/engine/src/main.go (L24-L68)] (94% match)           |
|                        |     "Orders are dequeued from Kafka topic orders.inbound via ring-buffer..."     |
|                        |  2. [NexusTrade_Architecture_and_Spec.md] — Section: Core Architecture         |
|                        |     "Engine components are implemented in Go with sub-millisecond p99 latency." |
|                        |                                                                                |
|                        |  [Copy with Citations]                                                         |
|                        |                                                                                |
|                        |  [Ask a question about NexusTrade...]                                   [Send] |
+---------------------------------------------------------------------------------------------------------+
```

---

## 🏗️ System Architecture

```
┌───────────────────────────────────────────────────────────────────────────┐
│                           Multi-Source Ingestion                          │
│   [PDF / Plaintext / MD]      [Webpage URL]        [GitHub Repository]    │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │ IngestionSource.extract()
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                          Code-Aware Chunking & Hash                       │
│   - AST-like boundary splitting (TS/JS, Python, Go, Rust, Java, C++)      │
│   - Paragraph / section markdown parsing with heading extraction          │
│   - SHA-256 content hashing for idempotent deduplication                  │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                       Local Embeddings (Zero Cost)                        │
│   - Xenova/all-MiniLM-L6-v2 running in-process via ONNX runtime           │
│   - 384-dimensional normalized vector representations                     │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                       PostgreSQL + pgvector Engine                        │
│   - HNSW Cosine Index (<=>) for dense vector search                       │
│   - GIN Index (search_tsv) for lexical full-text search                   │
│   - Reciprocal Rank Fusion (RRF) for hybrid reranking                     │
│   - Strict project_id & user_id isolation                                 │
└─────────────────────────────────────┬─────────────────────────────────────┘
                                      │
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                      Agentic LLM Generation (Groq)                        │
│   - Query condensation over multi-turn conversation memory                │
│   - Vercel AI SDK Tool Calling: refineSearch for multi-step retrieval     │
│   - Server-Sent Events (SSE) token streaming + structured citations       │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## ⚡ Quick Start

### 1. Prerequisites
- **Node.js**: `>= 20.0.0`
- **Docker**: For running PostgreSQL + pgvector
- **Groq API Key**: Get a free API key at [console.groq.com](https://console.groq.com)

### 2. Setup Environment
```bash
# Clone the repository
git clone https://github.com/your-username/cortex.git
cd cortex

# Copy environment template
cp .env.example .env
```

Edit `.env` and add your Groq API key:
```env
PORT=3001
DATABASE_URL=postgres://postgres:postgrespassword@localhost:5434/cortex
GROQ_API_KEY=gsk_your_groq_api_key
```

### 3. Start Database & Install Dependencies
```bash
# Start PostgreSQL 16 with pgvector container on port 5434
npm run db:up

# Install root, server, and client dependencies
npm install
npm install --prefix server
npm install --prefix client
```

### 4. Run Development Servers
```bash
npm run dev
```
- **Web App UI**: `http://localhost:5173`
- **Backend API**: `http://localhost:3001`

---

## 🧪 Testing & Evaluation Benchmark

### 1. Automated Test Suite (35 Tests)
Runs unit and integration tests for chunking, vector isolation, hybrid search, dedup, memory, and multi-user auth:
```bash
npm test
```

### 2. RAG Evaluation Harness (`npm run eval`)
Cortex includes an automated retrieval & grounding benchmark comparing queries against golden datasets:

```bash
cd server && npm run eval
```

**Benchmark Output Sample:**
```
🧠 ========================================================
       CORTEX RAG EVALUATION & BENCHMARK HARNESS           
========================================================

✅ PostgreSQL + pgvector database initialized successfully.
🚀 Executing 6 evaluation queries across 2 test suites...

----------------------------------------------------------------------------------------------------------------------
ID        Recall@5    KW Match    Confidence    Latency     Top Retrieved Source
----------------------------------------------------------------------------------------------------------------------
forex-01  ✅ PASS      50%         MEDIUM        824ms       Forex_Academy_Curriculum_and_Policies.txt
forex-02  ✅ PASS      67%         LOW           890ms       Forex_Academy_Curriculum_and_Policies.txt
forex-03  ✅ PASS      100%        MEDIUM        844ms       Forex_Academy_Curriculum_and_Policies.txt
nexus-01  ✅ PASS      50%         LOW           707ms       NexusTrade_Architecture_and_Spec.md
nexus-02  ✅ PASS      50%         LOW           987ms       NexusTrade_Architecture_and_Spec.md
nexus-03  ✅ PASS      100%        MEDIUM        889ms       NexusTrade_Architecture_and_Spec.md
----------------------------------------------------------------------------------------------------------------------

📊 =================== BENCHMARK SUMMARY ===================
   🎯 Top-K Source Recall:     100.0% (6/6)
   📝 Keyword Grounding Score: 69.4%
   ⚡ Average Query Latency:   857 ms
============================================================

✅ Evaluation Benchmark Passed Successfully!
```

---

## 📡 REST API Reference

### Knowledge Bases & Sources
- `GET /api/projects`: List all knowledge bases.
- `POST /api/projects`: Create a new knowledge base with initial source.
- `GET /api/projects/:id`: Get knowledge base details.
- `DELETE /api/projects/:id`: Delete knowledge base and all chunks.
- `GET /api/projects/:id/sources`: List all ingested sources for a project.
- `POST /api/projects/:id/sources`: Add a new source (file, url, github) to an existing project.
- `DELETE /api/projects/:id/sources/:sourceId`: Remove a single source and its chunks.
- `POST /api/projects/:id/sources/:sourceId/sync`: Trigger differential re-sync for a live source.

### Conversational Chat & Streaming
- `POST /api/projects/:id/chat`: Grounded JSON chat response.
- `POST /api/projects/:id/chat/stream` (or `?stream=true`): Server-Sent Events (SSE) streaming with `sources`, `confidence`, `delta`, and `done` events.

### Conversations & Export
- `GET /api/projects/:id/conversations`: List conversations.
- `POST /api/projects/:id/conversations`: Create conversation.
- `GET /api/projects/:id/conversations/:convId/messages`: Get message history.
- `GET /api/projects/:id/conversations/:convId/export`: Export conversation as Markdown file.

### Multi-User Authentication
- `POST /api/auth/register`: Register user and get secure API key (`ctx_...`).
- `GET /api/auth/me`: Get current authenticated user profile.
