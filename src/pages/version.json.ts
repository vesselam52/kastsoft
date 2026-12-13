import { BUILD_ID } from '../lib/build';
export const GET = () => new Response(JSON.stringify({ v: BUILD_ID }), { headers: { 'Content-Type': 'application/json' } });
