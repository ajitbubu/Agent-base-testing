# Status, Notifications, and API Lifecycle

`GET /api/status` is unauthenticated and returns only public component state, public incidents, maintenance, regional summaries, persisted history, and a rolling 90-day availability calculation. `GET /api/status/private` adds only impact visible to the authenticated organization. Raw email addresses, phone numbers, and webhook secrets are not accepted; subscription and delivery records contain provider references.

Platform incident commanders publish durable status events. Publishing queues notifications for verified subscribers whose component filter matches. Notification delivery is controlled by `notifications.enabled`, records an opaque provider delivery reference, and creates a usage record. Status events remain queryable during provider outages.

API lifecycle policies record release date, minimum client version, SDK versions, compatibility window, deprecation, replacement, migration guide, and sunset. Deprecation rejects a sunset shorter than the compatibility window and queues a customer notification. Compatibility checks return `426 CLIENT_UPGRADE_REQUIRED` below the minimum client and `410 API_VERSION_SUNSET` after sunset. Supporting multiple active API versions at the routing layer remains a deployment responsibility.
