import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common'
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