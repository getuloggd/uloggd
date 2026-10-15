// SPDX-License-Identifier: MIT
// Copyright (c) 2026 uloggd
//
// Verifies uloggd Arcade identity tokens and data event tokens with the .NET
// base class library alone (.NET 8 or newer).
//
// A port of verifyIdentityToken and verifyEventToken from
// @uloggd/arcade-sdk/server: the same rules, in the same order, with the
// same refusal codes and the same JWKS cache. No JWT library: the format is
// fixed, and a general-purpose library would accept more than uloggd ever
// signs.
//
//   using var verifier = new ArcadeTokenVerifier(
//       new ArcadeVerifierOptions { AppId = "YOUR_APP_ID" });
//   var player = await verifier.VerifyIdentityTokenAsync(token, nonce);
//   var arcadeEvent = await verifier.VerifyEventTokenAsync(eventToken);
//
// A refusal is an ArcadeTokenException whose Code is one of
// ArcadeTokenErrorCodes. Make one verifier per process (a singleton) and
// share it: it caches uloggd's keys, and it is safe for concurrent use.

#nullable enable

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using static Uloggd.Arcade.ArcadeTokenErrorCodes;

namespace Uloggd.Arcade;

/// <summary>The fixed names of uloggd's tokens.</summary>
public static class ArcadeTokens
{
    public const string DefaultJwksUrl =
        "https://uloggd.com/api/v1/arcade/jwks";
    public const string IdentityTokenType = "uloggd-arcade-id+jwt";
    public const string EventTokenType = "uloggd-arcade-event+jwt";

    public const string GrantRevoked = "grant_revoked";
    public const string GrantForgotten = "grant_forgotten";
    public const string NicknameChanged = "nickname_changed";
    public const string AccountDeleted = "account_deleted";

    /// <summary>The data events a game's server receives.</summary>
    public static readonly IReadOnlyList<string> DataEvents =
        new[] { GrantRevoked, GrantForgotten, NicknameChanged, AccountDeleted };
}

/// <summary>
/// Why a token was refused: the same strings as the Node SDK's
/// TokenErrorCode.
/// </summary>
public static class ArcadeTokenErrorCodes
{
    public const string Malformed = "malformed";
    public const string UnsupportedHeader = "unsupported_header";
    public const string UnknownKey = "unknown_key";
    public const string BadSignature = "bad_signature";
    public const string WrongType = "wrong_type";
    public const string WrongIssuer = "wrong_issuer";
    public const string WrongAudience = "wrong_audience";
    public const string Expired = "expired";
    public const string NotYetValid = "not_yet_valid";
    public const string TooOld = "too_old";
    public const string NonceMismatch = "nonce_mismatch";
    public const string MockRefused = "mock_refused";
    public const string TestRefused = "test_refused";
    public const string JwksUnavailable = "jwks_unavailable";
}

/// <summary>A refused token. Code is one of ArcadeTokenErrorCodes.</summary>
public sealed class ArcadeTokenException : Exception
{
    public ArcadeTokenException(string code, string? message = null)
        : base(message ?? code)
    {
        Code = code;
    }

    public string Code { get; }
}

public sealed class ArcadeVerifierOptions
{
    /// <summary>Your app's id: the tokens' audience.</summary>
    public required string AppId { get; init; }

    /// <summary>Only https://uloggd.com, or a loopback origin for tests.</summary>
    public string JwksUrl { get; init; } = ArcadeTokens.DefaultJwksUrl;

    /// <summary>The JWKS URL's origin when left out.</summary>
    public string? Issuer { get; init; }

    /// <summary>
    /// Accepts identity tokens from the SDK's mock (iss "mock"). Local
    /// development only.
    /// </summary>
    public bool AllowMock { get; init; }

    /// <summary>
    /// False refuses tokens from the owner's test mode (mode "test") with
    /// test_refused, for a server that must count only reviewed play.
    /// </summary>
    public bool AllowTestMode { get; init; } = true;

    /// <summary>
    /// Leeway for clock differences on identity tokens, 0 to 300 seconds.
    /// Event tokens always allow 60.
    /// </summary>
    public TimeSpan ClockSkew { get; init; } = TimeSpan.FromSeconds(60);
}

