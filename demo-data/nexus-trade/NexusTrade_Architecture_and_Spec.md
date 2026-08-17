# NexusTrade Platform: Architectural Specification & API Guidelines

## 1. System Architecture
NexusTrade is a high-throughput algorithmic order routing and execution engine engineered for institutional FX and digital asset trading.

### 1.1 Microservices Topology
- **Order Gateway Service**: Written in Go, terminates FIX 4.4 and WebSocket connections, performing sub-millisecond pre-trade risk checks.
- **Matching Engine**: In-memory deterministic order matching core handling price-time priority (FIFO) queues with ring-buffer sequencing (LMAX Disruptor pattern).
- **Settlement & Ledger Service**: Event-sourced double-entry accounting ledger written in Node.js/TypeScript backed by PostgreSQL with serializable isolation.
- **Market Data Feeder**: Ultra-low latency multicast publisher distributing incremental book updates (Level 2 & Level 3 order book snapshots).

### 1.2 Event Streaming & Messaging
- **Apache Kafka Cluster**: Topics include `orders.inbound`, `trades.executed`, `risk.alerts`, and `audit.events`.
- **Partitioning Strategy**: Partitioned deterministically by `account_id` to guarantee in-order processing per user while horizontally scaling across partitions.
- **Message Compression**: Zstandard (zstd) compression enabled across all high-volume topics.

## 2. Risk Engine Limits & Parameters
- **Latency SLA**: 99.9th percentile internal routing latency must remain under 350 microseconds.
- **Fat-Finger Protection**: Any limit order priced more than 5.0% away from the current National Best Bid and Offer (NBBO) is instantly rejected with error code `ERR_PRICE_COLLAR_EXCEEDED`.
- **Rate Limiting**: Tier 1 accounts are capped at 500 new order messages per second per FIX session. Exceeding this triggers a 1-minute throttling penalty.

## 3. Core REST API Endpoints
- `POST /api/v1/orders`: Submit a new limit, market, or stop-limit order.
- `GET /api/v1/orders/{orderId}`: Query live execution status, cumulative fills, and average price.
- `DELETE /api/v1/orders/{orderId}`: Cancel active resting order.
- `GET /api/v1/positions`: Retrieve real-time net open positions and unrealized PnL.
- `POST /api/v1/risk/killswitch`: Emergency circuit-breaker to cancel all open orders across the account.

## 4. Disaster Recovery & Failover
- **Cold Storage Rebalancing**: Automated hot-to-cold wallet rebalancing executes whenever hot wallet balances exceed $2,500,000 equivalent.
- **Database Replication**: Asynchronous read replicas with automated failover managed via Patroni within a 10-second Recovery Time Objective (RTO).
