import { NextRequest, NextResponse } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';

export async function middleware(request: NextRequest) {
    const sessionCookie = getSessionCookie(request);

    // Check cookie presence - prevents obviously unauthorized users
    if (!sessionCookie) {
        return NextResponse.redirect(new URL('/sign-in', request.url));
    }

    return NextResponse.next();
}

// Only the signed-in app; app/(root)/layout.tsx checks the session anyway. A new private route needs adding here:
// __tests__/middleware-matcher.test.ts fails when a page directory under app/(root)/ is missing (R35).
export const config = {
    matcher: ['/dashboard/:path*', '/watchlist/:path*', '/plan/:path*', '/ledger/:path*', '/performance/:path*', '/profile/:path*', '/stocks/:path*', '/market/:path*', '/guide/:path*'],
};
