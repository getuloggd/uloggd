// SPDX-License-Identifier: MIT
// Copyright (c) 2026 uloggd

// Package arcade verifies uloggd Arcade identity tokens and data event
// tokens with the standard library alone.
//
// It is a port of verifyIdentityToken and verifyEventToken from
// @uloggd/arcade-sdk/server: the same rules, in the same order, with the
// same refusal codes and the same JWKS cache. No JWT library: the format is
// fixed, and a general-purpose library would accept more than uloggd ever
// signs.
//
//	verifier, err := arcade.NewVerifier("YOUR_APP_ID")
//	player, err := verifier.VerifyIdentityToken(ctx, token, nonce)
//	event, err := verifier.VerifyEventToken(ctx, eventToken)
//
// A refusal is a *TokenError whose Code is one of the Code constants. Make
// one Verifier per process and share it: it caches uloggd's keys, and it is
// safe for concurrent use.
package arcade

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	// DefaultJWKSURL is where uloggd publishes the keys its tokens are
	// signed with.
	DefaultJWKSURL = "https://uloggd.com/api/v1/arcade/jwks"

	// IdentityTokenType is the typ of an identity token.
	IdentityTokenType = "uloggd-arcade-id+jwt"

	// EventTokenType is the typ of a data event token.
	EventTokenType = "uloggd-arcade-event+jwt"
)

// The data events a game's server receives.
const (
	EventGrantRevoked    = "grant_revoked"
	EventGrantForgotten  = "grant_forgotten"
	EventNicknameChanged = "nickname_changed"
	EventAccountDeleted  = "account_deleted"
)

var dataEvents = []string{
	EventGrantRevoked,
	EventGrantForgotten,
	EventNicknameChanged,
	EventAccountDeleted,
}

// Code is why a token was refused: the same strings as the Node SDK's
// TokenErrorCode.
type Code string

// The refusal codes.
const (
	Malformed         Code = "malformed"
	UnsupportedHeader Code = "unsupported_header"
	UnknownKey        Code = "unknown_key"
	BadSignature      Code = "bad_signature"
	WrongType         Code = "wrong_type"
	WrongIssuer       Code = "wrong_issuer"
	WrongAudience     Code = "wrong_audience"
	Expired           Code = "expired"
	NotYetValid       Code = "not_yet_valid"
	TooOld            Code = "too_old"
	NonceMismatch     Code = "nonce_mismatch"
	MockRefused       Code = "mock_refused"
	TestRefused       Code = "test_refused"
	JWKSUnavailable   Code = "jwks_unavailable"
)

// TokenError is a refused token.
type TokenError struct {
	Code    Code
	Message string
}

func (e *TokenError) Error() string {
	if e.Message == "" {
		return string(e.Code)
	}
	return string(e.Code) + ": " + e.Message
}

func fail(code Code, message string) error {
	return &TokenError{Code: code, Message: message}
}

const (
	mockIssuer     = "mock"
	mockKidPrefix  = "mock-"
	identityMaxAge = 300.0
	eventMaxAge    = 7 * 24 * 60 * 60.0
	defaultSkew    = 60 * time.Second
	maxSkew        = 300 * time.Second
	maxTokenLength = 8192
	maxJWKSBytes   = 64 * 1024
	maxJWKSKeys    = 20
)

// However long the JWKS answer says it may be cached.
const jwksMaxAge = 300 * time.Second

// An unknown kid refetches the JWKS at most this often.
const jwksRefetch = 60 * time.Second

// After a failed fetch the JWKS is not asked again for this long: a forged
// token reaches the fetch (its header and iss are unsigned), so without a
// pause each one would cost a request while the JWKS is down.
const jwksRetry = 10 * time.Second

const fetchTimeout = 5 * time.Second

// Checked before any decoder runs: encoding/base64 skips CR and LF.
var base64URL = regexp.MustCompile(`^[A-Za-z0-9_-]*$`)

