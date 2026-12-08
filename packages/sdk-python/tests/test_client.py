import json
import re
import unittest
from pathlib import Path
from urllib import parse

from stylist_sdk import ROUTES, StylistApiError, StylistClient

LIVE = "sk_live_" + "abcdef" * 4
CONTRACTS = Path(__file__).resolve().parents[2] / "contracts" / "src" / "platform-api.ts"


class Recorder:
    def __init__(self, status=200, payload=None):
        self.status, self.payload, self.seen = status, payload or {}, []

    def __call__(self, method, url, headers, body):
        self.seen.append((method, url, headers, json.loads(body) if body else None))
        return self.status, json.dumps(self.payload).encode()


class ClientTest(unittest.TestCase):
    def test_routes_equal_the_contracts(self):
        src = CONTRACTS.read_text(encoding="utf-8")
        block = src.split("export const platformApiEndpoints", 1)[1].split("} as const;", 1)[0]
        found = {
            name: (method, path.replace("${v2}", "/v2"))
            for name, method, path in re.findall(
                r"(\w+): defineEndpoint\(\{\s*method: '(\w+)',\s*path: `([^`]+)`", block
            )
        }
        self.assertEqual(found, ROUTES)

    def test_key_path_and_idempotency(self):
        rec = Recorder(payload={"id": "j1", "status": "QUEUED"})
        sdk = StylistClient(LIVE, "https://api.example.ir/", rec, lambda: "idem-1")
        sdk.create_tryon({"endUserRef": "user-42", "productId": "p1", "photoId": "ph1"})
        sdk.tryon("j 1", "user-42")
        method, url, headers, _ = rec.seen[0]
        self.assertEqual((method, url), ("POST", "https://api.example.ir/v2/tryon/jobs"))
        self.assertEqual(headers["authorization"], f"Bearer {LIVE}")
        self.assertEqual(headers["idempotency-key"], "idem-1")
        self.assertEqual(rec.seen[1][1], "https://api.example.ir/v2/tryon/jobs/j%201")
        self.assertEqual(rec.seen[1][3], {"endUserRef": "user-42"})

    def test_search_query_leaves_out_unset_filters(self):
        rec = Recorder()
        StylistClient(LIVE, "https://x.ir", rec).search(q="مانتو کتان", color=None, size="L")
        url = parse.urlparse(rec.seen[0][1])
        q = parse.parse_qs(url.query)
        self.assertEqual(url.path, "/v2/search")
        self.assertEqual(q["q"], ["مانتو کتان"])
        self.assertNotIn("color", q)

    def test_error_envelope(self):
        rec = Recorder(
            402, {"error": {"code": "CREDITS_INSUFFICIENT", "message": "اعتبار کافی نیست"}}
        )
        sdk = StylistClient("sk_test_" + "abcdef" * 4, "https://x.ir", rec)
        self.assertTrue(sdk.sandbox)
        with self.assertRaises(StylistApiError) as ctx:
            sdk.me()
        self.assertEqual((ctx.exception.code, ctx.exception.status), ("CREDITS_INSUFFICIENT", 402))

    def test_refuses_a_non_key(self):
        with self.assertRaises(ValueError):
            StylistClient("abc", "https://x.ir")

    def test_wait_for_tryon(self):
        calls = []

        def transport(method, url, headers, body):
            calls.append(url)
            status = "RUNNING" if len(calls) < 3 else "SUCCEEDED"
            return 200, json.dumps({"id": "j", "status": status}).encode()

        view = StylistClient(LIVE, "https://x.ir", transport).wait_for_tryon("j", "u", interval=0)
        self.assertEqual(view["status"], "SUCCEEDED")
        self.assertEqual(len(calls), 3)


if __name__ == "__main__":
    unittest.main()
