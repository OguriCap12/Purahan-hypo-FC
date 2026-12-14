// Public settings for the browser: the Supabase address and its publishable (public) key.
// The secret key is never sent. Access control is enforced by row-level security in the database.
export default function handler(req, res) {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  res.setHeader('Cache-Control', 'no-store');
  if (!url || !key) return res.status(503).json({ error: 'online accounts are not configured' });
  res.status(200).json({ url, key });
}
