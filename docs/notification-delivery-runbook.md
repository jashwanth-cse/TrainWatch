# Notification delivery runbook

TrainWatch checks seats every five minutes and dispatches queued notifications every two minutes. A threshold can be crossed between checks, so the first observed state may already be RAC or WL. Never describe an alert as a reservation or a guaranteed early warning.

## Delivery states

- `notificationOutbox/{id}` remains the source of truth for an alert event. Old records with `status=delivered` remain readable.
- New `deliveryStage=accepted_by_fcm` means FCM accepted at least one send. It does **not** mean the device displayed the push.
- `deliveryDetails.acceptedTokenHashes` contains short SHA-256 fingerprints, never raw tokens. A partial send stays pending and retries only tokens without prior FCM acceptance.
- `failed` and `lastError` mean the retry budget or registration window was exhausted. Check the structured `trainwatch.services.notification_dispatcher` events for the same notification ID.
- New alerts include `data.expires_at`. FCM holds a push for at most 24 hours and no later than the train's departure. Delayed pushes ask the rider to check current availability; old seat counts are not presented as current.

## Investigate a missed alert

1. Confirm the user's watch journey date, train, class, quota, condition, `lastCheckedAt`, and `lastObservation`. Compare with the five-minute Scheduler job. Avoid assuming a threshold was observed merely because a later state crossed it.
2. Locate the outbox record by `watchId`. Compare `createdAt`, `sentAt`, `status`, `deliveryStage`, `attempts`, `lastError`, and `deliveryDetails`.
3. Check `users/{uid}/devices` for active registrations and `updatedAt`. Do not print or log `fcmToken`. Registration time is not proof of Android notification permission or channel state.
4. Search Cloud Logging for `notification_id` and events `fcm_accepted`, `fcm_retry`, `fcm_rejected`, `no_registered_device`, `reminder_query_failed`, and `reminder_check_failed`.
5. If FCM accepted the send, device receipt/display remains unknown on existing APKs. Test the affected phone's permission, channel, and Android notification record. Do not blindly resend accepted messages: that can create duplicates.

## Operations and cost

The outbox query uses the existing ready composite index on `status` and `leaseUntil`; it reads at most the configured batch size instead of scanning completed records. Claims use a Firestore update-time precondition. Each event uses one outbox document; normal seat polls create no new delivery documents. Retries update that document only when due. The Terraform log metric and email alert count only exceptional delivery/check events, not every successful poll.

`REQUIRE_REGISTERED_DEVICE_FOR_ALERTS=true` is the default for staging and production. It rejects *new* watches when the owner has no active backend FCM registration. Existing watches remain untouched. Set it to `false` to roll back this guard without changing the APK.

## Release verification

1. Run the backend pre-push suite and Terraform validation. Confirm the notification outbox index is `READY` before deploying code.
2. Deploy through the normal staging-to-main workflow. Apply the Terraform monitoring change once with a real `alert_notification_email`, then confirm its email channel is verified.
3. Create an isolated test watch for one test account. Simulate AVL above threshold, AVL below threshold, and AVL-to-RAC. Confirm one outbox record per transition and a matching structured delivery event.
4. Test one device with permission allowed, denied, app foreground/background, and phone offline/online. FCM acceptance and Android display are separate checks. Test token invalidation and two-device partial acceptance with fakes before any live test.

## Limit

No backend-only change can prove that an existing APK received or displayed a notification. A later APK can add an authenticated device receipt and a visible notification-health check. [FCM delivery documentation](https://firebase.google.com/docs/cloud-messaging/understand-delivery) explains the available aggregate and exported delivery metrics.
