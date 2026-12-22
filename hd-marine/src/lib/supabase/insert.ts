import type { Database } from "./types";

type Tables = Database["public"]["Tables"];

/**
 * Tarayıcıdan tek satır ekleme (teklif / iletişim formları).
 * Yetki RLS'te: anon yalnızca INSERT yapabilir, okuyamaz. Sunucu gerekmez.
 */
export async function insertRow<T extends "quote_requests" | "contact_messages">(
  table: T,
  row: Tables[T]["Insert"]
): Promise<{ error: { message: string } | null }> {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${table}`,
    {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(row),
    }
  );
  return { error: res.ok ? null : { message: `HTTP ${res.status}` } };
}
