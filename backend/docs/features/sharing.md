# Sharing a chat by link

"Share" above a chat makes a link. Everyone who has it can read a copy of the chat, without an account.

**The copy is of that moment.** What is written later stays private. When the chat has changed, the same
window offers "Update link", which puts the chat as it is now behind the same link.

| People with the link see | They never see |
|---|---|
| The title and the date of the copy | The owner's name or email |
| Questions and finished answers | Answers that failed, and their questions |
| For each source: number, file name, page, section and the quoted sentences | The file, the rest of the passage, any id |
| | What was searched, ratings, memory, other chats |

The window lists the names of the quoted files before the link is made, because they are easy to forget.

**Turning it off** works at once, in the same window or under "Shared links" in Settings, which can also
turn off all of them. Sharing the chat again makes a new link, and the old one stays dead. Deleting the
chat, its project or the account turns the link off too. What people have already saved or copied cannot
be taken back.

**Deleting a file does not change a copy.** The lines it quotes stay until the link is off. The window that
deletes a file says how many links quote it.

**A chat cannot be shared** while it is empty or an answer is being written.

**Search engines** are told not to list these pages, and the pages do not tell other sites their address.
A link preview shows the title of the chat and our picture, never a question or an answer.

The link has no language in it. Each visitor sees the page around the chat in their own language, and the
chat as it was written.

The token in the link has 256 random bits, so it cannot be guessed.

## On a domain of one's own

When the owner of this website has set up [Custom Domain API](../guide/connect-keys.md#custom-domain-api-for-peoples-own-domains) or a
server with [Caddy](../../../deploy/caddy/README.md), Settings has "Your own domain". One subdomain for each person, two DNS records, and shared chats open there too. Through Caddy it can be a whole domain. The page `/docs/own-domain` explains it for people.

| Address | Opens |
|---|---|
| `https://chat.example.com/share/<token>` | A chat of the owner of this domain, never one of anybody else |
| `https://chat.example.com/lease` | The same, by a short name. Others can guess it, and the window says so |
| `https://chat.example.com/` | Leads to the website |
| Anything else there, also `/api` | 404. No sign-in and no app are on someone else's domain |

The normal link stays as it is and goes on working. "Turn off" ends all addresses of a chat at once.

**The look.** A name, a logo, a preview picture for messengers and the colour of the highlighter, only on the own
domain. Every page there ends with "Made with AskMyStuff" and a link to the website. Pictures are PNG, JPEG
or WebP up to 2 MB. They are read by content, drawn again small, and stored without anything else that was
in the file.

**How a domain gets there**

| State | Meaning |
|---|---|
| `waiting` | DNS records are missing. Settings shows exactly which, as Custom Domain API names them |
| `securing` | DNS is right, but `https://` does not lead to this website yet |
| `working` | The API opened `https://` of the domain, and our page there knew its name. Only now are chats served |
| `broken` | It worked, and does not any more |

Settings looks every 15 seconds while it is open, and once a minute after five minutes. The API looks by
itself every 10 minutes, or every 3 hours when a domain works. When the service does not answer, nothing changes.

**Two ways.** Something has to stand in front of the website with the certificate of each domain: Custom Domain API, or a server
of ours with Caddy. With both on, people choose when they connect, and `own_domains.provider` remembers it. Each has its
own limit, and a full one cannot be chosen. To change, remove the domain and connect it again. Caddy asks
`GET /own-domain/allowed` before it gets a certificate, and the answer is yes only while the TXT record is there.

**Whose name it is.** Every connection needs a TXT record (`_custom-domain-challenge.…`, or `_askmystuff.…` with Caddy) with a new value, also when the name leads
here already: someone may only have forgotten an old record, and without the proof anyone could put a page there. The
record has to stay. If DNS does not answer, a domain that works stays on. Our own domain with
all its subdomains, `vercel.app`, IP addresses, local names and public suffixes such as `co.uk` are refused.

**The host is only a claim.** The website tells the API which domain a visitor used. It reads the name from the
header `X-Custom-Domain-Assertion`, or `X-AskMyStuff-Customer-Host` from Caddy, and does not check the signature, so it
needs no secret. Lying about it gains
nothing, because it can only make less visible: the chat has to belong to the owner of that domain.

**The end.** Removing a domain, deleting the account, 7 days without working or 30 days broken take it off
the service. If that does not answer, the row stays without an owner, serves nothing, and is tried again.

Sign-in, Google, passkeys and the links in emails belong to the address in `WEB_URL` and never use such a domain.