var coordinate = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

var loopbackIPv4 = regexp.MustCompile(`^127(?:\.(?:0|[1-9][0-9]{0,2})){3}$`)

// JavaScript's \s, spelled out, for Node's Cache-Control rules. The header
// is lowercased in ASCII first, so no Unicode case folding applies.
const space = `[\t\n\v\f\r \x{00a0}\x{1680}\x{2000}-\x{200a}\x{2028}` +
	`\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]`

var noStore = regexp.MustCompile(
	`(?:^|,)` + space + `*(?:no-store|no-cache)` + space + `*(?:,|$)`)

var maxAgeDirective = regexp.MustCompile(
	`(?:^|,)` + space + `*max-age` + space + `*=` + space + `*"?([0-9]+)"?`)

var byteOrderMark = []byte{0xef, 0xbb, 0xbf}

// object is a JSON object as JavaScript's JSON.parse reads it: a duplicate
// name keeps its last value, and names match exactly.
type object map[string]json.RawMessage

func (o object) str(name string) (string, bool) {
	return stringOf(o[name])
}

func stringOf(raw json.RawMessage) (string, bool) {
	if len(raw) == 0 || raw[0] != '"' {
		return "", false
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return "", false
	}
	return value, true
}

// wholeNumber reads a JSON number with a whole value, as Number.isInteger
// does: 1791860000.0 is one; true, "1791860000" and 1.5 are not.
func wholeNumber(raw json.RawMessage) (float64, bool) {
	if len(raw) == 0 || raw[0] != '-' && (raw[0] < '0' || raw[0] > '9') {
		return 0, false
	}
	value, err := strconv.ParseFloat(string(raw), 64)
	if err != nil && !errors.Is(err, strconv.ErrRange) {
		return 0, false
	}
	if math.IsInf(value, 0) || value != math.Trunc(value) {
		return 0, false
	}
	return value, true
}

func decodeSegment(text string) ([]byte, error) {
	if !base64URL.MatchString(text) || len(text)%4 == 1 {
		return nil, fail(Malformed, "not base64url")
	}
	raw, err := base64.RawURLEncoding.DecodeString(text)
	if err != nil {
		return nil, fail(Malformed, "not base64url")
	}
	return raw, nil
}

func decodeJSON(segment string) (object, error) {
	raw, err := decodeSegment(segment)
	if err != nil {
		return nil, err
	}
	if !utf8.Valid(raw) {
		return nil, fail(Malformed, "not UTF-8")
	}
	// One leading byte order mark is dropped, as TextDecoder drops it.
	var value object
	err = json.Unmarshal(bytes.TrimPrefix(raw, byteOrderMark), &value)
	if err != nil || value == nil {
		return nil, fail(Malformed, "not a JSON object")
	}
	return value, nil
}

func unixTime(seconds float64) (time.Time, bool) {
	// The years 1 to 9999, as in the Python and C# examples; uloggd never
	// signs beyond them (an identity token lives 300 s).
	if seconds < -62135596800 || seconds > 253402300799 {
		return time.Time{}, false
	}
	return time.Unix(int64(seconds), 0).UTC(), true
}

func isLoopback(host string) bool {
	if host == "localhost" || host == "::1" ||
		strings.HasSuffix(host, ".localhost") {
		return true
	}
	if !loopbackIPv4.MatchString(host) {
		return false
	}
	for _, part := range strings.Split(host, ".") {
		if number, _ := strconv.Atoi(part); number > 255 {
			return false
		}
	}
	return true
}

