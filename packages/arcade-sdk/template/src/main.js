import { createArcadeSDK } from "@uloggd/arcade-sdk";

const status = document.querySelector("#status");
const signIn = document.querySelector("#sign-in");

// Opened directly on localhost (`npm run dev`), this is the SDK's mock, so the
// game runs offline. Inside uloggd it is the real player. Anywhere else,
// ready() rejects with not_embedded.
const arcade = createArcadeSDK({
  appId: import.meta.env.VITE_ULOGGD_APP_ID,
  mockWhenStandalone: true,
});

/** Your server's session, once the player signed in. Kept in memory only. */
let session = null;

async function post(path, body, token) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
}

async function playAsMe() {
  signIn.disabled = true;
  try {
    // uloggd shows its notice and consent; the player chooses a nickname.
    await arcade.commands.authorize({ scopes: ["identify"] });
    // Your server issues a nonce for this login...
    const { ticket, nonce } = await post("/session", {});
    // ...uloggd signs a five-minute token bound to it and to your app...
    const { token } = await arcade.commands.getIdentityToken({ nonce });
    // ...and your server verifies it and opens its own session.
    const result = await post("/session", { ticket, token });
    session = result.session;
    status.textContent = `Playing as ${result.player.nickname}.`;
  } catch (error) {
    status.textContent =
      error.code === "user_cancelled"
        ? "Playing without signing in."
        : `Could not sign in: ${error.message}`;
    signIn.disabled = false;
  }
}

async function start() {
  try {
    const { context } = await arcade.ready();
    status.textContent = `Ready (${context.mode}, ${context.locale}, ${context.platform}).`;
    signIn.disabled = false;
    signIn.addEventListener("click", playAsMe);
    // When the player closes the game (or leaves it hidden), uloggd gives
    // you `deadlineMs` to save before it removes the frame.
    arcade.subscribe("CLOSING", () => {
      localStorage.setItem("last-closed-at", new Date().toISOString());
    });
  } catch (error) {
    status.textContent = `Not running inside uloggd (${error.code}).`;
  }
}

start();
