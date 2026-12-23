/** No Product has this id, or the id is not a UUID. */
export class ProductNotFoundError extends Error {
  constructor() {
    super('Product not found');
  }
}

/** Another Product has this SKU in some letter case. */
export class SkuTakenError extends Error {
  constructor(readonly sku: string) {
    super(`SKU "${sku}" is taken`);
  }
}
