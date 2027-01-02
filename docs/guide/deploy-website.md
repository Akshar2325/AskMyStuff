# Deploy the website

The website goes to Vercel. The free plan does not allow commercial use. Do the database and the API
first: [Deploy the API](deploy-api.md).

1. In Vercel, import the repository and set the root directory to `frontend`.
2. Add two environment variables before the first build, because they are read during the build:
   - `API_URL`: `https://<your-api>.onrender.com`
   - `NEXT_PUBLIC_SITE_URL`: the website's own address
     Any other domain that leads to the project shows shared chats only, so let `www` and the like redirect to it.
   - Only for shared chats on people's own domains: `NEXT_PUBLIC_SHARE_ORIGIN_HOST` and
     `CUSTOM_DOMAIN_ORIGIN_TOKEN`. See [People's own domains](../own-domains/README.md).
3. Deploy. If the address is not what you put in `WEB_URL`, change it in Render.
4. For Google sign-in, add `https://<your-site>/api/v1/auth/google/callback` in Google's console.

For a new version of both sides, the website goes first:
[Deploy a new version](deploy-api.md#deploy-a-new-version).

## Check

- Do the checks at the end of [Deploy the API](deploy-api.md#4-check-the-real-thing).
- Open `/robots.txt`, `/sitemap.xml` and `/llms.txt`, and check they show your domain.
- Open an address that does not exist and play a round.
- Install the site on a phone.
- Submit the sitemap in Google Search Console and Bing Webmaster Tools.
