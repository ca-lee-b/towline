// Group incremental notifications with the item that started them.
export function recordActivity(rows, { seq, event: { method, params = {} } }) {
  const item = params.item;
  if (item?.type === "userMessage" || item?.type === "agentMessage")
    return rows;
  const itemId = item?.id ?? params.itemId;
  const id = itemId ? "activity:" + itemId : "event:" + seq;
  const index = rows.findIndex((row) => row.id === id);
  const previous = rows[index];
  const type = item?.type ?? previous?.type ?? method.split("/")[1];
  const title =
    item?.command ||
    item?.tool ||
    item?.name ||
    previous?.title ||
    {
      reasoning: "Thinking",
      commandExecution: "Command",
      fileChange: "File changes",
      plan: "Plan",
    }[type] ||
    (itemId ? type : method);
  const row = {
    ...previous,
    id,
    role: "Activity",
    type,
    title,
    status:
      item?.status ??
      (method === "item/completed" ? "completed" : previous?.status),
    details:
      item ?? (typeof params.delta === "string" ? previous?.details : params),
  };
  if (typeof params.delta === "string") {
    const channel = [
      method,
      params.summaryIndex ?? params.contentIndex ?? "",
    ].join(":");
    row.streams = {
      ...previous?.streams,
      [channel]: (previous?.streams?.[channel] ?? "") + params.delta,
    };
  }
  // Prefer the authoritative completed snapshot when Codex supplied one.
  if (type === "reasoning" && item?.summary?.length)
    row.summary = item.summary.join("\n\n");
  if (index < 0) return [...rows, row];
  return rows.map((entry, i) => (i === index ? row : entry));
}
