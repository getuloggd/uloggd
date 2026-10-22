import { Client } from "pg";
import { loadTestEnvironment } from "../../../scripts/testing/load-test-environment";

// Fixtures delete rows. The config already checked, but a spec can be run in
// ways that skip it, so the fixture refuses production on its own as well.
loadTestEnvironment();

/** The domain every address a spec types into the contact form ends with. */
export const CONTACT_FIXTURE_DOMAIN = "uloggd-e2e.test";

/**
 * Takes back a message a spec sent through the contact form, and the row it
 * put in the limits' ledger, so neither the team's inbox in the test
 * database nor the next run's limit carries it. The ledger row has no link
 * to its message but was written in the same transaction, so it has the
 * same `xmin`. Only a message from a fixture address can be removed.
 */
export async function forgetContactMessage(id: string) {
  const client = new Client({
    connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  });
  await client.connect();
  try {
    await client.query(
      `with message as (
         delete from public.contact_messages
          where id = $1 and sender_email like $2
         returning xmin
       )
       delete from private.contact_rate_events e
        using message m
        where e.xmin = m.xmin`,
      [id, `%@${CONTACT_FIXTURE_DOMAIN}`],
    );
  } finally {
    await client.end();
  }
}
