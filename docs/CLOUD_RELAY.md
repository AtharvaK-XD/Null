# Cloud relay

The easiest way to connect the Null phone app to your desktop. It works from any
network (mobile data, college Wi-Fi, a different city) with no Tailscale, no IP
addresses and no firewall prompts.

It is a small Cloudflare Worker (`apps/relay-cloud`) that you deploy once to your
own free Cloudflare account. It runs on Cloudflare's free plan.

## Deploy (once)

```bash
git pull
pnpm install
pnpm relay:deploy
```

The first time, a browser opens to sign in to Cloudflare (create a free account
if you have none). When it finishes it prints an address like
`https://null-relay.<you>.workers.dev`. Open it in a browser: it should say
"Null relay is running".

## Connect

1. Null desktop → Devices → Relay: choose **Cloud**, paste the address, press
   **Turn on relay**.
2. Press **Show pairing code** and scan it with the phone app.
3. Check the 6-digit code matches on both screens and approve.

The phone remembers the relay from the pairing code; you do this once.

## Security

- Frames are end-to-end encrypted between the desktop and each paired phone
  (X25519 + XChaCha20-Poly1305, signed commands). The relay forwards ciphertext
  and stores nothing.
- Rooms are 128-bit random ids shared only through the pairing QR code.
- The worker is public, so it rate-limits each socket (400 frames per 10 s),
  caps messages at 1 MiB and rooms at 16 sockets.
- Your AI plan logins never leave the desktop.
