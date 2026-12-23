import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createSignedInWorker } from './support/auth.js';
import { connectTestDb, truncateAll } from './support/db.js';

describe('Locking a Product after its first Movement (e2e)', () => {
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
    await db.query('truncate table movements, products cascade');
  });

  const http = () => request(app.getHttpServer());

  const HAS_MOVEMENTS = {
    statusCode: 409,
    code: 'product_has_movements',
    message:
      'The Product has Movements, so its SKU and Unit are fixed and it cannot be deleted',
  };

  /** Creates a `pcs` Product `HB-M8` named "Hex bolt M8" and returns its id. */
  async function aProduct(): Promise<string> {
    const response = await http()
      .post('/products')
      .set('Cookie', cookie)
      .send({ name: 'Hex bolt M8', sku: 'HB-M8', unit: 'pcs' })
      .expect(201);
    return (response.body as { id: string }).id;
  }

  /** Creates a Product and records a Receipt for it; returns its id. */
  async function aProductWithAReceipt(): Promise<string> {
    const id = await aProduct();
    await http()
      .post(`/products/${id}/receipts`)
      .set('Cookie', cookie)
      .send({ quantity: 5 })
      .expect(201);
    return id;
  }

  function editProduct(id: string, body: object) {
    return http().patch(`/products/${id}`).set('Cookie', cookie).send(body);
  }

  function getProduct(id: string) {
    return http().get(`/products/${id}`).set('Cookie', cookie);
  }

  describe('PATCH /products/:id after a Receipt', () => {
    it('answers 409 product_has_movements to a new SKU', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, { sku: 'HB-M10' });

      expect(response.status).toBe(409);
      expect(response.body).toEqual(HAS_MOVEMENTS);
      expect((await getProduct(id)).body.sku).toBe('HB-M8');
    });

    it('answers 409 product_has_movements to a new Unit', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, { unit: 'kg' });

      expect(response.status).toBe(409);
      expect(response.body).toEqual(HAS_MOVEMENTS);
      expect((await getProduct(id)).body.unit).toBe('pcs');
    });

    it('answers 409 to a new Unit sent with the current SKU', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, { sku: 'HB-M8', unit: 'kg' });

      expect(response.status).toBe(409);
      expect(response.body).toEqual(HAS_MOVEMENTS);
      expect((await getProduct(id)).body.unit).toBe('pcs');
    });

    it('answers product_has_movements, not sku_taken, to a SKU another Product has', async () => {
      const id = await aProductWithAReceipt();
      await http()
        .post('/products')
        .set('Cookie', cookie)
        .send({ name: 'Hex bolt M10', sku: 'HB-M10', unit: 'pcs' })
        .expect(201);

      const response = await editProduct(id, { sku: 'HB-M10' });

      expect(response.status).toBe(409);
      expect(response.body).toEqual(HAS_MOVEMENTS);
    });

    it('answers 409 to a new SKU in another letter case', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, { sku: 'hb-m8' });

      expect(response.status).toBe(409);
      expect((await getProduct(id)).body.sku).toBe('HB-M8');
    });

    it('renames the Product', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, { name: 'Hex bolt M8 zinc' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: 'Hex bolt M8 zinc',
        sku: 'HB-M8',
        unit: 'pcs',
        stockLevel: '5.000',
      });
    });

    it('renames the Product when the current SKU and Unit come along', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, {
        name: 'Hex bolt M8 zinc',
        sku: ' HB-M8 ',
        unit: 'pcs',
      });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: 'Hex bolt M8 zinc',
        sku: 'HB-M8',
        unit: 'pcs',
      });
    });

    it('keeps the name when the same request changes the SKU', async () => {
      const id = await aProductWithAReceipt();

      const response = await editProduct(id, {
        name: 'Hex bolt M10',
        sku: 'HB-M10',
      });

      expect(response.status).toBe(409);
      expect((await getProduct(id)).body).toMatchObject({
        name: 'Hex bolt M8',
        sku: 'HB-M8',
      });
    });
  });

  describe('DELETE /products/:id after a Receipt', () => {
    it('answers 409 product_has_movements and keeps the Product', async () => {
      const id = await aProductWithAReceipt();

      const response = await http()
        .delete(`/products/${id}`)
        .set('Cookie', cookie);

      expect(response.status).toBe(409);
      expect(response.body).toEqual(HAS_MOVEMENTS);
      const list = await http().get('/products').set('Cookie', cookie);
      expect(list.body).toEqual([expect.objectContaining({ id })]);
    });
  });

  describe('a Product without Movements', () => {
    it('can have its SKU and Unit changed', async () => {
      const id = await aProduct();

      const response = await editProduct(id, { sku: 'HB-M10', unit: 'kg' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ sku: 'HB-M10', unit: 'kg' });
    });

    it('can be deleted', async () => {
      const id = await aProduct();

      await http().delete(`/products/${id}`).set('Cookie', cookie).expect(204);

      expect((await getProduct(id)).status).toBe(404);
    });
  });
});
