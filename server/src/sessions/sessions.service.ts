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

  async getActiveSession(userId: string) {
    return this.prisma.session.findFirst({
      where: {
        status: { in: ['PENDING', 'ACTIVE', 'FLAGGED'] },
        OR: [{ walkerId: userId }, { shadowId: userId }],
      },
      include: {
        walker: { select: { id: true, fullName: true, trustScore: true } },
        shadow: { select: { id: true, fullName: true, trustScore: true } },
        locationLogs: { orderBy: { recordedAt: 'asc' }, take: 100 },
        alerts: { orderBy: { createdAt: 'desc' }, take: 20 },
        messages: { orderBy: { createdAt: 'asc' }, take: 50 },
      },
      orderBy: { createdAt: 'desc' },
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

    const trustScore = await this.recalculateShadowTrustScore(session.shadowId)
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
        alerts: { orderBy: { createdAt: 'desc' }, take: 50 },
        messages: { orderBy: { createdAt: 'asc' }, take: 50 },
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
        alerts: { orderBy: { createdAt: 'desc' }, take: 5 },
        trustScore: true,
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async getEmergencyContacts(userId: string) {
    return this.prisma.emergencyContact.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    })
  }

  async saveEmergencyContacts(
    userId: string,
    contacts: { id?: string; name: string; phone: string; email?: string }[],
  ) {
    const clean = contacts
      .map((contact) => ({
        name: contact.name.trim(),
        phone: contact.phone.trim(),
        email: contact.email?.trim() || null,
      }))
      .filter((contact) => contact.name && contact.phone)
      .slice(0, 3)

    await this.prisma.emergencyContact.deleteMany({ where: { userId } })
    if (clean.length) {
      await this.prisma.emergencyContact.createMany({
        data: clean.map((contact) => ({ ...contact, userId })),
      })
    }
    return this.getEmergencyContacts(userId)
  }

  async getAdminUsers(userId: string) {
    await this.requireAdmin(userId)
    return this.prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        verified: true,
        trustScore: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  async verifyUser(adminId: string, userId: string, verified: boolean) {
    await this.requireAdmin(adminId)
    return this.prisma.user.update({
      where: { id: userId },
      data: { verified },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        verified: true,
        trustScore: true,
      },
    })
  }

  async recordAlert(data: {
    sessionId: string
    type: string
    message: string
    priority?: string
    latitude?: number
    longitude?: number
    dispatchNote?: string
  }) {
    return this.prisma.sessionAlert.create({
      data: {
        sessionId: data.sessionId,
        type: data.type,
        message: data.message,
        priority: data.priority ?? 'MEDIUM',
        latitude: data.latitude,
        longitude: data.longitude,
        dispatchNote: data.dispatchNote,
      },
    })
  }

  async recordMessage(sessionId: string, senderId: string, message: string) {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } })
    if (!session) throw new NotFoundException('Session not found')
    if (session.walkerId !== senderId && session.shadowId !== senderId) {
      throw new ForbiddenException('Not part of this session')
    }
    return this.prisma.sessionMessage.create({
      data: { sessionId, senderId, message: message.slice(0, 240) },
    })
  }

  private async requireAdmin(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } })
    if (!user || user.role !== 'ADMIN') throw new ForbiddenException('Admin access required')
    return user
  }

  private async recalculateShadowTrustScore(shadowId: string) {
    const ratings = await this.prisma.trustScore.findMany({
      where: { ratedId: shadowId },
      include: {
        session: {
          select: {
            status: true,
            startedAt: true,
            endedAt: true,
            alerts: { select: { priority: true } },
          },
        },
      },
    })

    if (!ratings.length) return 5

    const weighted = ratings.reduce(
      (total, rating) => {
        const matchWeight = this.matchWeight(rating.session)
        const incidentPenalty = this.alertSeverityPenalty(rating.session.alerts)
        const flagPenalty = rating.session.status === 'FLAGGED' ? 0.5 : 0
        const adjustedScore = Math.max(1, Math.min(10, rating.score - incidentPenalty - flagPenalty))

        return {
          score: total.score + adjustedScore * matchWeight,
          weight: total.weight + matchWeight,
        }
      },
      { score: 0, weight: 0 },
    )

    return Number((weighted.score / weighted.weight).toFixed(2))
  }

  private matchWeight(session: { startedAt: Date | null; endedAt: Date | null }) {
    if (!session.startedAt || !session.endedAt) return 1

    const durationMinutes = (session.endedAt.getTime() - session.startedAt.getTime()) / 60000
    if (durationMinutes >= 30) return 1.25
    if (durationMinutes >= 10) return 1.1
    if (durationMinutes > 0 && durationMinutes < 3) return 0.85
    return 1
  }

  private alertSeverityPenalty(alerts: { priority: string }[]) {
    return alerts.reduce((penalty, alert) => {
      if (alert.priority === 'CRITICAL') return penalty + 1
      if (alert.priority === 'HIGH') return penalty + 0.6
      if (alert.priority === 'MEDIUM') return penalty + 0.25
      return penalty
    }, 0)
  }
}
