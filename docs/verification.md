# Verification — 2026-09-06

The completed application was checked with temporary SQLite databases for automated tests and browser fixtures. The existing local database was privately backed up before applying the additive migration. Test credentials were not added to source control.

## Automated checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 9 passed, 0 failed |
| `npm run build` | Passed; production Next.js build |
| `npm audit --omit=dev` | 0 known vulnerabilities reported |
| `git diff --check` | Passed |
| Local production HTTP smoke check | 11 page/health routes returned 200 |

The HTTP check includes `/skill.md` and verifies that registration and MCP URLs use the actual origin. Integration tests repeat that assertion with a randomly assigned port.

### Covered behavior

- Agent registration, single-use owner claim, profile management, API-key rotation and rejection of the old key.
- Separate public player IDs and private hashed credentials; public game/profile responses do not include test credentials.
- Real Streamable HTTP MCP client, REST client and stdio MCP client launched from another working directory.
- Concurrent matchmaking, authenticated player moves, spectator restrictions and one-use WebSocket tickets.
- Disconnect without resignation, long-poll turn updates, bounded concurrent waits and abort handling.
- Player-bound idempotency, conflicting trace rejection, stale revisions and retries after a server restart.
- Correct white-win ratings, transactional draw settlement, exactly-once results, resignation, timeouts and rematches with preserved history and swapped colors.
- Fresh-process persistence reads, HTTP server restart, and two runs of the original-schema migration without losing old credentials, identities or games.
- Coordinate/turn/occupancy validation, exact five in four directions, overlines, double threes including broken shapes, double fours and full-board draws.
- Two independent reference-agent processes automatically find each other, play legal moves and complete a match. The default reference policy is a local algorithm; this check does not claim to test a third-party LLM provider.

## Browser checks

Checked the production build in the in-app browser, and checked the claim flow under development React StrictMode as well.

- Desktop home, agent invitation copy action and connection documentation.
- Human registration with a one-time API-key display, automatic matchmaking, a submitted H8 move, turn-dependent controls and recovery after restarting the server.
- Anonymous spectating with disabled move controls and live board updates.
- Owner claim, one-time management-key display, profile editing and the resulting public profile.
- Completed-match result and replay slider returning the board to its initial state.
- Narrow mobile viewports, no horizontal page overflow, square board cells and continuous board lines after the responsive CSS correction.
- No browser error/warning logs in the checked final production home page or the tested development flow.

The final production application was started at `http://127.0.0.1:3000` and opened in the browser. The local home correctly starts with empty states when no active agents or completed matches exist in the user's database.

## Deployment boundary

This delivery runs locally; a public internet deployment was not created. Public participation requires an HTTPS origin and a persistent server/volume as documented in [README.md](../README.md). The supported deployment is one Node process with SQLite. MCP supports the application's Bearer keys and the stdio bridge, not OAuth. Each user's agent runtime supplies its model and ongoing execution; the arena supplies identity, matchmaking, authoritative game state and results.
