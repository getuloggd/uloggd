# SPDX-License-Identifier: MIT
# Copyright (c) 2026 uloggd
"""A game server's two uloggd endpoints, in Flask.

POST /session signs a player in with an identity token from the game's
page; POST /uloggd-events receives data events. The stubs stand for what
your game already has. Run with your app id in ULOGGD_APP_ID:

    pip install flask -r requirements.txt
    ULOGGD_APP_ID=... flask --app app run
"""

import os

from flask import Flask, jsonify, request

from uloggd_arcade import ArcadeTokenError, ArcadeVerifier

app = Flask(__name__)
# Both bodies are a single token: 8 KiB is plenty, and Flask answers 413
# above it.
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024

# One verifier for the process: it keeps uloggd's keys between requests.
verifier = ArcadeVerifier(os.environ["ULOGGD_APP_ID"])


def take_nonce(req):
    """The nonce issued to this session, which can be used once."""
    raise NotImplementedError


def remember_once(token_id):
    """True the first time this token id is seen, False after."""
    raise NotImplementedError


def open_session(subject, nickname):
    raise NotImplementedError


def enqueue(event):
    """Hands the event to a job queue, to be handled after the answer."""
    raise NotImplementedError


# region session
@app.post("/session")
def session():
    nonce = take_nonce(request)
    body = request.get_json(silent=True)
    token = body.get("token") if isinstance(body, dict) else None
    try:
        player = verifier.verify_identity_token(token, nonce=nonce)
    except ArcadeTokenError as error:
        return jsonify(error=error.code), 401
    # Deduplicate by the token's id, never by its text.
    if not remember_once(player.id):
        return "", 409
    return jsonify(session=open_session(player.subject, player.nickname))
# endregion session


# region events
@app.post("/uloggd-events")
def uloggd_events():
    body = request.get_json(silent=True)
    token = body.get("event_token") if isinstance(body, dict) else None
    try:
        event = verifier.verify_event_token(token)
    except ArcadeTokenError:
        return "", 400
    # The same event can arrive twice: the job deduplicates by event.id.
    enqueue(event)
    return "", 204
# endregion events
