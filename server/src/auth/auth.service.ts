import { Injectable, ConflictException, UnauthorizedException, Logger } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { PrismaService } from '../prisma/prisma.service'
import * as bcrypt from 'bcryptjs'

interface RegisterDto {
  fullName: string
  email: string
  password: string
  role?: 'WALKER' | 'SHADOW'
  communityId?: string
}

interface LoginDto {
  email: string
  password: string
}

@Injectable()
export class AuthService {
  private logger = new Logger('AuthService')
  
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    try {
      this.logger.log(`Register attempt: ${dto.email}`)
      const exists = await this.prisma.user.findUnique({
        where: { email: dto.email },
      })
      if (exists) throw new ConflictException('Email already registered')

      const hashed = await bcrypt.hash(dto.password, 10)

      const user = await this.prisma.user.create({
        data: {
          fullName: dto.fullName,
          email: dto.email,
          password: hashed,
          role: dto.role ?? 'WALKER',
          communityId: dto.communityId,
        },
      })

      this.logger.log(`User registered: ${user.email}`)
      const { password, ...result } = user
      return { user: result, token: await this.signToken(user.id, user.email) }
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      this.logger.error(`Register error: ${err.message}`, err.stack)
      throw error
    }
  }

  async login(dto: LoginDto) {
    try {
      this.logger.log(`Login attempt: ${dto.email}`)
      const user = await this.prisma.user.findUnique({
        where: { email: dto.email },
      })
      if (!user) {
        this.logger.warn(`User not found: ${dto.email}`)
        throw new UnauthorizedException('Invalid credentials')
      }

      const valid = await bcrypt.compare(dto.password, user.password)
      if (!valid) {
        this.logger.warn(`Invalid password for: ${dto.email}`)
        throw new UnauthorizedException('Invalid credentials')
      }

      this.logger.log(`User logged in: ${user.email}`)
      const { password, ...result } = user
      return { user: result, token: await this.signToken(user.id, user.email) }
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      this.logger.error(`Login error: ${err.message}`, err.stack)
      throw error
    }
  }

  private async signToken(userId: string, email: string) {
    try {
      const token = await this.jwt.signAsync(
        { sub: userId, email },
        { expiresIn: '7d' },
      )
      this.logger.debug(`Token signed for: ${email}`)
      return token
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      this.logger.error(`Token signing error: ${err.message}`, err.stack)
      throw error
    }
  }
}