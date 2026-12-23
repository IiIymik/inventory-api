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

/**
 * A request that broke a rule only the service can check, such as a
 * fractional quantity for a `pcs` Product. Answered like a body that fails
 * validation: `400` with `field: message`.
 */
export class InvalidMovementError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

/** A Write-off of more than the Product's Stock level, which it answers. */
export class InsufficientStockError extends Error {
  constructor(readonly stockLevel: string) {
    super(`Not enough stock: the Stock level is ${stockLevel}`);
  }
}

/**
 * A change to the SKU or Unit, or a deletion, of a Product that has a
 * Movement: its history must keep meaning what it meant.
 */
export class ProductHasMovementsError extends Error {
  constructor() {
    super(
      'The Product has Movements, so its SKU and Unit are fixed and it cannot be deleted',
    );
  }
}
