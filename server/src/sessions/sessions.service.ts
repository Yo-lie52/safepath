import { BadRequestException, Injectable, NotFoundException, ForbiddenException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'

@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService) {}

  // Walker creates a session
  async createSession(walkerId: string, plannedRoute?: object) {
    return this.prisma.session.create({
      data: {
        walkerId,
        plannedRoute: plannedRoute ?? {},
        status: 'PENDING',
      },
      include: { walker: { select: { id: true, fullName: true, trustScore: true } } },
    })
  }

  // Get all PENDING sessions (Shadows browse these)
  async getPendingSessions() {
    return this.prisma.session.findMany({
      where: { status: 'PENDING' },
      include: {
        walker: { select: { id: true, fullName: true, trustScore: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  // Shadow accepts a session — handshake
  async acceptSession(sessionId: string, shadowId: string) {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
    })
    if (!session) throw new NotFoundException('Session not found')
    if (session.status !== 'PENDING') throw new ForbiddenException('Session no longer available')
    if (session.walkerId === shadowId) throw new ForbiddenException('You cannot shadow yourself')

    return this.prisma.session.update({
      where: { id: sessionId },
      data: {
        shadowId,
        status: 'ACTIVE',
        startedAt: new Date(),
      },
      include: {
        walker: { select: { id: true, fullName: true } },
        shadow: { select: { id: true, fullName: true } },
      },
    })
  }

  // End a session
  async endSession(sessionId: string, userId: string) {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
    })
    if (!session) throw new NotFoundException('Session not found')
    if (session.walkerId !== userId && session.shadowId !== userId) {
      throw new ForbiddenException('Not part of this session')
    }

    return this.prisma.session.update({
      where: { id: sessionId },
      data: { status: 'COMPLETED', endedAt: new Date() },
    })
  }

  // Walker rates the Shadow and the Shadow's rolling trust score is recalculated
  async rateShadow(
    sessionId: string,
    walkerId: string,
    dto: { score: number; feedback?: string },
  ) {
    const score = Number(dto.score)
    if (!Number.isInteger(score) || score < 1 || score > 10) {
      throw new BadRequestException('Score must be an integer between 1 and 10')
    }

    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { trustScore: true },
    })
    if (!session) throw new NotFoundException('Session not found')
    if (session.walkerId !== walkerId) {
      throw new ForbiddenException('Only the walker can rate the shadow')
    }
    if (!session.shadowId) {
      throw new BadRequestException('Session has no shadow to rate')
    }
    if (session.status !== 'COMPLETED') {
      throw new BadRequestException('Session must be completed before rating')
    }
    if (session.trustScore) {
      throw new ForbiddenException('This session has already been rated')
    }

    const rating = await this.prisma.trustScore.create({
      data: {
        sessionId,
        raterId: walkerId,
        ratedId: session.shadowId,
        score,
        feedback: dto.feedback,
      },
    })

    const aggregate = await this.prisma.trustScore.aggregate({
      where: { ratedId: session.shadowId },
      _avg: { score: true },
    })

    const trustScore = Number((aggregate._avg.score ?? 5).toFixed(2))
    const shadow = await this.prisma.user.update({
      where: { id: session.shadowId },
      data: { trustScore },
      select: { id: true, fullName: true, trustScore: true },
    })

    return { rating, shadow }
  }

  // Get a single session
  async getSession(sessionId: string) {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: {
        walker: { select: { id: true, fullName: true, trustScore: true } },
        shadow: { select: { id: true, fullName: true, trustScore: true } },
        locationLogs: { orderBy: { recordedAt: 'asc' }, take: 100 },
      },
    })
    if (!session) throw new NotFoundException('Session not found')
    return session
  }

  // Get sessions for a user
  async getUserSessions(userId: string) {
    return this.prisma.session.findMany({
      where: {
        OR: [{ walkerId: userId }, { shadowId: userId }],
      },
      include: {
        walker: { select: { id: true, fullName: true } },
        shadow: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
  }
}
