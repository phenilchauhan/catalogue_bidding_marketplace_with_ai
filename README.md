# Catalogue + Bidding Marketplace with AI

React (Vite) frontend + Express/Node backend + MySQL. Real-time bids via Socket.IO. AI features behind a swappable provider interface.

## Stack

- Frontend: React 18 + TypeScript + Vite + Tailwind + React Router + TanStack Query
- Backend: Express + TypeScript + mysql2 + Socket.IO + JWT (httpOnly cookie)
- DB: MySQL 8 (WAMP/XAMPP/Docker compatible)
- AI: provider interface (`heuristic` default, `openai`/`ollama` via config)

## Prerequisites

- Node.js >= 20
- MySQL 8 running locally (root password empty, or set in `.env`)

## Setup

```bash
# 1. install
npm install

# 2. backend env
cp backend/.env.example backend/.env
# edit backend/.env if your MySQL credentials differ (DB_HOST, DB_USER, DB_PASSWORD)

# 3. create database + tables + seed
npm run db:setup

# 4. run
npm run dev
```

Frontend: http://localhost:5173 — API: http://localhost:4000

## Test users

- admin@example.com / password123 (Admin/Seller)
- buyer1@example.com / password123 (Buyer)
- buyer2@example.com / password123 (Buyer)

Seed creates 30 products across 5 categories and several auctions, some ending within 10 minutes.

## Tests

```bash
npm test          # backend vitest (bidding rules)
npm run typecheck # tsc both workspaces
```

## Concurrent bids

Bids are placed inside a transaction with `SELECT ... FOR UPDATE` on the product row, so only one bidder proceeds at a time. The bid amount must be >= current + min increment. A `UNIQUE (product_id, amount_cents)` index prevents duplicate amounts even if application code races. Anti-sniping extends `ends_at` by 2 minutes when a bid lands in the last 2 minutes.

Bidding closes automatically once an auction ends_at time passes (enforced on every bid attempt); the listing stays visible for payment until the admin closes it.

## AI features

1. Natural-language search (`/api/ai/nl-search`) — parses price bounds/category hints and ranks by embedding similarity (hashed embeddings offline; OpenAI/Ollama when configured).
2. Similar items (`/api/ai/similar/:id`) — cosine similarity on product embeddings.
3. Price/bid guidance (`/api/ai/price-guidance`) — compares to similar items, returns low/fair/high with reasoning.
4. Seller listing assistant (`/api/ai/listing-assistant`) — bullets -> title/description/category/tags.
5. Shopping assistant chat (`/api/ai/chat`) — RAG over catalogue, references real product IDs.
6. Product Q&A (`/api/ai/qa`) — answers from description/specs.

Provider is selected by `AI_PROVIDER` (heuristic/openai/ollama/auto). If the model is down or slow, endpoints fall back to keyword/heuristic and the app keeps working. `.env.example` documents config. No API keys committed.

## Trade-offs

- Heuristic embeddings instead of a real embedding model by default (offline, no key). Swap via config.
- Polling (5s) for auction closer instead of a precise scheduler; acceptable for take-home.
- Mocked payments only.
- No image uploads; image URLs.

## What I'd build with one more week

- Proxy bidding, watchlist, email notifications (logged to console).
- OpenAPI docs, Docker Compose with MySQL, hosted demo.
- Real embeddings + local LLM via Ollama, benchmarked.
- E2E tests.