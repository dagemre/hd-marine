import { notFound } from "next/navigation";

// [locale] altında eşleşmeyen tüm yollar → 404 (not-found.tsx render edilir).
// Boş generateStaticParams + revalidate: her bilinmeyen URL (bot taramaları,
// eski WordPress yolları) bir kez render edilip önbellekten servis edilir.
export const revalidate = 86400;
export async function generateStaticParams() {
  return [];
}

export default function CatchAllNotFound() {
  notFound();
}
