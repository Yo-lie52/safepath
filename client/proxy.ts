import { NextRequest, NextResponse } from 'next/server'

const PUBLIC_ROUTES = ['/login', '/register']
const WALKER_DASHBOARD = '/dashboard/walker'
const SHADOW_DASHBOARD = '/dashboard/shadow'

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  const authStorage = request.cookies.get('auth-storage')?.value
  let user = null

  if (authStorage) {
    try {
      const parsed = JSON.parse(decodeURIComponent(authStorage))
      user = parsed?.state?.user
    } catch {
      // invalid cookie
    }
  }

  const isPublicRoute = PUBLIC_ROUTES.includes(pathname)

  if (!user && !isPublicRoute) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  if (user && isPublicRoute) {
    const dest = user.role === 'WALKER' ? WALKER_DASHBOARD : SHADOW_DASHBOARD
    return NextResponse.redirect(new URL(dest, request.url))
  }

  if (user && pathname === WALKER_DASHBOARD && user.role === 'SHADOW') {
    return NextResponse.redirect(new URL(SHADOW_DASHBOARD, request.url))
  }

  if (user && pathname === SHADOW_DASHBOARD && user.role === 'WALKER') {
    return NextResponse.redirect(new URL(WALKER_DASHBOARD, request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api).*)'],
}