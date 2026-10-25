// Spawned by tests/unit/integrations/redis/redis-client-bytes.test.mts with
// --conditions=react-server. A fake Redis that reads and answers bytes, not
// text, so a reply or an argument damaged by a UTF-8 round trip shows.
import net from "node:net";
import { createRedisClient } from "../../../src/integrations/redis/redis-client.ts";

const data = new Map<string, Buffer>();
const commands: string[][] = [];
let evalArguments: Buffer[] = [];

function parse(buffer: Buffer): { parts: Buffer[]; rest: Buffer } | null {
  if (buffer[0] !== 0x2a) return null; // "*"
  let offset = buffer.indexOf("\r\n");
  if (offset < 0) return null;
  const count = Number(buffer.subarray(1, offset).toString());
  offset += 2;
  const parts: Buffer[] = [];
  for (let index = 0; index < count; index++) {
    const end = buffer.indexOf("\r\n", offset);
    if (end < 0) return null;
    const length = Number(buffer.subarray(offset + 1, end).toString());
    const start = end + 2;
    if (buffer.length < start + length + 2) return null;
    parts.push(buffer.subarray(start, start + length));
    offset = start + length + 2;
  }
  return { parts, rest: buffer.subarray(offset) };
}

const bulk = (value: Buffer | null) =>
  value === null
    ? Buffer.from("$-1\r\n")
    : Buffer.concat([
        Buffer.from(`$${value.length}\r\n`),
        value,
        Buffer.from("\r\n"),
      ]);

const server = net.createServer((socket) => {
  let pending: Buffer = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    for (let command = parse(pending); command; command = parse(pending)) {
      pending = command.rest;
      const [name, ...args] = command.parts;
      const verb = name.toString().toUpperCase();
      commands.push([
        verb,
        ...args.map((arg) => (verb === "EVAL" ? "" : arg.toString("latin1"))),
      ]);
      if (verb === "GET")
        socket.write(bulk(data.get(args[0].toString()) ?? null));
      else if (verb === "SET") {
        const key = args[0].toString();
        const options = args
          .slice(2)
          .map((arg) => arg.toString().toUpperCase());
        if (options.includes("NX") && data.has(key)) socket.write(bulk(null));
        else {
          data.set(key, Buffer.from(args[1]));
          socket.write("+OK\r\n");
        }
      } else if (verb === "EVAL") {
        evalArguments = args.map((arg) => Buffer.from(arg));
        socket.write(":7\r\n");
      } else socket.write("+OK\r\n");
    }
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address() as net.AddressInfo;

const client = createRedisClient(
  {
    url: `redis://127.0.0.1:${port}`,
    socket: { connectTimeout: 1500, reconnectStrategy: false as const },
    disableOfflineQueue: true,
    commandsQueueMaxLength: 256,
    commandOptions: { timeout: 800 },
  },
  { deadlineMs: 2000 },
);

const every = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
await client.setBytes("card", every, 59.2);
const back = await client.getBytes("card");
const missing = await client.getBytes("nothing");
await client.set("text", "olá", 5);
const text = await client.get("text");
const first = await client.setIfAbsent("lease", "token-a", 1500.4);
const second = await client.setIfAbsent("lease", "token-b", 1500);
const answer = await client.eval("return 7", ["k1", "k2"], ["a", every]);

console.log(
  JSON.stringify({
    roundTrip: back ? Buffer.compare(back, every) === 0 : false,
    backIsBuffer: Buffer.isBuffer(back),
    missing,
    text,
    setBytes: commands.find((c) => c[0] === "SET" && c[1] === "card")?.slice(3),
    lease: { first, second, held: data.get("lease")?.toString() },
    leaseArgs: commands
      .find((c) => c[0] === "SET" && c[1] === "lease")
      ?.slice(3),
    answer,
    evalKeys: evalArguments.slice(1, 4).map((arg) => arg.toString()),
    evalBytes: evalArguments[5]
      ? Buffer.compare(evalArguments[5], every) === 0
      : false,
  }),
);
client.close();
server.close();
