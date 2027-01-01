"""Plays CNAMEs.dev, DNS and the domains themselves. No request leaves the computer."""

import json

import httpx

OURS = "example.edge.cnames.dev."


class FakeCnames:
    def __init__(self) -> None:
        self.attached: dict[str, str] = {}
        self.refuses: set[str] = set()
        self.leads_here: set[str] = set()
        self.https: set[str] = set()
        self.nameless: set[str] = set()  # CNAMEs.dev does not send their name along
        self.txt: dict[str, str] = {}
        self.dns_silent = False
        self.down: int | None = None  # a status, or 0 for no connection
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
        assert request.url.host == "api.cnames.dev"
        assert request.headers["authorization"] == "Bearer token"
        self.calls.append(f"{request.method} {request.url.path}")
        if self.down == 0:
            raise httpx.ConnectTimeout("no connection")
        if self.down:
            error = {"success": False, "error": "no", "code": "some_code"}
            return httpx.Response(self.down, json=error)
        response = self._answer(request)
        if self.slow:
            raise httpx.ReadTimeout("too late")
        return response

    def _answer(self, request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            self.sent = json.loads(request.content)
            assert self.sent["origin_id"] == "org_1"
            name = self.sent["domain"]
            if name in self.refuses or name in self.attached:
                return httpx.Response(409, json={"success": False, "code": "taken"})
            self.attached[name] = f"id-{name}"
            return self._ok(self._domain(name))
        if request.url.path == "/v1/domains":
            return self._ok([self._domain(name) for name in self.attached])
        provider_id = request.url.path.rsplit("/", 1)[-1]
        name = next((n for n, ident in self.attached.items() if ident == provider_id), None)
        if not name:
            return httpx.Response(404, json={"success": False, "code": "not_found"})
        if request.method == "DELETE":
            del self.attached[name]
            return httpx.Response(204)
        return self._ok(self._domain(name))

    def _ok(self, data) -> httpx.Response:
        return httpx.Response(200, json={"success": True, "data": data})

    def _domain(self, name: str) -> dict:
        return {
            "id": self.attached[name],
            "domain": name,
            "origin_id": "org_1",
            "status": "active" if name in self.leads_here else "pending",
            "dns_records": [{"type": "CNAME", "name": name, "value": OURS}],
        }
