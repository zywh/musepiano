# Security Policy

## Supported versions

Only the latest state of the `main` branch (and the live deployment built from it) is supported with security fixes.

## Reporting a vulnerability

Please report vulnerabilities **privately** — do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting:
**https://github.com/zywh/musepiano/security/advisories/new**

Include what you found, how to reproduce it, and the impact you believe it has. You can expect an acknowledgement within a few days. Once a fix is ready, the advisory will be published and credited to you (unless you prefer to stay anonymous).

## Scope notes

- **Room codes are session identifiers, not credentials.** Anyone who knows the room code of an open player page can send playback commands to that page while it is open. That is by design (it is how an AI on another device reaches your page) — treat your room code like a meeting link: share it only with the people and AI clients you are using.
- **Private rooms.** The organiser can set a password. The server stores only a salted PBKDF2 hash of it, and limits wrong guesses. The organiser's browser keeps the password to show it in the invitation. Members then use a random room key, which is part of the MCP address the page copies: anyone with that address can control the room, so share it accordingly. Changing the password changes the key.
- **Organiser's key.** The QR code under **Connect the organiser's phone** carries a second key that allows changing the room settings. In the link it follows the `#`, so it is not sent with the page request. In the organiser's MCP address it is a query parameter.
- Score files are parsed in the browser. In Practice Mode they stay there; the Worker / Durable Object layer only relays control messages and state.
- **Songs added to a karaoke queue are uploaded** to the room's Durable Object so that the playing device can fetch them. Anyone in the room can fetch them too. They are deleted when removed from the queue, or 24 hours after the room was last used, also if a page is still open in it.
- When a person or an AI opens a link, the Worker fetches that HTTPS address and passes on only score and zip files. Files opened this way in Practice Mode are not stored on the server.
- **Limits against abuse.** Requests, new rooms and uploads are limited per network address and for the whole site (see `src/guard.ts`). To count them, the server keeps network addresses until midnight UTC.
- **Visit statistics.** musepiano.ca uses Google Analytics, which sets cookies. The page reports its path without the room code, password or keys, and advertising features are off. Copies of the site on another address load nothing from Google Analytics.
- Reports about the hosted instance at musepiano.ca are welcome through the same private channel.
