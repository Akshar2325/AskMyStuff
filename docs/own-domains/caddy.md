# Own domains through a server of your own with Caddy

A small server that stands in front of the website for domains such as `chat.customer.com`. It has their
certificates and passes each visit on. In Settings, people choose between this and Custom Domain API. The main website does
not go through it, so it goes on when this server stops. Not sure if this is the right way?
[Compare it with Custom Domain API](README.md).

The files are in [`deploy/caddy/`](../../deploy/caddy/).

```
chat.customer.com ──> this server (Caddy, https) ──> shares-askmystuff.aksharbhesaniya.com (Vercel) ──> shared chats only
                            │
                            └── "Is this domain proven?" ──> the API (Render)
```

> **Tried:** these files with the real Caddy 2.11.9, the real website and the real API on one computer, with
> certificates of its own. **Not tried yet:** a real server with Let's Encrypt. Step 5 shows if it works.

## What you need

| | |
|---|---|
| Memory | 512 MB is enough. Caddy took 15 MB without domains, 23 MB with 50 and 52 MB with 1,000, with little traffic |
| Disk | 10 GB. 1,000 certificates took 16 MB |
| System | Ubuntu 24.04 or Debian 12, x86 or ARM |
| Database | None. Certificates are files in a Docker volume. Which domain is whose is in the database of the API |
| Network | A fixed public IPv4 address, and ports 80 and 443 open to everyone |
| Running | All the time. A server that sleeps is no use here |

### Where to get a server

Prices and rules are from January 2027. Look again before you begin.

