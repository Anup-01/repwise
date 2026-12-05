# Events

Public pages: `/events` (list, filter by type, upcoming or past) and `/events/<slug>` (details, registration form at the bottom). The Register button changes colour and shows an arrow on hover.

API: `GET /api/events`, `GET /api/events/:slug`, `POST /api/events/:slug/register` (name, email, optional phone), `POST /api/events/:slug/cancel` (logged-in members).
Rules: one registration per email per event; capacity is enforced inside a transaction; past or cancelled events take no registrations.

Admin (Content > Events): create, edit, cancel, delete, and see who registered. Paid events (price above 0) are paid for on the event page through Razorpay by logged-in members; free events need only a name and email. An optional banner picture can be set per event.

The six starter events are sample content created the first time a database is made (dates counted from that day). Edit or replace them in the admin area before launch.
