# Bright Smile Dental website

This repository contains the Next.js website for a fictional dental clinic.
It includes the clinic pages, account and appointment screens, chat, and the
optional browser voice client. FastAPI and the LiveKit worker live in the
[AI Dental Assistant repository](https://github.com/Abdullah-habib0/AI-dental-assistant).

## Local setup

Use Node.js 20.9 or newer and npm. Run these commands from the website repository
in PowerShell. Copy the example only on a fresh checkout.

```powershell
npm.cmd ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Configure `.env.local` before starting the site.

| Variable | Value |
| --- | --- |
| `API_URL` | FastAPI origin, such as `http://127.0.0.1:8000`. The server adds `/api/v1`. |
| `FRONTEND_SECRET` | Same secret as the FastAPI environment. Keep it server-side. |
| `NEXT_PUBLIC_VOICE_ENABLED` | Set to `true` before building to show the voice controls. Defaults to `false`. |

Start FastAPI in a separate terminal. Run `npm.cmd run dev` here and open
[localhost on port 3000](http://localhost:3000). A browser call also needs a
configured backend with voice enabled and an active LiveKit receptionist.
Use fictional data for testing.

## Build and deploy

Run `npm.cmd run lint` and `npm.cmd run build`. Use `npm.cmd start` to serve
the production build. Deploy the repository root on a host with a Next.js
server. Server Actions, login cookies and the chat and voice routes require
the server at runtime.

Set the same three variables on the host, using an HTTPS API origin reachable
from the hosted website. Keep database credentials, Groq and LiveKit keys,
and the voice service secret in their respective backend services. The browser
receives a short-lived room token from `/api/voice/token`. The server forwards the current
login to FastAPI when creating the room. Signed-in callers can manage their account
appointments. Guests use the fictional mobile number they booked with. Changes
require a completed spoken summary and a separate, explicit confirmation.
