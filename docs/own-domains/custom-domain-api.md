# Own domains through Custom Domain API

[Custom Domain API](https://customdomainapi.com) stands in front of the website for people's domains. It makes their
certificates and passes each visit on. The free plan has 25 domains and needs no card. Not sure if this is the right
way? [Compare it with Caddy](README.md).

It takes about half an hour. **Keep the order:** the API key in step 7 shows the feature to everybody, so it comes last.

In the examples, `shares-askmystuff.example.com` is the extra address of the website, and `chat.customer.com` is the domain
of a user. Put your own names in their place.

## The three values that are easy to mix up

| In the dashboard | Looks like | Where it goes |
|---|---|---|
| **Response body**, on the page Origin | Random letters | **Vercel**, as `CUSTOM_DOMAIN_ORIGIN_TOKEN`. Not a secret |
| **API key**, on the page API keys | `cd_…` | **Render**, as `CUSTOM_DOMAIN_API_KEY`. Secret, like a password |
| **Assertion key**, on the page Origin | `app_…` | **Nowhere.** It only has to exist |

The API key lets our API add and remove domains. The assertion key is for the other direction: the service signs a note
on each visit that says which domain it is for. The website reads the name in the note and does not check the signature,
so it needs no secret ([why that is safe](../features/sharing.md#on-a-domain-of-ones-own)).

## 1. Make an account

Sign up at https://app.customdomainapi.com and open **Free**. "Edges" are for the paid plans. Use the account for this
website only, because every domain in it counts.

## 2. Add the extra address in Vercel

1. Open the project of the website, then **Settings, Domains**. Add `shares-askmystuff.example.com`, without a redirect.
2. Add the DNS record that Vercel shows, where you manage your domain. Wait until Vercel says it is valid.
3. In **Settings, Environment Variables**, for Production, set `NEXT_PUBLIC_SHARE_ORIGIN_HOST` to
   `shares-askmystuff.example.com`, without `https://`.
4. **Deploy again now**, before you go on.

> Do not leave out the deployment. Until then this address shows the whole website with its sign-in page, like a copy
> of it on another name. Chrome may then warn of a "Dangerous site" there.

Check: `https://shares-askmystuff.example.com/app` is "not found".

## 3. Add the origin

1. In Custom Domain API, open **Origin** and add `shares-askmystuff.example.com`.
2. Copy the **Response body**. In Vercel, set `CUSTOM_DOMAIN_ORIGIN_TOKEN` to it and **deploy again**.
3. Check: `https://shares-askmystuff.example.com/.well-known/custom-domain-origin-verification` shows exactly this text.
4. Press **Verify and use**. It changes to "Receives traffic".

If you delete the origin and add it again, it gets a **new** text, and point 2 has to be done again.

## 4. Switch on "behind a CDN or proxy"

On the same page:

1. Press **"My origin is behind a CDN or proxy: send its own name"**. A box opens.
2. In the box, press **"My app is ready: switch"**. The first button alone changes nothing.
3. Check the line above: the edge now sends `Host: shares-askmystuff.example.com`.

**Press it once only.** Afterwards the same button switches it back off. Without this setting Vercel is asked for the
domain of the user, does not know it and answers `DEPLOYMENT_NOT_FOUND`.

## 5. Make the assertion key

On the same page, press **Get your assertion key**. It says "Signing". There is nothing to copy.

## 6. Make the API key

On **API keys**, make one and keep it somewhere safe. It is shown once.

You can try it on your computer first. Put it into `.env` in the main folder as `CUSTOM_DOMAIN_API_KEY`, and use a name
that you own and that leads nowhere:

```bash
cd backend
uv run python -m app.domains.try_hosted chat.example.org
```

It adds the name, reads it, looks for it in the list and removes it again, and prints every answer.

## 7. Turn the feature on

In Render, open the API, then **Environment**, and add:

| Name | Value |
|---|---|
| `CUSTOM_DOMAIN_API_KEY` | The `cd_…` key. Never in Vercel |
| `MAX_OWN_DOMAINS` | `25`, the free plan. It is also used when you leave this out |

`WEB_URL` must be the exact address of the website. Save, and wait until the service is live again. Now everybody sees
"Your own domain" in Settings.

## 8. Try it like a user

Use a subdomain of a domain that is **not** the one of the website, because its own subdomains are refused.

1. In AskMyStuff, open **Settings, Your own domain**, type `chat.customer.com` and press Connect. Do it here and not in
   the dashboard, or AskMyStuff does not know about it.
2. Where you manage that domain, add both records that Settings shows:

   | Type | Name | Value |
   |---|---|---|
   | TXT | `_custom-domain-challenge.chat` | `custom-domain-verify=…` |
   | CNAME | `chat` | `edge.customdomainapi.com` |

   **At Cloudflare, set the CNAME to "DNS only"**, so that the cloud is grey. It is fine that Cloudflare shows the TXT
   value in quotes.
3. Wait for **"Working"**. It often takes a few minutes. It is only said after the API opened the domain itself over
   https, and our page there knew its name.
4. Share a chat, choose the domain and open the link in a private window.
5. On that domain, `/app`, `/sign-in`, `/api/v1/health` and `/mcp` must be "not found".
6. Turn the link off, and remove the domain in Settings. Both end at once.

Both DNS records have to stay. The service looks at them again and again, and stops the domain when one is missing.

## When something does not work

Open the domain in the dashboard under **Domains**. It has four checks, and each says what is wrong. After a repair,
press **Recheck now**: by itself the service waits longer after each failed try, up to an hour.

| You see | Do this |
|---|---|
| **Ownership** failing, "none is this registration's value" | Compare the TXT value. If it is right, wait five minutes: an older value is still remembered. Connecting the domain again makes a new value |
| **Routing** failing | The CNAME is missing, leads elsewhere, or an A record has the same name |
| **Certificate** stays pending, or the browser shows error 525 | The cloud at Cloudflare is orange. Set the CNAME to "DNS only" |
| **Origin** failing, "answered HTTP 404 on the workspace path" | Step 4 is missing. Or the website was built without `NEXT_PUBLIC_SHARE_ORIGIN_HOST`, or step 5 is missing |
| All four pass, and the page shows 403 | The service has not looked again yet. Press Recheck now |
| "Verify and use" fails | The address in step 3 does not show the text of the dashboard. Set it in Vercel and deploy again |
| Settings has no "Your own domain" | The API has no `CUSTOM_DOMAIN_API_KEY`, or did not restart |
| Settings stays at "Setting up HTTPS" | The dashboard says which check fails |
| Chrome warns of a "Dangerous site" at the extra address | See the note in step 2. When `/app` is "not found" there, look for the domain in Google Search Console under Security issues and ask for a review, or [report the mistake](https://safebrowsing.google.com/safebrowsing/report_error/) |

What the log of the API says:

| Line | Meaning |
|---|---|
| `custom domain api said no` | The status is next to it. 401: the key is wrong or was revoked. `domain_limit_reached`: the account is full. 429: too many requests, wait a minute |
| `custom domain api did not answer` | Nothing changes, and it is tried again |
| `no place for another domain` | `MAX_OWN_DOMAINS` is reached |
| `the website does not get the name of the domain` | The visit came without the note of step 5 |

## Good to know

- **Limits.** `MAX_OWN_DOMAINS` is for all people together. Raise it only together with the plan. 100 GB a month are
  included; above that it gets slower and costs nothing. All visitors arrive from the addresses of the service, so
  each domain has a limit of its own, 240 visits a minute.
- **When an answer gets lost.** A domain that was made although no answer came keeps a row without an owner. It serves
  nothing, and the API removes it at the service by itself.
- **No promise.** The free plan has no guaranteed uptime. If the service stops, the normal links go on.

## Turn it off

First let people remove their domains, or remove them in the dashboard, because the API no longer does it afterwards.
Then delete `CUSTOM_DOMAIN_API_KEY` in Render. The domains stop at once, and the normal links go on.
