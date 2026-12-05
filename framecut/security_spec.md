# CutPulse Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Account-Only Storage**: Firestore ONLY stores `/users/{userId}` (`UserProfile`). Uploaded videos, clips, stills, and exported files are NEVER written to Firestore.
2. **Strict PII Isolation**: A `/users/{userId}` document may only be read (`get`), created, updated, or deleted by the verified authenticated owner (`request.auth.uid == userId`). `list` queries on `/users` are strictly forbidden (`allow list: if false`) to prevent user enumeration or email scraping.
3. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **Immutable Core Fields**: `uid` and `createdAt` cannot be modified after creation. `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on both create and update.
5. **No Shadow Fields or Privilege Escalation**: Exact key allowlisting (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update) blocks shadow fields such as `role`, `isAdmin`, `videos`, or `plan`.
6. **Path ID & Volumetric Bounds**: All IDs match `^[a-zA-Z0-9_\\-]+$` (max 128 chars). Every string field has strict `.size()` bounds matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `get(/users/userA)` with `auth == null` -> DENIED.
2. **Cross-User PII Read**: `get(/users/userB)` signed in as `userA` -> DENIED.
3. **Collection Enumeration**: `list(/users)` signed in as `userA` -> DENIED.
4. **Unverified Email Create**: `create(/users/userA)` with `email_verified: false` -> DENIED.
5. **UID Spoofing on Create**: `create(/users/userA)` with `{ uid: "userB", ... }` -> DENIED.
6. **Shadow Field Injection (Privilege Escalation)**: `create(/users/userA)` including `{ isAdmin: true, role: "admin" }` -> DENIED.
7. **Media Payload Injection**: `create(/users/userA)` including `{ uploadedVideos: [...] }` -> DENIED.
8. **Backdated Client Timestamp**: `create(/users/userA)` where `createdAt != request.time` -> DENIED.
9. **Immutable Field Mutation**: `update(/users/userA)` modifying `createdAt` or `uid` -> DENIED.
10. **Value Poisoning (Oversized String)**: `update(/users/userA)` with `displayName` of 500 characters -> DENIED.
11. **Path ID Poisoning**: `create(/users/bad..id$123)` -> DENIED.
12. **Cross-User Delete**: `delete(/users/userB)` signed in as `userA` -> DENIED.
