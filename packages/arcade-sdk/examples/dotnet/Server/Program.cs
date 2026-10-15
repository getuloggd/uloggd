// SPDX-License-Identifier: MIT
// Copyright (c) 2026 uloggd
//
// A game server's two uloggd endpoints, as an ASP.NET Core minimal API:
// POST /session signs a player in with an identity token from the game's
// page, and POST /uloggd-events receives data events. The stubs at the end
// stand for what your game already has. Run it with your app id in
// ULOGGD_APP_ID.

using System.Text.Json.Serialization;
using Uloggd.Arcade;

var builder = WebApplication.CreateBuilder(args);
// Both bodies are a single token: 8 KiB is plenty.
builder.WebHost.ConfigureKestrel(
    kestrel => kestrel.Limits.MaxRequestBodySize = 8 * 1024);
// One verifier for the process: it keeps uloggd's keys between requests.
builder.Services.AddSingleton(new ArcadeTokenVerifier(
    new ArcadeVerifierOptions
    {
        AppId = builder.Configuration["ULOGGD_APP_ID"] ?? "",
    }));
var app = builder.Build();

#region session
app.MapPost("/session", async (
    SessionRequest body,
    HttpRequest request,
    ArcadeTokenVerifier verifier,
    CancellationToken cancellationToken) =>
{
    var nonce = TakeNonce(request);
    try
    {
        var player = await verifier.VerifyIdentityTokenAsync(
            body.Token ?? "", nonce, cancellationToken);
        // Deduplicate by the token's id, never by its text.
        if (!RememberOnce(player.Id))
        {
            return Results.Conflict();
        }

        var session = OpenSession(player.Subject, player.Nickname);
        return Results.Json(new { session });
    }
    catch (ArcadeTokenException error)
    {
        return Results.Json(
            new { error = error.Code },
            statusCode: StatusCodes.Status401Unauthorized);
    }
});
#endregion session

#region events
app.MapPost("/uloggd-events", async (
    EventRequest body,
    ArcadeTokenVerifier verifier,
    CancellationToken cancellationToken) =>
{
    VerifiedEvent arcadeEvent;
    try
    {
        arcadeEvent = await verifier.VerifyEventTokenAsync(
            body.EventToken ?? "", cancellationToken);
    }
    catch (ArcadeTokenException)
    {
        return Results.BadRequest();
    }

    // The same event can arrive twice: the job deduplicates by its Id.
    Enqueue(arcadeEvent);
    return Results.NoContent();
});
#endregion events

app.Run();

// The nonce issued to this session, usable once.
static string TakeNonce(HttpRequest request) =>
    throw new NotImplementedException("Your game's own.");

// True the first time this token id is seen, false after.
static bool RememberOnce(string tokenId) =>
    throw new NotImplementedException("Your game's own.");

static string OpenSession(string subject, string nickname) =>
    throw new NotImplementedException("Your game's own.");

// Hands the event to a job queue, to be handled after the answer.
static void Enqueue(VerifiedEvent arcadeEvent) =>
    throw new NotImplementedException("Your game's own.");

record SessionRequest(string? Token);

record EventRequest(
    [property: JsonPropertyName("event_token")] string? EventToken);
