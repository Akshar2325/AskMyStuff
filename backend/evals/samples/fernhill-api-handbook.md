# Fernhill API handbook

This handbook is for developers who build on the Fernhill scheduling API.

## Authentication

Every request needs an API key in the `X-Fernhill-Key` header. Keys that start with `fh_test_` work only in the sandbox. Keys that start with `fh_live_` work in production.

A key can be rotated from the dashboard. After a rotation the old key keeps working for 72 hours, so you can deploy the new one without downtime.

## Rate limits

The API allows 600 requests per minute for each key. Bulk endpoints count as ten requests.

When you go over the limit, the API returns status 429 with a `Retry-After` header in seconds. Wait for that time before you try again.

## Pagination

List endpoints return 50 items by default and at most 200. Pass the `cursor` value from the last response to get the next page. A cursor expires after 15 minutes.

## Errors

Errors use standard HTTP status codes. Status 409 means that the booking overlaps with another booking. Status 422 means that a field is missing or has the wrong format.

Every error response has a `request_id`. Include it when you contact support.

## Webhooks

Fernhill sends a webhook when a booking is created, moved or cancelled. Each webhook is signed with HMAC-SHA256 in the `X-Fernhill-Signature` header.

Your endpoint must answer with status 200 within 10 seconds. If it does not, Fernhill tries again up to 8 times over 24 hours, with longer waits each time.

## Versioning

The API version is a date, such as `2026-04-01`. Each version is supported for 18 months after the next version is released.

## Support

Email support answers within one business day. For production outages, use the pager link in the dashboard, which reaches an engineer at any hour.
