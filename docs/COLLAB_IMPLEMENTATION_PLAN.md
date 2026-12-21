# Collaboration audit and frontend plan

## Findings

Two backend paths exist. Start with bundle-file collaboration in the existing /b/{code} editor. Workshops are a separate product with admission and moderation. Share transport and editor synchronization where possible, while keeping their policies separate.

The database check was a read-only information_schema.columns query against the PostgreSQL database configured in the local .env. Other environments were not verified. No database changes were made.

| Area | State |
| --- | --- |
| Workshop tables | rooms, room_participants, room_join_requests, operation_log and document_snapshots are all missing. Their DDL is in ot_collab/db/schema.sql. db/connection.py does not create them. |
| Bundle tables | bundles, bundle_text_files and bundle_binary_files exist. The text table has the encoded_content, code and other fields used by the socket. Bundle access tables were not queried. |
| Backend | Socket routers, OT primitives, Redis state, moderation handlers and a conditional grace sweeper exist. Several paths need integration and durability work. |
| Frontend | static/collab contains a workshop-oriented scaffold. It is not imported by static/editor/main.js and does not match the wire protocol. Bundle tree, tabs, split editor, modal and theme components already exist. |

## Current behavior

### Bundle files

The text bundle page uses templates/index.html. BundleController.loadSharedBundle fetches /api/bundle/{code} and the editor loads the selected file. The socket /collab/ws/bundle-file/{file_id} resolves a canonical UUID and uses bundle_file:{uuid} as the Redis room identifier. Each file is independent. Binary bundles stay in the preview flow.

The socket authenticates a session, derives owner or participant and can_edit, initializes Redis from decompressed database content, and sends join_approved with content, revision, users, your_role and can_edit. It accepts operations and cursors. The shared handler acknowledges the sender and broadcasts edits to others. On last disconnect the router attempts to compress and flush content to the file row.

With admin_only, logged-in link holders can view and the owner can edit. With anyone, authenticated link holders can edit and rename files. Adding, deleting and changing permissions remain owner actions. Bundle files do not have workshop admission, cohosts or host grace.

### Workshops

POST /collab/rooms creates an empty room with an optional password. GET /collab/active and /collab/rooms/{id} provide discovery and metadata. The workshop socket checks a password and requests approval for new participants, then seeds presence and sends a snapshot. Handlers exist for approval, kick, mute, cohost, lock, password and close. The intended host grace period is five minutes. The sweeper runs when ENABLE_ROOMS is true and also implements a 24-hour expiry.

The dispatcher handles operations, cursors, approve/reject, kick, mute/unmute and close. It does not dispatch the imported cohost, lock/unlock or password handlers. The join path does not enforce the lock. No workshop page or dashboard integration was found. Creation currently has no initial document input.

## Backend prerequisites

1. **Authentication and access.** Login uses an HttpOnly session_id cookie. Both socket routers require a query parameter that browser JavaScript cannot read from that cookie. Authenticate same-origin sockets using the cookie and validate Origin. Avoid putting tokens in URLs. Enforce bundle expiry and bundle/file password access on socket admission and flush. Verify the target file belongs to the named bundle on flush. Recheck permissions when they change.
2. **Wire contract.** The scaffold sends uppercase OP with rev and op.type. The server expects lowercase op, room_id, op_id, client_revision and op.op_type. Replies use lowercase message names. Create shared fixtures for messages. ACKs include the transformed op and revision. Specify no-op ACK behavior. Agree on offset units: CodeMirror uses UTF-16 offsets and Python strings use Unicode code points.
3. **Concurrency.** The server reads and transforms history before writing Redis. WATCH is issued on a different client context from the transaction pipeline. Serialize transform and apply per room on the current single process, or implement a correctly retried atomic transaction. Test deterministic tie-breaking, reject invalid revisions and define a resync response when history is unavailable.
4. **Durability.** The shared operation handler schedules operation_log inserts and snapshots for bundle identifiers such as bundle_file:..., which cannot be parsed as UUIDs. Bundle persistence should target bundle_text_files.encoded_content. Add a server-owned dirty/periodic flush and final flush. Retain state for retry on failure and prevent stale flushes from overwriting newer content. Track the actual last editor. The current last-disconnect path deletes Redis keys even if the flush failed. Stop full-content PUTs from the share action during live editing.
5. **Connections.** The registry stores one socket per user, so a second tab replaces the first and either disconnect can remove the other. Track connections independently and remove user presence only when their last connection closes. Exclude the sending socket from broadcasts. Order snapshot and subscription consistently. The current architecture is single-instance; horizontal scaling needs shared broadcast and join signaling.
6. **Workshop completion.** Use a reviewed migration for the five missing tables when workshops are in scope. Add missing dispatch cases and lock enforcement. Bind approval to the correct room and request, and resolve timeouts durably. Recovery currently loads a snapshot without replaying later operations. Insert operations carry a length while the SQL constraint requires NULL. Fix persistence ordering, replay and idempotency. Ensure an unauthorized close cannot disconnect the caller or announce closure. The sweeper references an unimported async_redis and sends room_closed for an expiry warning.
7. **Environment.** The local core/redis_client.py targets localhost. Verify hosted configuration separately. ENABLE_ROOMS gates the sweeper while the routers are registered unconditionally. Gate workshop entry points consistently and use a separate rollout control for bundle collaboration.

## Interface

