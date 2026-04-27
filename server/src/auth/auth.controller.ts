import { Controller, Post, Body } from '@nestjs/common'
import { AuthService } from './auth.service'

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('register')
  register(
    @Body() body: {
      fullName: string
      email: string
      password: string
      role?: 'WALKER' | 'SHADOW'
      communityId?: string
    },
  ) {
    return this.auth.register(body)
  }

  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    return this.auth.login(body)
  }
}