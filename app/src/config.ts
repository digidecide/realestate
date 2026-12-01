// Supabase publishable keys are safe to include in the browser.
// Access to app data is controlled by database permissions and row-level security.
const URL_FROM_PROJECT = 'https://kaxahalqyzxjqeuxapvp.supabase.co';
const PUBLISHABLE_KEY_FROM_PROJECT = 'sb_publishable_n3yl-aiByi48mfDGi3qYoA_IuyvbnHv';

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || URL_FROM_PROJECT;
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY || PUBLISHABLE_KEY_FROM_PROJECT;