// trustedOrigin accepts https://uloggd.com, or a loopback origin for tests,
// and returns it as an origin.
func trustedOrigin(raw, what string) (string, error) {
	refused := fmt.Errorf("arcade: %s must be on https://uloggd.com", what)
	if strings.ContainsFunc(raw, func(r rune) bool {
		return r <= ' ' || r == '\\' || r == 0x7f
	}) {
		return "", refused
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Opaque != "" {
		return "", refused
	}
	if parsed.User != nil {
		return "", fmt.Errorf("arcade: %s must not carry a user name", what)
	}
	host := strings.ToLower(parsed.Hostname())
	port := parsed.Port()
	if port != "" {
		number, err := strconv.Atoi(port)
		if err != nil || number > 65535 {
			return "", refused
		}
		port = strconv.Itoa(number)
	}
	defaultPort := map[string]string{"http": "80", "https": "443"}[parsed.Scheme]
	if parsed.Scheme == "https" && host == "uloggd.com" &&
		(port == "" || port == "443") {
		return "https://uloggd.com", nil
	}
	if defaultPort == "" || !isLoopback(host) {
		return "", refused
	}
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	if port == "" || port == defaultPort {
		return parsed.Scheme + "://" + host, nil
	}
	return parsed.Scheme + "://" + host + ":" + port, nil
}

func asciiLower(text string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + 32
		}
		return r
	}, text)
}

func maxAge(cacheControl string) time.Duration {
	if cacheControl == "" {
		return jwksMaxAge
	}
	lowered := asciiLower(cacheControl)
	if noStore.MatchString(lowered) {
		return 0
	}
	match := maxAgeDirective.FindStringSubmatch(lowered)
	if match == nil {
		return jwksMaxAge
	}
	seconds, err := strconv.ParseUint(match[1], 10, 64)
	if err != nil || seconds >= 300 {
		return jwksMaxAge
	}
	return time.Duration(seconds) * time.Second
}

// publicKey builds a key from an uncompressed P-256 point, which crypto/ecdh
// checks is on the curve before crypto/ecdsa ever sees it.
func publicKey(point []byte) (*ecdsa.PublicKey, bool) {
	if _, err := ecdh.P256().NewPublicKey(point); err != nil {
		return nil, false
	}
	return &ecdsa.PublicKey{
		Curve: elliptic.P256(),
		X:     new(big.Int).SetBytes(point[1:33]),
		Y:     new(big.Int).SetBytes(point[33:65]),
	}, true
}

// importJWK reads one JWKS entry. Only the public coordinates are read,
// whatever else the entry holds.
func importJWK(entry object) *ecdsa.PublicKey {
	kty, _ := entry.str("kty")
	crv, _ := entry.str("crv")
	x, xOK := entry.str("x")
	y, yOK := entry.str("y")
	if kty != "EC" || crv != "P-256" || !xOK || !yOK ||
		!coordinate.MatchString(x) || !coordinate.MatchString(y) {
		return nil
	}
	if raw, present := entry["alg"]; present {
		if alg, ok := stringOf(raw); !ok || alg != "ES256" {
			return nil
		}
	}
	if raw, present := entry["use"]; present {
		if use, ok := stringOf(raw); !ok || use != "sig" {
			return nil
		}
	}
	xBytes, errX := base64.RawURLEncoding.DecodeString(x)
	yBytes, errY := base64.RawURLEncoding.DecodeString(y)
	if errX != nil || errY != nil {
		return nil
	}
	key, ok := publicKey(append(append([]byte{4}, xBytes...), yBytes...))
	if !ok {
		return nil
	}
	return key
}

// mockKey reads the key the SDK's mock names in its kid: "mock-" and the
// base64url of the uncompressed point. A kid that is not base64url is
// malformed, as in Node.
func mockKey(kid string) (*ecdsa.PublicKey, error) {
	if !strings.HasPrefix(kid, mockKidPrefix) {
		return nil, fail(UnknownKey, "not a mock key")
	}
	raw, err := decodeSegment(kid[len(mockKidPrefix):])
	if err != nil {
		return nil, err
	}
	if len(raw) != 65 || raw[0] != 4 {
		return nil, fail(UnknownKey, "not a mock key")
	}
	key, ok := publicKey(raw)
	if !ok {
		return nil, fail(UnknownKey, "not a mock key")
	}
	return key, nil
}

