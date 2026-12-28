# Security Specification — Orbis Bank Firestore Rules

## 1. Data Invariants
1. **Default Deny**: All unmatched paths deny read and write operations.
2. **Verified Identity**: Write operations and private reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **Owner & Admin Isolation**: Every alliance document and subcollection document is tied to an immutable `ownerId` matching `request.auth.uid`, unless the caller is a verified admin (`letskeeptrying101@gmail.com` with `email_verified == true` or listed in `/admins/{uid}`).
4. **Master Gate Relational Sync**: Subcollections under `/alliances/{allianceId}/...` check that `/alliances/{allianceId}` exists and that the caller owns the parent alliance or is an admin.
5. **No API Keys in Firestore**: Alliance, bot, sender, and member Politics & War API keys are never allowed in Firestore documents (enforced via `keys().hasOnly(...)`).
6. **Immutable Audit Records**: `/transactions`, `/syncLogs` cannot be modified or deleted by non-admins; `createdAt`, `ownerId`, and `allianceId` are immutable on all updates.
7. **Terminal State Locking**: Transfer requests in `completed`, `rejected`, or `cancelled` states and support tickets in `resolved` state cannot be mutated by non-admins.
8. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on update.
9. **Path Variable Hardening**: Every single-doc `get`/`create`/`update`/`delete` checks `isValidId(id)` (`size <= 128`, `^[a-zA-Z0-9_\-]+$`).
10. **PII Isolation**: User emails and full display names live strictly in `/users/{userId}/private/info`, readable only by the owner or an admin.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Identity Spoofing on Alliance Create**: `{ "ownerId": "victim_uid", "side": "main_alliance", "gameAllianceId": 15888, "name": "Spoof", "memberCount": 1, "bankAccessMode": "alliance_bank", "cash": 0, "createdAt": "SERVER", "updatedAt": "SERVER" }`
2. **Shadow Field / API Key Injection**: Valid alliance payload + `{ "apiKey": "stolen_pnw_key_123" }`
3. **Self-Assigned Admin Role on User Profile Create**: `/users/attacker` `{ "ownerId": "attacker", "displayLabel": "Me", "role": "admin", "createdAt": "SERVER", "updatedAt": "SERVER" }`
4. **Unverified Admin Email Spoof**: Caller with `email: "letskeeptrying101@gmail.com"`, `email_verified: false` reading `/alliances/main_15888`
5. **PII Cross-User Read**: Authenticated user `alice` reading `/users/bob/private/info`
6. **Blanket List Scraping**: User `alice` running `list` on `/alliances` without `where('ownerId', '==', 'alice')`
7. **ID Poisoning**: Creating `/alliances/` with a 200-char ID or ID containing spaces/`$`
8. **Orphan Subcollection Create**: Creating `/alliances/nonexistent/members/nat_1` when parent does not exist
9. **Terminal Transfer Mutation**: Non-admin updating `/alliances/main_15888/transferRequests/req_1` when existing `status == "completed"`
10. **Immutable Timestamp Forgery**: Creating a member with client-supplied `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`
11. **Value Poisoning on Update**: Updating `cash` on `/alliances/main_15888` to `"not_a_number"` or a huge string
12. **Tag Array Flood**: Creating a transaction with `tags` containing 50 strings (exceeds `size() <= 10`)

## 3. Master Source of Truth
- `/alliances/{allianceId}` governs access to `/members`, `/transactions`, `/transferRequests`, `/supportTickets`, and `/syncLogs`.
- `/admins/{uid}` + verified owner email govern admin privileges.
