// SPDX-License-Identifier: MIT
// Copyright (c) 2026 uloggd

// Command conformance is the conformance runner for package arcade.
//
// Not part of a game: npm run arcade-sdk:examples starts it and speaks JSON
// lines on stdin and stdout, one reply per request, to hold this verifier to
// the same scenarios as the Node one. The clock is fake, set by "new" and
// moved by "advance".
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"sync"
	"time"

	"example.com/uloggd-arcade/arcade"
)

type request struct {
	Op               string   `json:"op"`
	AppID            string   `json:"appId"`
	JWKSURL          *string  `json:"jwksUrl"`
	Issuer           *string  `json:"issuer"`
	AllowMock        bool     `json:"allowMock"`
	AllowTestMode    bool     `json:"allowTestMode"`
	ClockSkewSeconds *float64 `json:"clockSkewSeconds"`
	Now              float64  `json:"now"`
	Seconds          float64  `json:"seconds"`
	Token            string   `json:"token"`
	Nonce            string   `json:"nonce"`
}

// fakeClock is read by the verifier's fetch goroutine too.
type fakeClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *fakeClock) read() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeClock) set(now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = now
}

func duration(seconds float64) time.Duration {
	return time.Duration(math.Round(seconds * float64(time.Second)))
}

func refusal(err error) map[string]any {
	var refused *arcade.TokenError
	if errors.As(err, &refused) {
		return map[string]any{"error": string(refused.Code)}
	}
	return map[string]any{"crash": err.Error()}
}

type runner struct {
	clock    *fakeClock
	verifier *arcade.Verifier
}

func (r *runner) handle(line []byte) (reply map[string]any) {
	defer func() {
		if failure := recover(); failure != nil {
			reply = map[string]any{"crash": fmt.Sprint(failure)}
		}
	}()
	var in request
	if err := json.Unmarshal(line, &in); err != nil {
		return map[string]any{"crash": err.Error()}
	}
	switch in.Op {
	case "new":
		r.clock.set(time.UnixMilli(int64(math.Round(in.Now * 1000))))
		options := []arcade.Option{arcade.WithClock(r.clock.read)}
		if in.JWKSURL != nil {
			options = append(options, arcade.WithJWKSURL(*in.JWKSURL))
		}
		if in.Issuer != nil {
			options = append(options, arcade.WithIssuer(*in.Issuer))
		}
		if in.AllowMock {
			options = append(options, arcade.WithMockTokens())
		}
		if !in.AllowTestMode {
			options = append(options, arcade.WithoutTestMode())
		}
		if in.ClockSkewSeconds != nil {
			skew := duration(*in.ClockSkewSeconds)
			options = append(options, arcade.WithClockSkew(skew))
		}
		verifier, err := arcade.NewVerifier(in.AppID, options...)
		r.verifier = verifier
		if err != nil {
			return map[string]any{"error": "config"}
		}
		return map[string]any{"ok": true}
	case "advance":
		r.clock.set(r.clock.read().Add(duration(in.Seconds)))
		return map[string]any{"ok": true}
	case "identity":
		ctx := context.Background()
		player, err := r.verifier.VerifyIdentityToken(ctx, in.Token, in.Nonce)
		if err != nil {
			return refusal(err)
		}
		answer := map[string]any{}
		answer["subject"] = player.Subject
		answer["nickname"] = player.Nickname
		answer["scopes"] = player.Scopes
		answer["instanceId"] = player.InstanceID
		answer["mode"] = player.Mode
		answer["id"] = player.ID
		answer["issuedAt"] = player.IssuedAt.Unix()
		answer["expiresAt"] = player.ExpiresAt.Unix()
		return map[string]any{"ok": answer}
	case "event":
		event, err := r.verifier.VerifyEventToken(context.Background(), in.Token)
		if err != nil {
			return refusal(err)
		}
		answer := map[string]any{}
		answer["subject"] = event.Subject
		answer["event"] = event.Event
		if event.Event == arcade.EventNicknameChanged {
			answer["nickname"] = event.Nickname
		}
		answer["id"] = event.ID
		answer["issuedAt"] = event.IssuedAt.Unix()
		return map[string]any{"ok": answer}
	}
	return map[string]any{"crash": "unknown op " + in.Op}
}

func main() {
	r := &runner{clock: &fakeClock{}}
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 0, 1<<16), 1<<22)
	out := bufio.NewWriter(os.Stdout)
	for scanner.Scan() {
		if len(scanner.Bytes()) == 0 {
			continue
		}
		encoded, err := json.Marshal(r.handle(scanner.Bytes()))
		if err != nil {
			encoded = []byte(`{"crash":"the reply could not be encoded"}`)
		}
		out.Write(encoded)
		out.WriteByte('\n')
		out.Flush()
	}
}