// Option configures a Verifier.
type Option func(*options)

type options struct {
	jwksURL   string
	issuer    *string
	allowMock bool
	allowTest bool
	skew      time.Duration
	now       func() time.Time
}

// WithJWKSURL replaces https://uloggd.com/api/v1/arcade/jwks. Only
// https://uloggd.com or a loopback origin, for tests, is accepted.
func WithJWKSURL(jwksURL string) Option {
	return func(o *options) { o.jwksURL = jwksURL }
}

// WithIssuer replaces the issuer, which is the JWKS URL's origin by default.
func WithIssuer(issuer string) Option {
	return func(o *options) { o.issuer = &issuer }
}

// WithMockTokens accepts identity tokens from the SDK's mock (iss "mock").
// Local development only.
func WithMockTokens() Option {
	return func(o *options) { o.allowMock = true }
}

// WithoutTestMode refuses tokens from the owner's test mode (mode "test")
// with TestRefused, for a server that must count only reviewed play.
func WithoutTestMode() Option {
	return func(o *options) { o.allowTest = false }
}

// WithClockSkew sets the leeway for clock differences on identity tokens,
// from 0 to 300 seconds; 60 by default. Event tokens always allow 60.
func WithClockSkew(skew time.Duration) Option {
	return func(o *options) { o.skew = skew }
}

// WithClock replaces time.Now, for tests.
func WithClock(now func() time.Time) Option {
	return func(o *options) { o.now = now }
}

// Verifier verifies uloggd's tokens for one app.
type Verifier struct {
	appID     string
	jwksURL   string
	issuer    string
	allowMock bool
	allowTest bool
	skew      float64
	now       func() time.Time
	client    *http.Client

	// The key set and its fetch, shared by every call.
	mu       sync.Mutex
	set      *keySet
	failed   bool
	failedAt time.Time
	inflight *fetchCall
}

type keySet struct {
	keys        map[string]*ecdsa.PublicKey
	expiresAt   time.Time
	attemptedAt time.Time
}

type fetchCall struct {
	done chan struct{}
	set  *keySet
	err  error
}

// NewVerifier makes the verifier for one app. A bad option is an error
// here, rather than on each token.
func NewVerifier(appID string, opts ...Option) (*Verifier, error) {
	o := options{
		jwksURL:   DefaultJWKSURL,
		allowTest: true,
		skew:      defaultSkew,
		now:       time.Now,
	}
	for _, opt := range opts {
		opt(&o)
	}
	if appID == "" {
		return nil, errors.New("arcade: the app id is required")
	}
	if o.skew < 0 || o.skew > maxSkew {
		return nil, errors.New("arcade: the clock skew must be 0 to 300 s")
	}
	if o.now == nil {
		return nil, errors.New("arcade: the clock is nil")
	}
	issuer, err := trustedOrigin(o.jwksURL, "the JWKS URL")
	if err != nil {
		return nil, err
	}
	if o.issuer != nil {
		if issuer, err = trustedOrigin(*o.issuer, "the issuer"); err != nil {
			return nil, err
		}
	}
	client := &http.Client{Timeout: fetchTimeout}
	// A redirect is a failure: the 3xx is the answer, never followed.
	client.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &Verifier{
		appID:     appID,
		jwksURL:   o.jwksURL,
		issuer:    issuer,
		allowMock: o.allowMock,
		allowTest: o.allowTest,
		skew:      o.skew.Seconds(),
		now:       o.now,
		client:    client,
	}, nil
}

// Identity is a verified identity token.
type Identity struct {
	// Subject is the player's id for your app alone.
	Subject string

	Nickname   string
	Scopes     []string
	InstanceID string

	// Mode is "live" or "test".
	Mode string

	// ID is the token's jti: deduplicate by it (and the nonce), never by
	// the token's text.
	ID string

	IssuedAt  time.Time
	ExpiresAt time.Time
}

