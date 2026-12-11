// Liveness for the Docker HEALTHCHECK (R33): answers 200 without touching MongoDB or any provider, and says nothing
// about the instance. Public on purpose (middleware only guards pages).
export const dynamic = 'force-dynamic';

export function GET() {
    return new Response('ok', { status: 200, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}
