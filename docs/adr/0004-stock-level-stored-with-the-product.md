# 0004. Stock level stored with the Product, guarded in the database

- Status: accepted
- Date: 2026-12-23

## Context

A Product's Stock level must never go negative: a Write-off of more than is in the warehouse is refused, including when two Workers write off the same Product at the same moment. The API also lists the Stock level of every Product, which should stay cheap as the Movement history grows.

## Decision

- **Movements are an append-only ledger.** They are never updated or deleted; a mistake is fixed by a Correction, a new Movement in the opposite direction.
- **Each Product row carries its Stock level.** Recording a Movement inserts the Movement and updates the Product's Stock level in one transaction.
- **The update is the guard.** A Write-off runs `UPDATE products SET stock_level = stock_level - $qty WHERE id = $id AND stock_level >= $qty`; zero rows updated means not enough stock, and the transaction rolls back. Concurrent Movements on one Product serialise on that row lock.
- **The database backs it up** with `CHECK (stock_level >= 0)`.
- **Movements carry the server's time only.** Workers cannot backdate a Movement, so the only Stock level that has to stay non-negative is the current one.

## Considered options

- **Compute the Stock level as `SUM` over Movements on every read**, with an advisory lock per Product while writing. Rejected: listing all Stock levels gets slower as history grows, and the non-negative rule would live only in application code.

## Consequences

- The stored Stock level and the sum of Movements must agree. Only the code path that records Movements may change `stock_level`; nothing else writes it.
- Backdated Movements would need a different design, since they could make a past Stock level negative.
