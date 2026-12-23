# Inventory

Inventory API for a small shop: the warehouse staff use it to keep track of stock.

## Access

**Worker**:
A member of the warehouse staff who signs in to the API with a username and password.
_Avoid_: User, Employee, Staff, Account

**Session**:
A Worker's signed-in period, from login until logout or expiry.
_Avoid_: Token, Login

**Idle timeout**:
How long a Session survives without a request from its Worker: 15 minutes.
_Avoid_: Inactivity expiry

**Absolute lifetime**:
The longest a Session can last from login, however active the Worker is: 8 hours.
_Avoid_: Max session age

## Stock

The shop has one warehouse, so stock belongs to a Product, not to a place.

**Product**:
A kind of goods the shop keeps in the warehouse, identified by its SKU. Once it has a Movement, its SKU and Unit are fixed and it cannot be deleted.
_Avoid_: Item, Goods, Article

**SKU**:
The code that identifies a Product, unique across all Products regardless of letter case.
_Avoid_: Article number, Code

**Unit**:
The unit a Product is counted in, chosen from a fixed list.
_Avoid_: UoM, Measure

**Movement**:
A recorded change to a Product's Stock level, made by one Worker at one moment. It is either a Receipt or a Write-off and never changes once recorded.
_Avoid_: Transaction, Operation

**Receipt**:
A Movement that brings a quantity of a Product into the warehouse.
_Avoid_: Arrival, Income, Inbound

**Write-off**:
A Movement that takes a quantity of a Product out of the warehouse. It cannot take more than the Stock level.
_Avoid_: Outbound, Removal, Expense

**Stock level**:
How much of a Product is in the warehouse now: everything received minus everything written off. Never negative.
_Avoid_: Balance, Quantity on hand, Remainder

**Correction**:
A Movement that undoes a mistaken one: a Write-off for a Receipt recorded in excess, or a Receipt for a Write-off recorded in excess.
_Avoid_: Reversal, Edit, Adjustment
