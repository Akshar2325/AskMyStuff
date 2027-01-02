# Caddy for people's own domains

The files for a small server that stands in front of the website for domains such as `chat.customer.com`.

**How to set it up, step by step:** [docs/own-domains/caddy.md](../../docs/own-domains/caddy.md)

| File | What it is |
|---|---|
| `setup.sh` | Installs Docker, if it is missing, checks `.env` and starts Caddy |
| `.env.example` | Copy it to `.env` and write in the address of the API and your email |
| `docker-compose.yml` | Runs Caddy and keeps its certificates |
| `Caddyfile` | Which domains get a certificate, and where visits go |
