# SPDX-License-Identifier: MIT
# Copyright (c) 2026 uloggd
"""The conformance runner for uloggd_arcade.py.

Not part of a game: npm run arcade-sdk:examples starts it and speaks JSON
lines on stdin and stdout, one reply per request, to hold this verifier to
the same scenarios as the Node one. The clock is fake, set by "new" and
moved by "advance".
"""

import json
import sys
import traceback

from uloggd_arcade import ArcadeTokenError, ArcadeVerifier


def seconds(moment) -> int:
    return int(moment.timestamp())


def main() -> None:
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    clock = {"now": 0.0}
    verifier = None
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            request = json.loads(line)
            op = request["op"]
            if op == "new":
                clock["now"] = float(request["now"])
                options = {
                    "issuer": request["issuer"],
                    "allow_mock": request["allowMock"],
                    "allow_test_mode": request["allowTestMode"],
                    "clock": lambda: clock["now"],
                }
                if request["jwksUrl"] is not None:
                    options["jwks_url"] = request["jwksUrl"]
                if request["clockSkewSeconds"] is not None:
                    options["clock_skew_seconds"] = request["clockSkewSeconds"]
                try:
                    verifier = ArcadeVerifier(request["appId"], **options)
                    reply = {"ok": True}
                except ValueError:
                    verifier = None
                    reply = {"error": "config"}
            elif op == "advance":
                clock["now"] += request["seconds"]
                reply = {"ok": True}
            elif op == "identity":
                try:
                    player = verifier.verify_identity_token(
                        request["token"], nonce=request["nonce"]
                    )
                    reply = {
                        "ok": {
                            "subject": player.subject,
                            "nickname": player.nickname,
                            "scopes": list(player.scopes),
                            "instanceId": player.instance_id,
                            "mode": player.mode,
                            "id": player.id,
                            "issuedAt": seconds(player.issued_at),
                            "expiresAt": seconds(player.expires_at),
                        }
                    }
                except ArcadeTokenError as error:
                    reply = {"error": error.code}
            elif op == "event":
                try:
                    event = verifier.verify_event_token(request["token"])
                    answer = {
                        "subject": event.subject,
                        "event": event.event,
                        "id": event.id,
                        "issuedAt": seconds(event.issued_at),
                    }
                    if event.event == "nickname_changed":
                        answer["nickname"] = event.nickname
                    reply = {"ok": answer}
                except ArcadeTokenError as error:
                    reply = {"error": error.code}
            else:
                reply = {"crash": f"unknown op {op!r}"}
        except Exception as error:  # noqa: BLE001 - every crash is reported
            traceback.print_exc(file=sys.stderr)
            reply = {"crash": f"{type(error).__name__}: {error}"}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
