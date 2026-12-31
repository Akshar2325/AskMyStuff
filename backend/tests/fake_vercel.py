"""A stand-in for Vercel, for DNS and for the domains themselves. No request leaves the computer."""

import json

import httpx

OURS = "abc123.vercel-dns-017.com."
SITE = "http://localhost:3000"


class FakeVercel:
    def __init__(self) -> None:
        self.attached: dict[str, bool] = {}  # name: verified
        self.used_elsewhere: set[str] = set()  # Vercel wants a TXT record for these
        self.refuses: set[str] = set()
        self.leads_here: set[str] = set()  # DNS is right
        self.https: set[str] = set()  # the certificate is there
        self.txt: dict[str, str] = {}
        self.down: int | None = None  # the status it answers everything with, 0 for no answer
        self.calls: list[str] = []

    def works(self, name: str) -> None:
        self.leads_here.add(name)
        self.https.add(name)

    def handle(self, request: httpx.Request) -> httpx.Response:
        if request.url.host != "api.vercel.com":
            return self._visit(request)
        assert request.headers["authorization"] == "Bearer token"
        assert request.url.params["teamId"] == "team_1"
        self.calls.append(f"{request.method} {request.url.path}")
        if self.down == 0:
            raise httpx.ConnectTimeout("no answer")
        if self.down:
            return _no(self.down, "down", invalidToken=self.down == 403)
        parts = request.url.path.split("/")
        if parts[1] == "v6":
            assert request.url.params["projectIdOrName"] == "prj_1"
            return self._config(parts[3])
        assert parts[3] == "prj_1"
        if request.method == "POST" and parts[-1] == "domains":
            return self._add(json.loads(request.content)["name"])
        name = parts[5]
        if name not in self.attached:
            return _no(404, "not_found")
        if request.method == "DELETE":
            del self.attached[name]
            return httpx.Response(200, json={})
        if parts[-1] == "verify":
            if self.txt.get(f"_vercel.{_apex(name)}") != f"vc-domain-verify={name},1":
                return _no(400, "missing_txt_record")
            self.attached[name] = True
        return self._domain(name)

    def _visit(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(f"visit {request.url.host}")
        assert request.url.scheme == "https"
        if request.url.host not in self.https:
            raise httpx.ConnectError("no certificate")
        return httpx.Response(307, headers={"location": f"{SITE}/"})

    def _add(self, name: str) -> httpx.Response:
        if name in self.refuses or name in self.attached:
            return _no(409, "domain_already_in_use")
        self.attached[name] = name not in self.used_elsewhere
        return self._domain(name)

    def _domain(self, name: str) -> httpx.Response:
        body = {"name": name, "apexName": _apex(name), "projectId": "prj_1"}
        body["verified"] = self.attached[name]
        if not self.attached[name]:
            body["verification"] = [
                {
                    "type": "TXT",
                    "domain": f"_vercel.{_apex(name)}",
                    "value": f"vc-domain-verify={name},1",
                    "reason": "pending_domain_verification",
                }
            ]
        return httpx.Response(200, json=body)

    def _config(self, name: str) -> httpx.Response:
        here = name in self.leads_here
        return httpx.Response(
            200,
            json={
                "configuredBy": "CNAME" if here else None,
                "misconfigured": not here,
                "acceptedChallenges": [],
                "recommendedCNAME": [
                    {"rank": 2, "value": "cname.vercel-dns.com."},
                    {"rank": 1, "value": OURS},
                ],
                "recommendedIPv4": [{"rank": 1, "value": ["216.198.79.1", "64.29.17.1"]}],
            },
        )


def _apex(name: str) -> str:
    return ".".join(name.split(".")[-2:])


def _no(status: int, code: str, **more) -> httpx.Response:
    return httpx.Response(status, json={"error": {"code": code, **more}})
