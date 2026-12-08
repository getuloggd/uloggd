import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * Invitations to a shared list (0155): being invited is a request, and only
 * accepting it makes somebody a collaborator, so nobody's profile shows a
 * list they never agreed to. A block in either direction ends the
 * collaboration and the invitation. Run as the real roles.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
type Tx = Awaited<Parameters<Parameters<typeof withRollback>[0]>[0]>;

async function setup(tx: Tx, visibility = "PUBLIC") {
  const owner = await makeProfile(tx, { username: "inviteowner" });
  const friend = await makeProfile(tx, { username: "invitefriend" });
  const stranger = await makeProfile(tx, { username: "invitestranger" });
  const list = await makeList(tx, owner, visibility);
  return { owner, friend, stranger, list };
}

async function makeList(tx: Tx, owner: string, visibility = "PUBLIC") {
  await tx.query("reset role");
  const [list] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name, visibility)
     values ($1, 'Lista dos amigos', $2) returning id`,
    [owner, visibility],
  );
  return list.id;
}

/** Read with no policy in the way: what the table holds. */
async function collaborates(tx: Tx, list: string, profile: string) {
  await tx.query("reset role");
  const rows = await tx.query(
    "select 1 from public.list_collaborators where list_id = $1 and profile_id = $2",
    [list, profile],
  );
  return rows.length > 0;
}

async function invited(tx: Tx, list: string, profile: string) {
  await tx.query("reset role");
  const rows = await tx.query(
    "select 1 from public.list_invitations where list_id = $1 and profile_id = $2",
    [list, profile],
  );
  return rows.length > 0;
}

async function notices(tx: Tx, recipient: string, kind: string, list: string) {
  await tx.query("reset role");
  return tx.query<{ actor_id: string; target_title: string }>(
    "select actor_id, target_title from public.notifications where recipient_id = $1 and kind = $2 and target_id = $3",
    [recipient, kind, list],
  );
}

/** A collaboration made before 0155, added with no invitation. */
async function legacyCollaborator(
  tx: Tx,
  list: string,
  profile: string,
  owner: string,
) {
  await tx.query("reset role");
  await tx.query(
    "insert into public.list_collaborators (list_id, profile_id, added_by) values ($1, $2, $3)",
    [list, profile, owner],
  );
}

/** Invited and accepted, the only way in since 0157. */
async function share(
  tx: Tx,
  owner: string,
  list: string,
  username: string,
  collaborator: string,
) {
  await invite(tx, owner, list, username);
  await tx.become("authenticated", collaborator);
  await tx.query("select public.accept_list_invitation($1)", [list]);
}

async function invite(tx: Tx, owner: string, list: string, username: string) {
  await tx.become("authenticated", owner);
  return tx.attempt("select public.invite_list_collaborator($1, $2)", [
    list,
    username,
  ]);
}

/** The profile's shared tab, as list-preview-read asks it, read by a visitor. */
async function sharedTab(tx: Tx, profile: string) {
  await tx.become("anon");
  return tx.query<{ id: string }>(
    `select id from public.game_lists
      where id in (select shared.list_id from public.list_collaborators shared where shared.profile_id = $1)`,
    [profile],
  );
}

test("an invitation is not access until it is accepted", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, friend, list } = await setup(tx, "PRIVATE");
    assert.equal(await invite(tx, owner, list, "@InviteFriend".slice(1)), null);
    assert.equal(await invited(tx, list, friend), true);
    assert.equal(await collaborates(tx, list, friend), false);

    const [notice] = await notices(tx, friend, "list_invitation", list);
    assert.equal(notice?.actor_id, owner, "the invitee hears from the owner");
    assert.equal(notice?.target_title, "Lista dos amigos");

    await tx.become("authenticated", friend);
    assert.equal(
      (await tx.query("select id from public.game_lists where id = $1", [list]))
        .length,
      0,
      "a private list stays out of reach",
    );
    assert.equal(
      await tx.attempt(
        "select public.add_game_to_list(target_list => $1, game_id => 7, game_slug => 'x')",
        [list],
      ),
      "42501",
      "and so do its games",
    );
    const [received] = await tx.query<{
      list_name: string;
      inviter_username: string;
    }>("select * from public.received_list_invitations()");
    assert.equal(received?.list_name, "Lista dos amigos");
    assert.equal(received?.inviter_username, "inviteowner");

    // A public list the invitee may read anyway still is not on their
    // profile until they accept.
    const open = await makeList(tx, owner, "PUBLIC");
    await invite(tx, owner, open, "invitefriend");
    assert.deepEqual(await sharedTab(tx, friend), []);
  });
});

test(
  "accepting makes a collaborator, tells the owner and clears the invitation",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx, "PRIVATE");
      await invite(tx, owner, list, "invitefriend");
      await tx.become("authenticated", friend);
      const [joined] = await tx.query<{
        accepted_at: string | null;
        added_by: string;
      }>("select * from public.accept_list_invitation($1)", [list]);
      assert.ok(joined.accepted_at, "the consent is recorded");
      assert.equal(joined.added_by, owner);
      assert.equal(await invited(tx, list, friend), false);
      assert.deepEqual(await notices(tx, friend, "list_invitation", list), []);
      assert.deepEqual(
        await notices(tx, friend, "list_collaborator", list),
        [],
        "accepting is not news to the person who accepted",
      );
      const [told] = await notices(tx, owner, "list_invitation_accepted", list);
      assert.equal(told?.actor_id, friend);

      await tx.become("authenticated", friend);
      assert.equal(
        (
          await tx.query("select id from public.game_lists where id = $1", [
            list,
          ])
        ).length,
        1,
      );
      const [item] = await tx.query<{ added_by: string }>(
        "select * from public.add_game_to_list(target_list => $1, game_id => 7, game_slug => 'x')",
        [list],
      );
      assert.equal(item.added_by, friend);

      await tx.become("authenticated", owner);
      await tx.query(
        "update public.game_lists set visibility = 'PUBLIC' where id = $1",
        [list],
      );
      assert.deepEqual(
        (await sharedTab(tx, friend)).map((row) => row.id),
        [list],
        "on their profile once accepted",
      );

      await tx.become("authenticated", friend);
      await tx.query("select public.remove_list_collaborator($1, $2)", [
        list,
        friend,
      ]);
      assert.deepEqual(
        await notices(tx, owner, "list_invitation_accepted", list),
        [],
        "leaving takes the acceptance back",
      );
    });
  },
);

test("declining tells nobody and leaves no access", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, friend, list } = await setup(tx, "PRIVATE");
    await invite(tx, owner, list, "invitefriend");
    await tx.become("authenticated", friend);
    await tx.query("select public.decline_list_invitation($1)", [list]);
    assert.equal(await invited(tx, list, friend), false);
    assert.equal(await collaborates(tx, list, friend), false);
    assert.deepEqual(await notices(tx, friend, "list_invitation", list), []);
    await tx.become("authenticated", owner);
    // All the owner holds is the badge making the list earned (0167).
    assert.deepEqual(
      await tx.query(
        "select kind, target_title from public.notifications where recipient_id = $1",
        [owner],
      ),
      [{ kind: "badge_earned", target_title: "lists-1" }],
      "the owner is not told",
    );
    await tx.become("authenticated", friend);
    assert.equal(
      await tx.attempt("select public.accept_list_invitation($1)", [list]),
      "P0002",
      "nothing left to accept",
    );
  });
});

test(
  "only the invitee answers, and only the owner invites or cancels",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, stranger, list } = await setup(tx, "PRIVATE");
      await invite(tx, owner, list, "invitefriend");

      await tx.become("authenticated", stranger);
      assert.equal(
        await tx.attempt("select public.accept_list_invitation($1)", [list]),
        "P0002",
        "a stranger has no invitation to accept",
      );
      await tx.query("select public.decline_list_invitation($1)", [list]);
      assert.equal(await invited(tx, list, friend), true, "nor one to decline");
      await tx.become("authenticated", stranger);
      assert.equal(
        await tx.attempt("select public.cancel_list_invitation($1, $2)", [
          list,
          friend,
        ]),
        "42501",
      );
      assert.equal(
        (await tx.query("select * from public.list_invitations")).length,
        0,
        "and reads nobody's invitations",
      );
      assert.equal(
        await tx.attempt(
          "insert into public.list_invitations (list_id, profile_id, invited_by) values ($1, $2, $3)",
          [list, stranger, owner],
        ),
        "42501",
        "nobody writes the table directly",
      );
      assert.equal(
        await invite(tx, stranger, list, "invitestranger"),
        "42501",
        "a stranger cannot invite to somebody else's list",
      );

      await tx.become("anon");
      assert.equal(
        await tx.attempt(
          "select public.invite_list_collaborator($1, 'invitefriend')",
          [list],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt("select * from public.list_invitations"),
        "42501",
      );

      // A collaborator cannot invite either.
      await tx.become("authenticated", friend);
      await tx.query("select public.accept_list_invitation($1)", [list]);
      assert.equal(await invite(tx, friend, list, "invitestranger"), "42501");

      await tx.become("authenticated", owner);
      assert.equal(
        (await tx.query("select profile_id from public.list_invitations"))
          .length,
        0,
      );
      await invite(tx, owner, list, "invitestranger");
      await tx.become("authenticated", owner);
      assert.deepEqual(
        (
          await tx.query<{ profile_id: string }>(
            "select profile_id from public.list_invitations where list_id = $1",
            [list],
          )
        ).map((row) => row.profile_id),
        [stranger],
        "the owner reads the pending ones",
      );
      await tx.query("select public.cancel_list_invitation($1, $2)", [
        list,
        stranger,
      ]);
      assert.equal(await invited(tx, list, stranger), false);
      assert.deepEqual(
        await notices(tx, stranger, "list_invitation", list),
        [],
      );
    });
  },
);

test(
  "inviting is refused for the owner, a collaborator and an unknown account",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx);
      assert.equal(await invite(tx, owner, list, "inviteowner"), "22023");
      assert.equal(
        await invite(tx, owner, list, "nobody_here_at_all"),
        "P0002",
      );
      await share(tx, owner, list, "invitefriend", friend);
      assert.equal(
        await invite(tx, owner, list, "invitefriend"),
        "55006",
        "already collaborating",
      );
      assert.equal(await invite(tx, owner, list, "invitestranger"), null);
      assert.equal(
        await invite(tx, owner, list, "invitestranger"),
        null,
        "inviting twice answers the invitation that stands",
      );
    });
  },
);

test("an expired invitation is gone", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, friend, list } = await setup(tx, "PRIVATE");
    await invite(tx, owner, list, "invitefriend");
    await tx.query("reset role");
    await tx.query(
      "update public.list_invitations set created_at = now() - interval '31 days', expires_at = now() - interval '1 day' where list_id = $1",
      [list],
    );
    await tx.become("authenticated", friend);
    assert.equal(
      (await tx.query("select * from public.received_list_invitations()"))
        .length,
      0,
    );
    assert.equal(
      await tx.attempt("select public.accept_list_invitation($1)", [list]),
      "P0002",
    );
    await tx.become("authenticated", owner);
    assert.equal(
      (
        await tx.query(
          "select 1 from public.list_invitations where list_id = $1",
          [list],
        )
      ).length,
      0,
      "not pending to the owner either",
    );
    assert.equal(
      await invite(tx, owner, list, "invitefriend"),
      null,
      "invited again",
    );
    await tx.query("reset role");
    const [fresh] = await tx.query<{ fresh: boolean }>(
      "select expires_at > now() + interval '29 days' as fresh from public.list_invitations where list_id = $1",
      [list],
    );
    assert.equal(fresh.fresh, true, "with a new thirty days");
  });
});

test("pending invitations count towards the twenty", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, list } = await setup(tx);
    for (let n = 0; n < 10; n += 1) {
      await tx.query("reset role");
      const member = await makeProfile(tx, { username: `invitemember${n}` });
      await legacyCollaborator(tx, list, member, owner);
    }
    for (let n = 0; n < 10; n += 1) {
      await tx.query("reset role");
      await makeProfile(tx, { username: `invitepending${n}` });
      assert.equal(await invite(tx, owner, list, `invitepending${n}`), null);
    }
    await tx.query("reset role");
    await makeProfile(tx, { username: "inviteoneover" });
    assert.equal(await invite(tx, owner, list, "inviteoneover"), "22023");
  });
});

test("thirty invitations a day", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "inviteprolific" });
    const lists = [await makeList(tx, owner), await makeList(tx, owner)];
    for (let n = 0; n < 31; n += 1) {
      await makeProfile(tx, { username: `inviteguest${n}` });
    }
    for (let n = 0; n < 30; n += 1) {
      assert.equal(
        await invite(tx, owner, lists[n < 15 ? 0 : 1], `inviteguest${n}`),
        null,
      );
    }
    assert.equal(
      await invite(tx, owner, lists[1], "inviteguest30"),
      "53400",
      "the 31st waits",
    );
  });
});

test("a suspended account answers no invitation", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, friend, list } = await setup(tx);
    await invite(tx, owner, list, "invitefriend");
    await tx.query("reset role");
    await tx.query(
      "insert into public.profile_moderation_state (profile_id, banned_until, reason) values ($1, null, 'test suspension')",
      [friend],
    );
    await tx.become("authenticated", friend);
    assert.equal(
      await tx.attempt("select public.accept_list_invitation($1)", [list]),
      "42501",
    );
    assert.equal(await collaborates(tx, list, friend), false);
  });
});

for (const direction of ["owner blocks", "collaborator blocks"] as const) {
  for (const origin of ["accepted", "from before 0155"] as const)
    test(
      `a block ends the collaboration (${direction}, ${origin})`,
      { skip },
      async () => {
        await withRollback(async (tx) => {
          const { owner, friend, list } = await setup(tx, "PRIVATE");
          // Collaborations made before 0155 were added directly, with no
          // invitation; they end the same way.
          if (origin === "accepted")
            await share(tx, owner, list, "invitefriend", friend);
          else await legacyCollaborator(tx, list, friend, owner);
          assert.equal(await collaborates(tx, list, friend), true);

          const [blocker, blocked] =
            direction === "owner blocks" ? [owner, friend] : [friend, owner];
          await tx.become("authenticated", blocker);
          await tx.query("select public.block_profile($1)", [blocked]);

          assert.equal(
            await collaborates(tx, list, friend),
            false,
            "the collaboration is gone",
          );
          await tx.become("authenticated", friend);
          assert.equal(
            (
              await tx.query("select id from public.game_lists where id = $1", [
                list,
              ])
            ).length,
            0,
            "the private list is out of reach",
          );
          assert.equal(
            await tx.attempt(
              "select public.add_game_to_list(target_list => $1, game_id => 7, game_slug => 'x')",
              [list],
            ),
            "42501",
            "and so are its games",
          );
        });
      },
    );

  test(
    `a block ends a pending invitation (${direction})`,
    { skip },
    async () => {
      await withRollback(async (tx) => {
        const { owner, friend, list } = await setup(tx, "PRIVATE");
        await invite(tx, owner, list, "invitefriend");
        const [blocker, blocked] =
          direction === "owner blocks" ? [owner, friend] : [friend, owner];
        await tx.become("authenticated", blocker);
        await tx.query("select public.block_profile($1)", [blocked]);

        assert.equal(await invited(tx, list, friend), false);
        assert.deepEqual(
          await notices(tx, friend, "list_invitation", list),
          [],
        );
        await tx.become("authenticated", friend);
        assert.equal(
          await tx.attempt("select public.accept_list_invitation($1)", [list]),
          "P0002",
        );
        assert.equal(
          await invite(tx, owner, list, "invitefriend"),
          "P0002",
          "and the owner cannot invite again",
        );
      });
    },
  );
}

test(
  "a block between other accounts leaves the collaboration alone",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, stranger, list } = await setup(tx);
      await share(tx, owner, list, "invitefriend", friend);
      await tx.become("authenticated", stranger);
      await tx.query("select public.block_profile($1)", [friend]);
      assert.equal(await collaborates(tx, list, friend), true);
    });
  },
);

test(
  "adding somebody invites them since 0157, and the reads and removal stay",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx, "PRIVATE");
      // add_list_collaborator, which added at once until 0157, now invites:
      // nobody collaborates until they accept.
      await tx.become("authenticated", owner);
      const [added] = await tx.query<{ profile_id: string | null }>(
        "select (public.add_list_collaborator($1, 'invitefriend')).profile_id",
        [list],
      );
      assert.equal(added.profile_id, null, "no collaboration yet");
      assert.equal(await invited(tx, list, friend), true);
      assert.equal(await collaborates(tx, list, friend), false);
      const [notice] = await notices(tx, friend, "list_invitation", list);
      assert.equal(notice?.actor_id, owner, "the invitation's notice");
      assert.deepEqual(
        await notices(tx, friend, "list_collaborator", list),
        [],
      );
      await tx.become("authenticated", friend);
      assert.equal(
        (
          await tx.query("select id from public.game_lists where id = $1", [
            list,
          ])
        ).length,
        0,
        "the private list stays closed",
      );
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          "select public.add_list_collaborator($1, 'inviteowner')",
          [list],
        ),
        "22023",
        "the invitation's refusals are its refusals",
      );

      // Accepted, the collaborators read and the removal work as before.
      await tx.become("authenticated", friend);
      await tx.query("select public.accept_list_invitation($1)", [list]);
      await tx.become("authenticated", owner);
      const people = await tx.query<{ username: string }>(
        `select c.profile_id, p.username, p.display_name, p.avatar_url, p.verified
           from public.list_collaborators c join public.profiles p on p.id = c.profile_id
          where c.list_id = $1 order by c.created_at asc`,
        [list],
      );
      assert.deepEqual(
        people.map((person) => person.username),
        ["invitefriend"],
      );
      await tx.become("authenticated", friend);
      assert.equal(
        (
          await tx.query("select id from public.game_lists where id = $1", [
            list,
          ])
        ).length,
        1,
        "the collaboration works",
      );
      await tx.become("authenticated", owner);
      await tx.query("select public.remove_list_collaborator($1, $2)", [
        list,
        friend,
      ]);
      assert.equal(await collaborates(tx, list, friend), false);
      assert.deepEqual(
        await notices(tx, owner, "list_invitation_accepted", list),
        [],
      );

      // A collaboration from before 0155 still answers the removal.
      await legacyCollaborator(tx, list, friend, owner);
      const [legacy] = await notices(tx, friend, "list_collaborator", list);
      assert.equal(legacy?.actor_id, owner, "the notice it was given");
      await tx.become("authenticated", owner);
      await tx.query("select public.remove_list_collaborator($1, $2)", [
        list,
        friend,
      ]);
      assert.deepEqual(
        await notices(tx, friend, "list_collaborator", list),
        [],
      );
    });
  },
);

test(
  "deleting the list takes its invitations and their notices",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx);
      await invite(tx, owner, list, "invitefriend");
      await tx.become("authenticated", owner);
      await tx.query("select public.delete_game_list($1)", [list]);
      assert.equal(await invited(tx, list, friend), false);
      assert.deepEqual(await notices(tx, friend, "list_invitation", list), []);
    });
  },
);
