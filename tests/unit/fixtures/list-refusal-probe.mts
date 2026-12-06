// Runs list-refusals.ts, a server-only module, under the react-server
// condition for board-revision.test.mts, and prints what it answers.
import { listRefusal } from "@/features/lists/server/api/list-refusals";

const asked = {
  moved: { code: "40001", message: "board changed", hint: "7" },
  unreadable: { code: "40001", message: "board changed" },
  other: {
    code: "40001",
    message: "could not serialize access due to concurrent update",
  },
};
const answers = Object.fromEntries(
  Object.entries(asked).map(([name, error]) => {
    const refusal = listRefusal(error);
    return [
      name,
      refusal ? { code: refusal.code, extra: refusal.extra ?? null } : null,
    ];
  }),
);
console.log(JSON.stringify(answers));
