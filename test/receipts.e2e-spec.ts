import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createSignedInWorker, type SignedInWorker } from './support/auth.js';
import { connectTestDb, truncateAll } from './support/db.js';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('Receipts (e2e)', () => {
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
  async function aProduct(unit: string, sku = `SKU-${unit}`): Promise<string> {
    const response = await http()
      .post('/products')
      .set('Cookie', anna.cookie)
      .send({ name: `A ${unit} Product`, sku, unit })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  function recordReceipt(
    productId: string,
    body: object,
    cookie = anna.cookie,
  ) {
    return http()
      .post(`/products/${productId}/receipts`)
      .set('Cookie', cookie)
      .send(body);
  }

  /** The Stock level the Product shows, for checking what moved. */
  async function stockLevel(productId: string): Promise<string> {
    const response = await http()
      .get(`/products/${productId}`)
      .set('Cookie', anna.cookie);
    return (response.body as { stockLevel: string }).stockLevel;
  }

  describe('POST /products/:id/receipts', () => {
    it('records a Receipt for a kg Product and answers the Movement', async () => {
      const productId = await aProduct('kg');

      const response = await recordReceipt(productId, { quantity: '2.5' });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id: expect.stringMatching(UUID),
        kind: 'receipt',
        quantity: '2.500',
        stockLevelAfter: '2.500',
        comment: null,
        recordedAt: expect.stringMatching(ISO_TIMESTAMP),
        recordedBy: { id: anna.id, username: 'anna' },
      });
    });

    it('raises the Stock level the Product shows, Receipt by Receipt', async () => {
      const productId = await aProduct('kg');
      await recordReceipt(productId, { quantity: '2.5' }).expect(201);

      const product = await http()
        .get(`/products/${productId}`)
        .set('Cookie', anna.cookie);
      expect(product.body.stockLevel).toBe('2.500');
      const list = await http().get('/products').set('Cookie', anna.cookie);
      expect(list.body).toEqual([product.body]);

      const second = await recordReceipt(productId, { quantity: 0.75 });

      expect(second.status).toBe(201);
      expect(second.body).toMatchObject({
        quantity: '0.750',
        stockLevelAfter: '3.250',
      });
      expect(await stockLevel(productId)).toBe('3.250');
    });

    it('records the Worker who is signed in', async () => {
      const boris = await createSignedInWorker(app, 'boris');
      const productId = await aProduct('l');

      const response = await recordReceipt(
        productId,
        { quantity: 1 },
        boris.cookie,
      );

      expect(response.status).toBe(201);
      expect(response.body.recordedBy).toEqual({
        id: boris.id,
        username: 'boris',
      });
    });

    it('keeps a trimmed comment', async () => {
      const productId = await aProduct('m');

      const response = await recordReceipt(productId, {
        quantity: '10',
        comment: '  Invoice 2026-114  ',
      });

      expect(response.status).toBe(201);
      expect(response.body.comment).toBe('Invoice 2026-114');
    });

    it.each([
      ['empty', ''],
      ['blank', '   '],
      ['null', null],
    ])('stores an %s comment as null', async (_, comment) => {
      const productId = await aProduct('kg');

      const response = await recordReceipt(productId, {
        quantity: '1',
        comment,
      });

      expect(response.status).toBe(201);
      expect(response.body.comment).toBeNull();
    });

    it('accepts a 500-character comment', async () => {
      const productId = await aProduct('kg');

      const response = await recordReceipt(productId, {
        quantity: '1',
        comment: 'c'.repeat(500),
      });

      expect(response.status).toBe(201);
    });

    it.each([
      ['a whole number', 3, '3.000'],
      ['a whole-number string', '12', '12.000'],
      ['trailing zeros after the point', '4.000', '4.000'],
      ['the largest quantity that fits', '999999999', '999999999.000'],
    ])('accepts %s for a pcs Product', async (_, quantity, expected) => {
      const productId = await aProduct('pcs');

      const response = await recordReceipt(productId, { quantity });

      expect(response.status).toBe(201);
      expect(response.body.quantity).toBe(expected);
    });

    it('accepts three decimals for a kg Product', async () => {
      const productId = await aProduct('kg');

      const response = await recordReceipt(productId, { quantity: '0.001' });

      expect(response.status).toBe(201);
      expect(response.body.stockLevelAfter).toBe('0.001');
    });

    it.each([
      ['a fractional string', '2.5'],
      ['a fractional number', 0.5],
    ])('answers 400 to %s for a pcs Product', async (_, quantity) => {
      const productId = await aProduct('pcs');

      const response = await recordReceipt(productId, { quantity });

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(/^quantity: /),
      ]);
      expect(await stockLevel(productId)).toBe('0.000');
    });

    it.each([
      ['quantity', 'is missing', {}],
      ['quantity', 'is 0', { quantity: 0 }],
      ['quantity', 'is "0.000"', { quantity: '0.000' }],
      ['quantity', 'is negative', { quantity: -1 }],
      ['quantity', 'is a negative string', { quantity: '-2.5' }],
      ['quantity', 'has four decimals', { quantity: '1.2345' }],
      ['quantity', 'is a number with four decimals', { quantity: 0.0001 }],
      [
        'quantity',
        'is too large for numeric(12,3)',
        { quantity: '1000000000' },
      ],
      ['quantity', 'is not a number', { quantity: 'two' }],
      [
        'quantity',
        'is over 32 characters',
        { quantity: `1.${'0'.repeat(31)}` },
      ],
      ['quantity', 'is in exponent notation', { quantity: '1e3' }],
      ['quantity', 'is null', { quantity: null }],
      ['quantity', 'is a boolean', { quantity: true }],
      [
        'comment',
        'is over 500 characters',
        { quantity: 1, comment: 'c'.repeat(501) },
      ],
      ['comment', 'is not a string', { quantity: 1, comment: 42 }],
    ])('answers 400 naming %s when it %s', async (field, _, body) => {
      const productId = await aProduct('kg');

      const response = await recordReceipt(productId, body);

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(new RegExp(`^${field}: `)),
      ]);
      expect(await stockLevel(productId)).toBe('0.000');
    });

    it.each(['recordedAt', 'recordedBy', 'stockLevelAfter', 'kind'])(
      'answers 400 to a request that sets %s',
      async (field) => {
        const productId = await aProduct('kg');

        const response = await recordReceipt(productId, {
          quantity: '1',
          [field]: field === 'recordedAt' ? '2020-01-01T00:00:00Z' : 'x',
        });

        expect(response.status).toBe(400);
        expect(response.body.message).toEqual([expect.stringContaining(field)]);
        expect(await stockLevel(productId)).toBe('0.000');
      },
    );

    it('answers 400 when the Stock level would no longer fit', async () => {
      const productId = await aProduct('kg');
      await recordReceipt(productId, { quantity: '999999999.999' }).expect(201);

      const response = await recordReceipt(productId, { quantity: '0.001' });

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(/^quantity: /),
      ]);
      expect(await stockLevel(productId)).toBe('999999999.999');
    });

    it('refuses a huge quantity quickly', async () => {
      const productId = await aProduct('kg');
      const started = Date.now();

      const response = await recordReceipt(productId, {
        quantity: `1.${'0'.repeat(90_000)}1`,
      });

      expect(response.status).toBe(400);
      expect(Date.now() - started).toBeLessThan(1000);
    });

    it('answers 415 to a body that is not JSON', async () => {
      const productId = await aProduct('kg');

      const response = await http()
        .post(`/products/${productId}/receipts`)
        .set('Cookie', anna.cookie)
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send('quantity=1');

      expect(response.status).toBe(415);
      expect(await stockLevel(productId)).toBe('0.000');
    });

    it.each([
      ['an unknown Product', '00000000-0000-4000-8000-000000000000'],
      ['a malformed id', 'not-a-uuid'],
    ])('answers 404 to %s', async (_, id) => {
      const response = await recordReceipt(id, { quantity: '1' });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        statusCode: 404,
        message: 'Product not found',
        error: 'Not Found',
      });
    });

    it('answers 401 without a Session and records nothing', async () => {
      const productId = await aProduct('kg');

      const response = await http()
        .post(`/products/${productId}/receipts`)
        .send({ quantity: '1' });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        statusCode: 401,
        message: 'Unauthorized',
      });
      expect(await stockLevel(productId)).toBe('0.000');
    });
  });

  describe('Movements are append-only', () => {
    it.each(['put', 'patch', 'delete'] as const)(
      'has no route to %s a Movement',
      async (method) => {
        const productId = await aProduct('kg');
        const receipt = await recordReceipt(productId, { quantity: '1' });
        const movementId = (receipt.body as { id: string }).id;

        const response = await http()
          [method](`/products/${productId}/receipts/${movementId}`)
          .set('Cookie', anna.cookie)
          .send({ quantity: '5' });

        expect(response.status).toBe(404);
        expect(await stockLevel(productId)).toBe('1.000');
      },
    );
  });
});