Keep the CodeAlive header, bundle sidebar, tabs, split layout, CodeMirror 6, theme tokens, icons, and existing modal/toast styles. Add a compact connection indicator and participant avatar stack beside Share. The stack opens a small popover with names, colors, roles and read-only state for the active file. On narrow screens show a count and an accessible popover. Support keyboard navigation, focus return and live announcements.

Show Connecting, Syncing, Live, Reconnecting, Read-only and Changes pending as appropriate. Server acknowledgement and durable save are different. Show Saved only after a durable persistence signal exists. Provide retry for recoverable failures and sign-in for expired sessions. Keep the editor visible while disconnected.

## Module plan

| Existing location | Responsibility |
| --- | --- |
| static/collab/transport.js | Accept a socket endpoint, use cookie authentication after the server change, parse lowercase messages, classify terminal closes, and use cancellable exponential backoff with jitter. Stop timers on disposal. Add heartbeat when the server supports ping/pong. Report failed sends. |
| static/collab/engine.js | Keep confirmed revision, one in-flight operation and a local queue. Rebase both in-flight and pending operations against remote edits, and map incoming edits through local changes before applying them. Match ACKs by op_id, check revision continuity and reconcile transformed or no-op ACKs. Keep the engine independent of the DOM. |
| static/collab/adapter.js | Use vendored CodeMirror state/view packages and transaction annotations. Convert multi-range changes and replacements into correctly ordered operations. Mark remote transactions using Transaction.remote and Transaction.addToHistory. Render remote carets with state fields, effects and decorations. EditorView.remote is not the correct annotation. |
| static/collab/room.js | Own one file session, load the server snapshot, route messages, coordinate read-only state and dispose resources on switch. Add a small presence module and room state store. |
| static/editor/editor.js | Add collaboration hooks to the existing main and secondary editor factories. Reconfigure the read-only compartment and EditorView.editable as needed. Preserve language loading, search, history, image widgets and highlights. |
| static/editor/main.js and static/features/bundle/bundle.js | Start collaboration for persisted text files in shared bundles. Connect session switching to the active file callback and split panes. Keep local drafts and binary files on their current paths. Copy links without writing file content. Gate structural controls by ownership and edit rights. |

Prefer the vendored CodeMirror 6 primitives and existing import map. ChangeSet.map can help map positions, but test its conflict semantics against the Python transform rules. Adopt @codemirror/collab only if its authority protocol is made compatible with the existing server.

## Interaction details

- Keep the editor read-only until join_approved supplies authoritative content and revision. Apply the snapshot as a remote transaction. Derive editability from connection state, can_edit and mute state.
- Apply local edits immediately, enqueue operations and send one at a time with a UUID. Batch adjacent inserts only when sequential semantics are preserved. Rebase pending changes before dispatching remote edits. Never echo remote changes.
- Throttle cursor updates to roughly 50–100 ms. Agree on line and column units. Render colored carets with names and remove them on leave. Map positions through edits. The current protocol has no selection ranges.
- On disconnect, freeze editing and show reconnect status. Preserve local text and outstanding operations until reconciliation is proven. If the server cannot establish whether an in-flight edit was accepted, offer a recoverable local copy and an explicit discard/reapply flow. Add server idempotency before automatic retries.
- On file switch, stop outgoing edits, drain acknowledgements and await durable flush when needed. Guard against late responses from the previous session. A split pane showing another file needs its own session and adapter. Two panes showing the same file should share a session.
- Read-only viewers receive live changes and presence. Disable unavailable controls. Keep link copying available. Use the existing modal pattern for password prompts and wait for server-confirmed access.

## Workshop extension

After the backend work, add Workshops to the existing workspace navigation and list /collab/active. Use the existing modal pattern for title and optional password. Decide how initial editor content enters a room before exposing creation. Route to the same editor shell.

Show the password form on password_required and a waiting state during approval. Give reasons on rejection or timeout. Host and cohost see pending requests and permitted moderation actions. Host-only actions include cohost assignment, password and close. Host/cohost can lock or unlock. Show the grace countdown and freeze editing until the host returns. End the session on closure or kick. Invitations currently point to /workshop/{id}, which needs a page.

## Delivery and verification

1. Fix authorization and persistence, and write protocol fixtures and backend tests using disposable PostgreSQL and Redis. Do not run scripts/migrate_bundle_schema.py to add workshop tables. It drops bundle tables.
2. Implement transport and the pure synchronization engine with tests shared against Python examples. Cover inserts, deletes, replacements, overlap, equal positions, Unicode, multiple ranges, no-op ACKs and revision gaps.
3. Integrate one text file in the existing bundle editor. Test independent authenticated browser contexts, concurrent edits, read-only access, refresh, network loss, password denial and restart after flush. Reopen from PostgreSQL to verify persistence.
4. Add presence, tab switching and split panes. Test rapid switches, two tabs for one user, rename and language changes, closing with pending edits and link copying. Check keyboard and mobile behavior.
5. Add the workshop migration and UI after verifying its lifecycle. Test approval, lock, password changes, moderation, host grace and closure. Roll out behind a separate flag.

## Verification performed

The read-only database query confirmed the table findings above. The baseline pytest run returned 6 passed and 6 failed. Five failures reference removed static/editor*.js paths. The remaining test hit a MongoDB DNS failure during app import in the sandbox. No collaboration integration tests were found. Live collaboration was not exercised.
