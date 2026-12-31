"""A phone or laptop that keeps passkeys, as far as the API can tell. It signs with a real key."""

import hashlib
import json
import os

from cbor2 import dumps
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import bytes_to_base64url

PRESENT, VERIFIED, NEW_KEY = 0x01, 0x04, 0x40


class Device:
    def __init__(self, counts: bool = False):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.id = os.urandom(16)
        self.user_handle = None
        self.counts = counts  # synced passkeys do not count
        self.used = 0
        # Tests change these to play an attacker or a broken device.
        self.origin = "http://localhost:3000"
        self.flags = PRESENT | VERIFIED

    def _data(self, site: str, extra: int = 0) -> bytes:
        self.used += self.counts
        head = hashlib.sha256(site.encode()).digest() + bytes([self.flags | extra])
        return head + self.used.to_bytes(4, "big")

    def _answer(self, kind: str, challenge: str, response: dict) -> tuple[dict, bytes]:
        client = {"type": f"webauthn.{kind}", "challenge": challenge, "origin": self.origin}
        client_data = json.dumps(client).encode()
        name = bytes_to_base64url(self.id)
        response = {"clientDataJSON": bytes_to_base64url(client_data)} | response
        answer = {"id": name, "rawId": name, "type": "public-key", "response": response}
        return answer, hashlib.sha256(client_data).digest()

    def create(self, options: dict) -> dict:
        """navigator.credentials.create()"""
        self.user_handle = options["user"]["id"]
        point = self.key.public_key().public_numbers()
        public_key = dumps(
            {1: 2, 3: -7, -1: 1, -2: point.x.to_bytes(32, "big"), -3: point.y.to_bytes(32, "big")}
        )
        key = bytes(16) + len(self.id).to_bytes(2, "big") + self.id + public_key
        data = self._data(options["rp"]["id"], NEW_KEY) + key
        attestation = dumps({"fmt": "none", "attStmt": {}, "authData": data})
        response = {
            "attestationObject": bytes_to_base64url(attestation),
            "transports": ["internal", "hybrid", "made-up"],
        }
        return self._answer("create", options["challenge"], response)[0]

    def get(self, options: dict) -> dict:
        """navigator.credentials.get()"""
        data = self._data(options["rpId"])
        answer, client_hash = self._answer("get", options["challenge"], {})
        signature = self.key.sign(data + client_hash, ec.ECDSA(hashes.SHA256()))
        answer["response"] |= {
            "authenticatorData": bytes_to_base64url(data),
            "signature": bytes_to_base64url(signature),
            "userHandle": self.user_handle,
        }
        return answer


async def add_passkey(client, device: Device, name: str = "Laptop"):
    options = (await client.post("/security/passkeys/options")).json()
    body = {"name": name, "credential": device.create(options)}
    return await client.post("/security/passkeys", json=body)


async def use_passkey(client, device: Device, path: str = "/auth/passkey-options"):
    options = (await client.post(path)).json()
    return await client.post("/auth/passkey", json={"credential": device.get(options)})
