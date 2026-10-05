import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";
test(
  "failed processing spends only CPU attempts; successful changes are atomic and owner scoped",
  { skip: !hasDatabase },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const other = await makeProfile(tx);
      await tx.query("set local role uloggd_backend");
      await tx.query(
        "select set_config('uloggd.profile_id',$1,true),set_config('uloggd.mfa_verified','true',true)",
        [owner],
      );
      for (let attempt = 0; attempt < 10; attempt++)
        assert.equal(
          (
            await tx.query<{ wait: number }>(
              "select public.claim_profile_image_attempt() as wait",
            )
          )[0].wait,
          0,
        );
      assert(
        (
          await tx.query<{ wait: number }>(
            "select public.claim_profile_image_attempt() as wait",
          )
        )[0].wait > 0,
      );
      await tx.query("reset role");
      assert.equal(
        (
          await tx.query(
            "select * from public.profile_image_changes where profile_id=$1",
            [owner],
          )
        ).length,
        0,
        "failed attempts must not spend successful change quota",
      );
      await tx.query("set local role uloggd_backend");
      const key = () => `avatars/${owner}/${randomUUID()}.avif`;
      for (let i = 0; i < 5; i++)
        assert.equal(
          (
            await tx.query<{ wait: number }>(
              "select public.commit_profile_media($1,'avatar',$2,false,$3,'test-policy') as wait",
              [owner, key(), "a".repeat(64)],
            )
          )[0].wait,
          0,
        );
      const blocked = key();
      assert(
        (
          await tx.query<{ wait: number }>(
            "select public.commit_profile_media($1,'avatar',$2) as wait",
            [owner, blocked],
          )
        )[0].wait > 0,
      );
      assert.equal(
        await tx.attempt(
          "select public.commit_profile_media($1,'avatar',null)",
          [other],
        ),
        "42501",
      );
      await tx.query("reset role");
      assert.equal(
        (
          await tx.query(
            "select * from public.profile_image_changes where profile_id=$1",
            [owner],
          )
        ).length,
        5,
      );
      assert.notEqual(
        (
          await tx.query<{ avatar_url: string }>(
            "select avatar_url from public.profiles where id=$1",
            [owner],
          )
        )[0].avatar_url,
        blocked,
      );
    });
  },
);
