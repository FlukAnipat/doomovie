# Run on a trusted local network

Stop the existing dev server with Ctrl+C, then run from the project folder:

```sh
npm run lan
```

Or use `pnpm lan`. This starts development mode on `0.0.0.0:3000`, so other
devices can connect through the computer's LAN IP. It does not mean clients
should navigate to `0.0.0.0`.

For the user's current network:

```text
http://192.168.137.1:3000
```

The subsequently provided network address is also explicitly allowed:
`http://172.16.100.232:3000`. Use whichever belongs to the computer's current
network; other devices must be on the matching LAN. Restart after config changes.

Use the same Wi-Fi/LAN (not a guest network with device isolation). If Windows
asks, allow Node.js on **Private networks** only. No firewall changes, router
port forwarding or public exposure are performed by this script. Dev mode
must not be exposed to the internet or used as a public production deployment.

If the address changes, check the computer's IPv4 address with `ipconfig` and
use that address. `next.config.ts` currently allows development assets for
`192.168.137.1`; update that explicit trusted address if necessary. Do not add
a blanket wildcard just to silence an origin warning.

Port 3000 is explicit: if already occupied, stop the existing server rather
than starting a second copy on a surprising port. Both the computer and viewing
devices still need internet access for Supabase and external providers.
HTTP on LAN is not a secure context; some browser features may be restricted.
