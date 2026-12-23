import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createSignedInWorker, type SignedInWorker } from './support/auth.js';
import { connectTestDb, truncateAll } from './support/db.js';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('Movement history (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;
  let anna: SignedInWorker;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    app = await createTestApp();
    anna = await createSignedInWorker(app, 'anna');
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(db);
    await db.end();
  });

  beforeEach(async () => {
    await db.query('truncate table movements, products cascade');
  });

  const http = () => request(app.getHttpServer());

  /** Creates a Product and returns its id. */
  async function aProduct(sku = 'SKU-1'): Promise<string> {
    const response = await http()
      .post('/products')
      .set('Cookie', anna.cookie)
      .send({ name: 'A Product', sku, unit: 'kg' })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  /** Records a Receipt and returns its id. */
  async function aReceipt(
    productId: string,
    quantity: string,
    worker = anna,
  ): Promise<string> {
    const response = await http()
      .post(`/products/${productId}/receipts`)
      .set('Cookie', worker.cookie)
      .send({ quantity })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  function history(productId: string, query = '', cookie = anna.cookie) {
    return http()
      .get(`/products/${productId}/movements${query}`)
      .set('Cookie', cookie);
  }

  describe('GET /products/:id/movements', () => {
    it('answers every Movement newest first, each with who recorded it and the Stock level it left', async () => {
      const productId = await aProduct();
      const first = await aReceipt(productId, '2.5');
      const second = await aReceipt(productId, '1');

      const response = await history(productId);

      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        {
          id: second,
          kind: 'receipt',
          quantity: '1.000',
          stockLevelAfter: '3.500',
          comment: null,
          recordedAt: expect.stringMatching(ISO_TIMESTAMP),
          recordedBy: { id: anna.id, username: 'anna' },
        },
        {
          id: first,
          kind: 'receipt',
          quantity: '2.500',
          stockLevelAfter: '2.500',
          comment: null,
          recordedAt: expect.stringMatching(ISO_TIMESTAMP),
          recordedBy: { id: anna.id, username: 'anna' },
        },
      ]);
      expect(first).toMatch(UUID);
    });

    it('names the Worker who recorded each Movement', async () => {
      const boris = await createSignedInWorker(app, 'boris');
      const productId = await aProduct();
      await aReceipt(productId, '1', anna);
      await aReceipt(productId, '2', boris);

      const response = await history(productId);

      expect(response.status).toBe(200);
      expect(
        (response.body as { recordedBy: unknown }[]).map((m) => m.recordedBy),
      ).toEqual([
        { id: boris.id, username: 'boris' },
        { id: anna.id, username: 'anna' },
      ]);
    });

    it('pages with limit and offset', async () => {
      const productId = await aProduct();
      const older = await aReceipt(productId, '1');
      const newest = await aReceipt(productId, '2');

      const firstPage = await history(productId, '?limit=1');
      const secondPage = await history(productId, '?limit=1&offset=1');
      const pastTheEnd = await history(productId, '?offset=2');

      expect(firstPage.status).toBe(200);
      expect(firstPage.body.map((m: { id: string }) => m.id)).toEqual([newest]);
      expect(secondPage.status).toBe(200);
      expect(secondPage.body.map((m: { id: string }) => m.id)).toEqual([older]);
      expect(pastTheEnd.status).toBe(200);
      expect(pastTheEnd.body).toEqual([]);
    });

    it('answers at most 50 Movements unless asked for more, and up to 200', async () => {
      const productId = await aProduct();
      // Inserted directly: 201 Receipts through the API would be slow.
      await db.query(
        `insert into movements (product_id, kind, quantity, stock_level_after, recorded_by)
         select $1, 'receipt', 1, n, $2 from generate_series(1, 201) as n`,
        [productId, anna.id],
      );

      const byDefault = await history(productId);
      const atMost = await history(productId, '?limit=200');

      expect(byDefault.status).toBe(200);
      expect(byDefault.body).toHaveLength(50);
      expect(atMost.status).toBe(200);
      expect(atMost.body).toHaveLength(200);
    });

    it.each([
      ['a limit over 200', '?limit=201', 'limit: Limit must be at most 200'],
      ['a limit of 0', '?limit=0', 'limit: Limit must be at least 1'],
      [
        'a negative offset',
        '?offset=-1',
        'offset: Offset must be a whole number',
      ],
      [
        'a limit that is not a number',
        '?limit=ten',
        'limit: Limit must be a whole number',
      ],
      [
        'a fractional limit',
        '?limit=1.5',
        'limit: Limit must be a whole number',
      ],
      ['an empty offset', '?offset=', 'offset: Offset must be a whole number'],
      [
        'a repeated limit',
        '?limit=1&limit=2',
        'limit: Limit must be a whole number',
      ],
      [
        'an offset past the largest exact number',
        '?offset=9007199254740992',
        'offset: Offset must be at most 9007199254740991',
      ],
      ['an unknown parameter', '?limt=5', 'query: Unrecognized key: "limt"'],
    ])('answers 400 for %s', async (_case, query, message) => {
      const productId = await aProduct();

      const response = await history(productId, query);

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([message]);
    });

    it('answers [] for a Product without Movements', async () => {
      const productId = await aProduct();

      const response = await history(productId);

      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });

    it('never shows another Product’s Movements', async () => {
      const productId = await aProduct('SKU-1');
      const other = await aProduct('SKU-2');
      const own = await aReceipt(productId, '1');
      await aReceipt(other, '5');

      const response = await history(productId);

      expect(response.status).toBe(200);
      expect(response.body.map((m: { id: string }) => m.id)).toEqual([own]);
    });

    it.each([
      ['an unknown Product', '00000000-0000-4000-8000-000000000000'],
      ['a malformed id', 'not-a-uuid'],
    ])('answers 404 for %s', async (_case, id) => {
      const response = await history(id);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ message: 'Product not found' });
    });

    it('answers 401 without a Session', async () => {
      const productId = await aProduct();

      const response = await http().get(`/products/${productId}/movements`);

      expect(response.status).toBe(401);
    });
  });
});