| | What is free | Card | Mind |
|---|---|---|---|
| [AWS](https://aws.amazon.com/free/free-tier-faqs/) | $100 for a new account, for 6 months at most | Not for most new accounts | The public address costs $0.005 an hour, from that money. After the 6 months the account closes |
| [Google Cloud](https://docs.cloud.google.com/free/docs/free-cloud-features) | One `e2-micro` in three US regions, without an end | Yes | The public address costs $0.005 an hour, and only 1 GB of traffic a month is free |
| [Hetzner](https://www.hetzner.com/cloud/) and others | Nothing | Usually | From about €5.50 a month without tax |

The free ones are good for a trial and for learning. For people who rely on their domain, pay for a small server.
**Set a budget alarm** at AWS or Google on the first day.

## The addresses

| | Address | |
|---|---|---|
| Website | https://askmystuff.aksharbhesaniya.com | is there |
| API | The address of your service at Render, the same as `API_URL` in Vercel | is there |
| Shared chats only | `shares-askmystuff.aksharbhesaniya.com` | **new**, leads to Vercel, step 1 |
| This server | `domains.aksharbhesaniya.com` | **new**, leads to the VPS, step 3 |
| Code | https://github.com/Akshar2325/AskMyStuff | public, so no sign-in is needed to clone it |

Running a copy of your own? Put your addresses in the place of these everywhere.

## 1. The address at Vercel

Custom Domain API and Caddy both use it, so it is needed once. If you did it for Custom Domain API with
another name, keep that name and write it into `.env` as well.

1. In Vercel, open the project of the website, then Settings, Domains. Add `shares-askmystuff.aksharbhesaniya.com`,
   without a redirect.
2. Add the DNS record that Vercel shows, where you manage `aksharbhesaniya.com`.
3. In Settings, Environment Variables, set `NEXT_PUBLIC_SHARE_ORIGIN_HOST` to `shares-askmystuff.aksharbhesaniya.com`.
   **Deploy again now**, because it is read while the website is built. Until then this address shows the whole website
   with its sign-in page, and Chrome may warn of a copy.
4. Check: https://shares-askmystuff.aksharbhesaniya.com/share/domain.json has `"site":"askmystuff"` in it, and
   https://shares-askmystuff.aksharbhesaniya.com/app is "not found".

## 2. The server

1. Make the server with Ubuntu 24.04, the smallest size, and your SSH key.
2. Give it a **fixed** address: "Elastic IP" at AWS, a "static external IP address" at Google. Elsewhere it usually has one.
3. In the firewall on the website of the provider (at AWS the "security group"), let everyone reach **TCP 80, TCP 443
   and UDP 443**, and only yourself TCP 22.

## 3. Its name

Where you manage `aksharbhesaniya.com`, add an **A record**: name `domains`, value the address of the server.
People's domains will lead to `domains.aksharbhesaniya.com`. So you can move to another server later and change only this
one record. At Cloudflare, set it to "DNS only".

## 4. Settings

**On the API (Render), before you start Caddy:**

| Name | Value |
|---|---|
| `CADDY_HOST` | `domains.aksharbhesaniya.com` |
| `WEB_URL` | Check that it is exactly `https://askmystuff.aksharbhesaniya.com` |
| `MAX_CADDY_DOMAINS` | `0` for now: nobody is offered it until you tried it |

**On the server:**

```bash
git clone https://github.com/Akshar2325/AskMyStuff.git
cd AskMyStuff/deploy/caddy
cp .env.example .env
nano .env            # write in the address of the API and your email
sudo ./setup.sh      # installs Docker, if it is missing, and starts Caddy
```

Only this folder is needed. From your own computer, `scp -r deploy/caddy ubuntu@domains.aksharbhesaniya.com:` works too.

## 5. Try it

Open https://domains.aksharbhesaniya.com/share/domain.json. The first time takes a few seconds, and a sleeping API up to a
minute. It has to say:

```json
{ "site": "askmystuff", "domain": "domains.aksharbhesaniya.com" }
```

Then the certificate, the way to Vercel and the header are right. Now set `MAX_CADDY_DOMAINS` to `200` in Render. In
Settings, connect a subdomain of a domain of yours that is **not** `aksharbhesaniya.com`, because that one is refused. Choose "Our
own server (Caddy)", add both records and wait for "Working". Share a chat and open its link in a private window. `/app`, `/sign-in`,
`/api/v1/health` and `/mcp` on that domain must be "not found".

## Looking after it

| | |
|---|---|
| See what it does | `docker compose logs -f` |
| A change in `.env` or `Caddyfile` | `docker compose up -d --force-recreate` |
| A new version of Caddy | Change the number in `docker-compose.yml`, then `docker compose up -d` |
| Updates of the system | `sudo apt install unattended-upgrades` once. Restart the server when it asks for it |
| Another server | Do steps 2 and 4 there, then change the A record. Certificates are made again by themselves. People who connected a **whole** domain have the address itself in their DNS and have to change it |
| Stop offering it | `MAX_CADDY_DOMAINS=0`. Domains that are connected go on |
| Turn it off | Empty `CADDY_HOST`. Its domains stop at once, and the normal links go on |

`docker compose down -v` deletes all certificates. Let's Encrypt gives only a few new ones for the same name each week,
so leave out the `-v`.

## When something does not work

| | |
|---|---|
| The browser says that the connection is not secure or cannot be made | Caddy has no certificate. Look in its log for the name. Either the API said no (the TXT record is missing, or `CADDY_HOST` is not the name of the server), or ports 80 and 443 are closed, or DNS does not lead here yet |
| It stays so for an hour | Let's Encrypt stops answering for a while after many failures. Repair the cause, and wait |
| `domain.json` shows `shares-askmystuff.aksharbhesaniya.com` | The header is missing. Use the `Caddyfile` from this folder |
| "This page is not available right now" | Caddy works, and Vercel does not answer under the name from step 1. Check it in Vercel, and `SHARE_ORIGIN` in `.env` |
| After a restart of the server all domains are down for a minute | Caddy asks the API before it uses a certificate again, and the free API at Render was asleep. It goes on by itself. A paid API does not sleep |

## How it is kept safe

- A certificate is only made for a domain whose owner added our TXT record (`GET /api/v1/own-domain/allowed`). Otherwise
  anyone could make this server ask for certificates until Let's Encrypt gives it none.
- Visitors reach one address of the website that shows shared chats and nothing else. They can only read.
- A visitor cannot claim another domain: Caddy writes the header itself. Cookies are not passed on in either direction.
- Nothing secret is on the server. There is no key and no password of the app in `.env`.
