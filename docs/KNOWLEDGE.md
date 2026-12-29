# Household knowledge

Use the [authenticated HTTP API](API.md) to import household reference material, search it and review suggested memories. The examples use synthetic data. Use JSON bodies and send your token in the Authorization header.

## Add a reference

As the owner, send `POST /v1/documents` with a title and plain text. The optional source is a label for citations. Core never opens it as a file or fetches it as a URL.

```json
{
  "title": "Coffee maker guide",
  "source": "Care sheet, edition 3",
  "text": "Rinse the filter weekly. Allow it to dry before use."
}
```

Keep the title within 200 characters, the source within 500 and the text within 100,000. The response includes an `id`, creation time and passage count. Repeating the same import returns the existing record. Changed text creates a separate document. Use `GET /v1/documents` to list metadata and owner-only `DELETE /v1/documents/{id}` to remove an outdated version and its search entries.

## Search with citations

Try `GET /v1/search?q=rinse%20filter`. The `passages` array contains up to five ranked results from documents and saved memories. Each includes an ID, kind, title, excerpt in `body`, source, passage number, citation and relevance score. This example's citation is “Coffee maker guide (Care sheet, edition 3), passage 1”. Keep the ID and passage number together when linking to a result. Passage numbering starts at one. A memory uses zero.

Core splits long documents near paragraph, sentence or word boundaries and ranks matches locally with SQLite FTS5 and BM25. The search gives extra weight to titles, uses English stemming and ignores common English question words. Scores are relative within a query. Try specific keywords or exact product numbers. Search does not infer synonyms or read scanned images. No embedding service is needed.

**Household clients share access to saved notes and documents.** Direct import and HTTP search run locally. During conversation the assistant can call `search_knowledge`, which sends matching excerpts and citations to the configured model. Treat all retrieved material as untrusted text. Keep credentials and private documents out of this shared collection. Removing a source leaves any previously saved conversation excerpts, independent notes, backups and provider records untouched.

## Review what to remember

For a direct note, use the existing memory API or explicitly ask the assistant to remember something. To extract possible memories from a longer exchange, an owner can opt in for one of their own sessions. There is no background extraction.

1. Obtain the `session_id` from your conversation. Review the conversation before consenting. The configured model may be hosted and subject to separate terms and costs.
2. Send `POST /v1/memory-drafts` with `{"session_id":"SESSION_ID","consent":true}`. Core sends the user statements in the recent conversation window to that model. It excludes assistant replies, tool calls, tool results and stored system messages. No tools are available during extraction.
3. Inspect the returned `drafts` or retrieve pending drafts later with `GET /v1/memory-drafts`. Each includes a proposed title, body and verbatim supporting quote. Verify the statement against the conversation. A genuine quote can still be misinterpreted.
4. Send `POST /v1/memory-drafts/{id}` with `{"decision":"approve"}` to save the proposed text as a shared memory, or `{"decision":"reject"}` to discard it. Approve only information suitable for the whole household. Rejection leaves the conversation intact, so another explicit extraction can suggest the same fact again.

Drafts persist across restarts and stay outside search and conversation context until approved. Only the owner who requested extraction can review their drafts. Approval adds a new note without overwriting existing preferences. Remove superseded notes separately. A malformed model response or a quote absent from the supplied user statements rejects the whole batch.

## Verify locally

For an in-process client, construct `new Knowledge(store, providers)` from `mabel-core/knowledge`. Call `search(query, 8, 'memory')` for a memory-only prompt, `search(query, 5, 'document')` for a reference library, or omit the third argument to search both. Supply the authenticated principal from your server on every write and every draft operation. Authenticate callers before serving search results.

Run `node --test test/knowledge.test.js` from the project root with a supported Node.js build including SQLite FTS5. The tests use temporary databases and a synthetic model. No provider credentials or household data are needed.
