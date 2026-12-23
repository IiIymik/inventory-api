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
