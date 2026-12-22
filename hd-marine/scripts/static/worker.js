// Sayfalar doğrudan dosyadan sunulur; bu kod yalnızca dosyası olmayan
// adreslerde (404) ve günlük zamanlayıcıda çalışır.
export default {
  fetch: (request, env) => env.ASSETS.fetch(request),

  // Supabase ücretsiz planı uzun süre kullanılmayan projeyi uyutur; formlar
  // çalışmaya devam etsin diye günde bir küçük okuma yapılır.
  async scheduled(_event, env) {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/redirects?select=id&limit=1`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` },
    });
    if (!res.ok) throw new Error(`Supabase yanıtı: ${res.status}`);
  },
};