/// <summary>
/// A verified identity token. Deduplicate by Id (the token's jti) and the
/// nonce, never by the token's text.
/// </summary>
public sealed record VerifiedIdentity(
    string Subject,
    string Nickname,
    IReadOnlyList<string> Scopes,
    string InstanceId,
    string Mode,
    string Id,
    DateTimeOffset IssuedAt,
    DateTimeOffset ExpiresAt);

/// <summary>
/// A verified data event token. Nickname is set only with nickname_changed.
/// </summary>
public sealed record VerifiedEvent(
    string Subject,
    string Event,
    string? Nickname,
    string Id,
    DateTimeOffset IssuedAt);

/// <summary>Verifies uloggd's tokens for one app.</summary>
public sealed class ArcadeTokenVerifier : IDisposable
{
    private const string MockIssuer = "mock";
    private const string MockKidPrefix = "mock-";
    private const double IdentityMaxAge = 300;
    private const double EventMaxAge = 7 * 24 * 60 * 60;
    private const double DefaultSkew = 60;
    private const double MaxSkew = 300;
    private const int MaxTokenLength = 8192;
    private const int MaxJwksBytes = 64 * 1024;
    private const int MaxJwksKeys = 20;

    // However long the JWKS answer says it may be cached.
    private const long JwksMaxAgeMs = 300_000;

    // An unknown kid refetches the JWKS at most this often.
    private const long JwksRefetchMs = 60_000;

    // After a failed fetch the JWKS is not asked again for this long: a
    // forged token reaches the fetch (its header and iss are unsigned), so
    // without a pause each one would cost a request while the JWKS is down.
    private const long JwksRetryMs = 10_000;

    private static readonly Regex Coordinate =
        new(@"^[A-Za-z0-9_-]{43}\z", RegexOptions.CultureInvariant);

    private static readonly Regex LoopbackIPv4 = new(
        @"^127(?:\.(?:0|[1-9][0-9]{0,2})){3}\z",
        RegexOptions.CultureInvariant);

    // JavaScript's \s, spelled out, for Node's Cache-Control rules: .NET's
    // own \s is a different set. The header is lowercased in ASCII first, so
    // no culture's case rules apply, and \z because $ also matches before a
    // final newline.
    private static readonly string Space = "[" + string.Concat(
        new[] { 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680 }
            .Concat(Enumerable.Range(0x2000, 11))
            .Concat(new[] { 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF })
            .Select(code =>
                @"\u" + code.ToString("X4", CultureInfo.InvariantCulture)))
        + "]";

    private static readonly Regex NoStore = new(
        "(?:^|,)" + Space + "*(?:no-store|no-cache)" + Space + @"*(?:,|\z)",
        RegexOptions.CultureInvariant);

    private static readonly Regex MaxAge = new(
        "(?:^|,)" + Space + "*max-age" + Space + "*=" + Space
            + "*\"?([0-9]+)\"?",
        RegexOptions.CultureInvariant);

    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static readonly UTF8Encoding LenientUtf8 = new(false, false);

    // P-256's field prime and b, to check a point is on the curve before
    // any platform crypto sees it.
    private static readonly BigInteger P = BigInteger.Parse(
        "0ffffffff00000001000000000000000000000000ffffffffffffffffffffffff",
        NumberStyles.HexNumber,
        CultureInfo.InvariantCulture);

    private static readonly BigInteger B = BigInteger.Parse(
        "05ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b",
        NumberStyles.HexNumber,
        CultureInfo.InvariantCulture);

    private readonly string _appId;
    private readonly Uri _jwksUri;
    private readonly string _issuer;
    private readonly bool _allowMock;
    private readonly bool _allowTestMode;
    private readonly double _skew;
    private readonly TimeProvider _time;
    private readonly HttpClient _http;

    // The key set and its fetch, shared by every call.
    private readonly object _gate = new();
    private readonly SemaphoreSlim _fetchGate = new(1, 1);
    private KeySet? _set;
    private long? _failedAt;
    // Counts finished fetches, so a call that waited for another's fetch
    // takes its outcome instead of fetching again.
    private long _fetches;
    private KeySet? _lastSet;
    private string? _lastError;