// Event is a verified data event token.
type Event struct {
	Subject string

	// Event is one of the Event constants.
	Event string

	// Nickname is set only when Event is EventNicknameChanged.
	Nickname string

	ID       string
	IssuedAt time.Time
}

type verified struct {
	claims object
	iat    float64
	exp    float64
}

// VerifyIdentityToken verifies an identity token from getIdentityToken.
// Accept each nonce once, bind it to the session that asked for it, and
// deduplicate by the returned ID.
func (v *Verifier) VerifyIdentityToken(
	ctx context.Context, token, nonce string,
) (Identity, error) {
	checked, err := v.verify(ctx, token, IdentityTokenType, v.skew,
		identityMaxAge, true)
	if err != nil {
		return Identity{}, err
	}
	claims := checked.claims
	nickname, nicknameOK := claims.str("nickname")
	scope, scopeOK := claims.str("scope")
	iid, iidOK := claims.str("iid")
	mode, _ := claims.str("mode")
	if !nicknameOK || !scopeOK || !iidOK ||
		!slices.Contains(strings.Split(scope, " "), "identify") ||
		mode != "live" && mode != "test" {
		return Identity{}, fail(Malformed,
			"nickname, scope with identify, iid and mode are required")
	}
	if claimed, ok := claims.str("nonce"); nonce == "" || !ok ||
		claimed != nonce {
		return Identity{}, fail(NonceMismatch, "")
	}
	if mode == "test" && !v.allowTest {
		return Identity{}, fail(TestRefused, "a token from test mode")
	}
	issuedAt, _ := unixTime(checked.iat)
	expiresAt, ok := unixTime(checked.exp)
	if !ok {
		return Identity{}, fail(Malformed, "a time beyond the year 9999")
	}
	scopes := []string{}
	for _, part := range strings.Split(scope, " ") {
		if part != "" {
			scopes = append(scopes, part)
		}
	}
	subject, _ := claims.str("sub")
	id, _ := claims.str("jti")
	return Identity{
		Subject:    subject,
		Nickname:   nickname,
		Scopes:     scopes,
		InstanceID: iid,
		Mode:       mode,
		ID:         id,
		IssuedAt:   issuedAt,
		ExpiresAt:  expiresAt,
	}, nil
}

// VerifyEventToken verifies a data event token posted to your data events
// URL as {"event_token": "<jwt>"}. Deduplicate by the returned ID; act on
// the event within 15 days.
func (v *Verifier) VerifyEventToken(
	ctx context.Context, token string,
) (Event, error) {
	checked, err := v.verify(ctx, token, EventTokenType,
		defaultSkew.Seconds(), eventMaxAge, false)
	if err != nil {
		return Event{}, err
	}
	claims := checked.claims
	event, _ := claims.str("event")
	if !slices.Contains(dataEvents, event) {
		return Event{}, fail(Malformed, "unknown event")
	}
	renamed := event == EventNicknameChanged
	nickname, nicknameOK := claims.str("nickname")
	_, nicknamePresent := claims["nickname"]
	if renamed && !nicknameOK || !renamed && nicknamePresent {
		return Event{}, fail(Malformed,
			"nickname comes only with nickname_changed")
	}
	issuedAt, _ := unixTime(checked.iat)
	subject, _ := claims.str("sub")
	id, _ := claims.str("jti")
	return Event{
		Subject:  subject,
		Event:    event,
		Nickname: nickname,
		ID:       id,
		IssuedAt: issuedAt,
	}, nil
}

// tooLong counts UTF-16 code units, as JavaScript's length does, so the
// limit falls where the Node verifier's does: an astral character counts
// twice, and a byte that is not UTF-8 once. A token within the limit in
// bytes is within it in units too, and the count stops past the limit.
func tooLong(token string) bool {
	if len(token) <= maxTokenLength {
		return false
	}
	units := 0
	for _, r := range token {
		units++
		if r > 0xFFFF {
			units++
		}
		if units > maxTokenLength {
			return true
		}
	}
	return false
}

