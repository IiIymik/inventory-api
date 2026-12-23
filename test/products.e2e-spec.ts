import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createSignedInWorker } from './support/auth.js';
import { connectTestDb, truncateAll } from './support/db.js';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('Products (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;
  let cookie: string;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    app = await createTestApp();
    cookie = (await createSignedInWorker(app, 'anna')).cookie;
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(db);
    await db.end();
  });

  beforeEach(async () => {
    await db.query('truncate table products cascade');
  });

  const http = () => request(app.getHttpServer());

  function createProduct(body: object) {
    return http().post('/products').set('Cookie', cookie).send(body);
  }

  function listProducts() {
    return http().get('/products').set('Cookie', cookie);
  }

  function editProduct(id: string, body: object) {
    return http().patch(`/products/${id}`).set('Cookie', cookie).send(body);
  }

  function deleteProduct(id: string) {
    return http().delete(`/products/${id}`).set('Cookie', cookie);
  }

  function getProduct(id: string) {
    return http().get(`/products/${id}`).set('Cookie', cookie);
  }

  /** Creates a Product and returns its body. */
  async function aProduct(
    overrides: object = {},
  ): Promise<Record<string, string>> {
    const response = await createProduct({
      name: 'Hex bolt M8',
      sku: 'HB-M8',
      unit: 'pcs',
      ...overrides,
    }).expect(201);
    return response.body as Record<string, string>;
  }

  const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
  const NOT_FOUND = {
    statusCode: 404,
    message: 'Product not found',
    error: 'Not Found',
  };
  const missingIds = [
    ['an unknown id', UNKNOWN_ID],
    ['a malformed id', 'not-a-uuid'],
    ['an id that is almost a UUID', `${UNKNOWN_ID}0`],
  ];

  describe('POST /products', () => {
    it('creates a Product with a Stock level of zero', async () => {
      const response = await createProduct({
        name: 'Hex bolt M8',
        sku: 'HB-M8',
        unit: 'pcs',
      });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        id: expect.stringMatching(UUID),
        name: 'Hex bolt M8',
        sku: 'HB-M8',
        unit: 'pcs',
        stockLevel: '0.000',
        createdAt: expect.stringMatching(ISO_TIMESTAMP),
      });
      expect((await listProducts()).body).toEqual([response.body]);
    });

    it('answers 409 sku_taken for a SKU taken in another letter case', async () => {
      await createProduct({ name: 'First', sku: 'AB-1', unit: 'pcs' }).expect(
        201,
      );

      const response = await createProduct({
        name: 'Second',
        sku: 'ab-1',
        unit: 'kg',
      });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        statusCode: 409,
        code: 'sku_taken',
        message: 'SKU "ab-1" is taken',
      });
      expect((await listProducts()).body).toHaveLength(1);
    });

    it('trims the name and SKU, keeping the letter case typed', async () => {
      const response = await createProduct({
        name: '  Copper wire 2.5  ',
        sku: '\tCu-Wire_2.5 ',
        unit: 'm',
      });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        name: 'Copper wire 2.5',
        sku: 'Cu-Wire_2.5',
        unit: 'm',
      });
    });

    it('accepts a 200-character name and a 64-character SKU', async () => {
      const response = await createProduct({
        name: 'n'.repeat(200),
        sku: 'S'.repeat(64),
        unit: 'kg',
      });

      expect(response.status).toBe(201);
    });

    it.each(['pcs', 'kg', 'l', 'm'])('accepts the Unit %s', async (unit) => {
      const response = await createProduct({ name: 'X', sku: unit, unit });

      expect(response.status).toBe(201);
      expect(response.body.unit).toBe(unit);
    });

    const valid = { name: 'Hex bolt M8', sku: 'HB-M8', unit: 'pcs' };

    it.each([
      ['name', 'is missing', { ...valid, name: undefined }],
      ['name', 'is empty after trimming', { ...valid, name: '   ' }],
      ['name', 'is over 200 characters', { ...valid, name: 'n'.repeat(201) }],
      ['name', 'is not a string', { ...valid, name: 42 }],
      ['sku', 'is missing', { ...valid, sku: undefined }],
      ['sku', 'is empty after trimming', { ...valid, sku: '  ' }],
      ['sku', 'is over 64 characters', { ...valid, sku: 'S'.repeat(65) }],
      ['sku', 'has a space inside', { ...valid, sku: 'HB M8' }],
      ['sku', 'has a slash', { ...valid, sku: 'HB/M8' }],
      ['sku', 'has a non-ASCII letter', { ...valid, sku: 'ГБ-1' }],
      ['unit', 'is missing', { ...valid, unit: undefined }],
      ['unit', 'is not in the list', { ...valid, unit: 'box' }],
      ['unit', 'is in another letter case', { ...valid, unit: 'KG' }],
    ])('answers 400 naming %s when it %s', async (field, _, body) => {
      const response = await createProduct(body);

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(new RegExp(`^${field}: `)),
      ]);
      expect((await listProducts()).body).toEqual([]);
    });

    it('answers 400 to a Stock level, which only Movements set', async () => {
      const response = await createProduct({ ...valid, stockLevel: '5.000' });

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringContaining('stockLevel'),
      ]);
      expect((await listProducts()).body).toEqual([]);
    });

    it('answers 400 to a body that is not an object', async () => {
      const response = await createProduct([valid]);

      expect(response.status).toBe(400);
    });

    it('answers 415 to a body that is not JSON', async () => {
      const response = await http()
        .post('/products')
        .set('Cookie', cookie)
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send('name=Bolt&sku=B-1&unit=pcs');

      expect(response.status).toBe(415);
      expect((await listProducts()).body).toEqual([]);
    });
  });

  describe('GET /products', () => {
    it('lists every Product sorted by SKU, ignoring letter case', async () => {
      for (const sku of ['C-1', 'a-2', 'B-3', 'a-10']) {
        await createProduct({ name: sku, sku, unit: 'pcs' }).expect(201);
      }

      const response = await listProducts();

      expect(response.status).toBe(200);
      expect(response.body.map((p: { sku: string }) => p.sku)).toEqual([
        'a-10',
        'a-2',
        'B-3',
        'C-1',
      ]);
    });

    it('answers an empty list when there are no Products', async () => {
      const response = await listProducts();

      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });
  });

  describe('GET /products/:id', () => {
    it('answers the Product with its Stock level', async () => {
      const product = await aProduct();

      const response = await getProduct(product.id);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(product);
    });

    it.each(missingIds)('answers 404 to %s', async (_, id) => {
      const response = await getProduct(id);

      expect(response.status).toBe(404);
      expect(response.body).toEqual(NOT_FOUND);
    });
  });

  describe('PATCH /products/:id', () => {
    it('renames a Product, keeping the rest', async () => {
      const product = await aProduct();

      const response = await editProduct(product.id, { name: ' Hex bolt ' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...product, name: 'Hex bolt' });
      expect((await getProduct(product.id)).body).toEqual(response.body);
    });

    it('changes the SKU and the Unit', async () => {
      const product = await aProduct();

      const response = await editProduct(product.id, {
        sku: ' HB-M10 ',
        unit: 'kg',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...product, sku: 'HB-M10', unit: 'kg' });
      expect((await getProduct(product.id)).body).toEqual(response.body);
    });

    it('changes the letter case of its own SKU', async () => {
      const product = await aProduct({ sku: 'HB-M8' });

      const response = await editProduct(product.id, { sku: 'hb-m8' });

      expect(response.status).toBe(200);
      expect(response.body.sku).toBe('hb-m8');
    });

    it('answers the Product unchanged to an empty body', async () => {
      const product = await aProduct();

      const response = await editProduct(product.id, {});

      expect(response.status).toBe(200);
      expect(response.body).toEqual(product);
    });

    it('answers 409 sku_taken for a SKU another Product has in any case', async () => {
      await aProduct({ sku: 'AB-1' });
      const product = await aProduct({ sku: 'CD-2' });

      const response = await editProduct(product.id, {
        name: 'Renamed',
        sku: 'ab-1',
      });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        statusCode: 409,
        code: 'sku_taken',
        message: 'SKU "ab-1" is taken',
      });
      expect((await getProduct(product.id)).body).toEqual(product);
    });

    it.each([
      ['name', 'is empty after trimming', { name: ' ' }],
      ['name', 'is null', { name: null }],
      ['sku', 'has a space inside', { sku: 'HB M8' }],
      ['sku', 'is over 64 characters', { sku: 'S'.repeat(65) }],
      ['unit', 'is not in the list', { unit: 'box' }],
    ])('answers 400 naming %s when it %s', async (field, _, body) => {
      const product = await aProduct();

      const response = await editProduct(product.id, body);

      expect(response.status).toBe(400);
      expect(response.body.message).toEqual([
        expect.stringMatching(new RegExp(`^${field}: `)),
      ]);
      expect((await getProduct(product.id)).body).toEqual(product);
    });

    it('answers 400 to a Stock level, which only Movements set', async () => {
      const product = await aProduct();

      const response = await editProduct(product.id, { stockLevel: '5.000' });

      expect(response.status).toBe(400);
      expect((await getProduct(product.id)).body).toEqual(product);
    });

    it('answers 415 to a body that is not JSON', async () => {
      const product = await aProduct();

      const response = await http()
        .patch(`/products/${product.id}`)
        .set('Cookie', cookie)
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify({ name: 'Renamed' }));

      expect(response.status).toBe(415);
      expect((await getProduct(product.id)).body).toEqual(product);
    });

    it.each(missingIds)('answers 404 to %s', async (_, id) => {
      const response = await editProduct(id, { name: 'Renamed' });

      expect(response.status).toBe(404);
      expect(response.body).toEqual(NOT_FOUND);
    });
  });

  describe('DELETE /products/:id', () => {
    it('deletes the Product', async () => {
      const product = await aProduct();
      const other = await aProduct({ sku: 'OTHER-1' });

      const response = await deleteProduct(product.id);

      expect(response.status).toBe(204);
      expect(response.body).toEqual({});
      expect((await getProduct(product.id)).status).toBe(404);
      expect((await listProducts()).body).toEqual([other]);
    });

    it('frees its SKU for a new Product', async () => {
      const product = await aProduct({ sku: 'HB-M8' });
      await deleteProduct(product.id).expect(204);

      expect(
        (await createProduct({ name: 'X', sku: 'hb-m8', unit: 'l' })).status,
      ).toBe(201);
    });

    it.each(missingIds)('answers 404 to %s', async (_, id) => {
      const response = await deleteProduct(id);

      expect(response.status).toBe(404);
      expect(response.body).toEqual(NOT_FOUND);
    });

    it('answers 404 to a Product already deleted', async () => {
      const product = await aProduct();
      await deleteProduct(product.id).expect(204);

      expect((await deleteProduct(product.id)).status).toBe(404);
    });
  });

  describe('without a Session', () => {
    const body = { name: 'Hex bolt M8', sku: 'HB-M8', unit: 'pcs' };

    it.each([
      ['POST /products', () => http().post('/products').send(body)],
      ['GET /products', () => http().get('/products')],
      ['GET /products/:id', () => http().get(`/products/${UNKNOWN_ID}`)],
      [
        'GET /products/:id with a malformed id',
        () => http().get('/products/nope'),
      ],
      [
        'PATCH /products/:id',
        () => http().patch(`/products/${UNKNOWN_ID}`).send(body),
      ],
      ['DELETE /products/:id', () => http().delete(`/products/${UNKNOWN_ID}`)],
    ])('answers 401 to %s, giving no reason', async (_, send) => {
      const response = await send();

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        statusCode: 401,
        message: 'Unauthorized',
      });
    });

    it('changes nothing', async () => {
      const product = await aProduct();

      await http()
        .post('/products')
        .send({ ...body, sku: 'NEW-1' })
        .expect(401);
      await http()
        .patch(`/products/${product.id}`)
        .send({ name: 'X' })
        .expect(401);
      await http().delete(`/products/${product.id}`).expect(401);

      expect((await listProducts()).body).toEqual([product]);
    });
  });
});
