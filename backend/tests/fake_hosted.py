"""Plays Custom Domain API, DNS and the domains themselves. No request leaves the computer."""

import json

import httpx

OURS = "edge.customdomainapi.com"
CHALLENGE = "_custom-domain-challenge"


class FakeHosted:
    def __init__(self) -> None:
        self.attached: dict[str, str] = {}
        self.proofs: dict[str, int] = {}  # each one that is made gets a new TXT record
        self.refuses: set[str] = set()
        self.leads_here: set[str] = set()
        self.https: set[str] = set()
        self.nameless: set[str] = set()  # the website does not get their name
        self.txt: dict[str, str] = {}
        self.dns_silent = False
        self.down: int | None = None  # a status, or 0 for no connection
        self.code = "some_code"
        self.slow = False  # does what it is asked, and answers too late
        self.calls: list[str] = []
        self.visits: list[str] = []
        self.sent: dict = {}

    def works(self, name: str) -> None:
        self.leads_here.add(name)
        self.https.add(name)

    async def has_record(self, name: str, kind: str, value: str) -> bool | None:
        if self.dns_silent:
            return None
        return self.txt.get(name) == value if kind == "TXT" else name in self.leads_here

    async def visit(self, url: str, max_bytes: int) -> dict:
        from app.core.errors import AppError

        name = url.removeprefix("https://").removesuffix("/share/domain.json")
        self.visits.append(name)
        if name not in self.leads_here or name not in self.https or name not in self.attached:
            raise AppError(422, "web_no_answer", "No answer.")
        domain = "shares-origin.example.com" if name in self.nameless else name
        return {"site": "askmystuff", "domain": domain}

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert request.url.host == "edge.customdomainapi.com"
        assert request.headers["authorization"] == "Bearer token"
        self.calls.append(f"{request.method} {request.url.path}")
        if self.down == 0:
            raise httpx.ConnectTimeout("no connection")
        if self.down:
            error = {"error": {"code": self.code, "message": "no"}}
            return httpx.Response(self.down, json=error)
        response = self._answer(request)
        if self.slow:
            raise httpx.ReadTimeout("too late")
        return response

    def _answer(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/v1/domains" and request.method == "POST":
            self.sent = json.loads(request.content)
            name = self.sent["hostname"]
            assert self.sent == {"hostname": name, "reference": name}
            if name in self.refuses or name in self.attached:
                return httpx.Response(409, json={"error": {"code": "hostname_already_claimed"}})
            self.attached[name] = f"id-{name}"
            self.proofs[name] = self.proofs.get(name, 0) + 1
            return httpx.Response(201, json=self._domain(name))
        if request.url.path == "/v1/domains":
            wanted = request.url.params["reference"]
            items = [self._domain(name) for name in self.attached if name == wanted]
            return httpx.Response(200, json={"items": items, "limit": 50, "offset": 0})
        provider_id, _, action = request.url.path.removeprefix("/v1/domains/").partition("/")
        name = next((n for n, ident in self.attached.items() if ident == provider_id), None)
        if not name:
            return httpx.Response(404, json={"error": {"code": "domain_not_found"}})
        if request.method == "DELETE":
            gone = self._domain(name) | {"status": "deleting", "dns_records": []}
            del self.attached[name]
            return httpx.Response(202, json=gone)
        assert action in ("", "checks")
        return httpx.Response(202 if action else 200, json=self._domain(name))

    def _domain(self, name: str) -> dict:
        proves = f"custom-domain-verify={self.proofs.get(name, 0)}"
        return {
            "id": self.attached[name],
            "hostname": name,
            "reference": name,
            "status": "ready" if name in self.leads_here else "pending_dns",
            "dns_records": [
                {"name": f"{CHALLENGE}.{name}", "type": "TXT", "value": proves, "help": "…"},
                {"name": name, "type": "CNAME", "value": OURS, "help": "…"},
            ],
        }