func (v *Verifier) verify(
	ctx context.Context, token, typ string, skew, oldest float64,
	allowMock bool,
) (verified, error) {
	if tooLong(token) {
		return verified{}, fail(Malformed, "not a token")
	}
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return verified{}, fail(Malformed, "a JWT has three parts")
	}
	header, err := decodeJSON(parts[0])
	if err != nil {
		return verified{}, err
	}
	alg, algOK := header.str("alg")
	kid, kidOK := header.str("kid")
	_, typPresent := header["typ"]
	if len(header) != 3 || !typPresent || !algOK || alg != "ES256" ||
		!kidOK {
		return verified{}, fail(UnsupportedHeader,
			"the header must be exactly {alg: ES256, typ, kid}")
	}
	if got, ok := header.str("typ"); !ok || got != typ {
		return verified{}, fail(WrongType, "typ must be "+typ)
	}
	claims, err := decodeJSON(parts[1])
	if err != nil {
		return verified{}, err
	}
	signature, err := decodeSegment(parts[2])
	if err != nil {
		return verified{}, err
	}
	if len(signature) != 64 {
		return verified{}, fail(BadSignature,
			"the signature must be raw r||s (64 bytes)")
	}

	var key *ecdsa.PublicKey
	iss, issOK := claims.str("iss")
	if issOK && iss == mockIssuer {
		if !allowMock || !v.allowMock {
			return verified{}, fail(MockRefused, "a token from the mock")
		}
		key, err = mockKey(kid)
	} else {
		if !issOK || iss != v.issuer {
			return verified{}, fail(WrongIssuer, "iss must be "+v.issuer)
		}
		key, err = v.jwksKey(ctx, kid)
	}
	if err != nil {
		return verified{}, err
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	r := new(big.Int).SetBytes(signature[:32])
	s := new(big.Int).SetBytes(signature[32:])
	if !ecdsa.Verify(key, digest[:], r, s) {
		return verified{}, fail(BadSignature, "")
	}

	if aud, ok := claims.str("aud"); !ok || aud != v.appID {
		return verified{}, fail(WrongAudience, "aud is not this app")
	}
	iat, iatOK := wholeNumber(claims["iat"])
	exp, expOK := wholeNumber(claims["exp"])
	_, subOK := claims.str("sub")
	_, jtiOK := claims.str("jti")
	if !iatOK || !expOK || exp <= iat || !subOK || !jtiOK {
		return verified{}, fail(Malformed,
			"iat, exp, sub and jti are required")
	}
	// Milliseconds, as Node's Date.now(), with the fraction kept.
	now := float64(v.now().UnixMilli()) / 1000
	if iat > now+skew {
		return verified{}, fail(NotYetValid, "")
	}
	if now >= exp+skew {
		return verified{}, fail(Expired, "")
	}
	if now-iat > oldest+skew {
		return verified{}, fail(TooOld, "")
	}
	return verified{claims: claims, iat: iat, exp: exp}, nil
}

