# Staging mobile API authentication rollout

## Request identities

- Mobile API requests carry a Firebase Auth ID token in `Authorization: Bearer` and a Firebase App Check token in `X-Firebase-AppCheck`.
- FastAPI verifies the ID token, App Check signature, and the allowlisted Android Firebase App ID before route discovery, watch, or device operations.
- Cloud Scheduler continues to send Google OIDC to the internal dispatcher. Internal routes accept only the expected Scheduler service account and Cloud Run audience.
- The Cloud Run service must allow unauthenticated *invocation* so mobile requests reach FastAPI. This does not make the mobile API routes anonymous.

## GitHub APK Firebase configuration

- Firebase project: `trainwatch`; Android package: `com.trainwatch.app`; Firebase Android App ID: `1:141132468573:android:78ddb455cc67de20f458b4`.
- Anonymous Authentication is enabled. Google sign-in is optional.
- Register the SHA-256 fingerprint of **each** APK signing certificate used for distribution. The public v2.5.0 GitHub APK uses `5F:D5:5F:DF:10:D5:8E:61:C0:B1:54:F0:3A:8E:80:F4:C7:A7:76:8B:22:A1:FB:7D:A7:A7:BA:20:A3:E9:90:17`.
- For Play Integrity App Check, allow unrecognized versions, do not require Play licensing, and require `MEETS_DEVICE_INTEGRITY`. This is necessary for GitHub-installed APKs. Play Integrity API must be enabled.
- Production APKs use the native Play Integrity provider. Development builds use a Firebase App Check debug token; store it in EAS secrets or a local environment, never in Git.
- Set `APP_CHECK_ALLOWED_APP_IDS` on the staging Cloud Run service to the Android Firebase App ID. The staging deploy script requires this value.
- `trainwatchapi.cloud.run` maps to `trainwatch-api-staging`; ensure the build-branch `EXPO_PUBLIC_TRAINWATCH_API_URL` secret points to that hostname or the service URL before the owner builds the APK.

## Test gate

1. Run `python scripts/check_secrets.py` and `python scripts/pre_push.py` from the repository root. The pre-push pipeline runs backend coverage, mypy, mobile tests, TypeScript, and lint.
2. Run `terraform fmt -check -recursive infra/terraform` and `terraform validate` after `terraform init -backend=false`.
3. Verify a local Android build and push only the verified staging commit. After review, the project owner opens a PR and pushes to `build`, where the existing GitHub runner runs EAS local. Verify the resulting APK's signing certificate is registered in Firebase, then install it from outside Google Play on a real device.
4. Verify anonymous sign-in and App Check issuance, route discovery, watch CRUD, device registration, and an FCM alert triggered by the five-minute Scheduler job.
5. Verify that missing App Check, wrong Firebase App ID, missing Firebase user token, and wrong Scheduler identity are rejected without logging tokens.
6. Shift traffic only to the tested staging revision, then enable public Cloud Run invocation. Check Cloud Run and Scheduler logs. Only the project owner advances the commit to `build` after staging review.

## Existing device-ID watches

Older watches use an unauthenticated device ID as their owner. That ID is not proof of ownership and cannot safely be exchanged for a Firebase UID. Existing watches will continue to dispatch until expiry. Users recreate them in the updated app. Do not add a device-ID claim endpoint because it would permit impersonation.
