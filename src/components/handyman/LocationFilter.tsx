"use client";

import { useRouter } from "next/navigation";

/** One select, in the fixed location order, so the filter costs one row. */
export function LocationFilter({
  options,
  value,
  urgentOnly,
  total,
}: {
  options: { id: string; code: string; count: number }[];
  value: string;
  urgentOnly: boolean;
  total: number;
}) {
  const router = useRouter();
  return (
    <select
      aria-label="Location"
      className="field min-h-12 min-w-0 flex-1"
      value={value}
      onChange={(e) => {
        const q = new URLSearchParams();
        if (e.target.value) q.set("v", e.target.value);
        if (urgentOnly) q.set("u", "1");
        const s = q.toString();
        router.push(s ? `/handyman?${s}` : "/handyman");
      }}
    >
      <option value="">All locations · {total}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.code} · {o.count}
        </option>
      ))}
    </select>
  );
}
