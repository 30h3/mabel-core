# Optional search connectors

Core works without either service. An operator can enable one or both with
environment variables in the local .env file. Recreate the Core container
after changing the environment. Keep this file private. The URLs below
are placeholders for services you operate.

~~~dotenv
CORE_SEARCH_URL=https://search.example.invalid/search
CORE_MAIL_SEARCH_URL=https://mail.example.invalid/search
~~~

Use the full HTTP or HTTPS search endpoint, without embedded credentials,
query parameters or a fragment. Prefer HTTPS. Use plain HTTP only inside
a trusted isolated network. Configure access control on both services.
Core sends GET requests with search terms in the query string. Disable or
redact URL logging at these services and any intervening proxies.

## Web search

Enable JSON responses on your own SearXNG instance. Set CORE_SEARCH_URL
to its /search endpoint. A member or owner can type either of these requests.

- /web how to repair a bicycle puncture
- Search the web for how to repair a bicycle puncture

Only an explicit request makes the search_web tool available to the model.
The tool takes no arguments. Core sends the user's search terms as q with
format=json, at most once per turn. It never follows result links or scrapes
pages. It returns up to five titles, URLs and snippets to the model. Treat
these as untrusted search results and check the sources before relying on them.

Your configured model sees the request and any returned snippets. Core keeps
this search turn separate from saved history, household notes and device
tools. The search service may forward the terms to its configured search
engines. Avoid including private or household information.

## Read-only mail search

An owner can type /mail lamp warranty or Search my mail for lamp warranty.
Use this explicit command format. Ordinary conversation about mail follows
the normal model path. The explicit mail command bypasses the model and
conversation history. Results are returned to the authenticated owner.
Anyone who has the owner credential has the same access.

Set CORE_MAIL_SEARCH_URL to a private read-only HTTP service you control.
Core does not include a mailbox server or require a particular mail vendor.
The optional CORE_MAIL_SEARCH_TOKEN is a bearer token for that service.
Use a narrowly scoped search credential. Keep account passwords outside Core.

For the sample command, the service should accept this request.

~~~http
GET /search?q=lamp+warranty&limit=5 HTTP/1.1
Accept: application/json
~~~

If configured, Core includes an Authorization bearer header. Return HTTP 200
with Content-Type application/json and an object in this format.

~~~json
{
  "results": [
    {"from":"Example shop","subject":"Lamp warranty","date":"2026-02-03"}
  ]
}
~~~

Return an empty results array for no matches. The service should search only
the intended mailbox without changing read status. Return just the three
header fields. Core displays at most five results and ignores other fields.
There is no send, forward, mark, archive, delete or attachment operation.

## Limits and troubleshooting

Both connectors reject redirects and responses above 256 KiB. Search terms
must be one line of at most 300 characters. Requests time out after eight
seconds. Errors are intentionally generic to avoid exposing query strings,
endpoint details or credentials. Check endpoint reachability, JSON support,
authorization and timeouts from the Core network. The automated connector
tests use simulated responses and require no accounts or external services.
