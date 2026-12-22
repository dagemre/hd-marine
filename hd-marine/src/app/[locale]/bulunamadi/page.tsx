import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import NotFoundPage from "../not-found";

/** Statik sitede 404.html olarak yayınlanır (scripts/static/build.mjs taşır). */
export const metadata: Metadata = { robots: { index: false } };

export default async function StaticNotFound({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  setRequestLocale((await params).locale);
  return <NotFoundPage />;
}
