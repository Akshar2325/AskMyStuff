# Shared chats on people's own domains

With this, Settings offers **"Your own domain"**. Someone connects `chat.customer.com`, and their shared chats open
there with their name and logo. Without it, shared chats open at the address of the website only.
What people see and the rules behind it: [Sharing](../features/sharing.md#on-a-domain-of-ones-own).

## Two ways, and which to take

Something has to stand in front of the website with the certificate of each domain. Vercel only answers for
names it knows, and no domain of a user is added there.

```
chat.customer.com ──> Custom Domain API, or your Caddy server ──> one address at Vercel ──> shared chats only
```

| | [Custom Domain API](custom-domain-api.md) | [A server of your own with Caddy](caddy.md) |
|---|---|---|
| What it is | A service of another company | A small server that you rent and look after |
| Cost | Free for 25 domains, no card | About €5 a month for the server |
| Domains | 25 for all people together on the free plan | As many as you allow, 200 by default |
| `customer.com` without a subdomain | No | Yes |
| You have to do | Set it up once | Set it up once, then updates and watching it |
| If it stops | All domains connected through it stop | The same |
| Tried with real domains | **Yes**, in January 2027 | Only on one computer so far |

**Start with Custom Domain API.** Take Caddy when you need more domains or do not want another company in between.

With both on, people choose in Settings and see how many places each way has left. A full one cannot be chosen.
The places are counted in the database (`own_domains`), so a restart of the API or the website changes nothing.

The main website never goes through either of them. If one stops, the normal links go on.

## What both need

One more address for the website, such as `shares-askmystuff.example.com`. It leads to the same Vercel project and
shows shared chats and nothing else: no sign-in, no app, no API. You add it once, not for each user. Each guide says how.

**Why not the main address?** Then `chat.customer.com/sign-in` would show the real sign-in page on a stranger's domain.
The website refuses to build with the main address here.

## Settings at a glance

| Where | Name | For |
|---|---|---|
| Vercel | `NEXT_PUBLIC_SHARE_ORIGIN_HOST` | Both |
| Vercel | `CUSTOM_DOMAIN_ORIGIN_TOKEN` | Custom Domain API |
| Render | `CUSTOM_DOMAIN_API_KEY`, `MAX_OWN_DOMAINS` | Custom Domain API |
| Render | `CADDY_HOST`, `MAX_CADDY_DOMAINS` | Caddy |
| The server | `API_URL`, `SHARE_ORIGIN`, `ACME_EMAIL` | Caddy |
