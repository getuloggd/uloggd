/** Leave room for the multiquery wrapper under IGDB's 4 KiB request limit. */
export function documentQueries(
  values: (number | string)[],
  numeric: boolean,
  fields: string,
) {
  const query = (batch: (number | string)[]) =>
    `${fields} where ${numeric ? "id" : "slug"} = (${batch.map((value) => (typeof value === "number" ? value : `"${value}"`)).join(",")}); limit ${batch.length};`;
  const result: string[] = [];
  let batch: (number | string)[] = [];
  for (const value of values) {
    if (
      batch.length &&
      (batch.length === 20 ||
        Buffer.byteLength(query([...batch, value])) > 4000)
    ) {
      result.push(query(batch));
      batch = [];
    }
    batch.push(value);
    if (Buffer.byteLength(query(batch)) > 4000)
      throw new Error("Catalog document query exceeds provider limit");
  }
  if (batch.length) result.push(query(batch));
  return result;
}
