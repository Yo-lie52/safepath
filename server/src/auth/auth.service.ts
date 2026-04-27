import { Injectable, ConflictException, UnauthorizedException } from '@nestjs/common'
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
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
  ) {}

  async register(dto: RegisterDto) {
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

    const { password, ...result } = user
    return { user: result, token: await this.signToken(user.id, user.email) }
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    })
    if (!user) throw new UnauthorizedException('Invalid credentials')

    const valid = await bcrypt.compare(dto.password, user.password)
    if (!valid) throw new UnauthorizedException('Invalid credentials')

    const { password, ...result } = user
    return { user: result, token: await this.signToken(user.id, user.email) }
  }

  private async signToken(userId: string, email: string) {
    return this.jwt.signAsync(
      { sub: userId, email },
      { expiresIn: '7d' },
    )
  }
}