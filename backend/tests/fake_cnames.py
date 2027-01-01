"""Mock the proposed provider contract. No request leaves the computer."""

import json

import httpx

OURS = "example.edge.cnames.dev."


class FakeCnames:
    def __init__(self) -> None:
        self.attached: dict[str, str] = {}
        self.refuses: set[str] = set()
        self.leads_here: set[str] = set()
        self.https: set[str] = set()
        self.txt: dict[str, str] = {}
        self.down: int | None = None
        self.calls: list[str] = []

    def works(self, name: str) -> None:
        self.leads_here.add(name)
        self.https.add(name)

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert request.url.host == "api.cnames.dev"
        assert request.headers["authorization"] == "Bearer token"
        self.calls.append(f"{request.method} {request.url.path}")
        if self.down == 0:
            raise httpx.ConnectTimeout("no answer")
        if self.down:
            return httpx.Response(self.down, json={"success": False})
        if request.method == "POST":
            body = json.loads(request.content)
            assert body["origin_id"] == "org_1"
            name = body["domain"]
            if name in self.refuses or name in self.attached:
                return httpx.Response(409, json={"success": False})
            self.attached[name] = f"id-{name}"
            return self._domain(name)
        provider_id = request.url.path.rsplit("/", 1)[-1]
        name = next((n for n, ident in self.attached.items() if ident == provider_id), None)
        if not name:
            return httpx.Response(404, json={"success": False})
        if request.method == "DELETE":
            del self.attached[name]
            return httpx.Response(204)
        return self._domain(name)

    def _domain(self, name):
        return httpx.Response(
            200,
            json={
                "success": True,
                "data": {
                    "id": self.attached[name],
                    "domain": name,
                    "origin_id": "org_1",
                    "status": "active" if name in self.https else "pending",
                    "dns_records": [{"type": "CNAME", "name": name, "value": OURS}],
                },
            },
        )
