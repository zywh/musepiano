# Security Policy

## Supported versions

Only the latest state of the `main` branch (and the live deployment built from it) is supported with security fixes.

## Reporting a vulnerability

Please report vulnerabilities **privately** — do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting:
**https://github.com/zywh/musepiano/security/advisories/new**

Include what you found, how to reproduce it, and the impact you believe it has. You can expect an acknowledgement within a few days. Once a fix is ready, the advisory will be published and credited to you (unless you prefer to stay anonymous).

## Scope notes

- **Room codes are session identifiers, not credentials.** Anyone who knows the room code of an open player page can send playback commands to that page while it is open. That is by design (it is how an AI on another device reaches your page) — treat your room code like a meeting link: share it only with the AI/client you are using, and close the page to end the session.
- The player runs entirely in the browser and processes score files locally; the Worker/ Durable Object layer only relays control messages and state between the MCP endpoint and the page in the same room.
- Reports about the hosted instance at piano.onswitch.ca are welcome through the same private channel.
