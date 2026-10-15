// SPDX-License-Identifier: MIT
// Copyright (c) 2026 uloggd

// Command server is a game server's two uloggd endpoints, with net/http:
// POST /session signs a player in with an identity token from the game's
// page, and POST /uloggd-events receives data events. The stubs at the end
// stand for what your game already has. Run it with your app id in
// ULOGGD_APP_ID.
package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"time"

	"example.com/uloggd-arcade/arcade"
)

// Both bodies are a single token: 8 KiB is plenty.
const maxBody = 8 << 10

func main() {
	// One verifier for the process: it keeps uloggd's keys between
	// requests.
	verifier, err := arcade.NewVerifier(os.Getenv("ULOGGD_APP_ID"))
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("POST /session", sessionHandler(verifier))
	mux.Handle("POST /uloggd-events", eventsHandler(verifier))
	server := &http.Server{
		Addr:              ":8080",
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Fatal(server.ListenAndServe())
}

// region session
// sessionHandler signs a player in with an identity token.
func sessionHandler(verifier *arcade.Verifier) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		nonce := takeNonce(r)
		var body struct {
			Token string `json:"token"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		ctx := r.Context()
		player, err := verifier.VerifyIdentityToken(ctx, body.Token, nonce)
		var refused *arcade.TokenError
		if errors.As(err, &refused) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			answer := map[string]string{"error": string(refused.Code)}
			json.NewEncoder(w).Encode(answer)
			return
		}
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		// Deduplicate by the token's id, never by its text.
		if !rememberOnce(player.ID) {
			w.WriteHeader(http.StatusConflict)
			return
		}
		session := openSession(player.Subject, player.Nickname)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"session": session})
	})
}
// endregion session

// region events
// eventsHandler receives data events: answer at once, act later.
func eventsHandler(verifier *arcade.Verifier) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			EventToken string `json:"event_token"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		ctx := r.Context()
		event, err := verifier.VerifyEventToken(ctx, body.EventToken)
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		// The same event can arrive twice: the job deduplicates by
		// event.ID.
		enqueue(event)
		w.WriteHeader(http.StatusNoContent)
	})
}
// endregion events

// takeNonce returns the nonce issued to this session, usable once.
func takeNonce(r *http.Request) string {
	panic("stub: your game's own")
}

// rememberOnce reports whether this token id is seen for the first time.
func rememberOnce(id string) bool {
	panic("stub: your game's own")
}

func openSession(subject, nickname string) string {
	panic("stub: your game's own")
}

// enqueue hands the event to a job queue, to be handled after the answer.
func enqueue(event arcade.Event) {
	panic("stub: your game's own")
}