func (v *Verifier) jwksKey(
	ctx context.Context, kid string,
) (*ecdsa.PublicKey, error) {
	v.mu.Lock()
	set := v.set
	now := v.now()
	if set == nil || !now.Before(set.expiresAt) {
		// An expired set is never used, even when the refetch fails: a
		// dropped key must stop verifying.
		v.set = nil
		retrying := v.failed && now.Sub(v.failedAt) < jwksRetry
		v.mu.Unlock()
		if retrying {
			return nil, fail(JWKSUnavailable, "the JWKS failed moments ago")
		}
		var err error
		if set, err = v.refresh(ctx); err != nil {
			return nil, err
		}
	} else {
		v.mu.Unlock()
	}
	key := set.keys[kid]
	if key == nil {
		// A new kid after a rotation: refetch, but at most once a minute,
		// so made-up kids cannot become a flood of requests.
		v.mu.Lock()
		now := v.now()
		refetch := now.Sub(set.attemptedAt) >= jwksRefetch
		if refetch {
			set.attemptedAt = now
		}
		v.mu.Unlock()
		if refetch {
			var err error
			if set, err = v.refresh(ctx); err != nil {
				return nil, err
			}
			key = set.keys[kid]
		}
	}
	if key == nil {
		return nil, fail(UnknownKey, "no key "+kid+" in the JWKS")
	}
	return key, nil
}

// refresh fetches the JWKS once at a time; calls that arrive meanwhile share
// that fetch's outcome.
func (v *Verifier) refresh(ctx context.Context) (*keySet, error) {
	v.mu.Lock()
	call := v.inflight
	if call == nil {
		call = &fetchCall{done: make(chan struct{})}
		v.inflight = call
		go v.fetchInto(call)
	}
	v.mu.Unlock()
	select {
	case <-call.done:
		return call.set, call.err
	case <-ctx.Done():
		return nil, fail(JWKSUnavailable, ctx.Err().Error())
	}
}

func (v *Verifier) fetchInto(call *fetchCall) {
	set, err := v.fetch()
	v.mu.Lock()
	if err != nil {
		v.failed, v.failedAt = true, v.now()
	} else {
		v.failed, v.set = false, set
	}
	v.inflight = nil
	call.set, call.err = set, err
	v.mu.Unlock()
	close(call.done)
}

func (v *Verifier) fetch() (*keySet, error) {
	attemptedAt := v.now()
	request, err := http.NewRequest(http.MethodGet, v.jwksURL, nil)
	if err != nil {
		return nil, fail(JWKSUnavailable, "the JWKS could not be fetched")
	}
	request.Header.Set("Accept", "application/json")
	response, err := v.client.Do(request)
	if err != nil {
		return nil, fail(JWKSUnavailable, "the JWKS could not be fetched")
	}
	defer response.Body.Close()
	cacheControl := strings.Join(response.Header.Values("Cache-Control"), ", ")
	body, err := io.ReadAll(io.LimitReader(response.Body, maxJWKSBytes+1))
	if err != nil {
		return nil, fail(JWKSUnavailable, "the JWKS could not be read")
	}
	if response.StatusCode != http.StatusOK || len(body) > maxJWKSBytes {
		return nil, fail(JWKSUnavailable,
			fmt.Sprintf("the JWKS answered %d", response.StatusCode))
	}
	var document object
	err = json.Unmarshal(bytes.TrimPrefix(body, byteOrderMark), &document)
	if err != nil || document == nil {
		return nil, fail(JWKSUnavailable, "the JWKS is not a JSON object")
	}
	var entries []json.RawMessage
	rawKeys := document["keys"]
	if len(rawKeys) == 0 || rawKeys[0] != '[' ||
		json.Unmarshal(rawKeys, &entries) != nil {
		return nil, fail(JWKSUnavailable, "the JWKS has no keys array")
	}
	if len(entries) > maxJWKSKeys {
		entries = entries[:maxJWKSKeys]
	}
	keys := map[string]*ecdsa.PublicKey{}
	for _, raw := range entries {
		var entry object
		if len(raw) == 0 || raw[0] != '{' || json.Unmarshal(raw, &entry) != nil {
			continue
		}
		kid, ok := entry.str("kid")
		if _, taken := keys[kid]; !ok || taken {
			continue
		}
		if key := importJWK(entry); key != nil {
			keys[kid] = key
		}
	}
	return &keySet{
		keys:        keys,
		expiresAt:   attemptedAt.Add(maxAge(cacheControl)),
		attemptedAt: attemptedAt,
	}, nil
}