    /// <summary>
    /// Makes the verifier for one app. A bad option throws
    /// ArgumentException here, rather than on each token.
    /// </summary>
    public ArcadeTokenVerifier(
        ArcadeVerifierOptions options,
        TimeProvider? timeProvider = null)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (string.IsNullOrEmpty(options.AppId))
        {
            throw new ArgumentException(
                "AppId is required.", nameof(options));
        }

        var skew = options.ClockSkew.TotalSeconds;
        if (!(skew >= 0 && skew <= MaxSkew))
        {
            throw new ArgumentException(
                "ClockSkew must be between 0 and 300 seconds.",
                nameof(options));
        }

        var jwksOrigin = TrustedOrigin(options.JwksUrl, "JwksUrl");
        _issuer = options.Issuer is null
            ? jwksOrigin
            : TrustedOrigin(options.Issuer, "Issuer");
        _jwksUri = new Uri(options.JwksUrl);
        _appId = options.AppId;
        _allowMock = options.AllowMock;
        _allowTestMode = options.AllowTestMode;
        _skew = skew;
        _time = timeProvider ?? TimeProvider.System;
        // A redirect is a failure: the 3xx is the answer, never followed.
        var handler = new SocketsHttpHandler { AllowAutoRedirect = false };
        _http = new HttpClient(handler)
        {
            Timeout = TimeSpan.FromSeconds(5),
            MaxResponseContentBufferSize = MaxJwksBytes,
        };
    }

    /// <summary>
    /// Verifies an identity token from getIdentityToken. Accept each nonce
    /// once, bind it to the session that asked for it, and deduplicate by
    /// the returned Id.
    /// </summary>
    public async Task<VerifiedIdentity> VerifyIdentityTokenAsync(
        string token,
        string nonce,
        CancellationToken cancellationToken = default)
    {
        var verified = await VerifyAsync(
            token,
            ArcadeTokens.IdentityTokenType,
            _skew,
            IdentityMaxAge,
            allowMock: true,
            cancellationToken).ConfigureAwait(false);
        var claims = verified.Claims;
        if (!TryString(claims, "nickname", out var nickname)
            || !TryString(claims, "scope", out var scope)
            || !scope.Split(' ').Contains("identify")
            || !TryString(claims, "iid", out var iid)
            || !TryString(claims, "mode", out var mode)
            || (mode != "live" && mode != "test"))
        {
            throw Fail(
                Malformed,
                "nickname, scope with identify, iid and mode are required");
        }

        if (string.IsNullOrEmpty(nonce)
            || !TryString(claims, "nonce", out var claimed)
            || claimed != nonce)
        {
            throw Fail(NonceMismatch);
        }

        if (mode == "test" && !_allowTestMode)
        {
            throw Fail(TestRefused, "a token from the owner's test mode");
        }

        if (!TryUnixTime(verified.Exp, out var expiresAt))
        {
            throw Fail(Malformed, "a time beyond the year 9999");
        }

        TryUnixTime(verified.Iat, out var issuedAt);
        var scopes = scope.Split(' ')
            .Where(part => part.Length > 0)
            .ToArray();
        return new VerifiedIdentity(
            Text(claims, "sub"),
            nickname,
            scopes,
            iid,
            mode,
            Text(claims, "jti"),
            issuedAt,
            expiresAt);
    }

    /// <summary>
    /// Verifies a data event token posted to your data events URL as
    /// {"event_token": "&lt;jwt&gt;"}. Deduplicate by the returned Id; act on
    /// the event within 15 days.
    /// </summary>
    public async Task<VerifiedEvent> VerifyEventTokenAsync(
        string token,
        CancellationToken cancellationToken = default)
    {
        var verified = await VerifyAsync(
            token,
            ArcadeTokens.EventTokenType,
            DefaultSkew,
            EventMaxAge,
            allowMock: false,
            cancellationToken).ConfigureAwait(false);
        var claims = verified.Claims;
        if (!TryString(claims, "event", out var arcadeEvent)
            || !ArcadeTokens.DataEvents.Contains(arcadeEvent))
        {
            throw Fail(Malformed, "unknown event");
        }

        var renamed = arcadeEvent == ArcadeTokens.NicknameChanged;
        var hasNickname = TryString(claims, "nickname", out var nickname);
        if (renamed ? !hasNickname : claims.ContainsKey("nickname"))
        {
            throw Fail(Malformed, "nickname comes only with nickname_changed");
        }

        TryUnixTime(verified.Iat, out var issuedAt);
        return new VerifiedEvent(
            Text(claims, "sub"),
            arcadeEvent,
            renamed ? nickname : null,
            Text(claims, "jti"),
            issuedAt);
    }

    public void Dispose()
    {
        _http.Dispose();
        _fetchGate.Dispose();
    }

    private readonly record struct Verified(
        Dictionary<string, JsonElement> Claims,
        double Iat,
        double Exp);

    private sealed class KeySet
    {
        public KeySet(
            Dictionary<string, ECParameters> keys,
            long expiresAt,
            long attemptedAt)
        {
            Keys = keys;
            ExpiresAt = expiresAt;
            AttemptedAt = attemptedAt;
        }

        public Dictionary<string, ECParameters> Keys { get; }

        public long ExpiresAt { get; }

        public long AttemptedAt { get; set; }
    }

    private static ArcadeTokenException Fail(
        string code,
        string? message = null) => new(code, message);

    // Milliseconds, as Node's Date.now().
    private long Now() => _time.GetUtcNow().ToUnixTimeMilliseconds();

    private async Task<Verified> VerifyAsync(
        string? token,
        string typ,
        double skew,
        double maxAge,
        bool allowMock,
        CancellationToken cancellationToken)
    {
        if (token is null || token.Length > MaxTokenLength)
        {
            throw Fail(Malformed, "not a token");
        }

        var parts = token.Split('.');
        if (parts.Length != 3)
        {
            throw Fail(Malformed, "a JWT has three parts");
        }

        var header = DecodeJson(parts[0]);
        if (header.Count != 3
            || !header.ContainsKey("typ")
            || !TryString(header, "alg", out var alg)
            || alg != "ES256"
            || !TryString(header, "kid", out var kid))
        {
            throw Fail(
                UnsupportedHeader,
                "the header must be exactly {alg: ES256, typ, kid}");
        }

        if (!TryString(header, "typ", out var actualType) || actualType != typ)
        {
            throw Fail(WrongType, $"typ must be {typ}");
        }

        var claims = DecodeJson(parts[1]);
        var signature = DecodeSegment(parts[2]);
        if (signature.Length != 64)
        {
            throw Fail(
                BadSignature,
                "the signature must be raw r||s (64 bytes)");
        }

        ECParameters key;
        var hasIssuer = TryString(claims, "iss", out var iss);
        if (hasIssuer && iss == MockIssuer)
        {
            if (!allowMock || !_allowMock)
            {
                throw Fail(MockRefused, "a token from the SDK's mock");
            }

            key = MockKey(kid);
        }
        else
        {
            if (!hasIssuer || iss != _issuer)
            {
                throw Fail(WrongIssuer, $"iss must be {_issuer}");
            }

            key = await JwksKeyAsync(kid, cancellationToken)
                .ConfigureAwait(false);
        }

        bool valid;
        try
        {
            using var ecdsa = ECDsa.Create(key);
            valid = ecdsa.VerifyData(
                Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]),
                signature,
                HashAlgorithmName.SHA256,
                DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
        }
        catch (CryptographicException)
        {
            valid = false;
        }

        if (!valid)
        {
            throw Fail(BadSignature);
        }

        if (!TryString(claims, "aud", out var aud) || aud != _appId)
        {
            throw Fail(WrongAudience, "aud is not this app");
        }

        if (!TryWhole(claims, "iat", out var iat)
            || !TryWhole(claims, "exp", out var exp)
            || exp <= iat
            || !TryString(claims, "sub", out _)
            || !TryString(claims, "jti", out _))
        {
            throw Fail(Malformed, "iat, exp, sub and jti are required");
        }

        var now = Now() / 1000.0;
        if (iat > now + skew)
        {
            throw Fail(NotYetValid);
        }

        if (now >= exp + skew)
        {
            throw Fail(Expired);
        }

        if (now - iat > maxAge + skew)
        {
            throw Fail(TooOld);
        }

        return new Verified(claims, iat, exp);
    }

    private async Task<ECParameters> JwksKeyAsync(
        string kid,
        CancellationToken cancellationToken)
    {
        KeySet? set;
        lock (_gate)
        {
            set = _set;
            var now = Now();
            if (set is null || now >= set.ExpiresAt)
            {
                // An expired set is never used, even when the refetch
                // fails: a dropped key must stop verifying.
                _set = null;
                set = null;
                if (_failedAt is long failedAt && now - failedAt < JwksRetryMs)
                {
                    throw Fail(JwksUnavailable, "the JWKS failed moments ago");
                }
            }
        }

        set ??= await RefreshAsync(cancellationToken).ConfigureAwait(false);
        if (set.Keys.TryGetValue(kid, out var key))
        {
            return key;
        }

        // A new kid after a rotation: refetch, but at most once a minute, so
        // made-up kids cannot become a flood of requests.
        bool refetch;
        lock (_gate)
        {
            var now = Now();
            refetch = now - set.AttemptedAt >= JwksRefetchMs;
            if (refetch)
            {
                set.AttemptedAt = now;
            }
        }

        if (refetch)
        {
            set = await RefreshAsync(cancellationToken).ConfigureAwait(false);
            if (set.Keys.TryGetValue(kid, out var fresh))
            {
                return fresh;
            }
        }

        throw Fail(UnknownKey, $"no key {kid} in the JWKS");
    }

    // One fetch at a time; calls that wait share its outcome, as Node's
    // callers share one promise.
    private async Task<KeySet> RefreshAsync(CancellationToken cancellationToken)
    {
        long seen;
        lock (_gate)
        {
            seen = _fetches;
        }

        await _fetchGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            lock (_gate)
            {
                if (_fetches != seen)
                {
                    if (_lastError is not null)
                    {
                        throw Fail(JwksUnavailable, _lastError);
                    }

                    return _lastSet!;
                }
            }

            KeySet fetched;
            try
            {
                fetched = await FetchAsync().ConfigureAwait(false);
            }
            catch (ArcadeTokenException error)
            {
                lock (_gate)
                {
                    _failedAt = Now();
                    _fetches++;
                    _lastError = error.Message;
                }

                throw;
            }

            lock (_gate)
            {
                _failedAt = null;
                _set = fetched;
                _lastSet = fetched;
                _lastError = null;
                _fetches++;
            }

            return fetched;
        }
        finally
        {
            _fetchGate.Release();
        }
    }

    private async Task<KeySet> FetchAsync()
    {
        var attemptedAt = Now();
        int status;
        string? cacheControl;
        byte[] body;
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, _jwksUri);
            request.Headers.TryAddWithoutValidation("Accept", "application/json");
            // The body is read in full here, up to the client's 65536-byte
            // limit; a longer one throws.
            using var response = await _http
                .SendAsync(
                    request,
                    HttpCompletionOption.ResponseContentRead,
                    CancellationToken.None)
                .ConfigureAwait(false);
            status = (int)response.StatusCode;
            cacheControl = response.Headers.NonValidated
                .TryGetValues("Cache-Control", out var values)
                ? values.ToString()
                : null;
            body = await response.Content.ReadAsByteArrayAsync()
                .ConfigureAwait(false);
        }
        catch (Exception)
        {
            throw Fail(JwksUnavailable, "the JWKS could not be fetched");
        }

        if (status != 200 || body.Length > MaxJwksBytes)
        {
            throw Fail(JwksUnavailable, $"the JWKS answered {status}");
        }

        var document = ParseObject(LenientUtf8.GetString(body));
        if (document is null
            || !document.TryGetValue("keys", out var entries)
            || entries.ValueKind != JsonValueKind.Array)
        {
            throw Fail(JwksUnavailable, "the JWKS has no keys array");
        }

        var keys = new Dictionary<string, ECParameters>(StringComparer.Ordinal);
        foreach (var entry in entries.EnumerateArray().Take(MaxJwksKeys))
        {
            var jwk = Members(entry);
            if (jwk is null
                || !TryString(jwk, "kid", out var kid)
                || keys.ContainsKey(kid))
            {
                continue;
            }

            if (ImportJwk(jwk) is ECParameters key)
            {
                keys[kid] = key;
            }
        }

        return new KeySet(
            keys,
            attemptedAt + MaxAgeMs(cacheControl),
            attemptedAt);
    }

    private static long MaxAgeMs(string? cacheControl)
    {
        if (string.IsNullOrEmpty(cacheControl))
        {
            return JwksMaxAgeMs;
        }

        var lowered = new string(cacheControl
            .Select(c => c is >= 'A' and <= 'Z' ? (char)(c + 32) : c)
            .ToArray());
        if (NoStore.IsMatch(lowered))
        {
            return 0;
        }

        var match = MaxAge.Match(lowered);
        if (match.Success
            && long.TryParse(
                match.Groups[1].Value,
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var seconds)
            && seconds < 300)
        {
            return seconds * 1000;
        }

        return JwksMaxAgeMs;
    }

    // Only the public coordinates are read, whatever else the entry holds.
    private static ECParameters? ImportJwk(Dictionary<string, JsonElement> jwk)
    {
        if (!TryString(jwk, "kty", out var kty) || kty != "EC"
            || !TryString(jwk, "crv", out var crv) || crv != "P-256"
            || !TryString(jwk, "x", out var x) || !Coordinate.IsMatch(x)
            || !TryString(jwk, "y", out var y) || !Coordinate.IsMatch(y)
            || (jwk.ContainsKey("alg")
                && (!TryString(jwk, "alg", out var alg) || alg != "ES256"))
            || (jwk.ContainsKey("use")
                && (!TryString(jwk, "use", out var use) || use != "sig")))
        {
            return null;
        }

        return PublicKey(DecodeSegment(x), DecodeSegment(y));
    }

    // The SDK's mock names its key in the kid: "mock-" and the base64url of
    // the uncompressed point. A kid that is not base64url is malformed, as
    // in Node.
    private static ECParameters MockKey(string kid)
    {
        if (!kid.StartsWith(MockKidPrefix, StringComparison.Ordinal))
        {
            throw Fail(UnknownKey, "not a mock key");
        }

        var raw = DecodeSegment(kid.Substring(MockKidPrefix.Length));
        if (raw.Length != 65 || raw[0] != 4)
        {
            throw Fail(UnknownKey, "not a mock key");
        }

        return PublicKey(raw[1..33], raw[33..])
            ?? throw Fail(UnknownKey, "not a mock key");
    }

    private static ECParameters? PublicKey(byte[] x, byte[] y)
    {
        if (!OnCurve(x, y))
        {
            return null;
        }

        var parameters = new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = x, Y = y },
        };
        try
        {
            // Imported once here, so a key the platform refuses is refused
            // with the key set, not on each token.
            using var check = ECDsa.Create(parameters);
            return parameters;
        }
        catch (CryptographicException)
        {
            return null;
        }
    }

    private static bool OnCurve(byte[] x, byte[] y)
    {
        var px = new BigInteger(x, isUnsigned: true, isBigEndian: true);
        var py = new BigInteger(y, isUnsigned: true, isBigEndian: true);
        if (px >= P || py >= P)
        {
            return false;
        }

        var left = py * py % P;
        var right = ((px * px % P * px - 3 * px + B) % P + P) % P;
        return left == right;
    }

    private static bool TryUnixTime(double seconds, out DateTimeOffset value)
    {
        // The years 1 to 9999, which DateTimeOffset holds; uloggd never signs
        // beyond them (an identity token lives 300 s).
        if (seconds < -62135596800 || seconds > 253402300799)
        {
            value = default;
            return false;
        }

        value = DateTimeOffset.FromUnixTimeSeconds((long)seconds);
        return true;
    }

    // https://uloggd.com, or a loopback origin for tests, as an origin.
    private static string TrustedOrigin(string? url, string what)
    {
        var refused = new ArgumentException(
            $"{what} must be on https://uloggd.com.");
        if (url is null
            || url.Any(c => c <= ' ' || c == '\\' || c == (char)0x7F)
            || !Uri.TryCreate(url, UriKind.Absolute, out var uri))
        {
            throw refused;
        }

        if (uri.UserInfo.Length > 0)
        {
            throw new ArgumentException($"{what} must not carry a user name.");
        }

        var host = uri.Host.ToLowerInvariant();
        if (uri.Scheme == "https" && host == "uloggd.com" && uri.Port == 443)
        {
            return "https://uloggd.com";
        }

        if ((uri.Scheme == "http" || uri.Scheme == "https") && IsLoopback(host))
        {
            return uri.IsDefaultPort
                ? $"{uri.Scheme}://{host}"
                : $"{uri.Scheme}://{host}:{uri.Port}";
        }

        throw refused;
    }

    private static bool IsLoopback(string host)
    {
        if (host == "localhost"
            || host == "[::1]"
            || host.EndsWith(".localhost", StringComparison.Ordinal))
        {
            return true;
        }

        return LoopbackIPv4.IsMatch(host)
            && host.Split('.').All(part =>
                int.Parse(part, CultureInfo.InvariantCulture) <= 255);
    }

    // Checked character by character before decoding: Convert and Regex
    // both let some whitespace through.
    private static byte[] DecodeSegment(string text)
    {
        if (text.Length % 4 == 1 || text.Any(c => Sextet(c) < 0))
        {
            throw Fail(Malformed, "not base64url");
        }

        // Bits left over after the last whole byte are ignored, as atob and
        // Node ignore them.
        var bytes = new byte[text.Length * 3 / 4];
        int buffer = 0, bits = 0, length = 0;
        foreach (var c in text)
        {
            buffer = (buffer << 6) | Sextet(c);
            bits += 6;
            if (bits >= 8)
            {
                bits -= 8;
                bytes[length++] = (byte)(buffer >> bits);
                buffer &= (1 << bits) - 1;
            }
        }

        return bytes;
    }

    private static int Sextet(char c) => c switch
    {
        >= 'A' and <= 'Z' => c - 'A',
        >= 'a' and <= 'z' => c - 'a' + 26,
        >= '0' and <= '9' => c - '0' + 52,
        '-' => 62,
        '_' => 63,
        _ => -1,
    };

    private static Dictionary<string, JsonElement> DecodeJson(string segment)
    {
        var raw = DecodeSegment(segment);
        string text;
        try
        {
            text = StrictUtf8.GetString(raw);
        }
        catch (ArgumentException)
        {
            throw Fail(Malformed, "not UTF-8");
        }

        return ParseObject(text) ?? throw Fail(Malformed, "not a JSON object");
    }

    private static Dictionary<string, JsonElement>? ParseObject(string text)
    {
        // One leading byte order mark is dropped, as TextDecoder drops it.
        if (text.Length > 0 && text[0] == (char)0xFEFF)
        {
            text = text.Substring(1);
        }

        try
        {
            using var document = JsonDocument.Parse(
                text,
                new JsonDocumentOptions { MaxDepth = 8192 });
            return Members(document.RootElement);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    // A JSON object as JavaScript's JSON.parse reads it: a duplicate name
    // keeps its last value.
    private static Dictionary<string, JsonElement>? Members(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        try
        {
            var members = new Dictionary<string, JsonElement>(
                StringComparer.Ordinal);
            foreach (var member in value.EnumerateObject())
            {
                members[member.Name] = member.Value.Clone();
            }

            return members;
        }
        catch (InvalidOperationException)
        {
            return null;
        }
    }

    private static bool TryString(
        Dictionary<string, JsonElement> members,
        string name,
        out string value)
    {
        value = "";
        if (!members.TryGetValue(name, out var element)
            || element.ValueKind != JsonValueKind.String)
        {
            return false;
        }

        try
        {
            value = element.GetString() ?? "";
            return true;
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }

    private static string Text(
        Dictionary<string, JsonElement> members,
        string name) => TryString(members, name, out var value) ? value : "";

    // A JSON number with a whole value, as Number.isInteger reads it:
    // 1791860000.0 is one; true, "1791860000" and 1.5 are not.
    private static bool TryWhole(
        Dictionary<string, JsonElement> members,
        string name,
        out double value)
    {
        value = 0;
        return members.TryGetValue(name, out var element)
            && element.ValueKind == JsonValueKind.Number
            && element.TryGetDouble(out value)
            && Math.Floor(value) == value;
    }
}
