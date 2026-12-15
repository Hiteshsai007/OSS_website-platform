export type AnalyticsCsvRow = {
  category: string;
  metric: string;
  value: number | string;
  previous_value?: number | string | null;
};

function escapeCsvCell(cell: string): string {
  if (/[",\n\r]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

/** Build a CSV document from analytics summary rows (RFC 4180 escaping). */
export function buildAnalyticsCsv(rows: readonly AnalyticsCsvRow[]): string {
  const header = ["category", "metric", "value", "previous_value"];
  const lines = rows.map((row) =>
    [
      row.category,
      row.metric,
      String(row.value ?? ""),
      row.previous_value === undefined || row.previous_value === null
        ? ""
        : String(row.previous_value),
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}
