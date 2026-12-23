import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createSignedInWorker, type SignedInWorker } from './support/auth.js';
import { connectTestDb, truncateAll } from './support/db.js';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('Write-offs (e2e)', () => {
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

  /** Creates a Product and brings its Stock level to `quantity` with a Receipt. */
  async function aProductWithStock(
    quantity: string,
    unit = 'pcs',
  ): Promise<string> {
    const productId = await aProduct(unit);
    await http()
      .post(`/products/${productId}/receipts`)
      .set('Cookie', anna.cookie)
      .send({ quantity })
      .expect(201);
    return productId;
  }

  function recordWriteOff(
    productId: string,
    body: object,
    cookie = anna.cookie,
  ) {
    return http()
      .post(`/products/${productId}/write-offs`)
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

  describe('POST /products/:id/write-offs', () => {
    it('records a Write-off and lowers the Stock level', async () => {
      const productId = await aProductWithStock('5');

      const response = await recordWriteOff(productId, {
        quantity: 3,
        comment: 'Damaged in transit',
      });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id: expect.stringMatching(UUID),
        kind: 'write-off',
        quantity: '3.000',
        stockLevelAfter: '2.000',
        comment: 'Damaged in transit',
        recordedAt: expect.stringMatching(ISO_TIMESTAMP),
        recordedBy: { id: anna.id, username: 'anna' },
      });
      expect(await stockLevel(productId)).toBe('2.000');
    });

    it('answers 409 insufficient_stock to more than the Stock level, and changes nothing', async () => {
      const productId = await aProductWithStock('2');

      const response = await recordWriteOff(productId, { quantity: 3 });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        statusCode: 409,
        code: 'insufficient_stock',
        message: 'Not enough stock: the Stock level is 2.000',
        stockLevel: '2.000',
      });
      expect(await stockLevel(productId)).toBe('2.000');
      const history = await http()
        .get(`/products/${productId}/movements`)
        .set('Cookie', anna.cookie);
      expect(history.body).toEqual([
        expect.objectContaining({ kind: 'receipt' }),
      ]);
    });

    it('allows writing off exactly the Stock level', async () => {
      const productId = await aProductWithStock('4.25', 'kg');

      const response = await recordWriteOff(productId, { quantity: '4.25' });

      expect(response.status).toBe(201);
      expect(response.body.stockLevelAfter).toBe('0.000');
      expect(await stockLevel(productId)).toBe('0.000');
    });

    it('answers 409 to a Product with no stock', async () => {
      const productId = await aProduct('kg');

      const response = await recordWriteOff(productId, { quantity: '0.001' });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: 'insufficient_stock',
        stockLevel: '0.000',
      });
    });

    it('lets only one of two parallel Write-offs through when stock covers one', async () => {
      const productId = await aProductWithStock('10');

      const responses = await Promise.all([
        recordWriteOff(productId, { quantity: 7 }),
        recordWriteOff(productId, { quantity: 7 }),
      ]);

      expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      const refused = responses.find((r) => r.status === 409);
      expect(refused?.body).toMatchObject({
        code: 'insufficient_stock',
        stockLevel: '3.000',
      });
      expect(await stockLevel(productId)).toBe('3.000');
      const history = await http()
        .get(`/products/${productId}/movements`)
        .set('Cookie', anna.cookie);
      expect(
        (history.body as { kind: string }[]).filter(
          (m) => m.kind === 'write-off',
        ),
      ).toHaveLength(1);
    });

    it('undoes a Receipt recorded in excess with a Correction', async () => {
      const boris = await createSignedInWorker(app, 'boris');
      const productId = await aProductWithStock('5');

      await recordWriteOff(
        productId,
        { quantity: 5, comment: 'Correction: Receipt entered twice' },
        boris.cookie,
      ).expect(201);

      const history = await http()
        .get(`/products/${productId}/movements`)
        .set('Cookie', anna.cookie);
      expect(history.status).toBe(200);
      expect(history.body).toEqual([
        expect.objectContaining({
          kind: 'write-off',
          quantity: '5.000',
          stockLevelAfter: '0.000',
          comment: 'Correction: Receipt entered twice',
          recordedBy: { id: boris.id, username: 'boris' },
        }),
        expect.objectContaining({
          kind: 'receipt',
          quantity: '5.000',
          stockLevelAfter: '5.000',
          recordedBy: { id: anna.id, username: 'anna' },
        }),
      ]);
      expect(await stockLevel(productId)).toBe('0.000');
    });

    it.each([
      ['a fractional string', '2.5'],
      ['a fractional number', 0.5],
    ])('answers 400 to %s for a pcs Product', async (_, quantity) => {
      const productId = await aProductWithStock('5');

      const response = await recordWriteOff(productId, { quantity });

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(/^quantity: .*whole number/),
      ]);
      expect(await stockLevel(productId)).toBe('5.000');
    });

    it('answers 400, not 409, to a fractional pcs quantity over the Stock level', async () => {
      const productId = await aProductWithStock('2');

      const response = await recordWriteOff(productId, { quantity: '2.5' });

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(/^quantity: .*whole number/),
      ]);
      expect(await stockLevel(productId)).toBe('2.000');
    });

    it.each([
      ['quantity', 'is missing', {}],
      ['quantity', 'is 0', { quantity: 0 }],
      ['quantity', 'is negative', { quantity: -1 }],
      ['quantity', 'has four decimals', { quantity: '1.2345' }],
      ['quantity', 'is not a number', { quantity: 'two' }],
      [
        'comment',
        'is over 500 characters',
        { quantity: 1, comment: 'c'.repeat(501) },
      ],
      ['kind', 'is set by the client', { quantity: 1, kind: 'receipt' }],
    ])('answers 400 naming %s when it %s', async (field, _, body) => {
      const productId = await aProductWithStock('5', 'kg');

      const response = await recordWriteOff(productId, body);

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([expect.stringContaining(field)]);
      expect(await stockLevel(productId)).toBe('5.000');
    });

    it.each([
      ['an unknown Product', '00000000-0000-4000-8000-000000000000'],
      ['a malformed id', 'not-a-uuid'],
    ])('answers 404 to %s', async (_, id) => {
      const response = await recordWriteOff(id, { quantity: '1' });

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        statusCode: 404,
        message: 'Product not found',
        error: 'Not Found',
      });
    });

    it('answers 401 without a Session and writes nothing off', async () => {
      const productId = await aProductWithStock('5');

      const response = await http()
        .post(`/products/${productId}/write-offs`)
        .send({ quantity: '1' });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        statusCode: 401,
        message: 'Unauthorized',
      });
      expect(await stockLevel(productId)).toBe('5.000');
    });
  });
});
