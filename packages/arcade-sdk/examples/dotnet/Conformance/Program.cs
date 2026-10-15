// SPDX-License-Identifier: MIT
// Copyright (c) 2026 uloggd
//
// The conformance runner for UloggdArcade.cs.
//
// Not part of a game: npm run arcade-sdk:examples starts it and speaks JSON
// lines on stdin and stdout, one reply per request, to hold this verifier to
// the same scenarios as the Node one. The clock is fake, set by "new" and
// moved by "advance".

#nullable enable

using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Uloggd.Arcade;

var clock = new FakeTime();
ArcadeTokenVerifier? verifier = null;
using var input = new StreamReader(
    Console.OpenStandardInput(),
    new UTF8Encoding(false));
using var output = new StreamWriter(
    Console.OpenStandardOutput(),
    new UTF8Encoding(false))
{
    AutoFlush = true,
    NewLine = "\n",
};

string? line;
while ((line = await input.ReadLineAsync()) is not null)
{
    if (line.Length == 0)
    {
        continue;
    }

    Dictionary<string, object?> reply;
    try
    {
        reply = await HandleAsync(line);
    }
    catch (Exception error)
    {
        Console.Error.WriteLine(error);
        reply = new() { ["crash"] = $"{error.GetType().Name}: {error.Message}" };
    }

    output.WriteLine(JsonSerializer.Serialize(reply));
}

async Task<Dictionary<string, object?>> HandleAsync(string text)
{
    using var document = JsonDocument.Parse(text);
    var request = document.RootElement;
    switch (request.GetProperty("op").GetString())
    {
        case "new":
        {
            var now = request.GetProperty("now").GetDouble();
            clock.Now = DateTimeOffset.FromUnixTimeMilliseconds(
                (long)Math.Round(now * 1000));
            verifier?.Dispose();
            verifier = null;
            var jwksUrl = request.GetProperty("jwksUrl");
            var issuer = request.GetProperty("issuer");
            var skew = request.GetProperty("clockSkewSeconds");
            try
            {
                verifier = new ArcadeTokenVerifier(
                    new ArcadeVerifierOptions
                    {
                        AppId = request.GetProperty("appId").GetString()!,
                        JwksUrl = jwksUrl.ValueKind == JsonValueKind.Null
                            ? ArcadeTokens.DefaultJwksUrl
                            : jwksUrl.GetString()!,
                        Issuer = issuer.ValueKind == JsonValueKind.Null
                            ? null
                            : issuer.GetString(),
                        AllowMock = request.GetProperty("allowMock").GetBoolean(),
                        AllowTestMode =
                            request.GetProperty("allowTestMode").GetBoolean(),
                        ClockSkew = skew.ValueKind == JsonValueKind.Null
                            ? TimeSpan.FromSeconds(60)
                            : TimeSpan.FromSeconds(skew.GetDouble()),
                    },
                    clock);
            }
            catch (ArgumentException)
            {
                return new() { ["error"] = "config" };
            }

            return new() { ["ok"] = true };
        }

        case "advance":
        {
            var seconds = request.GetProperty("seconds").GetDouble();
            clock.Now = clock.Now.AddTicks(
                (long)Math.Round(seconds * TimeSpan.TicksPerSecond));
            return new() { ["ok"] = true };
        }

        case "identity":
            try
            {
                var player = await verifier!.VerifyIdentityTokenAsync(
                    request.GetProperty("token").GetString()!,
                    request.GetProperty("nonce").GetString()!);
                return new()
                {
                    ["ok"] = new Dictionary<string, object?>
                    {
                        ["subject"] = player.Subject,
                        ["nickname"] = player.Nickname,
                        ["scopes"] = player.Scopes,
                        ["instanceId"] = player.InstanceId,
                        ["mode"] = player.Mode,
                        ["id"] = player.Id,
                        ["issuedAt"] = player.IssuedAt.ToUnixTimeSeconds(),
                        ["expiresAt"] = player.ExpiresAt.ToUnixTimeSeconds(),
                    },
                };
            }
            catch (ArcadeTokenException error)
            {
                return new() { ["error"] = error.Code };
            }

        case "event":
            try
            {
                var arcadeEvent = await verifier!.VerifyEventTokenAsync(
                    request.GetProperty("token").GetString()!);
                var answer = new Dictionary<string, object?>
                {
                    ["subject"] = arcadeEvent.Subject,
                    ["event"] = arcadeEvent.Event,
                };
                if (arcadeEvent.Event == ArcadeTokens.NicknameChanged)
                {
                    answer["nickname"] = arcadeEvent.Nickname;
                }

                answer["id"] = arcadeEvent.Id;
                answer["issuedAt"] = arcadeEvent.IssuedAt.ToUnixTimeSeconds();
                return new() { ["ok"] = answer };
            }
            catch (ArcadeTokenException error)
            {
                return new() { ["error"] = error.Code };
            }

        default:
            return new() { ["crash"] = "unknown op" };
    }
}

// The verifier's clock, set by "new" and moved by "advance".
sealed class FakeTime : TimeProvider
{
    private readonly object _gate = new();
    private DateTimeOffset _now;

    public DateTimeOffset Now
    {
        get
        {
            lock (_gate)
            {
                return _now;
            }
        }

        set
        {
            lock (_gate)
            {
                _now = value;
            }
        }
    }

    public override DateTimeOffset GetUtcNow() => Now;
}
