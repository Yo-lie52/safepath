import { Controller, Post, Body, Req, Logger } from '@nestjs/common'
import type { Request } from 'express'
import { AuthService } from './auth.service'

@Controller('auth')
export class AuthController {
  private logger = new Logger('AuthController')
  constructor(private auth: AuthService) {}

  @Post('register')
  register(
    @Req() req: Request,
    @Body() body: {
      fullName: string
      email: string
      password: string
      role?: 'WALKER' | 'SHADOW'
      communityId?: string
    },
    
  ) {
    this.logger.log(`Register request from ${req.ip} origin=${req.get('origin') || 'unknown'} email=${body.email}`)
    return this.auth.register(body)
  }

  @Post('login')
  login(@Req() req: Request, @Body() body: { email: string; password: string }) {
    this.logger.log(`Login request from ${req.ip} origin=${req.get('origin') || 'unknown'} email=${body.email}`)
    return this.auth.login(body)
  }
}
